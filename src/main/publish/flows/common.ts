import type { BrowserContext, Page } from 'playwright-core'
import type { CoverRatio } from '@shared/constants'
import type { PublishStage, PublishStatus } from '@shared/types'
import type { PublishPlatformDef } from '@shared/platforms'
import { PublishError } from '../errors'
import {
  clickAny,
  findVisible,
  setFilesAny,
  setFilesWhenReady,
  sleep,
  throwIfAborted,
  waitForPageSession,
  waitForPublishOutcome,
  waitForUploadReady,
} from '../helpers'
import type { PlatformSelectors } from '../selectors'

export interface PublishPayload {
  videoPath: string
  /** Generated cover per ratio; adapters fill the slots their platform shows. */
  coverPaths: Partial<Record<CoverRatio, string>>
  title: string
  description: string
  tags: string[]
}

/** The cover a single-cover platform should use. */
export function primaryCover(payload: PublishPayload): string {
  return payload.coverPaths['3:4'] ?? payload.coverPaths['4:3'] ?? payload.coverPaths['16:9'] ?? ''
}

export type PublishReporter = (stage: PublishStage, message: string, progress?: number) => void

export interface PublishFlowInput {
  page: Page
  context: BrowserContext
  def: PublishPlatformDef
  selectors: PlatformSelectors
  payload: PublishPayload
  autoPublish: boolean
  signal: AbortSignal
  report: PublishReporter
}

export interface FlowOutcome {
  status: PublishStatus
  message: string
  url?: string
  keepPageOpen?: boolean
}

/**
 * Platform-specific behaviour:
 * upload → platform-specific page/processing wait → cover/title/description/tags
 * → publish button → outcome.
 */
export interface PlatformAdapter {
  /** Reference implementation uploads the cover before filling content on most platforms. */
  coverFirst?: boolean
  /**
   * Runs after the session check and before the video is injected. Used to
   * dismiss a draft-restore banner that would otherwise hide the file input.
   */
  preparePage?(input: PublishFlowInput): Promise<void>
  /**
   * Some platforms navigate to a new editor page after the upload (Xiaohongshu
   * uses `/publish/<id>`, sometimes in a new tab). Return the page to continue on.
   */
  resolvePage?(input: PublishFlowInput): Promise<Page | void>
  fillContent(input: PublishFlowInput): Promise<void>
  attachCover?(input: PublishFlowInput): Promise<boolean>
  clickPublish?(input: PublishFlowInput): Promise<boolean>
}

/** Fallback cover flow for platforms without a dedicated implementation. */
export async function attachCoverBestEffort(input: PublishFlowInput): Promise<boolean> {
  const coverPath = primaryCover(input.payload)
  if (!coverPath) return false
  const { page, selectors, report } = input
  try {
    const trigger = await findVisible(page, selectors.coverTrigger)
    if (!trigger) return false
    await trigger.click({ timeout: 3_000 })
    await sleep(1_000, input.signal)
    if (!(await setFilesAny(page, selectors.imageFileInput, coverPath))) {
      await page.keyboard.press('Escape').catch(() => undefined)
      return false
    }
    await sleep(1_500, input.signal)
    await clickAny(page, selectors.coverConfirm)
    return true
  } catch {
    report('filling', '封面自动设置失败，将使用平台默认封面', 58)
    return false
  }
}

/** The publish button often stays disabled while the platform finishes transcoding. */
async function waitForPublishButton(
  page: Page,
  selectors: PlatformSelectors,
  signal: AbortSignal,
): Promise<boolean> {
  const startedAt = Date.now()
  while (Date.now() - startedAt < 60_000) {
    throwIfAborted(signal)
    const button = await findVisible(page, selectors.publishButton)
    if (button) {
      const enabled = await button.isEnabled().catch(() => true)
      if (enabled) return true
    }
    await sleep(1_000, signal)
  }
  return false
}

export async function runPlatformFlow(
  input: PublishFlowInput,
  adapter: PlatformAdapter,
): Promise<FlowOutcome> {
  const { selectors, payload, signal, report } = input

  // Wait for the SPA to render before judging the session: a cold profile is
  // blank for a few seconds, and treating that as "logged out" closed the
  // window before the platform had even drawn its header.
  const session = await waitForPageSession(input.page, selectors, signal)
  if (session === 'expired') {
    throw new PublishError('登录已过期，请重新扫码登录', 'login-expired')
  }
  if (session === 'blank') {
    throw new PublishError('平台页面加载超时，请检查网络后重试')
  }

  if (adapter.preparePage) await adapter.preparePage(input)

  report('uploading', '正在上传视频…', 10)
  if (!(await setFilesWhenReady(input.page, selectors.videoFileInput, payload.videoPath, signal))) {
    throw new PublishError('未找到视频上传入口，平台页面可能已改版')
  }

  report('processing', '视频上传中，等待平台完成处理…', 20)
  const resolved = adapter.resolvePage ? await adapter.resolvePage(input) : null
  if (resolved) input.page = resolved
  await waitForUploadReady(input.page, selectors, signal, report)

  const applyCover = async (): Promise<void> => {
    if (primaryCover(payload) === '') return
    report('filling', '正在设置封面…', 55)
    const attached = adapter.attachCover
      ? await adapter.attachCover(input)
      : await attachCoverBestEffort(input)
    if (attached) report('filling', '封面已设置', 60)
  }

  if (adapter.coverFirst) await applyCover()

  report('filling', '正在填写标题、描述和标签…', 50)
  await adapter.fillContent(input)

  if (!adapter.coverFirst) await applyCover()

  // Manual mode: stop after filling. The browser stays open so the user can
  // review and publish. Never infer success from a URL change here: platforms
  // navigate on their own after upload, which used to close the window before
  // the user could publish.
  if (!input.autoPublish) {
    report('waiting', '内容已填好，请在浏览器中点击发布', 70)
    return {
      status: 'manual_pending',
      message: '内容已填好，请在浏览器中点击发布',
      url: input.page.url(),
      keepPageOpen: true,
    }
  }

  return submitFilledPage(input, adapter)
}

/**
 * Submit a page that was already filled by `runPlatformFlow(autoPublish=false)`.
 * Kept separate so the renderer can review the real page first and only then
 * trigger the publish click for each account.
 */
export async function submitFilledPage(
  input: PublishFlowInput,
  adapter: PlatformAdapter,
): Promise<FlowOutcome> {
  const { selectors, signal, report } = input

  report('publishing', '等待发布按钮就绪…', 65)
  if (!(await waitForPublishButton(input.page, selectors, signal))) {
    report('waiting', '发布按钮未就绪，请在浏览器中手动点击发布', 70)
    return {
      status: 'manual_pending',
      message: '发布按钮未就绪，请在浏览器中手动点击发布',
      url: input.page.url(),
      keepPageOpen: true,
    }
  }

  report('publishing', '正在点击发布…', 70)
  const clicked = adapter.clickPublish
    ? await adapter.clickPublish(input)
    : await clickAny(input.page, selectors.publishButton)
  if (!clicked) {
    report('waiting', '未能点击发布按钮，请在浏览器中手动点击发布', 70)
    return {
      status: 'manual_pending',
      message: '未能点击发布按钮，请在浏览器中手动点击发布',
      url: input.page.url(),
      keepPageOpen: true,
    }
  }

  report('publishing', '已点击发布，等待平台响应…', 72)
  return waitForPublishOutcome(input.page, selectors, signal, { clicked: true, report })
}
