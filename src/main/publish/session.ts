import type { Page } from 'playwright-core'
import type { PublishPlatform } from '@shared/types'
import { detectVerification, findVisible, isLoginUrl } from './helpers'
import { SELECTORS } from './selectors'

export type LoginState = 'logged-out' | 'verification' | 'logged-in'

/**
 * Bilibili keeps the session behind its own API; this is more reliable than
 * header classes, which differ between the logged-in and logged-out layouts.
 * Returns null when the page is not on a bilibili host or the call failed.
 */
async function readBilibiliLogin(page: Page): Promise<boolean | null> {
  try {
    if (!/(^|\.)bilibili\.com$/i.test(new URL(page.url()).host)) return null
  } catch {
    return null
  }
  try {
    return await page.evaluate(async () => {
      const response = await fetch('https://api.bilibili.com/x/web-interface/nav', {
        credentials: 'include',
      })
      if (!response.ok) return null
      const payload: unknown = await response.json()
      const isLogin = (payload as { data?: { isLogin?: boolean } })?.data?.isLogin
      return typeof isLogin === 'boolean' ? isLogin : null
    })
  } catch {
    return null
  }
}

/**
 * Verification is checked first: platforms often keep an avatar/file input on
 * the page underneath a verification dialog, which would otherwise look like
 * a completed login.
 */
export async function readLoginState(
  page: Page,
  platform: PublishPlatform,
): Promise<LoginState> {
  if (await detectVerification(page)) return 'verification'
  const selectors = SELECTORS[platform]
  if (isLoginUrl(page.url(), selectors)) return 'logged-out'
  if (platform === 'bilibili') {
    const loggedIn = await readBilibiliLogin(page)
    if (loggedIn !== null) return loggedIn ? 'logged-in' : 'logged-out'
  }
  if (await findVisible(page, selectors.loginMarkers)) return 'logged-in'
  return 'logged-out'
}
