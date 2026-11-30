import type { Page } from 'playwright-core'
import {
  fillAny,
  fillEditor,
  findAttached,
  findVisible,
  pollUntil,
  setLastImageFile,
  sleep,
  throwIfAborted,
  typeHashtags,
} from '../helpers'
import type { PlatformSelectors } from '../selectors'
import { primaryCover, type PlatformAdapter } from './common'

/**
 * Xiaohongshu publish flow:
 * upload → platform navigates to `/publish/<id>` (sometimes a new tab) →
 * cover → title → ProseMirror description + hashtags → 发布.
 *
 * The cover entry changed with the new cover editor: clicking the "设置封面"
 * section heading does nothing. The editor opens from the 编辑封面 overlay that
 * only exists while the main cover thumbnail is hovered
 * (`.cover-plugin-preview .cover > .default:hover .operator`).
 */
const EDIT_PAGE = /\/publish\/\d+/

/**
 * The upload view shows "上传中 45%" / "视频转码中(12%)" in place of the editor
 * until the platform is done. The title box is already in the DOM at that point,
 * so seeing it is NOT a readiness signal: starting the cover there fails (the
 * hover overlay is inactive) and every `#tag` comes back as 「无结果」 because the
 * draft has not been created yet.
 */
const UPLOADING_TEXT = [
  'text=/上传中/',
  'text=/转码中/',
  'text=/正在上传/',
  'text=/正在转码/',
]

/** Wait until the platform finishes uploading/transcoding the video. */
async function waitForVideoSettled(page: Page, signal: AbortSignal): Promise<void> {
  const deadline = Date.now() + 10 * 60_000
  while (Date.now() < deadline) {
    throwIfAborted(signal)
    if (!(await findVisible(page, UPLOADING_TEXT))) return
    await sleep(500, signal)
  }
}

const COVER_THUMB = [
  '.cover-plugin-preview .cover > .default',
  '.cover-plugin-preview .cover .default',
  '.cover-plugin-preview .cover',
]
const COVER_EDIT_ENTRY = ['.cover-edit-entry', 'text="编辑封面"']
const COVER_UPLOAD_INPUT = [
  'input.upload-input[accept*="image"]',
  'input[type="file"][accept*="image"]',
]
const COVER_UPLOADED_THUMB = ['.uploaded-thumbnail']
const COVER_UPLOADING = ['.uploaded-thumbnail-spinner', '.uploaded-thumbnail-loading']
const COVER_DONE = [
  'button:has-text("完成")',
  '[class*="button"]:has-text("完成")',
  'div[role="button"]:has-text("完成")',
  'text="完成"',
]

/**
 * The `#` dropdown is a tippy popup whose body holds the topic list. Until its
 * items arrive, Enter/Space are consumed by the dropdown and insert nothing, so
 * hashtags must wait for a real item (or the "无结果" state).
 */
const TOPIC_ITEM = ['#creator-editor-topic-container .item', '[id*="topic-container"] .item']
const TOPIC_EMPTY = ['#creator-editor-topic-container .empty', '[id*="topic-container"] .empty']
const TOPIC_POPUP = ['#creator-editor-topic-container', '[id*="topic-container"]']

/** Prefer the editor's own upload input; fall back to the last image input. */
async function uploadCoverImage(
  page: Page,
  filePath: string,
  signal: AbortSignal,
): Promise<boolean> {
  const input = await findAttached(page, COVER_UPLOAD_INPUT)
  if (input) {
    try {
      await input.setInputFiles(filePath, { timeout: 30_000 })
      return true
    } catch {
      // Fall through to the generic search below.
    }
  }
  return setLastImageFile(page, filePath, signal)
}

async function openCoverEditor(
  page: Page,
  selectors: PlatformSelectors,
  signal: AbortSignal,
): Promise<boolean> {
  // The cover section renders once the video metadata is ready.
  const thumb = await pollUntil(() => findVisible(page, COVER_THUMB), {
    timeoutMs: 10_000,
    intervalMs: 250,
    signal,
  })

  let opened = false
  if (thumb) {
    await thumb.scrollIntoViewIfNeeded().catch(() => undefined)
    // The overlay is pure CSS `:hover`. `locator.hover()` additionally waits for
    // the element to be stable and to receive pointer events, which can burn
    // seconds on a preview that is still animating, so move the mouse directly.
    // Retry: right after transcoding the preview keeps repainting and swallows
    // the first hover.
    for (let attempt = 0; attempt < 3 && !opened; attempt += 1) {
      const box = await thumb.boundingBox().catch(() => null)
      if (box) {
        await page
          .mouse.move(box.x + box.width / 2, box.y + box.height / 2)
          .catch(() => undefined)
      } else {
        await thumb.hover({ timeout: 2_000 }).catch(() => undefined)
      }

      const entry = await pollUntil(() => findVisible(page, COVER_EDIT_ENTRY), {
        timeoutMs: 2_000,
        intervalMs: 100,
        signal,
      })
      if (!entry) {
        await sleep(600, signal)
        continue
      }
      // The overlay hides as soon as the pointer leaves the thumbnail; skip the
      // actionability retries that could move the mouse away and lose it.
      await entry.click({ timeout: 2_000, force: true }).catch(() => undefined)
      opened = true
    }
  }

  if (!opened) {
    // Older accounts still expose a clickable "设置封面" trigger.
    const legacy = await findVisible(page, selectors.coverTrigger)
    if (!legacy) return false
    await legacy.click({ timeout: 5_000 }).catch(() => undefined)
  }

  // The editor mounts its own upload input once it is open.
  const ready = await pollUntil(() => findAttached(page, COVER_UPLOAD_INPUT), {
    timeoutMs: 15_000,
    intervalMs: 200,
    signal,
  })
  return !!ready
}

export const xiaohongshuAdapter: PlatformAdapter = {
  coverFirst: true,

  async resolvePage({ page, context, selectors, signal }) {
    const deadline = Date.now() + 15_000
    while (Date.now() < deadline) {
      const pages = context.pages().filter(item => !item.isClosed())
      const editPage: Page | undefined = pages.find(item => EDIT_PAGE.test(item.url()))
      if (editPage) {
        await editPage.waitForLoadState('domcontentloaded', { timeout: 10_000 }).catch(() => undefined)
        await waitForVideoSettled(editPage, signal)
        return editPage
      }

      // Newer editor versions keep the URL on `/publish/publish` and swap the
      // form in place, so the title box appears long before the video is
      // usable. Use it to locate the editor, then wait for upload/transcode.
      for (const candidate of pages) {
        if (await findVisible(candidate, selectors.titleInput)) {
          await waitForVideoSettled(candidate, signal)
          return candidate
        }
      }
      await sleep(300, signal)
    }
    return page
  },

  async fillContent({ page, selectors, payload, signal, report }) {
    await fillAny(page, selectors.titleInput, payload.title)

    const editor = await findVisible(page, selectors.descriptionInput)
    if (!editor) {
      if (payload.tags.length === 0 && !payload.description) return
      throw new Error('未找到描述输入框，平台页面可能已改版')
    }

    if (payload.description) {
      await fillEditor(page, editor, payload.description, signal)
    } else {
      await editor.click({ timeout: 3_000 }).catch(() => undefined)
      await page.keyboard.press('End').catch(() => undefined)
    }
    await typeHashtags(page, payload.tags, signal, {
      item: TOPIC_ITEM,
      empty: TOPIC_EMPTY,
      popup: TOPIC_POPUP,
      selectKey: 'Enter',
    })
    await sleep(500, signal)
    report('filling', '标题、描述和话题已填写', 62)
  },

  async attachCover({ page, selectors, payload, signal, report }) {
    const coverPath = primaryCover(payload)
    if (!coverPath) return false

    if (!(await openCoverEditor(page, selectors, signal))) {
      report('filling', '未找到封面编辑入口，请在浏览器中手动设置封面', 58)
      return false
    }
    if (!(await uploadCoverImage(page, coverPath, signal))) {
      report('filling', '封面编辑器未找到上传入口，请在浏览器中手动设置封面', 58)
      return false
    }

    // The editor uploads the image to the CDN before it can be applied; wait
    // for its thumbnail and for the upload spinner to disappear.
    const thumb = await pollUntil(() => findVisible(page, COVER_UPLOADED_THUMB), {
      timeoutMs: 15_000,
      intervalMs: 500,
      signal,
    })
    if (!thumb) {
      report('filling', '封面上传未完成，请在浏览器中手动设置封面', 58)
      return false
    }
    await pollUntil(async () => !(await findVisible(page, COVER_UPLOADING)), {
      timeoutMs: 20_000,
      intervalMs: 500,
      signal,
    })
    await sleep(300, signal)

    // 完成 applies the selected cover and closes the editor. Retry in case the
    // click lands while the image is still being processed.
    for (let round = 0; round < 15; round += 1) {
      const done = await findVisible(page, COVER_DONE)
      if (!done) return true
      await done.click({ timeout: 5_000 }).catch(() => undefined)
      await sleep(400, signal)
      if (!(await findVisible(page, COVER_DONE))) return true
    }
    report('filling', '封面编辑器未关闭，请在浏览器中手动确认封面', 58)
    return false
  },
}
