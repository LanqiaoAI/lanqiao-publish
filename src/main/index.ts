import { app, BrowserWindow, shell } from 'electron'
import { join } from 'node:path'
import { initDatabase } from './db'
import { registerIpc } from './ipc'
import { registerMediaProtocol, registerMediaScheme } from './media'
import { shutdownPublish } from './publish/browser'

let mainWindow: BrowserWindow | null = null
let quitting = false

const isDev = !app.isPackaged

// Must run before app.whenReady(); Chromium caches scheme privileges early.
registerMediaScheme()

// Close headful publish browsers before Electron exits so no Chrome child is left behind.
app.on('before-quit', event => {
  if (quitting) return
  event.preventDefault()
  quitting = true
  void shutdownPublish().finally(() => app.quit())
})

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 940,
    minWidth: 1100,
    minHeight: 720,
    show: false,
    backgroundColor: '#f2f2ee',
    title: '澜桥发布工作台',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  })

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      void shell.openExternal(url)
    }
    return { action: 'deny' }
  })

  mainWindow.webContents.on('will-navigate', (event, url) => {
    const devUrl = process.env['ELECTRON_RENDERER_URL']
    if (devUrl && url.startsWith(devUrl)) return
    event.preventDefault()
    if (url.startsWith('https://') || url.startsWith('http://')) {
      void shell.openExternal(url)
    }
  })

  if (isDev) {
    mainWindow.webContents.on('console-message', details => {
      console.log(
        `[renderer:${details.level}] ${details.message} (${details.sourceId}:${details.lineNumber})`,
      )
    })
    mainWindow.webContents.on('did-fail-load', (_event, code, description, url) => {
      console.error('[renderer] did-fail-load', code, description, url)
    })
    mainWindow.webContents.on('preload-error', (_event, preloadPath, error) => {
      console.error('[preload]', preloadPath, error)
    })
  }

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (isDev && devUrl) {
    void mainWindow.loadURL(devUrl)
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

if (!app.requestSingleInstanceLock()) {
  console.warn('[app] 已有实例在运行，本次启动直接退出。')
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  })

  app.whenReady().then(() => {
    if (process.platform === 'win32') {
      app.setAppUserModelId('com.lanqiao.publish')
    }

    initDatabase()
    registerIpc()
    registerMediaProtocol()
    createWindow()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
