import { app, BrowserWindow, dialog, protocol } from 'electron'
import { randomUUID } from 'node:crypto'
import { createReadStream, existsSync, mkdirSync, statSync, copyFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { extname, join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import type { CoverRatio, CoverSource, ScriptSource, VideoSource } from '@shared/types'

export const MEDIA_SCHEME = 'lanqiao-media'

/** Token → absolute path. Tokens keep arbitrary file:// access out of the renderer. */
const mediaPaths = new Map<string, string>()

const VIDEO_EXTENSIONS = ['mp4', 'mov', 'm4v', 'webm', 'mkv', 'avi']
const IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp']
const SCRIPT_EXTENSIONS = ['md', 'markdown', 'txt']

const MIME_TYPES: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
}

/** Must run before `app.whenReady()` so Chromium treats the scheme as standard/secure. */
export function registerMediaScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: MEDIA_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        stream: true,
      },
    },
  ])
}

function normalizedExtension(value: string): string {
  return extname(value).replace(/^\./, '').toLowerCase()
}

export function mediaUrlForPath(path: string): string {
  const target = resolve(path)
  if (!existsSync(target) || !statSync(target).isFile()) {
    throw new Error('文件不存在，请重新选择')
  }
  const ext = normalizedExtension(target)
  if (![...VIDEO_EXTENSIONS, ...IMAGE_EXTENSIONS].includes(ext)) {
    throw new Error('不支持预览该文件类型')
  }
  const token = randomUUID()
  mediaPaths.set(token, target)
  return `${MEDIA_SCHEME}://local/${token}`
}

function resolveToken(token: string): string | null {
  return mediaPaths.get(token) ?? null
}

function fileStream(path: string, start?: number, end?: number): ReadableStream {
  const stream = createReadStream(path, start === undefined ? undefined : { start, end })
  return Readable.toWeb(stream) as unknown as ReadableStream
}

/** Serve picked media to the renderer without exposing node/file access. */
export function registerMediaProtocol(): void {
  protocol.handle(MEDIA_SCHEME, async request => {
    try {
      const url = new URL(request.url)
      if (url.host !== 'local') return new Response('Not found', { status: 404 })
      const token = url.pathname.replace(/^\/+/, '')
      const target = resolveToken(token)
      if (!target) return new Response('Not found', { status: 404 })

      const info = statSync(target)
      if (!info.isFile()) return new Response('Not found', { status: 404 })

      const headers: Record<string, string> = {
        'Content-Type': MIME_TYPES[extname(target).toLowerCase()] ?? 'application/octet-stream',
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-cache',
      }

      const range = request.headers.get('range')
      const match = range ? /^bytes=(\d*)-(\d*)$/.exec(range.trim()) : null
      if (match) {
        const start = match[1] ? Number(match[1]) : 0
        const requestedEnd = match[2] ? Number(match[2]) : info.size - 1
        if (
          !Number.isFinite(start) ||
          !Number.isFinite(requestedEnd) ||
          start < 0 ||
          requestedEnd < start ||
          start >= info.size
        ) {
          return new Response(null, {
            status: 416,
            headers: { ...headers, 'Content-Range': `bytes */${info.size}` },
          })
        }
        const end = Math.min(requestedEnd, info.size - 1)
        return new Response(fileStream(target, start, end), {
          status: 206,
          headers: {
            ...headers,
            'Content-Length': String(end - start + 1),
            'Content-Range': `bytes ${start}-${end}/${info.size}`,
          },
        })
      }

      return new Response(fileStream(target), {
        status: 200,
        headers: { ...headers, 'Content-Length': String(info.size) },
      })
    } catch {
      return new Response('Not found', { status: 404 })
    }
  })
}

async function openDialog(options: Electron.OpenDialogOptions): Promise<string | null> {
  const window = BrowserWindow.getFocusedWindow()
  const result = window
    ? await dialog.showOpenDialog(window, options)
    : await dialog.showOpenDialog(options)
  return result.canceled || !result.filePaths[0] ? null : result.filePaths[0]
}

export async function pickVideo(): Promise<VideoSource | null> {
  const path = await openDialog({
    title: '选择要发布的本地视频',
    properties: ['openFile'],
    filters: [{ name: '视频', extensions: VIDEO_EXTENSIONS }],
  })
  if (!path) return null
  const info = statSync(path)
  if (!info.isFile()) throw new Error('选择的不是文件')
  return { path, name: path.split(/[\\/]/).pop() ?? path, size: info.size }
}

export async function pickScript(): Promise<ScriptSource | null> {
  const path = await openDialog({
    title: '选择标题与简介文稿',
    properties: ['openFile'],
    filters: [{ name: '文稿', extensions: SCRIPT_EXTENSIONS }],
  })
  if (!path) return null
  const info = statSync(path)
  if (info.size > 2 * 1024 * 1024) throw new Error('文稿超过 2 MB，请换一个更小的文件')
  const content = await readFile(path, 'utf8')
  return { path, name: path.split(/[\\/]/).pop() ?? path, content }
}

export async function pickCover(ratio: CoverRatio): Promise<CoverSource | null> {
  const path = await openDialog({
    title: `选择 ${ratio} 封面图片`,
    properties: ['openFile'],
    filters: [{ name: '图片', extensions: IMAGE_EXTENSIONS }],
  })
  if (!path) return null
  const info = statSync(path)
  if (!info.isFile()) throw new Error('选择的不是文件')
  if (info.size > 30 * 1024 * 1024) throw new Error('封面超过 30 MB，请压缩后再选择')
  return { path, name: path.split(/[\\/]/).pop() ?? path, size: info.size }
}

export function ensureVideoExists(path: string): void {
  const info = statSync(path)
  if (!info.isFile()) throw new Error('视频文件不存在，请重新选择')
}

export function taskDirectory(taskId: string): string {
  const safe = taskId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'task'
  const dir = join(app.getPath('userData'), 'tasks', safe)
  mkdirSync(dir, { recursive: true })
  return dir
}

/** Lock the picked cover files into the task folder before uploading. */
export function copyCoversForTask(
  taskId: string,
  covers: Partial<Record<CoverRatio, CoverSource>>,
): Partial<Record<CoverRatio, string>> {
  const dir = join(taskDirectory(taskId), 'covers')
  mkdirSync(dir, { recursive: true })
  const copied: Partial<Record<CoverRatio, string>> = {}
  for (const ratio of ['3:4', '4:3', '16:9'] as CoverRatio[]) {
    const cover = covers[ratio]
    if (!cover) continue
    const ext = normalizedExtension(cover.path) || 'jpg'
    const filename = `cover-${ratio.replace(':', 'x')}.${ext}`
    const target = join(dir, filename)
    copyFileSync(cover.path, target)
    copied[ratio] = target
  }
  return copied
}

/** Resolve a stored path only when it is still a file with an allowed type. */
export function resolveStoredMedia(path: string, kind: 'video' | 'cover'): string | null {
  try {
    const target = resolve(path)
    if (!existsSync(target)) return null
    const info = statSync(target)
    if (!info.isFile()) return null
    const ext = normalizedExtension(target)
    const allowed = kind === 'video' ? VIDEO_EXTENSIONS : IMAGE_EXTENSIONS
    return allowed.includes(ext) ? target : null
  } catch {
    return null
  }
}
