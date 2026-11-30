import type { Page } from 'playwright-core'
import type { PublishPlatform } from '@shared/types'
import { sleep, throwIfAborted } from './helpers'
import { SELECTORS } from './selectors'

interface NicknameApi {
  /** Page hosts allowed to call this API; a cross-origin fetch is CORS-blocked. */
  origins: string[]
  /** Same-origin path, or an absolute URL the page host is allowed to call. */
  url: string
  /** Path into the JSON response that holds the display name. */
  fields: string[]
}

/**
 * The creator headers do not always render the nickname as text (Douyin keeps
 * it inside a hover menu), so read the platform's own user-info response where
 * it is callable. Kuaishou signs its user-info requests (`__NS_sig3`), but its
 * header does render `.user-name`, so that one is read from the DOM.
 */
const NICKNAME_APIS: Partial<Record<PublishPlatform, NicknameApi>> = {
  douyin: {
    origins: ['creator.douyin.com'],
    url: '/aweme/v1/creator/user/info/',
    fields: ['douyin_user_verify_info', 'nick_name'],
  },
  xiaohongshu: {
    origins: ['creator.xiaohongshu.com'],
    url: '/api/galaxy/user/info',
    fields: ['data', 'userName'],
  },
  bilibili: {
    origins: ['www.bilibili.com', 'member.bilibili.com'],
    url: 'https://api.bilibili.com/x/web-interface/nav',
    fields: ['data', 'uname'],
  },
}

const GENERIC_TEXT = new Set(['头像', '视频号头像', '账号正常', '已登录'])

/** Avatar `alt`s and header labels can be placeholders rather than an account name. */
function cleanNickname(value: string | null | undefined): string {
  if (!value) return ''
  const line = value.split(/\r?\n/).map(part => part.trim()).find(Boolean) ?? ''
  if (!line || line.length > 50 || GENERIC_TEXT.has(line)) return ''
  return line
}

/**
 * Try every nickname selector instead of stopping at the first visible match:
 * an avatar element frequently matches `[class*="avatar"]` but carries no text,
 * which used to hide the `.account-name` / `.name-box` right after it.
 */
async function readDomNickname(page: Page, platform: PublishPlatform): Promise<string> {
  for (const frame of page.frames()) {
    for (const selector of SELECTORS[platform].nickname) {
      try {
        const locator = frame.locator(selector)
        const count = Math.min(await locator.count(), 5)
        for (let index = 0; index < count; index += 1) {
          const item = locator.nth(index)
          if (!(await item.isVisible({ timeout: 200 }).catch(() => false))) continue
          const [alt, title, text] = await Promise.all([
            item.getAttribute('alt', { timeout: 1_000 }).catch(() => ''),
            item.getAttribute('title', { timeout: 1_000 }).catch(() => ''),
            // innerText respects `display:none`, so hover menus do not leak
            // follower counts into the name.
            item.innerText({ timeout: 1_000 }).catch(() => ''),
          ])
          const name = [alt, title, text].map(cleanNickname).find(Boolean)
          if (name) return name
        }
      } catch {
        // Selector may not exist in this frame.
      }
    }
  }
  return ''
}

async function readApiNickname(page: Page, platform: PublishPlatform): Promise<string> {
  const api = NICKNAME_APIS[platform]
  if (!api) return ''
  try {
    if (!api.origins.includes(new URL(page.url()).host)) return ''
  } catch {
    return ''
  }

  try {
    const raw = await page.evaluate(
      async ({ url, fields }) => {
        const response = await fetch(url, { credentials: 'include' })
        if (!response.ok) return ''
        const data: unknown = await response.json()
        let node: unknown = data
        for (const field of fields) {
          if (!node || typeof node !== 'object') return ''
          node = (node as Record<string, unknown>)[field]
        }
        return typeof node === 'string' ? node : ''
      },
      { url: api.url, fields: api.fields },
    )
    return cleanNickname(raw)
  } catch {
    return ''
  }
}

/**
 * Read the signed-in account name, retrying until the API or the header has
 * loaded. Login can be detected from an avatar before the name text appears.
 */
export async function readAccountNickname(
  pages: Page[],
  platform: PublishPlatform,
  signal: AbortSignal,
  attempts = 8,
  intervalMs = 600,
): Promise<string> {
  const live = pages.filter(page => !page.isClosed())
  if (live.length === 0) return ''
  // The page that finished logging in is usually the newest one; try it first.
  const ordered = [live[live.length - 1], ...live.slice(0, -1).reverse()]

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    for (const page of ordered) {
      throwIfAborted(signal)
      if (page.isClosed()) continue
      const name =
        (await readApiNickname(page, platform)) || (await readDomNickname(page, platform))
      if (name) return name
    }
    if (attempt + 1 < attempts) await sleep(intervalMs, signal)
  }
  return ''
}
