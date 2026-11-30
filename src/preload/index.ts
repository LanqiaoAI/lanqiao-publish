import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type {
  AccountRole,
  Api,
  CoverRatio,
  DraftContent,
  FillRequest,
  LoginProgressEvent,
  PublishEvent,
  PublishPlatform,
  SubmitRequest,
} from '../shared/types'

const api: Api = {
  app: {
    getInfo: () => ipcRenderer.invoke('app:get-info'),
  },
  accounts: {
    list: () => ipcRenderer.invoke('accounts:list'),
    create: (input: { platform: PublishPlatform; role: AccountRole }) =>
      ipcRenderer.invoke('accounts:create', input),
    remove: (id: string) => ipcRenderer.invoke('accounts:remove', id),
    login: (id: string) => ipcRenderer.invoke('accounts:login', id),
    check: (id: string) => ipcRenderer.invoke('accounts:check', id),
    cancelLogin: () => ipcRenderer.invoke('accounts:cancel-login'),
    onProgress: (callback: (event: LoginProgressEvent) => void) => {
      const listener = (_event: IpcRendererEvent, payload: LoginProgressEvent): void =>
        callback(payload)
      ipcRenderer.on('accounts:progress', listener)
      return () => ipcRenderer.removeListener('accounts:progress', listener)
    },
  },
  media: {
    pickVideo: () => ipcRenderer.invoke('media:pick-video'),
    pickScript: () => ipcRenderer.invoke('media:pick-script'),
    pickCover: (ratio: CoverRatio) => ipcRenderer.invoke('media:pick-cover', ratio),
    url: (path: string) => ipcRenderer.invoke('media:url', path),
  },
  draft: {
    get: () => ipcRenderer.invoke('draft:get'),
    save: (content: DraftContent, options?: { draftId?: string; allowCreate?: boolean }) =>
      ipcRenderer.invoke('draft:save', content, options),
    clear: () => ipcRenderer.invoke('draft:clear'),
  },
  publish: {
    fill: (request: FillRequest) => ipcRenderer.invoke('publish:fill', request),
    submit: (request: SubmitRequest) => ipcRenderer.invoke('publish:submit', request),
    cancel: () => ipcRenderer.invoke('publish:cancel'),
    markManual: (accountId: string) => ipcRenderer.invoke('publish:mark-manual', accountId),
    openPage: (accountId: string) => ipcRenderer.invoke('publish:open-page', accountId),
    openManagePage: (accountId: string) =>
      ipcRenderer.invoke('publish:open-manage-page', accountId),
    onEvent: (callback: (event: PublishEvent) => void) => {
      const listener = (_event: IpcRendererEvent, payload: PublishEvent): void =>
        callback(payload)
      ipcRenderer.on('publish:event', listener)
      return () => ipcRenderer.removeListener('publish:event', listener)
    },
  },
  tasks: {
    list: () => ipcRenderer.invoke('tasks:list'),
    get: (id: string) => ipcRenderer.invoke('tasks:get', id),
    remove: (id: string) => ipcRenderer.invoke('tasks:remove', id),
  },
  settings: {
    getAll: () => ipcRenderer.invoke('settings:get-all'),
    save: (entries: Record<string, string>) => ipcRenderer.invoke('settings:save', entries),
    detectBrowser: (path?: string) => ipcRenderer.invoke('settings:detect-browser', path),
  },
}

contextBridge.exposeInMainWorld('api', api)
