import type { CoverRatio, PublishPlatform } from './types'

export interface PublishPlatformDef {
  id: PublishPlatform
  name: string
  /** Short glyph shown in the rounded platform tile. */
  short: string
  loginUrl: string
  publishUrl: string
  /** Content management page, opened in the account profile for "查看作品". */
  manageUrl: string
  titleLimit: number
  /** How many topics the publish flow fills, taken from the front of the tag list. */
  tagLimit: number
  /** Cover ratios the platform shows, in the order the publish flow fills them. */
  coverRatios: CoverRatio[]
  /** Platform-native scheduled publishing is available on its publish page. */
  supportsSchedule: boolean
}

export const PUBLISH_PLATFORMS: readonly PublishPlatformDef[] = [
  {
    id: 'douyin',
    name: '抖音',
    short: '抖',
    loginUrl: 'https://creator.douyin.com/',
    publishUrl: 'https://creator.douyin.com/creator-micro/content/upload',
    manageUrl: 'https://creator.douyin.com/creator-micro/content/manage',
    titleLimit: 20,
    tagLimit: 6,
    coverRatios: ['3:4'],
    supportsSchedule: true,
  },
  {
    id: 'shipin',
    name: '视频号',
    short: '视',
    loginUrl: 'https://channels.weixin.qq.com/',
    publishUrl: 'https://channels.weixin.qq.com/platform/post/create',
    manageUrl: 'https://channels.weixin.qq.com/platform/post/list',
    titleLimit: 16,
    tagLimit: 6,
    coverRatios: ['3:4', '4:3'],
    supportsSchedule: true,
  },
  {
    id: 'xiaohongshu',
    name: '小红书',
    short: '红',
    loginUrl: 'https://creator.xiaohongshu.com/',
    publishUrl: 'https://creator.xiaohongshu.com/publish/publish?from=menu&target=video',
    manageUrl: 'https://creator.xiaohongshu.com/creator/notemanage',
    titleLimit: 20,
    tagLimit: 6,
    coverRatios: ['3:4'],
    supportsSchedule: true,
  },
  {
    id: 'kuaishou',
    name: '快手',
    short: '快',
    loginUrl: 'https://passport.kuaishou.com/',
    publishUrl: 'https://cp.kuaishou.com/article/publish/video?tabType=1',
    manageUrl: 'https://cp.kuaishou.com/article/manage/video',
    titleLimit: 30,
    // Kuaishou stops accepting topics after the fourth one.
    tagLimit: 4,
    coverRatios: ['3:4'],
    supportsSchedule: true,
  },
  {
    id: 'bilibili',
    name: 'B站',
    short: 'B',
    loginUrl: 'https://www.bilibili.com/',
    publishUrl: 'https://member.bilibili.com/platform/upload/video/frame',
    manageUrl: 'https://member.bilibili.com/platform/upload-manager/article',
    titleLimit: 80,
    tagLimit: 10,
    coverRatios: ['4:3', '16:9'],
    supportsSchedule: true,
  },
]

const PLATFORM_ORDER: PublishPlatform[] = ['douyin', 'shipin', 'xiaohongshu', 'kuaishou', 'bilibili']

export function isPublishPlatform(value: unknown): value is PublishPlatform {
  return typeof value === 'string' && PUBLISH_PLATFORMS.some(item => item.id === value)
}

export function getPlatformDef(id: PublishPlatform): PublishPlatformDef {
  const def = PUBLISH_PLATFORMS.find(item => item.id === id)
  if (!def) throw new Error(`未知的发布平台：${id}`)
  return def
}

/** Deduplicate ids and keep the registry order so runs are predictable. */
export function orderedPlatforms(ids: PublishPlatform[]): PublishPlatform[] {
  const selected = new Set(ids)
  return PLATFORM_ORDER.filter(id => selected.has(id))
}

/** Truncate by code points so emoji are never split in half. */
export function truncateTitle(value: string, limit: number): string {
  const chars = Array.from(value.trim())
  return chars.length > limit ? chars.slice(0, limit).join('') : chars.join('')
}

/**
 * Shipin rejects most punctuation in short titles: besides letters, digits and
 * Chinese characters it only accepts 书名号/引号/冒号/加号/问号/百分号/摄氏度,
 * and a comma may be written as a space. Strip everything else so the platform
 * never rejects a title the user spent time on.
 */
const SHIPIN_TITLE_REPLACE = /[，,、；;。.!！]/g
const SHIPIN_TITLE_DISALLOWED = /[^㐀-鿿A-Za-z0-9\s《》「」『』“”‘’"'：:＋+？?％%℃]/g

export function sanitizeShipinTitle(value: string): string {
  const cleaned = value
    .replace(SHIPIN_TITLE_REPLACE, ' ')
    .replace(SHIPIN_TITLE_DISALLOWED, '')
    .replace(/\s+/g, ' ')
    .trim()
  return truncateTitle(cleaned, getPlatformDef('shipin').titleLimit)
}

/** Apply the platform's title rules before a title is stored or published. */
export function sanitizeTitleFor(platform: PublishPlatform, value: string): string {
  return platform === 'shipin' ? sanitizeShipinTitle(value) : value.trim()
}

/** Every cover ratio the selected platforms need, in registry order. */
export function requiredCoverRatios(platforms: PublishPlatform[]): CoverRatio[] {
  const ratios = new Set<CoverRatio>()
  for (const platform of orderedPlatforms(platforms)) {
    for (const ratio of getPlatformDef(platform).coverRatios) ratios.add(ratio)
  }
  if (ratios.size === 0) ratios.add('3:4')
  return (['3:4', '4:3', '16:9'] as CoverRatio[]).filter(ratio => ratios.has(ratio))
}

/** The cover a single-cover platform should use. */
export function primaryCoverRatio(ratio: CoverRatio): CoverRatio {
  return ratio
}
