import {
  clickAny,
  fillAny,
  findVisible,
  setLastImageFile,
  sleep,
  typeHashtags,
} from '../helpers'
import { primaryCover, type PlatformAdapter } from './common'

/**
 * Kuaishou publish flow:
 * title/description/tags live in one contenteditable (`#work-description-edit`),
 * the cover is set afterwards via the "封面设置" panel.
 */
const COVER_UPLOAD_TAB = [
  'div[class*="_header-title-item"]:has-text("上传封面")',
  'div[class*="_header-title-item"]',
  'text=/上传封面/',
]

export const kuaishouAdapter: PlatformAdapter = {
  coverFirst: false,

  async fillContent({ page, selectors, payload, signal, report }) {
    const titleFilled = await fillAny(page, selectors.titleInput, payload.title)

    const editor = await findVisible(page, selectors.descriptionInput)
    if (!editor) {
      if (!titleFilled) throw new Error('未找到标题或描述输入框，平台页面可能已改版')
      return
    }

    await editor.scrollIntoViewIfNeeded().catch(() => undefined)
    await editor.click({ timeout: 3_000 }).catch(() => undefined)
    await editor.fill('').catch(() => undefined)

    if (!titleFilled) {
      await page.keyboard.insertText(payload.title)
      await page.keyboard.press('Enter')
    }
    if (payload.description) {
      await page.keyboard.insertText(payload.description)
      await page.keyboard.press('Enter')
    }
    await typeHashtags(page, payload.tags, signal)
    await sleep(500, signal)
    report('filling', '标题、描述和话题已填写', 62)
  },

  async attachCover({ page, selectors, payload, signal }) {
    const coverPath = primaryCover(payload)
    if (!coverPath) return false

    const trigger = await findVisible(page, selectors.coverTrigger)
    if (!trigger) return false
    await trigger.scrollIntoViewIfNeeded().catch(() => undefined)
    await trigger.click({ timeout: 5_000 }).catch(() => undefined)
    await sleep(1_500, signal)

    // The panel opens on "上传封面" or another tab; switch to the upload tab.
    await clickAny(page, COVER_UPLOAD_TAB)
    await sleep(1_500, signal)

    if (!(await setLastImageFile(page, coverPath, signal))) return false
    await sleep(3_000, signal)

    await clickAny(page, selectors.coverConfirm)
    await sleep(1_000, signal)
    return true
  },
}
