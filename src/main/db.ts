import Database from 'better-sqlite3'
import { app } from 'electron'
import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import type {
  AccountInfo,
  AccountRole,
  AccountStatus,
  DraftContent,
  PublishPlatform,
  TaskRecord,
} from '@shared/types'
import { getPlatformDef, orderedPlatforms } from '@shared/platforms'

let db: Database.Database | null = null

const DEFAULT_SETTINGS: Record<string, string> = {
  'browser.path': '',
  'workspace.path': '',
  'publish.defaultMode': 'now',
  'video.reference': 'path',
}

function conn(): Database.Database {
  if (!db) throw new Error('数据库尚未初始化')
  return db
}

interface AccountRow {
  id: string
  platform: string
  nickname: string
  role: string
  status: string
  last_checked_at: number | null
  last_login_at: number | null
  created_at: number
}

function toAccount(row: AccountRow): AccountInfo {
  return {
    id: row.id,
    platform: row.platform as PublishPlatform,
    nickname: row.nickname,
    role: row.role as AccountRole,
    status: row.status as AccountStatus,
    lastCheckedAt: row.last_checked_at,
    lastLoginAt: row.last_login_at,
    createdAt: row.created_at,
  }
}

export function initDatabase(): void {
  const dir = join(app.getPath('userData'), 'data')
  mkdirSync(dir, { recursive: true })
  db = new Database(join(dir, 'publish.db'))
  db.pragma('journal_mode = WAL')
  db.exec(`
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      platform TEXT NOT NULL,
      nickname TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT 'main',
      status TEXT NOT NULL DEFAULT 'logged_out',
      last_checked_at INTEGER,
      last_login_at INTEGER,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      platforms_json TEXT NOT NULL,
      account_count INTEGER NOT NULL,
      status TEXT NOT NULL,
      targets_json TEXT NOT NULL,
      content_json TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `)
  // 老库没有 content_json：草稿内容只存在于 settings 里，升级后补上这一列。
  const columns = db.prepare('PRAGMA table_info(tasks)').all() as Array<{ name: string }>
  if (!columns.some(column => column.name === 'content_json')) {
    db.exec('ALTER TABLE tasks ADD COLUMN content_json TEXT')
  }
  // 升级时把仍在编辑的旧草稿内容补进对应的任务记录，保证它还能单独恢复。
  db.prepare(
    `UPDATE tasks SET content_json = (SELECT value FROM settings WHERE key = 'draft.current')
     WHERE id = (SELECT value FROM settings WHERE key = 'draft.taskId')
       AND status = 'draft' AND content_json IS NULL`,
  ).run()
}

export function listAccounts(): AccountInfo[] {
  const rows = conn()
    .prepare('SELECT * FROM accounts ORDER BY created_at ASC')
    .all() as AccountRow[]
  return rows.map(toAccount)
}

export function getAccount(id: string): AccountInfo | null {
  const row = conn().prepare('SELECT * FROM accounts WHERE id = ?').get(id) as
    | AccountRow
    | undefined
  return row ? toAccount(row) : null
}

export function createAccount(platform: PublishPlatform, role: AccountRole): AccountInfo {
  const id = randomUUID()
  const now = Date.now()
  const nickname = `${getPlatformDef(platform).name}账号`
  conn()
    .prepare(
      `INSERT INTO accounts (id, platform, nickname, role, status, created_at)
       VALUES (?, ?, ?, ?, 'logged_out', ?)`,
    )
    .run(id, platform, nickname, role, now)
  const account = getAccount(id)
  if (!account) throw new Error('创建账号失败')
  return account
}

export function updateAccount(
  id: string,
  patch: Partial<
    Pick<AccountInfo, 'nickname' | 'role' | 'status' | 'lastCheckedAt' | 'lastLoginAt'>
  >,
): AccountInfo | null {
  const current = getAccount(id)
  if (!current) return null
  const next = { ...current, ...patch }
  conn()
    .prepare(
      `UPDATE accounts SET nickname = ?, role = ?, status = ?, last_checked_at = ?, last_login_at = ?
       WHERE id = ?`,
    )
    .run(next.nickname, next.role, next.status, next.lastCheckedAt, next.lastLoginAt, id)
  return getAccount(id)
}

export function deleteAccount(id: string): void {
  conn().prepare('DELETE FROM accounts WHERE id = ?').run(id)
}

export function getSetting(key: string): string {
  const row = conn().prepare('SELECT value FROM settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined
  return row?.value ?? DEFAULT_SETTINGS[key] ?? ''
}

export function getSettings(): Record<string, string> {
  const rows = conn().prepare('SELECT key, value FROM settings').all() as Array<{
    key: string
    value: string
  }>
  const values: Record<string, string> = { ...DEFAULT_SETTINGS }
  for (const row of rows) values[row.key] = row.value
  return values
}

export function saveSettings(entries: Record<string, string>): void {
  const statement = conn().prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  )
  const transaction = conn().transaction((items: Array<[string, string]>) => {
    for (const [key, value] of items) statement.run(key, value)
  })
  transaction(Object.entries(entries))
}

export function getDraft(): DraftContent | null {
  const raw = getSetting('draft.current')
  if (!raw) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? (parsed as DraftContent) : null
  } catch {
    return null
  }
}

export function saveDraft(
  content: DraftContent,
  options: { draftId?: string; allowCreate?: boolean } = {},
): { taskId: string | null } {
  saveSettings({ 'draft.current': JSON.stringify(content) })
  // 当前正在编辑的草稿记录；显式传入优先，兼容旧调用时回退到设置里的链接。
  const draftId = options.draftId ?? getSetting('draft.taskId')
  const existing = draftId
    ? (conn().prepare('SELECT status, created_at FROM tasks WHERE id = ?').get(draftId) as
        | { status: string; created_at: number }
        | undefined)
    : undefined
  const linked = existing?.status === 'draft' ? existing : undefined
  if (!draftHasContent(content)) {
    // 内容清空了：只删除“这份”草稿记录，别的草稿不动。
    if (linked) deleteTask(draftId)
    saveSettings({ 'draft.taskId': '' })
    return { taskId: null }
  }
  // 提交之后内容没改时不再新建记录，避免重复草稿。
  if (!linked && options.allowCreate === false) {
    saveSettings({ 'draft.taskId': '' })
    return { taskId: null }
  }
  const selected = new Set(content.selectedAccountIds ?? [])
  const accounts = listAccounts().filter(account => selected.has(account.id))
  const now = Date.now()
  const taskId = linked ? draftId : randomUUID()
  saveTask({
    id: taskId,
    title: (content.title ?? '').trim() || '未命名草稿',
    platforms: orderedPlatforms(accounts.map(account => account.platform)),
    accountCount: accounts.length,
    status: 'draft',
    createdAt: linked?.created_at ?? now,
    updatedAt: now,
    targets: [],
    content,
  })
  saveSettings({ 'draft.taskId': taskId })
  return { taskId }
}

function draftHasContent(content: DraftContent): boolean {
  return Boolean(
    content.video ||
      content.script ||
      content.title?.trim() ||
      content.description?.trim() ||
      content.tags?.length ||
      Object.keys(content.covers ?? {}).length ||
      content.selectedAccountIds?.length,
  )
}

export function clearDraft(): void {
  const taskId = getSetting('draft.taskId')
  const existing = taskId
    ? (conn().prepare('SELECT status FROM tasks WHERE id = ?').get(taskId) as
        | { status: string }
        | undefined)
    : undefined
  if (existing?.status === 'draft') deleteTask(taskId)
  conn().prepare("DELETE FROM settings WHERE key = 'draft.current'").run()
  saveSettings({ 'draft.taskId': '' })
}

interface TaskRow {
  id: string
  title: string
  platforms_json: string
  account_count: number
  status: string
  targets_json: string
  content_json: string | null
  created_at: number
  updated_at: number
}

function toTask(row: TaskRow, withContent = false): TaskRecord {
  let platforms: PublishPlatform[] = []
  let targets: TaskRecord['targets'] = []
  try {
    platforms = JSON.parse(row.platforms_json) as PublishPlatform[]
  } catch {
    platforms = []
  }
  try {
    targets = JSON.parse(row.targets_json) as TaskRecord['targets']
  } catch {
    targets = []
  }
  const task: TaskRecord = {
    id: row.id,
    title: row.title,
    platforms,
    accountCount: row.account_count,
    status: row.status as TaskRecord['status'],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    targets,
  }
  if (withContent && row.content_json) {
    try {
      task.content = JSON.parse(row.content_json) as DraftContent
    } catch {
      task.content = null
    }
  }
  return task
}

export function saveTask(task: TaskRecord): void {
  conn()
    .prepare(
      `INSERT INTO tasks (id, title, platforms_json, account_count, status, targets_json, content_json, created_at, updated_at)
       VALUES (@id, @title, @platforms, @accountCount, @status, @targets, @content, @createdAt, @updatedAt)
       ON CONFLICT(id) DO UPDATE SET
         title = excluded.title,
         platforms_json = excluded.platforms_json,
         account_count = excluded.account_count,
         status = excluded.status,
         targets_json = excluded.targets_json,
         content_json = excluded.content_json,
         updated_at = excluded.updated_at`,
    )
    .run({
      id: task.id,
      title: task.title,
      platforms: JSON.stringify(task.platforms),
      accountCount: task.accountCount,
      status: task.status,
      targets: JSON.stringify(task.targets),
      content: task.content ? JSON.stringify(task.content) : null,
      createdAt: task.createdAt,
      updatedAt: task.updatedAt,
    })
}

export function listTasks(): TaskRecord[] {
  const rows = conn()
    .prepare('SELECT * FROM tasks ORDER BY updated_at DESC')
    .all() as TaskRow[]
  return rows.map(row => toTask(row))
}

export function getTask(id: string): TaskRecord | null {
  const row = conn().prepare('SELECT * FROM tasks WHERE id = ?').get(id) as TaskRow | undefined
  return row ? toTask(row, true) : null
}

export function deleteTask(id: string): void {
  conn().prepare('DELETE FROM tasks WHERE id = ?').run(id)
  if (getSetting('draft.taskId') === id) saveSettings({ 'draft.taskId': '' })
}
