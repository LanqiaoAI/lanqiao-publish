import type { Locator, Page } from 'playwright-core'
import type { CoverRatio } from '@shared/constants'
import { PublishError } from '../errors'
import {
  findVisible,
  fillAny,
  pollUntil,
  setLastImageFile,
  sleep,
  typeHashtags,
} from '../helpers'
import type { PlatformAdapter } from './common'

/**
 * Shipin (视频号) publish flow.
 *
 * The cover editor is opened by clicking the card wrapper itself
 * (`.vertical-cover-wrap` → 个人主页卡片, `.horizon-cover-wrap` → 分享卡片).
 * Its dialog title depends on the video ratio: a landscape video opens
 * "编辑个人主页卡片" / "编辑分享卡片", a vertical one "编辑封面". Matching on
 * the title therefore silently missed the 3:4 card and stalled for the whole
 * detection timeout before filling the form, so the dialog is detected by its
 * structural class instead.
 */
const VERTICAL_CARD = [
  '.vertical-cover-wrap',
  '*:has-text("个人主页卡片") *:has-text("编辑")',
  '*:has-text("个人主页和分享卡片") *:has-text("编辑")',
]

const HORIZONTAL_CARD = [
  '.horizon-cover-wrap',
  '*:has-text("分享卡片") *:has-text("编辑")',
]

/**
 * The dialog class sits on mp-dialog's outer wrapper, which has zero height (its
 * visible content is a fixed-position child), so `isVisible()` on the class
 * itself is always false. Detect the visible wrapper/content instead.
 */
const COVER_DIALOG = [
  '.edit-cover-dialog .weui-desktop-dialog__wrp',
  '.post-media-cover-dialog .weui-desktop-dialog__wrp',
  '.cover-set-wrap',
  '.cover-set-footer',
]
const COVER_CROP_DIALOG = ['.cover-croppie']

/** Present once the platform finished processing and the cards are editable. */
const COVER_EDIT_TRIGGERS = [
  '*:has-text("个人主页和分享卡片") *:has-text("编辑")',
  '.vertical-cover-wrap .edit-btn',
  '.horizon-cover-wrap .edit-btn',
  'text="编辑"',
  'button:has-text("编辑")',
]

async function isCoverDialogOpen(page: Page): Promise<boolean> {
  return !!(await findVisible(page, COVER_DIALOG))
}

/** A failed slot must not leave its modal over the page for the next slot. */
async function closeCoverDialog(page: Page, signal: AbortSignal): Promise<void> {
  for (let round = 0; round < 3; round += 1) {
    const cropOpen = !!(await findVisible(page, COVER_CROP_DIALOG))
    if (!cropOpen && !(await isCoverDialogOpen(page))) return
    const cancel = await findVisible(page, [
      '.cover-set-footer button:has-text("取消")',
      'button:has-text("取消")',
    ])
    if (cancel) await cancel.click({ timeout: 3_000 }).catch(() => undefined)
    await sleep(500, signal)
    if (!cropOpen && !(await isCoverDialogOpen(page))) return
    await page.keyboard.press('Escape').catch(() => undefined)
    await sleep(500, signal)
  }
}

/**
 * When a card already has (or can borrow) a cover, clicking it opens the
 * "使用此素材作为封面？" popover instead of the editor. 直接编辑 enters the
 * editor; 使用素材 would save that asset and skip our upload. This happens for
 * the 4:3 card after the 3:4 cover exists.
 */
const COVER_RECOMMEND = [
  '.img-recommend-wrap .btn-directly-edit button',
  '.img-recommend-wrap .btn-directly-edit',
  'button:has-text("直接编辑")',
]

/**
 * `findVisible` only checks the first match per selector, and ant popovers
 * leave their (hidden) content in the DOM — the hidden vertical popover can
 * come first. Check every match before falling through.
 */
async function findAnyVisible(page: Page, selectors: string[]): Promise<Locator | null> {
  for (const frame of page.frames()) {
    for (const selector of selectors) {
      const locator = frame.locator(selector)
      const count = await locator.count().catch(() => 0)
      for (let index = 0; index < count; index += 1) {
        const candidate = locator.nth(index)
        if (await candidate.isVisible().catch(() => false)) return candidate
      }
    }
  }
  return null
}

async function openCoverEditor(
  page: Page,
  cardSelectors: string[],
  signal: AbortSignal,
): Promise<boolean> {
  const card = await findVisible(page, cardSelectors)
  if (!card) return false
  await card.scrollIntoViewIfNeeded().catch(() => undefined)
  await card.click({ timeout: 5_000 }).catch(() => undefined)

  const opened = () => isCoverDialogOpen(page).then(Boolean)
  if (await pollUntil(opened, { timeoutMs: 1_500, intervalMs: 200, signal })) return true

  const recommend = await pollUntil(
    () => findAnyVisible(page, COVER_RECOMMEND),
    { timeoutMs: 2_000, intervalMs: 200, signal },
  )
  if (recommend) {
    await recommend.click({ timeout: 3_000 }).catch(() => undefined)
    if (await pollUntil(opened, { timeoutMs: 6_000, intervalMs: 250, signal })) return true
  }

  // The wrapper listens for clicks, but a redesign may only wire the inner
  // button; retry on it before giving up. If neither the hover-only button nor
  // a normal click works, force the click so an overlay cannot swallow it.
  const editButton = await findVisible(page, cardSelectors.map(item => `${item} .edit-btn`))
  if (editButton) {
    await editButton.click({ timeout: 3_000 }).catch(() => undefined)
  } else {
    await card.click({ force: true, timeout: 3_000 }).catch(() => undefined)
  }
  return !!(await pollUntil(opened, { timeoutMs: 5_000, intervalMs: 250, signal }))
}

/**
 * The editor has up to two confirmation steps: the uploader's crop dialog
 * (title 裁剪封面图, button 确定) and the editor itself (footer 确认; the
 * multi-cover variant shows 下一步 first). Confirm whichever is on top until
 * nothing is left. `mp-button` never disables the native button while the image
 * uploads (it guards in its click handler), so retry instead of checking
 * `isEnabled`.
 */
const CONFIRM_PRIORITY = [
  'button:has-text("确定")',
  '.cover-set-footer button:has-text("下一步")',
  '.cover-set-footer button:has-text("确认")',
  '.cover-set-footer button:has-text("确定")',
]

async function coverDialogsOpen(page: Page): Promise<boolean> {
  return (await isCoverDialogOpen(page)) || !!(await findVisible(page, COVER_CROP_DIALOG))
}

async function confirmCoverDialogs(page: Page, signal: AbortSignal): Promise<boolean> {
  let clicked = false
  for (let round = 0; round < 15; round += 1) {
    const button = await findVisible(page, CONFIRM_PRIORITY)
    if (!button) break
    await button.click({ timeout: 5_000 }).catch(() => undefined)
    clicked = true
    await sleep(1_000, signal)
    if (!(await coverDialogsOpen(page))) break
  }
  return clicked && !(await coverDialogsOpen(page))
}

async function applyCover(
  page: Page,
  cardSelectors: string[],
  filePath: string,
  signal: AbortSignal,
): Promise<boolean> {
  await closeCoverDialog(page, signal)
  if (!(await openCoverEditor(page, cardSelectors, signal))) return false
  await sleep(800, signal)

  // The editor appends its own hidden image input; set it directly instead of
  // driving the system file picker.
  if (!(await setLastImageFile(page, filePath, signal))) {
    await closeCoverDialog(page, signal)
    return false
  }
  await sleep(1_500, signal)

  const confirmed = await confirmCoverDialogs(page, signal)
  await sleep(500, signal)
  if (!confirmed) {
    // Never leave a modal open: it would block the form fill that follows.
    await closeCoverDialog(page, signal)
    return false
  }
  return true
}

/** 声明原创 (old form row) / 视频为原创 (new row). */
const ORIGINAL_CHECKBOX = [
  '.declare-original-checkbox .ant-checkbox-input',
  '.declare-original-checkbox input[type="checkbox"]',
  '.post-original-mark-wrap > .row .ant-checkbox-input',
  '.post-original-mark-wrap .row input[type="checkbox"]',
]
/** Fallback when the real input is hidden by the component's CSS. */
const ORIGINAL_ROW = ['.declare-original-checkbox', '.post-original-mark-wrap > .row']

/** Same zero-height mp-dialog wrapper problem as the cover editor. */
const ORIGINAL_DIALOG = [
  '.declare-original-dialog .weui-desktop-dialog__wrp',
  '.declare-original-dialog .declare-body-wrapper',
  '.original-mark-config-dialog .weui-desktop-dialog__wrp',
  '.original-mark-config-dialog .original-mark-confirm-dialog-content',
]

const INTERCEPT_DIALOG = [
  '.intercept-original-dialog .weui-desktop-dialog__wrp',
  '.intercept-original-dialog .intercept-body-wrapper',
]

async function isOriginalChecked(page: Page): Promise<boolean> {
  const box = await findVisible(page, ORIGINAL_CHECKBOX)
  if (box) {
    return box.evaluate(element => (element as HTMLInputElement).checked).catch(() => false)
  }
  const row = await findVisible(page, ORIGINAL_ROW)
  if (!row) return false
  return row
    .evaluate(
      element =>
        !!element.querySelector<HTMLInputElement>('input[type="checkbox"]')?.checked,
    )
    .catch(() => false)
}

async function isDialogAgreed(dialog: Locator): Promise<boolean> {
  const box = dialog.locator('input[type="checkbox"]').first()
  return box.isChecked().catch(() => false)
}

/**
 * Declaring originality opens a consent dialog ("原创权益" / "原创声明", or the
 * ad-sharing intercept). The confirm button stays disabled until the agreement
 * checkbox is ticked. Returns whether the declaration ended up checked.
 */
async function declareOriginal(page: Page, signal: AbortSignal): Promise<boolean> {
  const box = (await findVisible(page, ORIGINAL_CHECKBOX)) ?? (await findVisible(page, ORIGINAL_ROW))
  if (!box) return false
  if (await isOriginalChecked(page)) return true

  await box.scrollIntoViewIfNeeded().catch(() => undefined)
  await box.click({ timeout: 5_000 }).catch(() => undefined)

  for (let round = 0; round < 8; round += 1) {
    await sleep(700, signal)
    const intercept = await findVisible(page, INTERCEPT_DIALOG)
    if (intercept) {
      const button = await findVisible(page, [
        '.intercept-original-dialog button:has-text("声明原创")',
      ])
      await button?.click({ timeout: 5_000 }).catch(() => undefined)
      continue
    }

    const dialog = await findVisible(page, ORIGINAL_DIALOG)
    if (dialog) {
      if (!(await isDialogAgreed(dialog))) {
        const agreement = await findVisible(page, [
          '.declare-original-dialog .ant-checkbox-wrapper',
          '.declare-original-dialog .ant-checkbox-input',
          '.declare-original-dialog .protocol-text',
          '.original-mark-config-dialog .dialog-checkbox',
          '.original-mark-config-dialog .ant-checkbox-input',
        ])
        await agreement?.click({ timeout: 3_000 }).catch(() => undefined)
        await sleep(400, signal)
      }
      const confirm = await findVisible(page, [
        '.declare-original-dialog button:has-text("声明原创")',
        '.original-mark-config-dialog button:has-text("声明原创")',
      ])
      // mp-button ignores clicks until the agreement is ticked, so click every
      // round; the dialog disappearing is the real success signal.
      await confirm?.click({ timeout: 5_000 }).catch(() => undefined)
      continue
    }

    if (await isOriginalChecked(page)) return true
  }
  return isOriginalChecked(page)
}

/** 视频标注 defaults to 无需标注; the option list is loaded from the server. */
const VIDEO_MARK_LABEL = '无需标注'
const MARK_SELECT = ['.post-with-mark-tag .mark-tag-select']
const MARK_DROPDOWN = ['.post-with-mark-tag .mark-tag-options']
const MARK_OPTIONS = [
  `.post-with-mark-tag .mark-tag-option:has(.option-main:text-is("${VIDEO_MARK_LABEL}"))`,
  `.post-with-mark-tag .mark-tag-option:has-text("${VIDEO_MARK_LABEL}")`,
  `.mark-tag-option:has-text("${VIDEO_MARK_LABEL}")`,
]

async function setVideoMark(page: Page, signal: AbortSignal): Promise<boolean> {
  const select = await findVisible(page, MARK_SELECT)
  if (!select) return false
  // `.textContent()` on a missing `.select-value` waits for the page timeout
  // (30s), which made the placeholder state stall for half a minute.
  const value = async (): Promise<string> => {
    const element = select.locator('.select-value')
    if ((await element.count()) === 0) return ''
    return (await element.first().textContent({ timeout: 500 }).catch(() => ''))?.trim() ?? ''
  }
  if ((await value()) === VIDEO_MARK_LABEL) return true

  await select.scrollIntoViewIfNeeded().catch(() => undefined)
  for (let attempt = 0; attempt < 3; attempt += 1) {
    // Only open the dropdown when it is closed; a second click would close it.
    if (!(await findVisible(page, MARK_DROPDOWN))) {
      await select.click({ timeout: 3_000 }).catch(() => undefined)
    }
    const option = await pollUntil(() => findVisible(page, MARK_OPTIONS), {
      timeoutMs: 2_500,
      intervalMs: 200,
      signal,
    })
    if (!option) continue
    await option.click({ timeout: 5_000 }).catch(() => undefined)
    await sleep(400, signal)
    if ((await value()) === VIDEO_MARK_LABEL) return true
  }

  // Leave the dropdown closed rather than covering the form.
  if (await findVisible(page, MARK_DROPDOWN)) {
    await select.click({ timeout: 3_000 }).catch(() => undefined)
  }
  return false
}

export const shipinAdapter: PlatformAdapter = {
  coverFirst: true,

  async resolvePage({ page, signal, report }) {
    // The reference waits for the cover editor to appear, which only happens
    // once the platform finished processing the uploaded video (up to 5 min).
    await pollUntil(
      async () => findVisible(page, COVER_EDIT_TRIGGERS),
      {
        timeoutMs: 5 * 60_000,
        intervalMs: 1_000,
        signal,
        onTick: elapsed => {
          if (elapsed % 10_000 < 1_000) {
            report('processing', `视频处理中… ${Math.round(elapsed / 1000)}s`, 30)
          }
        },
      },
    )
    return page
  },

  async fillContent({ page, selectors, payload, signal, report }) {
    await fillAny(page, selectors.titleInput, payload.title)

    const editor = await findVisible(page, selectors.descriptionInput)
    if (!editor) {
      if (payload.tags.length === 0) return
      throw new Error('未找到描述输入框，平台页面可能已改版')
    }

    await editor.scrollIntoViewIfNeeded().catch(() => undefined)
    await editor.click({ timeout: 3_000 }).catch(() => undefined)
    // A leftover modal makes the click a no-op and keyboard input would then
    // land in whatever was focused before (the short-title input). Stop with a
    // readable error instead of corrupting the title.
    const focused = await editor
      .evaluate(element => {
        const active = element.ownerDocument.activeElement
        if (!active) return false
        return active === element || element.contains(active) || active.contains(element)
      })
      .catch(() => false)
    if (!focused) {
      throw new PublishError('描述输入框无法聚焦，可能有弹窗未关闭，已停止填写以免文字写错位置')
    }
    await page.keyboard.press('End').catch(() => undefined)
    // Shipin keeps the title in its own "添加描述" input; append the text and
    // hashtags to the editor without clearing existing content.
    if (payload.description) {
      await page.keyboard.insertText(payload.description)
      await page.keyboard.press('Enter')
    }
    await typeHashtags(page, payload.tags, signal)
    await sleep(500, signal)

    const original = await declareOriginal(page, signal)
    const mark = await setVideoMark(page, signal)
    const notes: string[] = []
    if (!original) notes.push('未勾选声明原创')
    if (!mark) notes.push(`视频标注未设为${VIDEO_MARK_LABEL}`)
    report(
      'filling',
      notes.length ? `标题、描述和话题已填写；${notes.join('，')}，请手动确认` : '标题、描述、话题、原创声明和视频标注已填写',
      62,
    )
  },

  async attachCover({ page, payload, signal, report }) {
    const slots: Array<{ ratio: CoverRatio; cards: string[] }> = [
      { ratio: '3:4', cards: VERTICAL_CARD },
      { ratio: '4:3', cards: HORIZONTAL_CARD },
    ]

    let attached = false
    for (const slot of slots) {
      const filePath = payload.coverPaths[slot.ratio]
      // A vertical video has no share card, so only the 3:4 slot is filled.
      if (!filePath) continue
      if (await applyCover(page, slot.cards, filePath, signal)) {
        attached = true
      } else {
        report('filling', `${slot.ratio} 封面设置失败，请在浏览器中手动设置`, 58)
      }
    }
    return attached
  },
}
