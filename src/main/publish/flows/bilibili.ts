import type { Page } from 'playwright-core'
import { PublishError } from '../errors'
import {
  clickAndChooseFile,
  fillAny,
  fillEditor,
  findAttached,
  findVisible,
  isLoginUrl,
  pollUntil,
  sleep,
  throwIfAborted,
} from '../helpers'
import { SELECTORS } from '../selectors'
import type { PlatformAdapter, PublishReporter } from './common'

/**
 * Bilibili video submission (member.bilibili.com/platform/upload/video/frame).
 *
 * The page is a Vue SPA and adds its own hidden file inputs for the cover
 * editor, so every upload control is scoped to its component:
 * - video: `.bcc-upload-wrapper input[type=file]`
 * - cover: `.bcc-dialog .cover-upload input[type=file]`
 *
 * Metadata can be edited while the video is still uploading, but the cover
 * dialog needs the upload to finish. `resolvePage` therefore waits for the
 * page's own "上传完成" state before the generic flow fills anything.
 */
const VIDEO_INPUT = [
  '.bcc-upload-wrapper input[type="file"][accept*="video"]',
  '.bcc-upload-wrapper input[type="file"]',
]
const UPLOAD_DONE = ['text=/上传完成/']
const UPLOADING = ['text=/上传中|转码中|上传进度/']
const UPLOAD_FAILED = ['text=/上传失败|视频上传失败|转码失败|网络错误/']
const RESTORE_DRAFT = ['button:has-text("继续编辑")', '[role="button"]:has-text("继续编辑")', 'text="继续编辑"']

const TITLE_INPUT = [
  'input[placeholder*="稿件标题"]',
  'input[placeholder*="请输入标题"]',
  'input[placeholder*="标题"]',
]
const TAG_INPUT = [
  'input[placeholder*="Enter创建标签"]',
  'input[placeholder*="创建标签"]',
]
const TAG_CHIP = [
  '#tag-container .tag-pre-wrp .label-item-v2-container',
  '#tag-container .label-item-v2-container',
]
const DESCRIPTION_INPUT = ['.ql-editor[contenteditable="true"]', '.ql-editor']
const DECLARATION_INPUT = [
  'input[placeholder*="创作声明"]',
  'xpath=//*[normalize-space(text())="创作声明"]/following::input[1]',
]
const PARTITION_INPUT = [
  'input[placeholder*="请选择分区"]',
  'input[placeholder*="分区"]',
  'input[placeholder*="请选择分类"]',
  'xpath=//*[normalize-space(text())="分区"]/following::input[1]',
]

const COVER_ENTRY = [
  '.cover-module-main .cover-img',
  '.cover-module-main .cover-empty',
  'text=/添加封面|更换封面|设置封面/',
]
const COVER_DIALOG = [
  '.bcc-dialog:has-text("封面制作")',
  '.bcc-dialog:has-text("编辑封面")',
  '.bcc-dialog:has-text("设置封面")',
  '.bcc-dialog:has-text("添加封面")',
]
const COVER_UPLOAD_TAB = [
  '.bcc-dialog button:has-text("上传封面")',
  '.bcc-dialog [class*="tab"]:has-text("上传封面")',
  '.bcc-dialog :text-is("上传封面")',
]
const COVER_SLOT_4_3 = '#editor_4_3'
const COVER_SLOT_16_9 = '#editor_16_9'
const COVER_FILE_INPUT = [
  '.bcc-dialog .cover-upload input[type="file"][accept*="image"]',
  '.bcc-dialog .cover-upload input[type="file"]',
  '.bcc-dialog input[type="file"][accept*="image"]',
]
const COVER_DONE = [
  '.bcc-dialog .button.submit:has-text("完成")',
  '.bcc-dialog button:has-text("完成")',
  '.bcc-dialog .button.submit:has-text("确定")',
  '.bcc-dialog button:has-text("确定")',
  '.bcc-dialog button:has-text("保存")',
]
const COVER_MANUAL_EDIT = ['button:has-text("不同步，手动编辑")', 'text="不同步，手动编辑"']

const DECLARATION_LABEL = '内容无需标注'
const PARTITION_LABEL = '人工智能体'
const PARTITION_FALLBACK = '人工智能'
const PARTITION_TOP = '科技'

/** A visible option whose text exactly matches `label`, wherever the dropdown portals to. */
async function findOption(page: Page, label: string) {
  return findVisible(page, [
    `.bcc-option:text-is("${label}")`,
    `.bcc-option:has-text("${label}")`,
    `li:text-is("${label}")`,
    `li:has-text("${label}")`,
  ])
}

/**
 * Select an option in a `.bcc-select`. The control is an `<input>` whose value
 * mirrors the selection; the dropdown options are rendered in a portal.
 */
async function chooseSelectOption(
  page: Page,
  inputSelectors: string[],
  label: string,
  signal: AbortSignal,
): Promise<boolean> {
  const input = await findVisible(page, inputSelectors)
  if (!input) return false

  const current = await input.inputValue().catch(() => '')
  if (current.includes(label)) return true

  await input.scrollIntoViewIfNeeded().catch(() => undefined)
  await input.click({ timeout: 3_000 }).catch(() => undefined)
  await sleep(400, signal)

  const option = await findOption(page, label)
  if (!option) return false
  await option.click({ timeout: 3_000 }).catch(() => undefined)
  await sleep(300, signal)
  const after = await input.inputValue().catch(() => '')
  return after.includes(label)
}

/**
 * Bilibili's partition picker may open on the top-level category. Try the
 * requested partition, then its parent, then "科技" to reveal the subcategory.
 */
async function selectPartition(
  page: Page,
  report: PublishReporter,
  signal: AbortSignal,
): Promise<boolean> {
  const input = await findVisible(page, PARTITION_INPUT)
  if (!input) return false

  const current = await input.inputValue().catch(() => '')
  if (current.includes(PARTITION_LABEL) || current.includes(PARTITION_FALLBACK)) return true

  await input.scrollIntoViewIfNeeded().catch(() => undefined)
  await input.click({ timeout: 3_000 }).catch(() => undefined)
  await sleep(500, signal)

  const pick = async (label: string): Promise<boolean> => {
    const option = await findOption(page, label)
    if (!option) return false
    await option.click({ timeout: 3_000 }).catch(() => undefined)
    await sleep(400, signal)
    const value = await input.inputValue().catch(() => '')
    return value.includes(label)
  }

  if (await pick(PARTITION_LABEL)) return true
  if (await pick(PARTITION_FALLBACK)) {
    report('filling', `分区列表中没有「${PARTITION_LABEL}」，已选择「${PARTITION_FALLBACK}」，请手动确认`, 58)
    return true
  }

  // Some versions show only top-level categories first.
  const top = await findOption(page, PARTITION_TOP)
  if (top) {
    await top.click({ timeout: 3_000 }).catch(() => undefined)
    await sleep(600, signal)
    if (await pick(PARTITION_LABEL)) return true
    if (await pick(PARTITION_FALLBACK)) {
      report('filling', `分区列表中没有「${PARTITION_LABEL}」，已选择「${PARTITION_FALLBACK}」，请手动确认`, 58)
      return true
    }
  }

  report('filling', `未找到分区「${PARTITION_LABEL}」，请在浏览器中手动选择`, 58)
  return false
}

async function countTagChips(page: Page): Promise<number> {
  for (const selector of TAG_CHIP) {
    const count = await page.locator(selector).count().catch(() => 0)
    if (count > 0) return count
  }
  return 0
}

/**
 * Bilibili creates a tag when Enter is pressed inside the tag input; there is
 * no `#` syntax. While the input is empty, Backspace deletes the last chip, so
 * leftover text is cleared with `fill('')` instead of a key press.
 */
async function typeBilibiliTags(
  page: Page,
  tags: string[],
  maxTags: number,
  signal: AbortSignal,
): Promise<number> {
  const input = await findVisible(page, TAG_INPUT)
  if (!input) return 0

  let count = await countTagChips(page)
  if (count >= maxTags) return 0

  let addedCount = 0
  for (const raw of tags) {
    throwIfAborted(signal)
    if (count >= maxTags) break
    const tag = raw.trim().replace(/^#+/, '')
    if (!tag) continue

    await input.scrollIntoViewIfNeeded().catch(() => undefined)
    await input.click({ timeout: 3_000 }).catch(() => undefined)
    await page.keyboard.insertText(tag)
    await page.keyboard.press('Enter')

    const added = await pollUntil(async () => (await countTagChips(page)) > count, {
      timeoutMs: 2_500,
      intervalMs: 200,
      signal,
    })
    if (added) {
      count += 1
      addedCount += 1
    }

    // A rejected/duplicate tag leaves its text in the input; clear it without
    // pressing Backspace, which would remove the last committed chip.
    const leftover = await input.inputValue().catch(() => '')
    if (leftover.trim()) await input.fill('').catch(() => undefined)
    await sleep(250, signal)
  }
  return addedCount
}

interface CoverDialogResult {
  /** The cover editor (or an upload control) was reached. */
  opened: boolean
  /** A click answered the platform's file chooser, so a cover is already in. */
  uploaded: boolean
}

/**
 * Open the cover editor. Both the entry and the dialog's 「上传封面」 control may
 * be plain upload areas depending on the editor build: clicking one opens the
 * OS file picker, which Playwright only intercepts while a chooser listener is
 * attached (`clickAndChooseFile`). Without that, the native dialog stays on
 * screen and blocks the rest of the flow.
 */
async function openCoverDialog(
  page: Page,
  fallbackFile: string,
  signal: AbortSignal,
): Promise<CoverDialogResult> {
  const entry = await findVisible(page, COVER_ENTRY)
  if (!entry) return { opened: false, uploaded: false }

  await entry.scrollIntoViewIfNeeded().catch(() => undefined)
  const entryUploaded = await clickAndChooseFile(page, entry, fallbackFile, signal, {
    until: async () => !!(await findVisible(page, COVER_DIALOG)),
  })
  // The entry was an upload area rather than the dialog trigger; nothing else
  // to drive here.
  if (entryUploaded) return { opened: true, uploaded: true }

  const dialog = await pollUntil(() => findVisible(page, COVER_DIALOG), {
    timeoutMs: 10_000,
    intervalMs: 300,
    signal,
  })
  if (!dialog) return { opened: false, uploaded: false }

  // "上传封面" may be a tab that reveals the uploader or the upload button
  // itself; in the latter case the click asks for a file right away.
  let uploaded = false
  const uploadTab = await findVisible(page, COVER_UPLOAD_TAB)
  if (uploadTab) {
    uploaded = await clickAndChooseFile(page, uploadTab, fallbackFile, signal)
    if (!uploaded) await sleep(300, signal)
  }

  // Bilibili asks whether to reuse the space cover when the two slots differ.
  const manual = await findVisible(page, COVER_MANUAL_EDIT)
  if (manual) {
    await manual.click({ timeout: 3_000 }).catch(() => undefined)
    await sleep(400, signal)
  }
  return { opened: true, uploaded }
}

/** Turn off "双比例同步改动" so each slot keeps the cover generated for it. */
async function disableCoverSync(page: Page): Promise<void> {
  const boxes = page.locator('.bcc-dialog .sync-checkbox input[type="checkbox"]')
  const count = await boxes.count().catch(() => 0)
  for (let index = 0; index < count; index += 1) {
    const box = boxes.nth(index)
    if (await box.isChecked().catch(() => false)) {
      await box.click({ timeout: 2_000 }).catch(() => undefined)
    }
  }
}

/** Whether this editor build offers the 4:3 / 16:9 dual-slot cover editor. */
async function hasCoverSlots(page: Page): Promise<boolean> {
  return !!(await findAttached(page, [COVER_SLOT_4_3, COVER_SLOT_16_9]))
}

async function uploadCoverSlot(
  page: Page,
  ratio: '4:3' | '16:9',
  filePath: string,
  signal: AbortSignal,
): Promise<boolean> {
  const slotSelector = ratio === '4:3' ? COVER_SLOT_4_3 : COVER_SLOT_16_9
  const slot = await findVisible(page, [slotSelector])

  let uploaded = false
  if (slot) {
    // Clicking the slot activates that ratio's editor; on some builds the slot
    // is also an upload area whose click opens the native file chooser, so
    // answer the chooser instead of letting the OS dialog cover the page.
    uploaded = await clickAndChooseFile(page, slot, filePath, signal)
  }

  if (!uploaded) {
    // Prefer the input that belongs to this slot; the dialog may host one per slot.
    const input = await findAttached(page, [`${slotSelector} input[type="file"]`, ...COVER_FILE_INPUT])
    if (!input) return false
    try {
      await input.setInputFiles(filePath, { timeout: 30_000 })
    } catch {
      return false
    }
  }

  // The editor uploads the image to its CDN before 完成 becomes usable.
  await pollUntil(async () => !(await findVisible(page, ['text=/上传中|图片上传中/'])), {
    timeoutMs: 20_000,
    intervalMs: 500,
    signal,
  })
  await sleep(500, signal)
  return true
}

async function confirmCover(page: Page, signal: AbortSignal): Promise<boolean> {
  // 完成 stays disabled until both slots finish uploading; wait for a usable
  // control. A direct-upload build closes the editor as soon as the file is in,
  // so no dialog left on screen also counts as done.
  const done = await pollUntil(
    async () => {
      if (!(await findVisible(page, COVER_DIALOG))) return 'closed' as const
      const button = await findVisible(page, COVER_DONE)
      if (!button) return null
      return (await button.isEnabled().catch(() => true)) ? button : null
    },
    { timeoutMs: 10_000, intervalMs: 300, signal },
  )
  if (!done) return false
  if (done === 'closed') return true
  await done.click({ timeout: 5_000 }).catch(() => undefined)

  const closed = await pollUntil(
    async () => (!(await findVisible(page, COVER_DIALOG)) ? true : null),
    { timeoutMs: 10_000, intervalMs: 300, signal },
  )
  return !!closed
}

/** Wait for Bilibili's own upload state; the title box appears long before it. */
async function waitForVideoUploaded(page: Page, signal: AbortSignal): Promise<void> {
  const deadline = Date.now() + 20 * 60_000
  let doneSince = 0

  while (Date.now() < deadline) {
    throwIfAborted(signal)
    if (page.isClosed()) throw new PublishError('发布窗口已关闭')
    if (isLoginUrl(page.url(), SELECTORS.bilibili)) {
      throw new PublishError('登录已过期，请重新扫码登录', 'login-expired')
    }
    if (await findVisible(page, UPLOAD_FAILED)) {
      throw new PublishError('平台提示上传失败，请检查视频文件后重试')
    }

    if (await findVisible(page, UPLOAD_DONE)) {
      if (doneSince === 0) doneSince = Date.now()
      // Let the page settle after its own success marker.
      if (Date.now() - doneSince >= 2_000 && !(await findVisible(page, UPLOADING))) return
    } else {
      doneSince = 0
    }
    await sleep(2_000, signal)
  }

  throw new PublishError('等待视频上传超时，请检查网络或视频文件')
}

export const bilibiliAdapter: PlatformAdapter = {
  coverFirst: false,

  /**
   * A restored draft can replace the uploader with a "继续编辑" banner, which
   * hides the file input. Resume it before the generic flow injects the video.
   */
  async preparePage({ page, signal }) {
    const deadline = Date.now() + 15_000
    while (Date.now() < deadline) {
      throwIfAborted(signal)
      const restore = await findVisible(page, RESTORE_DRAFT)
      if (restore) {
        await restore.click({ timeout: 5_000 }).catch(() => undefined)
        await sleep(1_500, signal)
        return
      }
      if (await findAttached(page, VIDEO_INPUT)) return
      await sleep(500, signal)
    }
  },

  async resolvePage({ page, signal }) {
    await waitForVideoUploaded(page, signal)
    return page
  },

  async fillContent({ page, payload, signal, report }) {
    // The registry clips this at 80, but clip once more for legacy payloads.
    const title = Array.from(payload.title).slice(0, 80).join('')
    const titleFilled = await fillAny(page, TITLE_INPUT, title)
    if (!titleFilled) report('filling', '未找到标题输入框，请手动填写标题', 58)

    // Fixed declarations for this workflow.
    const declared = await chooseSelectOption(page, DECLARATION_INPUT, DECLARATION_LABEL, signal)
    if (!declared) report('filling', `未找到「创作声明」，请手动选择「${DECLARATION_LABEL}」`, 58)

    await selectPartition(page, report, signal)
    const added = await typeBilibiliTags(page, payload.tags, 10, signal)
    if (payload.tags.length > 0 && added === 0) {
      report('filling', '未添加新标签，请检查标签输入框或手动补充', 58)
    }

    if (payload.description) {
      const editor = await findVisible(page, DESCRIPTION_INPUT)
      if (editor) await fillEditor(page, editor, payload.description, signal)
    }

    await sleep(500, signal)
    report('filling', '标题、标签、分区、创作声明和简介已填写', 62)
  },

  async attachCover({ page, payload, signal, report }) {
    const cover43 = payload.coverPaths['4:3'] ?? ''
    const cover169 = payload.coverPaths['16:9'] ?? ''
    if (!cover43 && !cover169) return false
    // The 4:3 home-feed cover is what a single-slot editor expects.
    const primary = cover43 || cover169

    const dialog = await openCoverDialog(page, primary, signal)
    if (!dialog.opened) {
      report('filling', '未找到封面编辑入口，请在浏览器中手动设置封面', 58)
      return false
    }

    await disableCoverSync(page)

    let uploaded43 = dialog.uploaded
    let uploaded169 = false
    if (await hasCoverSlots(page)) {
      if (cover43) uploaded43 = (await uploadCoverSlot(page, '4:3', cover43, signal)) || uploaded43
      if (cover169) uploaded169 = await uploadCoverSlot(page, '16:9', cover169, signal)
    } else {
      // Older/other builds have one cover uploader; use the 4:3 home-feed cover.
      uploaded43 = (await uploadCoverSlot(page, '4:3', primary, signal)) || uploaded43
      report('filling', '当前封面编辑器只有一个上传位，已上传 4:3 封面，16:9 请按需手动设置', 60)
    }
    if (!uploaded43 && !uploaded169) {
      report('filling', '封面上传失败，请在浏览器中手动设置封面', 58)
      return false
    }

    if (!(await confirmCover(page, signal))) {
      report('filling', '封面编辑未关闭，请在浏览器中手动确认封面', 58)
      return false
    }
    return true
  },

  async clickPublish({ page, signal }) {
    const button = await findVisible(page, [
      'button:has-text("立即投稿")',
      'div:has-text("立即投稿")',
      '.submit-add',
    ])
    if (!button) return false
    await button.click({ timeout: 5_000 }).catch(() => undefined)
    await sleep(1_000, signal)

    // A confirmation dialog appears on some accounts.
    for (const selector of ['button:has-text("确认投稿")', 'button:has-text("确定")']) {
      const confirm = await findVisible(page, [selector])
      if (confirm) {
        await confirm.click({ timeout: 3_000 }).catch(() => undefined)
        await sleep(500, signal)
      }
    }
    return true
  },
}
