import type { FileChooser, Locator, Page } from 'playwright-core'
import type { PublishStage } from '@shared/types'
import { cancelledError, PublishError } from './errors'
import {
  VERIFICATION_ACTION,
  VERIFICATION_CONTAINER,
  VERIFICATION_INPUT,
  VERIFICATION_TEXT,
  type PlatformSelectors,
} from './selectors'

export function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) throw cancelledError()
}

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (!signal) return new Promise(resolve => setTimeout(resolve, ms))
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(cancelledError())
      return
    }
    let timer: ReturnType<typeof setTimeout>
    const onAbort = (): void => {
      clearTimeout(timer)
      reject(cancelledError())
    }
    timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

/** Poll `check` until it returns a truthy value, the timeout elapses, or the job is cancelled. */
export async function pollUntil<T>(
  check: () => Promise<T | null | false | undefined>,
  options: {
    timeoutMs: number
    intervalMs?: number
    signal: AbortSignal
    onTick?: (elapsedMs: number) => void
  },
): Promise<T | null> {
  const startedAt = Date.now()
  const interval = options.intervalMs ?? 800
  while (Date.now() - startedAt < options.timeoutMs) {
    throwIfAborted(options.signal)
    const value = await check()
    if (value) return value
    options.onTick?.(Date.now() - startedAt)
    await sleep(interval, options.signal)
  }
  return null
}

export async function findVisible(page: Page, selectors: string[]): Promise<Locator | null> {
  for (const frame of page.frames()) {
    for (const selector of selectors) {
      try {
        const locator = frame.locator(selector).first()
        if (await locator.isVisible({ timeout: 250 })) return locator
      } catch {
        // Selector may not exist in this frame.
      }
    }
  }
  return null
}

export async function findAttached(page: Page, selectors: string[]): Promise<Locator | null> {
  for (const frame of page.frames()) {
    for (const selector of selectors) {
      try {
        const locator = frame.locator(selector).first()
        if ((await locator.count()) > 0) return locator
      } catch {
        // Selector may not exist in this frame.
      }
    }
  }
  return null
}

export async function fillAny(page: Page, selectors: string[], value: string): Promise<boolean> {
  const locator = await findVisible(page, selectors)
  if (!locator) return false
  try {
    await locator.click({ timeout: 3_000 })
  } catch {
    // Some editors cannot be clicked directly; fill may still work.
  }
  try {
    await locator.fill(value, { timeout: 5_000 })
    return true
  } catch {
    // Contenteditable editors sometimes reject Playwright's fill; fall back to a DOM event.
  }
  try {
    await locator.evaluate((element, text) => {
      const el = element as HTMLElement
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')?.set
        setter?.call(el, text)
      } else {
        el.textContent = text
      }
      el.dispatchEvent(new InputEvent('input', { bubbles: true, data: text, inputType: 'insertText' }))
      el.dispatchEvent(new Event('change', { bubbles: true }))
    }, value)
    return true
  } catch {
    return false
  }
}

/** Append text (usually description + hashtags) to the focused editor. */
export async function appendText(locator: Locator, text: string): Promise<boolean> {
  try {
    await locator.click({ timeout: 3_000 })
    await locator.page().keyboard.insertText(text)
    return true
  } catch {
    return false
  }
}

export async function clickAny(page: Page, selectors: string[]): Promise<boolean> {
  const locator = await findVisible(page, selectors)
  if (!locator) return false
  try {
    await locator.click({ timeout: 5_000 })
    return true
  } catch {
    return false
  }
}

/**
 * Click a control that may open the platform's native file chooser, answering
 * the chooser with `filePath`.
 *
 * Playwright keeps the OS picker suppressed only while a `filechooser`
 * listener is attached. A plain `click()` on an upload area (Bilibili's 封面制作
 * dialog has one that is not obviously an upload button) pops the native
 * dialog and leaves it sitting in front of the page.
 *
 * The same click may instead open a panel, so this waits a short grace period
 * and returns whether a chooser was actually answered.
 */
export async function clickAndChooseFile(
  page: Page,
  target: Locator,
  filePath: string,
  signal: AbortSignal,
  options: { graceMs?: number; until?: () => Promise<boolean> } = {},
): Promise<boolean> {
  let handled = false
  const onChooser = (chooser: FileChooser): void => {
    handled = true
    void chooser.setFiles(filePath).catch(() => undefined)
  }

  page.on('filechooser', onChooser)
  try {
    // `on()` enables interception without awaiting the protocol round-trip;
    // let it land so the click cannot race the OS dialog open.
    await sleep(120, signal)
    await target.click({ timeout: 5_000 }).catch(() => undefined)

    const deadline = Date.now() + (options.graceMs ?? 1_000)
    while (!handled && Date.now() < deadline) {
      throwIfAborted(signal)
      // An `until` hit means the click did its other job (e.g. opened a
      // dialog), so there is no point waiting out the rest of the grace.
      if (options.until && (await options.until())) break
      await sleep(80, signal)
    }
    return handled
  } finally {
    page.off('filechooser', onChooser)
  }
}

export async function setFilesAny(
  page: Page,
  selectors: string[],
  filePath: string,
): Promise<boolean> {
  const locator = await findAttached(page, selectors)
  if (!locator) return false
  try {
    await locator.setInputFiles(filePath, { timeout: 15_000 })
    return true
  } catch {
    return false
  }
}

/** Upload pages render their file input late; poll until it exists before failing. */
export async function setFilesWhenReady(
  page: Page,
  selectors: string[],
  filePath: string,
  signal: AbortSignal,
  timeoutMs = 30_000,
): Promise<boolean> {
  const locator = await pollUntil(() => findAttached(page, selectors), {
    timeoutMs,
    intervalMs: 500,
    signal,
  })
  if (!locator) return false
  try {
    await locator.setInputFiles(filePath, { timeout: 30_000 })
    return true
  } catch {
    return false
  }
}

/**
 * Platforms open a cover dialog that appends its own file input. Pick the last
 * one that accepts images (the reference implementation does the same).
 */
export async function setLastImageFile(
  page: Page,
  filePath: string,
  signal: AbortSignal,
): Promise<boolean> {
  // The editor may live in a child frame; try the main frame first so the
  // selection order stays the same as before, then the other frames.
  const mainFrame = page.mainFrame()
  const frames = [mainFrame, ...page.frames().filter(frame => frame !== mainFrame)]
  for (const frame of frames) {
    throwIfAborted(signal)
    const inputs = await frame.locator('input[type="file"]').all().catch(() => [])
    for (let index = inputs.length - 1; index >= 0; index -= 1) {
      throwIfAborted(signal)
      const input = inputs[index]
      const accept = (await input.getAttribute('accept').catch(() => '')) ?? ''
      if (accept.includes('video') || accept.includes('mp4')) continue
      try {
        await input.setInputFiles(filePath, { timeout: 30_000 })
        return true
      } catch {
        // Try the next candidate.
      }
    }
  }
  return false
}

/** React/ProseMirror editors reject locator.fill sometimes; fall back to DOM writes. */
export async function fillEditor(
  page: Page,
  editor: Locator,
  text: string,
  signal: AbortSignal,
): Promise<boolean> {
  await editor.scrollIntoViewIfNeeded().catch(() => undefined)
  await editor.click({ timeout: 3_000 }).catch(() => undefined)
  try {
    await editor.fill(text, { timeout: 5_000 })
  } catch {
    try {
      await editor.evaluate((element, value) => {
        const node = element as HTMLElement
        const editable = node.closest('[contenteditable="true"]') ?? node
        node.focus()
        node.textContent = value
        editable.dispatchEvent(
          new InputEvent('input', {
            bubbles: true,
            cancelable: true,
            inputType: 'insertText',
            data: value,
          }),
        )
        editable.dispatchEvent(new Event('change', { bubbles: true }))
      }, text)
    } catch {
      return false
    }
  }
  await sleep(300, signal)
  await page.keyboard.press('End').catch(() => undefined)
  return true
}

export interface HashtagOptions {
  /**
   * Selector for one loaded item of the platform's topic dropdown. When set, the
   * tag is confirmed by selecting the first item instead of just typing spaces.
   */
  item?: string[]
  /** Selectors for the dropdown's "no results" state. */
  empty?: string[]
  /** Selectors for the dropdown container, used to close it when it never loads. */
  popup?: string[]
  /** Key that confirms the highlighted item (Xiaohongshu: both Enter and Space). */
  selectKey?: 'Enter' | 'Space'
}

/**
 * Type hashtags one at a time so the platform's topic recogniser fires.
 *
 * 抖音 / 快手 / 视频号 turn `#tag ` into a topic on their own, so plain Spaces are
 * enough there.
 *
 * Xiaohongshu is different: its mention dropdown confirms on Enter **and on
 * Space**, meaning Space does not insert a character while the dropdown is open.
 * The dropdown is async, so a Space sent before its items arrive is swallowed
 * with nothing inserted — which is what glued `#a#b#c` into one plain-text
 * query. There, wait for a real item (or the "无结果" state) and then confirm.
 */
export async function typeHashtags(
  page: Page,
  tags: string[],
  signal: AbortSignal,
  options: HashtagOptions = {},
): Promise<void> {
  const selectKey = options.selectKey ?? 'Enter'

  for (const raw of tags) {
    throwIfAborted(signal)
    const tag = raw.trim().replace(/^#+/, '')
    if (!tag) continue
    await page.keyboard.type('#', { delay: 50 })
    await page.keyboard.type(tag, { delay: 60 })

    if (options.item) {
      // Only "items appeared" ends the wait. The dropdown renders 「无结果」 for
      // the empty query right after `#` and again while a debounced search is in
      // flight, so treating the first 「无结果」 as final skipped every tag.
      const items = await pollUntil<true>(
        async () => {
          const found = await findVisible(page, options.item ?? [])
          return found ? (true as const) : null
        },
        { timeoutMs: 3_000, intervalMs: 120, signal },
      )
      if (items) {
        await page.keyboard.press(selectKey).catch(() => undefined)
        await sleep(300, signal)
        // Selecting a topic inserts the node without a trailing space.
        await page.keyboard.press('Space').catch(() => undefined)
        await sleep(150, signal)
        continue
      }

      const noResult = await findVisible(page, options.empty ?? [])
      const popup = await findVisible(page, options.popup ?? [])
      if (noResult || popup) {
        // Close the dropdown without selecting, then fall back to plain text.
        // Leaving it open would swallow the Spaces and glue the next tag on.
        await page.keyboard.press('Escape').catch(() => undefined)
        await sleep(150, signal)
      }
    }

    for (let press = 0; press < 3; press += 1) {
      await page.keyboard.press('Space').catch(() => undefined)
      await sleep(150, signal)
    }
  }
}

export function isLoginUrl(url: string, selectors: PlatformSelectors): boolean {
  const lower = url.toLowerCase()
  return selectors.loginUrlExclude.some(token => lower.includes(token))
}

export type PageSessionState = 'ready' | 'expired' | 'blank'

/**
 * Decide the session state only after the platform SPA has had time to boot.
 *
 * A cold persistent profile renders the publish page as an empty white page for
 * several seconds (Shipin takes ~4s before its header avatar appears and ~5s
 * before the file input exists inside a child frame). Checking once right after
 * navigation read that blank page as an expired session, closed the window
 * immediately, and marked the account as logged out even though the profile was
 * still valid.
 *
 * - `expired`: the URL is a login URL, or a rendered page offers neither a
 *   session marker nor an upload control.
 * - `blank`: the page never rendered anything, which is a network/load problem
 *   rather than a login problem.
 */
export async function waitForPageSession(
  page: Page,
  selectors: PlatformSelectors,
  signal: AbortSignal,
  timeoutMs = 30_000,
): Promise<PageSessionState> {
  const startedAt = Date.now()
  for (;;) {
    throwIfAborted(signal)
    if (page.isClosed()) throw new PublishError('发布窗口已关闭')

    if (isLoginUrl(page.url(), selectors)) return 'expired'
    if (await findVisible(page, selectors.loginMarkers)) return 'ready'
    // Upload pages keep a (usually hidden) file input once the session is valid.
    if (await findAttached(page, selectors.videoFileInput)) return 'ready'

    if (Date.now() - startedAt >= timeoutMs) {
      const rendered = await page
        .evaluate(() => (document.body?.innerText ?? '').trim().length > 0)
        .catch(() => false)
      return rendered ? 'expired' : 'blank'
    }
    await sleep(500, signal)
  }
}

/**
 * Verification needs a positive combination, not a single generic match:
 * - a visible captcha/slider container, or
 * - a code input together with a prompt or a "get code" button.
 * Pages routinely contain inputs or the word "验证" in unrelated places.
 */
export async function detectVerification(page: Page): Promise<boolean> {
  if (await findVisible(page, VERIFICATION_CONTAINER)) return true

  const input = await findVisible(page, VERIFICATION_INPUT)
  if (!input) return !!(await findVisible(page, ['text=/滑块验证|拖动滑块|请拖动/']))

  if (await findVisible(page, VERIFICATION_TEXT)) return true
  return !!(await findVisible(page, VERIFICATION_ACTION))
}

export async function waitForUploadReady(
  page: Page,
  selectors: PlatformSelectors,
  signal: AbortSignal,
  report: (stage: PublishStage, message: string, progress?: number) => void,
): Promise<void> {
  const startedAt = Date.now()
  let lastReport = 0

  while (Date.now() - startedAt < 5 * 60_000) {
    throwIfAborted(signal)
    if (page.isClosed()) throw new PublishError('发布窗口已关闭')

    if (await findVisible(page, selectors.uploadFailureText)) {
      throw new PublishError('平台提示上传失败，请检查视频文件后重试')
    }
    if (await findVisible(page, [...selectors.titleInput, ...selectors.descriptionInput])) {
      return
    }

    const elapsed = Date.now() - startedAt
    if (elapsed - lastReport >= 5_000) {
      lastReport = elapsed
      report(
        'processing',
        `视频上传/转码中… ${Math.round(elapsed / 1000)}s`,
        Math.min(45, 15 + Math.round(elapsed / 60_000)),
      )
    }
    await sleep(500, signal)
  }

  throw new PublishError('等待视频上传超时，请检查网络或视频文件')
}

export async function waitForPublishOutcome(
  page: Page,
  selectors: PlatformSelectors,
  signal: AbortSignal,
  options: {
    clicked: boolean
    report: (stage: PublishStage, message: string, progress?: number) => void
  },
): Promise<{
  status: 'success' | 'verification_required' | 'manual_pending' | 'failed'
  message: string
  url: string
  keepPageOpen?: boolean
}> {
  const startedAt = Date.now()
  let sawVerification = false
  let confirmed = false
  let lastReport = 0

  while (Date.now() - startedAt < 15 * 60_000) {
    throwIfAborted(signal)
    if (page.isClosed()) {
      return { status: 'failed', message: '发布窗口已关闭', url: '' }
    }

    if (!confirmed && options.clicked && Date.now() - startedAt > 3_000) {
      confirmed = true
      if (await clickAny(page, ['button:has-text("确认发布")', 'button:text-is("确定")', 'button:has-text("确认")'])) {
        options.report('publishing', '已确认发布', 75)
      }
    }

    if (await findVisible(page, selectors.successText)) {
      return { status: 'success', message: '发布成功', url: page.url() }
    }

    if (!sawVerification && (await detectVerification(page))) {
      sawVerification = true
      options.report('verifying', '检测到安全验证，请在浏览器中手动完成', 85)
    }

    const url = page.url()
    // A URL change is only a success signal after we actually clicked publish;
    // platforms also navigate on their own while the user is still editing.
    if (
      options.clicked &&
      selectors.uploadUrlMarker !== '' &&
      Date.now() - startedAt > 10_000 &&
      !url.includes(selectors.uploadUrlMarker) &&
      !isLoginUrl(url, selectors)
    ) {
      return { status: 'success', message: '已离开发布页，按发布成功处理', url }
    }

    const elapsed = Date.now() - startedAt
    if (elapsed - lastReport >= 15_000) {
      lastReport = elapsed
      options.report(
        'waiting',
        sawVerification ? '等待你在浏览器中完成验证…' : '等待发布结果…',
        80,
      )
    }
    await sleep(1_000, signal)
  }

  return {
    status: sawVerification ? 'verification_required' : 'manual_pending',
    message: sawVerification
      ? '等待安全验证超时，请回到浏览器完成验证后重试'
      : '等待发布确认超时，浏览器保持打开',
    url: page.url(),
    keepPageOpen: true,
  }
}
