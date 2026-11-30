import { PublishError } from '../errors'
import {
  clickAny,
  fillAny,
  findVisible,
  setFilesWhenReady,
  sleep,
  typeHashtags,
} from '../helpers'
import { primaryCover, type PlatformAdapter } from './common'

/**
 * Douyin publish flow:
 * cover first → title (20 chars) → description box → hashtags typed one by one.
 */
const COVER_CONTROLS = [
  'xpath=//div[contains(@class,"coverControl-")][.//div[contains(text(),"竖封面3:4")]]',
  'text="选择封面"',
  'text=/选择封面|设置封面|编辑封面/',
]

const COVER_INPUTS = [
  '.upload-BvM5FF .semi-upload-hidden-input',
  'input[type="file"][accept*="image/png"]',
  'input[type="file"][accept*="image"]',
]

const COVER_CONFIRM = [
  'xpath=//*[@id="tooltip-container"]//button[1]',
  'button:has-text("完成")',
  'button:has-text("确定")',
  'button:has-text("确认")',
  'button:has-text("保存")',
]

export const douyinAdapter: PlatformAdapter = {
  coverFirst: true,

  async fillContent({ page, selectors, payload, signal, report }) {
    // Douyin caps the title at 20 characters.
    const title = Array.from(payload.title).slice(0, 20).join('')
    await fillAny(page, selectors.titleInput, title)

    const editor = await findVisible(page, selectors.descriptionInput)
    if (!editor) {
      if (!payload.description && payload.tags.length === 0) return
      throw new PublishError('未找到描述输入框，平台页面可能已改版')
    }

    await editor.click({ timeout: 3_000 }).catch(() => undefined)
    await page.keyboard.press('End').catch(() => undefined)
    // Append instead of clearing: the title and caption editors can share a
    // container in some layouts.
    if (payload.description) {
      await page.keyboard.insertText(payload.description)
      await page.keyboard.press('Enter')
    }
    await typeHashtags(page, payload.tags, signal)
    await sleep(500, signal)
    report('filling', '标题、描述和话题已填写', 62)
  },

  async attachCover({ page, payload, signal }) {
    const coverPath = primaryCover(payload)
    if (!coverPath) return false
    const trigger = await findVisible(page, COVER_CONTROLS)
    if (!trigger) return false

    await trigger.scrollIntoViewIfNeeded().catch(() => undefined)
    await trigger.click({ timeout: 5_000 }).catch(() => undefined)
    await sleep(1_500, signal)

    if (!(await setFilesWhenReady(page, COVER_INPUTS, coverPath, signal, 10_000))) {
      return false
    }
    await sleep(2_500, signal)

    await clickAny(page, COVER_CONFIRM)
    await sleep(1_500, signal)
    // The "horizontal cover" prompt appears after the vertical cover is confirmed.
    await clickAny(page, [
      'button:has-text("暂不设置")',
      'button:has-text("暂不")',
      'button:has-text("跳过")',
    ])
    return true
  },
}
