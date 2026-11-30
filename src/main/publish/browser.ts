import { app } from 'electron'
import { accessSync, constants, mkdirSync, rmSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, isAbsolute, join } from 'node:path'
import { chromium, type BrowserContext, type Page } from 'playwright-core'
import type { BrowserInfo } from '@shared/types'
import { getSetting } from '../db'
import { PublishError } from './errors'

const BROWSER_BASENAMES: Record<string, BrowserInfo['kind']> = {
  'Google Chrome': 'chrome',
  chrome: 'chrome',
  'chrome.exe': 'chrome',
  'google-chrome': 'chrome',
  'google-chrome-stable': 'chrome',
  'Microsoft Edge': 'edge',
  msedge: 'edge',
  'msedge.exe': 'edge',
  'microsoft-edge': 'edge',
  'microsoft-edge-stable': 'edge',
  Chromium: 'chromium',
  chromium: 'chromium',
  'chromium-browser': 'chromium',
  'chromium.exe': 'chromium',
  'Brave Browser': 'brave',
  brave: 'brave',
  'brave.exe': 'brave',
  'brave-browser': 'brave',
}

const contexts = new Map<string, BrowserContext>()

interface BrowserCandidate {
  path: string
  kind: BrowserInfo['kind']
}

function macCandidates(): BrowserCandidate[] {
  const roots = ['/Applications', join(homedir(), 'Applications')]
  return roots.flatMap(root => [
    { path: join(root, 'Google Chrome.app/Contents/MacOS/Google Chrome'), kind: 'chrome' as const },
    { path: join(root, 'Microsoft Edge.app/Contents/MacOS/Microsoft Edge'), kind: 'edge' as const },
    { path: join(root, 'Chromium.app/Contents/MacOS/Chromium'), kind: 'chromium' as const },
    { path: join(root, 'Brave Browser.app/Contents/MacOS/Brave Browser'), kind: 'brave' as const },
  ])
}

function windowsCandidates(): BrowserCandidate[] {
  const roots = [
    process.env['PROGRAMFILES'],
    process.env['PROGRAMFILES(X86)'],
    process.env['LOCALAPPDATA'],
  ].filter((value): value is string => !!value)

  return roots.flatMap(root => [
    { path: join(root, 'Google/Chrome/Application/chrome.exe'), kind: 'chrome' as const },
    { path: join(root, 'Microsoft/Edge/Application/msedge.exe'), kind: 'edge' as const },
    { path: join(root, 'Chromium/Application/chrome.exe'), kind: 'chromium' as const },
    { path: join(root, 'BraveSoftware/Brave-Browser/Application/brave.exe'), kind: 'brave' as const },
  ])
}

function linuxCandidates(): BrowserCandidate[] {
  return [
    { path: '/usr/bin/google-chrome', kind: 'chrome' },
    { path: '/usr/bin/google-chrome-stable', kind: 'chrome' },
    { path: '/usr/bin/microsoft-edge', kind: 'edge' },
    { path: '/usr/bin/microsoft-edge-stable', kind: 'edge' },
    { path: '/usr/bin/chromium', kind: 'chromium' },
    { path: '/usr/bin/chromium-browser', kind: 'chromium' },
    { path: '/usr/bin/brave-browser', kind: 'brave' },
  ]
}

function browserCandidates(): BrowserCandidate[] {
  if (process.platform === 'darwin') return macCandidates()
  if (process.platform === 'win32') return windowsCandidates()
  return linuxCandidates()
}

function isExecutableFile(path: string): boolean {
  try {
    if (!statSync(path).isFile()) return false
    if (process.platform !== 'win32') accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

/** Validate a user-provided path so settings cannot spawn an arbitrary executable. */
export function validateBrowserExecutable(path: string): BrowserInfo['kind'] {
  const trimmed = path.trim()
  if (!trimmed || !isAbsolute(trimmed)) {
    throw new PublishError('浏览器路径必须是绝对路径', 'browser-not-found')
  }
  if (!isExecutableFile(trimmed)) {
    throw new PublishError('浏览器路径不存在或不可执行', 'browser-not-found')
  }
  const kind = BROWSER_BASENAMES[basename(trimmed)]
  if (!kind) {
    throw new PublishError('请选择 Chrome、Edge、Chromium 或 Brave 的可执行文件', 'browser-not-found')
  }
  return kind
}

export function resolveBrowser(configuredPath?: string): BrowserInfo {
  const configured = (configuredPath ?? getSetting('browser.path')).trim()
  if (configured) {
    return { path: configured, kind: validateBrowserExecutable(configured), source: 'configured' }
  }

  for (const candidate of browserCandidates()) {
    if (isExecutableFile(candidate.path)) {
      return { path: candidate.path, kind: candidate.kind, source: 'detected' }
    }
  }

  throw new PublishError(
    '未找到 Chrome / Edge。请安装浏览器，或在设置里指定浏览器路径。',
    'browser-not-found',
  )
}

/**
 * One profile per account, not per platform. Two accounts on the same platform
 * must never share cookies, otherwise the second login replaces the first.
 */
export function accountProfileDir(accountId: string): string {
  if (!/^[a-zA-Z0-9_-]+$/.test(accountId)) throw new Error('账号 ID 不合法')
  const dir = join(app.getPath('userData'), 'browser-data', 'accounts', accountId)
  mkdirSync(dir, { recursive: true })
  return dir
}

function isProfileLockError(message: string): boolean {
  return /SingletonLock|SingletonCookie|SingletonSocket|ProcessSingleton|profile.*already.*use|EBUSY/i.test(
    message,
  )
}

function cleanProfileLocks(dir: string): void {
  for (const name of ['SingletonLock', 'SingletonCookie', 'SingletonSocket']) {
    try {
      rmSync(join(dir, name), { force: true })
    } catch {
      // A locked file may still be held by another process; the retry will report it.
    }
  }
}

function mapLaunchError(error: unknown): PublishError {
  const message = error instanceof Error ? error.message : String(error)
  if (/ENOENT|Executable doesn't exist|no such file/i.test(message)) {
    return new PublishError('未找到可用的 Chrome / Edge，请在设置里检查浏览器路径', 'browser-not-found')
  }
  if (isProfileLockError(message)) {
    return new PublishError(
      '该账号的浏览器窗口已打开，或上次未正常退出。请关闭窗口后重试。',
      'profile-locked',
    )
  }
  if (/EACCES|permission denied/i.test(message)) {
    return new PublishError('没有权限启动浏览器，请检查文件权限', 'browser-not-found')
  }
  return new PublishError(`启动浏览器失败：${message}`)
}

/**
 * Hide the automation marker Playwright leaves on `navigator`. We do not spoof
 * the UA, plugins or other fingerprint values: the browser is the user's real
 * installed Chrome/Edge, so those are already genuine.
 */
const STEALTH_INIT_SCRIPT = `
  Object.defineProperty(navigator, 'webdriver', {
    get: () => undefined,
    configurable: true,
  });
  delete window.__playwright;
  delete window.__pw_manual;
  delete window.__PW_inspect;
`

async function launch(dir: string, executablePath: string): Promise<BrowserContext> {
  const context = await chromium.launchPersistentContext(dir, {
    executablePath,
    headless: false,
    viewport: null,
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    acceptDownloads: true,
    timeout: 30_000,
    ignoreDefaultArgs: ['--enable-automation'],
    args: [
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-blink-features=AutomationControlled',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
    ],
  })
  await context.addInitScript(STEALTH_INIT_SCRIPT)
  return context
}

async function launchWithRetry(dir: string, executablePath: string): Promise<BrowserContext> {
  try {
    return await launch(dir, executablePath)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (!isProfileLockError(message)) throw mapLaunchError(error)
    cleanProfileLocks(dir)
    try {
      return await launch(dir, executablePath)
    } catch (retryError) {
      throw mapLaunchError(retryError)
    }
  }
}

export async function openAccountContext(accountId: string): Promise<BrowserContext> {
  const existing = contexts.get(accountId)
  if (existing) return existing

  const browser = resolveBrowser()
  const dir = accountProfileDir(accountId)
  const context = await launchWithRetry(dir, browser.path)

  context.setDefaultTimeout(15_000)
  context.setDefaultNavigationTimeout(30_000)
  contexts.set(accountId, context)
  context.on('close', () => {
    if (contexts.get(accountId) === context) contexts.delete(accountId)
  })
  return context
}

export async function openAccountPage(accountId: string): Promise<Page> {
  const context = await openAccountContext(accountId)
  const page = context.pages().find(item => !item.isClosed()) ?? (await context.newPage())
  return page
}

export async function closeAccountContext(accountId: string): Promise<void> {
  const context = contexts.get(accountId)
  if (!context) return
  contexts.delete(accountId)
  await context.close().catch(() => undefined)
}

export async function closeAllPublishContexts(): Promise<void> {
  const entries = [...contexts.entries()]
  contexts.clear()
  await Promise.all(entries.map(([, context]) => context.close().catch(() => undefined)))
}

/** Called from the guarded `before-quit` hook; never throws. */
export async function shutdownPublish(): Promise<void> {
  await closeAllPublishContexts()
}
