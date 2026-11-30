import { rmSync } from 'node:fs'
import type { Page } from 'playwright-core'
import { getPlatformDef } from '@shared/platforms'
import type { AccountInfo } from '@shared/types'
import { updateAccount } from '../db'
import { readAccountNickname } from './accountName'
import {
  closeAccountContext,
  openAccountContext,
  accountProfileDir,
} from './browser'
import { cancelledError } from './errors'
import { findVisible, pollUntil, sleep } from './helpers'
import { readLoginState } from './session'
import { SELECTORS } from './selectors'

/** Long enough for the user to receive an SMS or finish a verification prompt. */
const LOGIN_TIMEOUT_MS = 10 * 60_000
const POLL_INTERVAL_MS = 2_500
/**
 * The QR scan and the follow-up verification prompt are not atomic. Treat the
 * session as valid only after it has stayed logged in for this long.
 */
const SETTLE_MS = 8_000
const CHECK_TIMEOUT_MS = 25_000

type LoginReporter = (message: string, account?: AccountInfo) => void

const activeLogins = new Map<string, AbortController>()

export function cancelLogin(accountId?: string): void {
  if (accountId) {
    activeLogins.get(accountId)?.abort()
    return
  }
  for (const controller of activeLogins.values()) controller.abort()
}

function assertPageAlive(signal: AbortSignal, page: Page): void {
  if (signal.aborted) throw cancelledError()
  if (page.isClosed()) throw new Error('登录窗口已关闭')
}

export async function loginAccount(
  account: AccountInfo,
  report: LoginReporter,
): Promise<AccountInfo> {
  if (activeLogins.has(account.id)) throw new Error('该账号正在登录中')
  const controller = new AbortController()
  activeLogins.set(account.id, controller)
  const signal = controller.signal
  const def = getPlatformDef(account.platform)
  const selectors = SELECTORS[account.platform]

  try {
    const context = await openAccountContext(account.id)
    const pages = context.pages().filter(item => !item.isClosed())
    const openedPage = pages[pages.length - 1] ?? (await context.newPage())
    const livePage = (): Page => {
      const live = context.pages().filter(item => !item.isClosed())
      return live[live.length - 1] ?? openedPage
    }

    await openedPage
      .goto(def.loginUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 })
      .catch(() => undefined)
    await openedPage.bringToFront().catch(() => undefined)
    await sleep(1_500, signal)

    // Bilibili lands on the public homepage; its login dialog opens from the header.
    if (selectors.loginEntry?.length) {
      const entry = await pollUntil(() => findVisible(openedPage, selectors.loginEntry ?? []), {
        timeoutMs: 6_000,
        intervalMs: 500,
        signal,
      })
      if (entry) {
        await entry.click({ timeout: 5_000 }).catch(() => undefined)
        await sleep(800, signal)
      }
    }

    report(
      account.platform === 'bilibili'
        ? '请在浏览器中扫码或使用密码登录'
        : '请在打开的浏览器中扫码登录',
    )

    const startedAt = Date.now()
    let lastHeartbeat = 0
    let verificationSeen = false
    let verificationReported = false
    let stableSince = 0

    while (Date.now() - startedAt < LOGIN_TIMEOUT_MS) {
      const page = livePage()
      assertPageAlive(signal, page)
      const state = await readLoginState(page, account.platform)

      if (state === 'verification') {
        verificationSeen = true
        stableSince = 0
        if (!verificationReported) {
          verificationReported = true
          report('检测到安全验证，请在浏览器中完成验证（如短信/语音验证码）')
        }
      } else if (state === 'logged-in') {
        if (stableSince === 0) stableSince = Date.now()
        if (Date.now() - stableSince >= SETTLE_MS) {
          if ((await readLoginState(page, account.platform)) === 'logged-in') {
            const nickname = await readAccountNickname(context.pages(), account.platform, signal)
            const updated = updateAccount(account.id, {
              nickname: nickname || account.nickname,
              status: 'active',
              lastLoginAt: Date.now(),
              lastCheckedAt: Date.now(),
            })
            const next = updated ?? { ...account, status: 'active' as const }
            report(nickname ? `登录成功：${nickname}` : '登录成功', next)
            await sleep(1_500, signal)
            return next
          }
          stableSince = 0
        }
      } else {
        stableSince = 0
      }

      const elapsed = Date.now() - startedAt
      if (elapsed - lastHeartbeat >= 15_000) {
        lastHeartbeat = elapsed
        report(
          verificationSeen
            ? `等待你在浏览器中完成安全验证… ${Math.round(elapsed / 1000)}s`
            : `等待扫码… ${Math.round(elapsed / 1000)}s`,
        )
      }
      await sleep(POLL_INTERVAL_MS, signal)
    }

    throw new Error(
      verificationSeen ? '安全验证未完成，登录超时，请重新登录' : '扫码登录超时，请重试',
    )
  } catch (error) {
    if (signal.aborted) throw cancelledError()
    throw error
  } finally {
    activeLogins.delete(account.id)
    await closeAccountContext(account.id).catch(() => undefined)
  }
}

/**
 * Read the session without publishing. Opens the platform for a few seconds,
 * checks the page, then closes the window so the profile is released.
 */
export async function checkAccount(account: AccountInfo): Promise<AccountInfo> {
  const def = getPlatformDef(account.platform)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS)
  try {
    const context = await openAccountContext(account.id)
    const page = context.pages().find(item => !item.isClosed()) ?? (await context.newPage())
    await page
      .goto(def.loginUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 })
      .catch(() => undefined)

    const startedAt = Date.now()
    let state = await readLoginState(page, account.platform)
    while (Date.now() - startedAt < CHECK_TIMEOUT_MS) {
      if (controller.signal.aborted) break
      state = await readLoginState(page, account.platform)
      if (state !== 'logged-out') break
      await sleep(1_500, controller.signal).catch(() => undefined)
    }

    if (state === 'verification') {
      const updated = updateAccount(account.id, { status: 'logged_out' })
      throw new Error('检测到安全验证，请在浏览器中手动完成后再检查')
    }
    if (state !== 'logged-in') {
      const updated = updateAccount(account.id, { status: 'logged_out' })
      void updated
      throw new Error('登录已失效，请重新扫码登录')
    }

    return (
      updateAccount(account.id, { status: 'active', lastCheckedAt: Date.now() }) ?? {
        ...account,
        status: 'active',
      }
    )
  } finally {
    clearTimeout(timer)
    await closeAccountContext(account.id).catch(() => undefined)
  }
}

export async function logoutAccount(account: AccountInfo): Promise<void> {
  await closeAccountContext(account.id)
  rmSync(accountProfileDir(account.id), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}
