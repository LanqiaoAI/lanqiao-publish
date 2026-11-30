import { app, BrowserWindow, ipcMain } from 'electron'
import type {
  AccountInfo,
  AccountRole,
  AppInfo,
  CoverRatio,
  DraftContent,
  FillRequest,
  IpcResult,
  PublishPlatform,
  SubmitRequest,
} from '@shared/types'
import { isPublishPlatform } from '@shared/platforms'
import {
  clearDraft,
  createAccount,
  deleteAccount,
  getAccount,
  getDraft,
  getSettings,
  getTask,
  listAccounts,
  listTasks,
  saveDraft,
  saveSettings,
  deleteTask,
} from './db'
import {
  mediaUrlForPath,
  pickCover,
  pickScript,
  pickVideo,
} from './media'
import { resolveBrowser } from './publish/browser'
import { cancelLogin, checkAccount, loginAccount, logoutAccount } from './publish/login'
import {
  fillPages,
  focusAccountPage,
  markManualAndClose,
  openManagePage,
  submitPages,
} from './publish/runner'

let activeJob: AbortController | null = null

function broadcast(channel: string, payload: unknown): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(channel, payload)
  }
}

async function result<T>(action: () => Promise<T> | T): Promise<IpcResult<T>> {
  try {
    return { ok: true, data: await action() }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

function accountById(id: unknown): AccountInfo {
  if (typeof id !== 'string') throw new Error('账号参数不合法')
  const account = getAccount(id)
  if (!account) throw new Error('账号不存在，请刷新后重试')
  return account
}

function platformOf(value: unknown): PublishPlatform {
  if (!isPublishPlatform(value)) throw new Error('不支持的平台')
  return value
}

export function registerIpc(): void {
  ipcMain.handle('app:get-info', (): AppInfo => ({
    version: app.getVersion(),
    platform: process.platform,
    userData: app.getPath('userData'),
  }))

  ipcMain.handle('accounts:list', () => listAccounts())

  ipcMain.handle(
    'accounts:create',
    (_event, input: { platform: unknown; role: unknown }) => {
      const platform = platformOf(input?.platform)
      const role: AccountRole = input?.role === 'sub' ? 'sub' : 'main'
      return createAccount(platform, role)
    },
  )

  ipcMain.handle('accounts:remove', async (_event, id: unknown) => {
    const account = accountById(id)
    await logoutAccount(account)
    deleteAccount(account.id)
  })

  ipcMain.handle('accounts:login', (_event, id: unknown) =>
    result(async () => {
      if (activeJob) throw new Error('发布任务进行中，请先等待或取消')
      const account = accountById(id)
      const updated = await loginAccount(account, (message, next) => {
        broadcast('accounts:progress', {
          accountId: account.id,
          message,
          account: next,
          done: !!next,
        })
      })
      return updated
    }),
  )

  ipcMain.handle('accounts:check', (_event, id: unknown) =>
    result(async () => {
      const account = accountById(id)
      return checkAccount(account)
    }),
  )

  ipcMain.handle('accounts:cancel-login', () => {
    cancelLogin()
  })

  ipcMain.handle('media:pick-video', () => pickVideo())
  ipcMain.handle('media:pick-script', () => pickScript())
  ipcMain.handle('media:pick-cover', (_event, ratio: unknown) => pickCover(ratio as CoverRatio))
  ipcMain.handle('media:url', (_event, path: unknown) => {
    if (typeof path !== 'string' || !path) throw new Error('路径不合法')
    return mediaUrlForPath(path)
  })

  ipcMain.handle('draft:get', () => getDraft())
  ipcMain.handle(
    'draft:save',
    (_event, content: DraftContent, options?: { draftId?: string; allowCreate?: boolean }) => {
      if (!content || typeof content !== 'object') throw new Error('草稿数据不合法')
      return saveDraft(content, {
        draftId: typeof options?.draftId === 'string' ? options.draftId : undefined,
        allowCreate: options?.allowCreate !== false,
      })
    },
  )
  ipcMain.handle('draft:clear', () => clearDraft())

  ipcMain.handle('tasks:list', () => listTasks())
  ipcMain.handle('tasks:get', (_event, id: unknown) => {
    if (typeof id !== 'string') throw new Error('任务 ID 不合法')
    return getTask(id)
  })
  ipcMain.handle('tasks:remove', (_event, id: unknown) => {
    if (typeof id !== 'string') throw new Error('任务 ID 不合法')
    deleteTask(id)
  })

  ipcMain.handle('settings:get-all', () => getSettings())
  ipcMain.handle('settings:save', (_event, entries: Record<string, string>) => {
    if (!entries || typeof entries !== 'object') throw new Error('设置数据不合法')
    const clean: Record<string, string> = {}
    for (const [key, value] of Object.entries(entries)) {
      if (typeof value === 'string') clean[key] = value
    }
    saveSettings(clean)
  })
  ipcMain.handle('settings:detect-browser', (_event, path?: unknown) =>
    resolveBrowser(typeof path === 'string' ? path : undefined),
  )

  ipcMain.handle('publish:fill', (_event, request: FillRequest) =>
    result(async () => {
      if (activeJob) throw new Error('已有发布任务在进行')
      if (!request || !Array.isArray(request.accountIds)) throw new Error('发布参数不合法')
      const controller = new AbortController()
      activeJob = controller
      try {
        return await fillPages(request, event => broadcast('publish:event', event), controller.signal)
      } finally {
        activeJob = null
      }
    }),
  )

  ipcMain.handle('publish:submit', (_event, request: SubmitRequest) =>
    result(async () => {
      if (activeJob) throw new Error('已有发布任务在进行')
      if (!request || !Array.isArray(request.accountIds)) throw new Error('发布参数不合法')
      if (request.mode !== 'now') throw new Error('当前版本仅支持立即发布')
      const controller = new AbortController()
      activeJob = controller
      try {
        return await submitPages(request, event => broadcast('publish:event', event), controller.signal)
      } finally {
        activeJob = null
      }
    }),
  )

  ipcMain.handle('publish:cancel', () => {
    activeJob?.abort()
  })

  ipcMain.handle('publish:mark-manual', (_event, id: unknown) =>
    result(async () => {
      const account = accountById(id)
      await markManualAndClose(account)
    }),
  )

  ipcMain.handle('publish:open-page', (_event, id: unknown) =>
    result(async () => {
      const account = accountById(id)
      await focusAccountPage(account)
    }),
  )

  ipcMain.handle('publish:open-manage-page', (_event, id: unknown) =>
    result(async () => {
      const account = accountById(id)
      await openManagePage(account)
    }),
  )
}
