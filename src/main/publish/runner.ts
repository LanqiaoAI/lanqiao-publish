import { app } from 'electron'
import { randomUUID } from 'node:crypto'
import { mkdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from 'playwright-core'
import type { PublishPlatformDef } from '@shared/platforms'
import {
  getPlatformDef,
  orderedPlatforms,
  truncateTitle,
} from '@shared/platforms'
import { effectiveDescription, effectiveTags, effectiveTitle } from '@shared/content'
import type {
  AccountInfo,
  FillRequest,
  PageReadback,
  PublishEvent,
  PublishPlatform,
  SubmitRequest,
  TargetRunResult,
  TargetStatus,
  TaskRecord,
  TaskTargetRecord,
} from '@shared/types'
import { getAccount, saveTask } from '../db'
import { copyCoversForTask, ensureVideoExists } from '../media'
import { closeAccountContext, openAccountContext } from './browser'
import { PublishError, isCancelled } from './errors'
import { SELECTORS } from './selectors'
import { ADAPTERS } from './flows'
import {
  runPlatformFlow,
  submitFilledPage,
  type PublishFlowInput,
  type PublishPayload,
  type PublishReporter,
} from './flows/common'

type Emit = (event: PublishEvent) => void

interface FilledEntry {
  input: PublishFlowInput
  readback: PageReadback
  taskId: string
}

/** Filled pages are kept open for human review until submit or restart. */
const filledPages = new Map<string, FilledEntry>()

export function filledAccountIds(): string[] {
  return [...filledPages.keys()].filter(id => {
    const entry = filledPages.get(id)
    return entry ? !entry.input.page.isClosed() : false
  })
}

function errorMessage(error: unknown): string {
  if (error instanceof PublishError) return error.message
  return error instanceof Error ? error.message : String(error)
}

function buildPayload(
  request: FillRequest,
  platform: PublishPlatform,
  videoPath: string,
  coverPaths: Partial<Record<'3:4' | '4:3' | '16:9', string>>,
): PublishPayload {
  return {
    videoPath,
    coverPaths,
    title: effectiveTitle(request.content, platform),
    description: effectiveDescription(request.content, platform),
    tags: effectiveTags(request.content, platform),
  }
}

function reportTo(
  emit: Emit,
  phase: 'fill' | 'submit',
  account: AccountInfo,
): PublishReporter {
  return (stage, message, progress) => {
    emit({
      phase,
      accountId: account.id,
      platform: account.platform,
      stage,
      message,
      progress,
      targetStatus: phase === 'fill' ? 'filling' : 'publishing',
    })
  }
}

async function captureFailure(page: Page | null, account: AccountInfo): Promise<void> {
  if (!page || page.isClosed()) return
  try {
    const dir = join(app.getPath('userData'), 'logs', 'publish')
    mkdirSync(dir, { recursive: true })
    const name = `${Date.now()}-${account.platform}-${account.id.slice(0, 8)}.png`
    await page.screenshot({ path: join(dir, name) })
  } catch {
    // Screenshot is diagnostic only; never mask the original error.
  }
}

async function readField(page: Page, selectors: string[]): Promise<string> {
  for (const frame of page.frames()) {
    for (const selector of selectors) {
      try {
        const locator = frame.locator(selector)
        const count = Math.min(await locator.count(), 3)
        for (let index = 0; index < count; index += 1) {
          const item = locator.nth(index)
          if (!(await item.isVisible({ timeout: 200 }).catch(() => false))) continue
          const value = await item.inputValue({ timeout: 800 }).catch(() => '')
          if (value.trim()) return value.trim()
          const text = await item.innerText({ timeout: 800 }).catch(() => '')
          if (text.trim()) return text.trim()
        }
      } catch {
        // Selector may not exist on this page.
      }
    }
  }
  return ''
}

async function readPageBack(
  page: Page,
  platform: PublishPlatform,
  payload: PublishPayload,
): Promise<PageReadback> {
  const selectors = SELECTORS[platform]
  const title = (await readField(page, selectors.titleInput)) || payload.title
  const description = await readField(page, selectors.descriptionInput)
  return {
    url: page.url(),
    title: truncateTitle(title, getPlatformDef(platform).titleLimit),
    descriptionLength: description.length || payload.description.length,
    tagCount: payload.tags.length,
    readAt: Date.now(),
  }
}

function accountsFor(ids: string[]): AccountInfo[] {
  const accounts: AccountInfo[] = []
  for (const id of ids) {
    const account = getAccount(id)
    if (!account) throw new Error('账号不存在，请刷新账号列表')
    accounts.push(account)
  }
  return accounts
}

function validateContent(request: FillRequest, accounts: AccountInfo[]): void {
  if (!request.content.video) throw new Error('请先选择本地视频')
  ensureVideoExists(request.content.video.path)
  if (!request.content.title.trim()) throw new Error('请填写发布标题')
  for (const platform of orderedPlatforms(accounts.map(item => item.platform))) {
    if (!effectiveTitle(request.content, platform)) {
      throw new Error(`${getPlatformDef(platform).name}的标题为空，请补充后再填写`)
    }
  }
}

/**
 * Fill every selected account serially and keep each browser window open.
 * Failures do not stop the remaining accounts (confirmed behaviour).
 */
export async function fillPages(
  request: FillRequest,
  emit: Emit,
  signal: AbortSignal,
): Promise<TargetRunResult[]> {
  const accounts = accountsFor(request.accountIds)
  if (accounts.length === 0) throw new Error('请至少选择一个发布账号')
  validateContent(request, accounts)

  const taskId = randomUUID()
  const coverPaths = copyCoversForTask(taskId, request.content.covers)
  const videoPath = request.content.video?.path ?? ''
  const results: TargetRunResult[] = []

  for (const account of accounts) {
    if (signal.aborted) break
    let page: Page | null = null
    const def: PublishPlatformDef = getPlatformDef(account.platform)

    try {
      emit({
        phase: 'fill',
        accountId: account.id,
        platform: account.platform,
        stage: 'preparing',
        message: '正在打开账号浏览器…',
        progress: 4,
        targetStatus: 'filling',
      })

      const context = await openAccountContext(account.id)
      page = context.pages().find(item => !item.isClosed()) ?? (await context.newPage())
      await page.goto(def.publishUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 })
      await page.bringToFront().catch(() => undefined)

      const payload = buildPayload(request, account.platform, videoPath, coverPaths)
      const input: PublishFlowInput = {
        page,
        context,
        def,
        selectors: SELECTORS[account.platform],
        payload,
        autoPublish: false,
        signal,
        report: reportTo(emit, 'fill', account),
      }

      const outcome = await runPlatformFlow(input, ADAPTERS[account.platform])
      const readback = await readPageBack(page, account.platform, payload)
      filledPages.set(account.id, { input, readback, taskId })

      const result: TargetRunResult = {
        accountId: account.id,
        platform: account.platform,
        status: 'filled',
        message: '已填写并暂停，请在浏览器中复核',
        url: outcome.url ?? page.url(),
        readback,
      }
      results.push(result)
      emit({
        phase: 'fill',
        accountId: account.id,
        platform: account.platform,
        stage: 'done',
        message: result.message,
        progress: 100,
        targetStatus: 'filled',
        readback,
        resultUrl: result.url,
      })
    } catch (error) {
      filledPages.delete(account.id)
      const message = isCancelled(error) ? '已取消' : errorMessage(error)
      await captureFailure(page, account)
      results.push({
        accountId: account.id,
        platform: account.platform,
        status: 'failed',
        message,
        error: message,
      })
      emit({
        phase: 'fill',
        accountId: account.id,
        platform: account.platform,
        stage: isCancelled(error) ? 'waiting' : 'failed',
        message,
        targetStatus: 'failed',
        error: message,
      })
      if (signal.aborted) break
    }
  }

  return results
}

function targetStatusFor(outcomeStatus: string): TargetStatus {
  if (outcomeStatus === 'success' || outcomeStatus === 'published') return 'published'
  if (outcomeStatus === 'scheduled') return 'published'
  if (outcomeStatus === 'manual_pending') return 'manual'
  return 'failed'
}

/**
 * Submit pages that were filled and reviewed. Only immediate publishing is
 * wired in this round; scheduled publishing is UI-only.
 */
export async function submitPages(
  request: SubmitRequest,
  emit: Emit,
  signal: AbortSignal,
): Promise<TargetRunResult[]> {
  const accounts = accountsFor(request.accountIds)
  if (accounts.length === 0) throw new Error('请至少选择一个发布账号')

  const results: TargetRunResult[] = []
  const targets: TaskTargetRecord[] = []
  let firstTaskId = ''
  let title = ''

  for (const account of accounts) {
    const entry = filledPages.get(account.id)
    if (!entry || entry.input.page.isClosed()) {
      const message = '页面已关闭或未填写，请重新执行「填写并暂停」'
      results.push({
        accountId: account.id,
        platform: account.platform,
        status: 'failed',
        message,
        error: message,
      })
      targets.push({
        accountId: account.id,
        platform: account.platform,
        nickname: account.nickname,
        role: account.role,
        status: 'failed',
        at: Date.now(),
        error: message,
      })
      emit({
        phase: 'submit',
        accountId: account.id,
        platform: account.platform,
        stage: 'failed',
        message,
        targetStatus: 'failed',
        error: message,
      })
      continue
    }

    firstTaskId ||= entry.taskId
    title ||= entry.input.payload.title
    entry.input.signal = signal
    entry.input.report = reportTo(emit, 'submit', account)
    entry.input.autoPublish = true

    try {
      const outcome = await submitFilledPage(entry.input, ADAPTERS[account.platform])
      const status = targetStatusFor(outcome.status)
      const url = outcome.url ?? entry.input.page.url()
      const result: TargetRunResult = {
        accountId: account.id,
        platform: account.platform,
        status,
        message: outcome.message,
        url,
        readback: entry.readback,
        error: status === 'failed' ? outcome.message : undefined,
      }
      results.push(result)
      targets.push({
        accountId: account.id,
        platform: account.platform,
        nickname: account.nickname,
        role: account.role,
        status,
        at: Date.now(),
        url,
        error: result.error,
      })
      emit({
        phase: 'submit',
        accountId: account.id,
        platform: account.platform,
        stage: status === 'failed' ? 'failed' : 'done',
        message: outcome.message,
        progress: 100,
        targetStatus: status,
        resultUrl: url,
        error: result.error,
      })

      if (status === 'published') {
        filledPages.delete(account.id)
        await closeAccountContext(account.id).catch(() => undefined)
      }
    } catch (error) {
      const message = isCancelled(error) ? '已取消' : errorMessage(error)
      await captureFailure(entry.input.page, account)
      results.push({
        accountId: account.id,
        platform: account.platform,
        status: 'failed',
        message,
        error: message,
      })
      targets.push({
        accountId: account.id,
        platform: account.platform,
        nickname: account.nickname,
        role: account.role,
        status: 'failed',
        at: Date.now(),
        error: message,
      })
      emit({
        phase: 'submit',
        accountId: account.id,
        platform: account.platform,
        stage: isCancelled(error) ? 'waiting' : 'failed',
        message,
        targetStatus: 'failed',
        error: message,
      })
      if (signal.aborted) break
    }
  }

  const succeeded = targets.filter(item => item.status === 'published' || item.status === 'manual')
  const failed = targets.filter(item => item.status === 'failed')
  const taskStatus: TaskRecord['status'] =
    failed.length === 0 ? 'published' : succeeded.length > 0 ? 'partial' : 'failed'

  if (targets.length > 0) {
    const now = Date.now()
    saveTask({
      id: firstTaskId || randomUUID(),
      title: title || request.content.title || '未命名发布',
      platforms: orderedPlatforms(accounts.map(item => item.platform)),
      accountCount: accounts.length,
      status: taskStatus,
      createdAt: now,
      updatedAt: now,
      targets,
      content: request.content,
    })
  }

  return results
}

/** Bring a filled page (or an already-open account window) to the front. */
export async function focusAccountPage(account: AccountInfo): Promise<void> {
  const entry = filledPages.get(account.id)
  if (entry && !entry.input.page.isClosed()) {
    await entry.input.page.bringToFront()
    return
  }
  const context = await openAccountContext(account.id)
  const page = context.pages().find(item => !item.isClosed()) ?? (await context.newPage())
  await page.bringToFront()
  if (page.url() === 'about:blank') {
    await page.goto(getPlatformDef(account.platform).publishUrl, {
      waitUntil: 'domcontentloaded',
      timeout: 30_000,
    })
  }
}

export async function openManagePage(account: AccountInfo): Promise<void> {
  const context = await openAccountContext(account.id)
  const def = getPlatformDef(account.platform)
  const filled = filledPages.get(account.id)
  // Never navigate away from a filled editor the user still needs to review.
  const page =
    filled && !filled.input.page.isClosed()
      ? await context.newPage()
      : context.pages().find(item => !item.isClosed()) ?? (await context.newPage())
  await page.goto(def.manageUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 })
  await page.bringToFront().catch(() => undefined)
}

export async function markManualAndClose(account: AccountInfo): Promise<void> {
  filledPages.delete(account.id)
  await closeAccountContext(account.id).catch(() => undefined)
}
