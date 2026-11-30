export type PublishPlatform = 'douyin' | 'kuaishou' | 'shipin' | 'xiaohongshu' | 'bilibili'

/** Sentinel message used to distinguish user cancellation from a real failure. */
export const CANCELLED_ERROR = 'CANCELLED'

export type CoverRatio = '3:4' | '4:3' | '16:9'

export type AccountRole = 'main' | 'sub'

export type AccountStatus = 'active' | 'logged_out' | 'expired'

export interface AccountInfo {
  id: string
  platform: PublishPlatform
  nickname: string
  role: AccountRole
  status: AccountStatus
  lastCheckedAt: number | null
  lastLoginAt: number | null
  createdAt: number
}

export interface VideoSource {
  path: string
  name: string
  size: number
}

export interface ScriptSource {
  path: string
  name: string
  content: string
}

export interface CoverSource {
  path: string
  name: string
  size: number
}

export interface PlatformOverride {
  title: string
  description: string
}

export interface DraftContent {
  video: VideoSource | null
  script: ScriptSource | null
  title: string
  description: string
  tags: string[]
  covers: Partial<Record<CoverRatio, CoverSource>>
  overrides: Partial<Record<PublishPlatform, PlatformOverride>>
  selectedAccountIds: string[]
}

export type TargetStatus =
  | 'idle'
  | 'filling'
  | 'filled'
  | 'publishing'
  | 'published'
  | 'manual'
  | 'failed'

/** Outcome reported by a platform flow. */
export type PublishStatus =
  | 'success'
  | 'verification_required'
  | 'manual_pending'
  | 'published'
  | 'scheduled'
  | 'failed'

export type PublishStage =
  | 'preparing'
  | 'uploading'
  | 'processing'
  | 'filling'
  | 'verifying'
  | 'waiting'
  | 'publishing'
  | 'done'
  | 'failed'

export interface PageReadback {
  url: string
  title: string
  descriptionLength: number
  tagCount: number
  readAt: number
}

export interface PublishEvent {
  phase: 'fill' | 'submit'
  accountId: string
  platform: PublishPlatform
  stage: PublishStage
  message: string
  progress?: number
  targetStatus?: TargetStatus
  readback?: PageReadback
  resultUrl?: string
  error?: string
}

export interface TargetRunResult {
  accountId: string
  platform: PublishPlatform
  status: TargetStatus
  message: string
  url?: string
  readback?: PageReadback
  error?: string
}

export interface FillRequest {
  content: DraftContent
  accountIds: string[]
}

export interface SubmitRequest {
  content: DraftContent
  accountIds: string[]
  mode: 'now'
}

export interface LoginProgressEvent {
  accountId: string
  message: string
  done?: boolean
  account?: AccountInfo
  error?: string
}

export interface BrowserInfo {
  path: string
  kind: 'chrome' | 'edge' | 'chromium' | 'brave'
  source: 'configured' | 'detected'
}

export interface AppInfo {
  version: string
  platform: string
  userData: string
}

export type IpcResult<T> = { ok: true; data: T } | { ok: false; error: string }

export interface TaskTargetRecord {
  accountId: string
  platform: PublishPlatform
  nickname: string
  role: AccountRole
  status: TargetStatus
  at: number | null
  url?: string
  error?: string
}

export interface TaskRecord {
  id: string
  title: string
  platforms: PublishPlatform[]
  accountCount: number
  status: 'draft' | 'filled' | 'published' | 'partial' | 'failed'
  createdAt: number
  updatedAt: number
  targets: TaskTargetRecord[]
  /** 草稿记录的完整内容；列表接口不返回，按需 tasks.get 读取。 */
  content?: DraftContent | null
}

export interface Api {
  app: {
    getInfo(): Promise<AppInfo>
  }
  accounts: {
    list(): Promise<AccountInfo[]>
    create(input: { platform: PublishPlatform; role: AccountRole }): Promise<AccountInfo>
    remove(id: string): Promise<void>
    login(id: string): Promise<IpcResult<AccountInfo>>
    check(id: string): Promise<IpcResult<AccountInfo>>
    cancelLogin(): Promise<void>
    onProgress(callback: (event: LoginProgressEvent) => void): () => void
  }
  media: {
    pickVideo(): Promise<VideoSource | null>
    pickScript(): Promise<ScriptSource | null>
    pickCover(ratio: CoverRatio): Promise<CoverSource | null>
    url(path: string): Promise<string>
  }
  draft: {
    get(): Promise<DraftContent | null>
    save(
      content: DraftContent,
      options?: { draftId?: string; allowCreate?: boolean },
    ): Promise<{ taskId: string | null }>
    clear(): Promise<void>
  }
  publish: {
    fill(request: FillRequest): Promise<IpcResult<TargetRunResult[]>>
    submit(request: SubmitRequest): Promise<IpcResult<TargetRunResult[]>>
    cancel(): Promise<void>
    markManual(accountId: string): Promise<void>
    openPage(accountId: string): Promise<IpcResult<void>>
    openManagePage(accountId: string): Promise<IpcResult<void>>
    onEvent(callback: (event: PublishEvent) => void): () => void
  }
  tasks: {
    list(): Promise<TaskRecord[]>
    get(id: string): Promise<TaskRecord | null>
    remove(id: string): Promise<void>
  }
  settings: {
    getAll(): Promise<Record<string, string>>
    save(entries: Record<string, string>): Promise<void>
    detectBrowser(path?: string): Promise<BrowserInfo>
  }
}
