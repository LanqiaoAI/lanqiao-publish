import { defineStore } from 'pinia'
import type {
  AccountInfo,
  AppInfo,
  BrowserInfo,
  CoverSource,
  CoverRatio,
  DraftContent,
  LoginProgressEvent,
  PageReadback,
  PublishEvent,
  PublishPlatform,
  TargetRunResult,
  TargetStatus,
  TaskRecord,
} from '@shared/types'
import {
  getPlatformDef,
  orderedPlatforms,
  requiredCoverRatios,
} from '@shared/platforms'
import { contentComplete, missingCovers } from '@shared/content'
import { COVER_RATIOS } from '@shared/constants'

export type AppView = 'workspace' | 'accounts' | 'tasks' | 'settings'

interface FillState {
  status: TargetStatus
  progress: number
  message: string
  url?: string
  readback?: PageReadback
  error?: string
  at?: number
}

interface LoginState {
  accountId: string
  platform: PublishPlatform
  busy: boolean
  message: string
  error?: string
}

export function emptyDraft(): DraftContent {
  return {
    video: null,
    script: null,
    title: '',
    description: '',
    tags: [],
    covers: {},
    overrides: {},
    selectedAccountIds: [],
  }
}

/** Parse a markdown/txt script into a title and a short description. */
export function extractFromScript(content: string): { title: string; description: string } {
  const lines = content.replace(/\r\n/g, '\n').split('\n')
  const heading = lines.find(line => /^#\s+\S/.test(line))
  const firstLine = lines.find(line => line.trim() && !/^#{1,6}\s/.test(line))
  const title = (heading ? heading.replace(/^#\s+/, '') : firstLine ?? '').trim()
  const body = lines.filter(line => !/^#{1,6}\s/.test(line)).join('\n')
  const paragraphs = body
    .split(/\n\s*\n/)
    .map(part =>
      part
        .replace(/^[>\-*+]\s+/gm, '')
        .replace(/[*_`]/g, '')
        .trim(),
    )
    .filter(Boolean)
  return {
    title: title.slice(0, 120),
    description: paragraphs.slice(0, 2).join('\n').slice(0, 500),
  }
}

let toastTimer: ReturnType<typeof setTimeout> | null = null
let saveTimer: ReturnType<typeof setTimeout> | null = null

export const usePublishStore = defineStore('publish', {
  state: () => ({
    ready: false,
    view: 'workspace' as AppView,
    step: 1 as number,
    accounts: [] as AccountInfo[],
    draft: emptyDraft(),
    checks: {} as Record<string, 'idle' | 'checking' | 'ok' | 'fail'>,
    checkingAll: false,
    fill: {} as Record<string, FillState>,
    filling: false,
    submitting: false,
    login: null as LoginState | null,
    tasks: [] as TaskRecord[],
    settings: {} as Record<string, string>,
    browser: null as BrowserInfo | null,
    appInfo: null as AppInfo | null,
    videoUrl: '',
    coverUrls: {} as Record<string, string>,
    coverSizes: {} as Record<string, { width: number; height: number }>,
    confirmOpen: false,
    confirmSelected: [] as string[],
    confirmAck: false,
    publishMode: 'now' as 'now' | 'schedule',
    publishAt: '',
    submitResult: null as TargetRunResult[] | null,
    submitAt: 0,
    lastTaskId: '',
    draftTaskId: '',
    contentRevision: 0,
    filledRevision: -1,
    submittedRevision: -1,
    toast: { message: '', kind: 'ok' as 'ok' | 'warn', id: 0 },
    taskQuery: '',
    taskFilter: 'all' as 'all' | 'active' | 'done' | 'failed',
  }),

  getters: {
    selectedAccounts(state): AccountInfo[] {
      const ids = new Set(state.draft.selectedAccountIds)
      return state.accounts.filter(account => ids.has(account.id))
    },
    selectedPlatforms(): PublishPlatform[] {
      return orderedPlatforms(this.selectedAccounts.map(account => account.platform))
    },
    selectedCount(): number {
      return this.selectedAccounts.length
    },
    accountsOf(state) {
      return (platform: PublishPlatform): AccountInfo[] =>
        state.accounts.filter(account => account.platform === platform)
    },
    checksOf(state) {
      return (accountId: string): 'idle' | 'checking' | 'ok' | 'fail' =>
        state.checks[accountId] ?? 'idle'
    },
    loginFresh(): boolean {
      const list = this.selectedAccounts
      return list.length > 0 && list.every(account => this.checks[account.id] === 'ok')
    },
    needsCheck(): boolean {
      return this.selectedAccounts.length > 0 && !this.loginFresh
    },
    strictest(): { name: string; limit: number } {
      const platforms = this.selectedPlatforms
      if (platforms.length === 0) return { name: '视频号', limit: 16 }
      return platforms
        .map(platform => getPlatformDef(platform))
        .reduce((min, item) => (item.titleLimit < min.limit ? { name: item.name, limit: item.titleLimit } : min), {
          name: getPlatformDef(platforms[0]).name,
          limit: getPlatformDef(platforms[0]).titleLimit,
        })
    },
    requiredRatios(): CoverRatio[] {
      return requiredCoverRatios(this.selectedPlatforms)
    },
    platformsUsingRatio() {
      return (ratio: CoverRatio): PublishPlatform[] =>
        this.selectedPlatforms.filter(platform => getPlatformDef(platform).coverRatios.includes(ratio))
    },
    missingCovers(): Array<{ platform: PublishPlatform; ratio: CoverRatio }> {
      return missingCovers(this.draft, this.selectedPlatforms)
    },
    contentComplete(): boolean {
      return contentComplete(this.draft)
    },
    fillStatusOf() {
      return (accountId: string): TargetStatus => this.fill[accountId]?.status ?? 'idle'
    },
    hasFilled(): boolean {
      return this.selectedAccounts.some(account => this.fill[account.id]?.status === 'filled')
    },
    allFilled(): boolean {
      const list = this.selectedAccounts
      return list.length > 0 && list.every(account => this.fill[account.id]?.status === 'filled')
    },
    allDone(): boolean {
      const list = this.selectedAccounts
      return (
        list.length > 0 &&
        list.every(account => ['published', 'manual'].includes(this.fill[account.id]?.status ?? ''))
      )
    },
    fillStale(): boolean {
      if (this.filledRevision < 0) return false
      return this.filledRevision !== this.contentRevision
    },
    taskBadge(): number {
      return this.tasks.filter(task => task.status !== 'published').length
    },
    filteredTasks(state): TaskRecord[] {
      const keyword = state.taskQuery.trim().toLowerCase()
      return state.tasks.filter(task => {
        if (keyword) {
          const haystack = `${task.title} ${task.id} ${task.platforms.join(' ')}`.toLowerCase()
          if (!haystack.includes(keyword)) return false
        }
        if (state.taskFilter === 'active' && !['draft', 'filled', 'partial'].includes(task.status)) return false
        if (state.taskFilter === 'done' && task.status !== 'published') return false
        if (state.taskFilter === 'failed' && task.status !== 'failed' && task.status !== 'partial') return false
        return true
      })
    },
  },

  actions: {
    showToast(message: string, kind: 'ok' | 'warn' = 'ok'): void {
      if (toastTimer) clearTimeout(toastTimer)
      this.toast = { message, kind, id: Date.now() }
      toastTimer = setTimeout(() => {
        if (this.toast.id) this.toast = { ...this.toast, message: '' }
      }, 2800)
    },

    async bootstrap(): Promise<void> {
      const [appInfo, accounts, draft, tasks, settings] = await Promise.all([
        window.api.app.getInfo(),
        window.api.accounts.list(),
        window.api.draft.get(),
        window.api.tasks.list(),
        window.api.settings.getAll(),
      ])
      this.appInfo = appInfo
      this.accounts = accounts
      this.tasks = tasks
      this.settings = settings
      this.draftTaskId = settings['draft.taskId'] ?? ''
      const linkedDraft = tasks.some(
        task => task.id === this.draftTaskId && task.status === 'draft',
      )
      if (!linkedDraft) {
        this.draftTaskId = ''
      }
      // 有草稿记录时，以记录里的内容为准（记录是这份草稿的完整存档）；
      // 没有记录则是“新建发布”，不默认选中任何账号。
      let restored = draft ?? emptyDraft()
      if (linkedDraft) {
        const task = await window.api.tasks.get(this.draftTaskId)
        if (task?.content) restored = task.content
      }
      this.draft = {
        ...emptyDraft(),
        ...restored,
        tags: Array.isArray(restored.tags) ? restored.tags : [],
        covers: restored.covers ?? {},
        overrides: restored.overrides ?? {},
        selectedAccountIds:
          linkedDraft && Array.isArray(restored.selectedAccountIds)
            ? [...restored.selectedAccountIds]
            : [],
      }
      try {
        this.browser = await window.api.settings.detectBrowser()
      } catch {
        this.browser = null
      }
      await this.refreshMediaUrls()
      this.ready = true
    },

    bindEvents(): void {
      window.api.publish.onEvent(event => this.applyPublishEvent(event))
      window.api.accounts.onProgress(event => this.applyLoginEvent(event))
    },

    applyLoginEvent(event: LoginProgressEvent): void {
      if (event.account) this.replaceAccount(event.account)
      if (this.login && this.login.accountId === event.accountId) {
        this.login.message = event.message
        if (event.account) {
          this.checks[event.accountId] = 'ok'
          this.login = null
        }
      }
    },

    applyPublishEvent(event: PublishEvent): void {
      const current: FillState =
        this.fill[event.accountId] ?? { status: 'idle', progress: 0, message: '' }
      this.fill[event.accountId] = {
        ...current,
        status: event.targetStatus ?? current.status,
        progress: event.progress ?? current.progress,
        message: event.message,
        url: event.resultUrl ?? current.url,
        readback: event.readback ?? current.readback,
        error: event.error,
      }
    },

    replaceAccount(account: AccountInfo): void {
      const index = this.accounts.findIndex(item => item.id === account.id)
      if (index >= 0) this.accounts[index] = account
      else this.accounts.push(account)
    },

    async loadAccounts(): Promise<void> {
      this.accounts = await window.api.accounts.list()
    },

    async loadTasks(): Promise<void> {
      this.tasks = await window.api.tasks.list()
    },

    async refreshMediaUrls(): Promise<void> {
      const video = this.draft.video
      if (video) {
        try {
          this.videoUrl = await window.api.media.url(video.path)
        } catch {
          this.videoUrl = ''
        }
      } else {
        this.videoUrl = ''
      }
      const urls: Record<string, string> = {}
      for (const ratio of COVER_RATIOS) {
        const cover = this.draft.covers[ratio.id]
        if (!cover) continue
        try {
          urls[ratio.id] = await window.api.media.url(cover.path)
        } catch {
          // Missing file: the UI shows "未选择" rather than a broken image.
        }
      }
      this.coverUrls = urls
    },

    scheduleSave(): void {
      if (saveTimer) clearTimeout(saveTimer)
      saveTimer = setTimeout(() => {
        void this.saveDraftNow(this.contentRevision !== this.submittedRevision)
      }, 600)
    },

    async saveDraftNow(allowCreate = true): Promise<string | null> {
      const result = await window.api.draft.save(this.plainDraft(), {
        draftId: this.draftTaskId,
        allowCreate,
      })
      this.draftTaskId = result?.taskId ?? ''
      await this.loadTasks()
      return this.draftTaskId
    },

    plainDraft(): DraftContent {
      return JSON.parse(JSON.stringify(this.draft)) as DraftContent
    },

    touchDraft(): void {
      this.contentRevision += 1
      this.scheduleSave()
    },

    resetChecks(): void {
      this.checks = {}
    },

    setStep(step: number): void {
      this.step = Math.min(4, Math.max(1, step))
    },

    togglePlatform(platform: PublishPlatform): void {
      const list = this.accountsOf(platform)
      if (list.length === 0) {
        void this.addAccount(platform)
        return
      }
      const chosen = new Set(this.draft.selectedAccountIds)
      const all = list.every(account => chosen.has(account.id))
      for (const account of list) {
        if (all) chosen.delete(account.id)
        else chosen.add(account.id)
      }
      this.draft.selectedAccountIds = [...chosen]
      this.resetChecks()
      this.resetFill()
    },

    toggleAccount(accountId: string): void {
      const chosen = new Set(this.draft.selectedAccountIds)
      if (chosen.has(accountId)) chosen.delete(accountId)
      else chosen.add(accountId)
      this.draft.selectedAccountIds = [...chosen]
      this.resetChecks()
      this.resetFill()
    },

    selectAll(): void {
      const all = this.accounts.length > 0 && this.accounts.every(account =>
        this.draft.selectedAccountIds.includes(account.id),
      )
      this.draft.selectedAccountIds = all ? [] : this.accounts.map(account => account.id)
      this.resetChecks()
      this.resetFill()
    },

    async addAccount(platform: PublishPlatform): Promise<void> {
      const role = this.accountsOf(platform).length > 0 ? 'sub' : 'main'
      try {
        const account = await window.api.accounts.create({ platform, role })
        this.accounts.push(account)
        if (!this.draft.selectedAccountIds.includes(account.id)) {
          this.draft.selectedAccountIds.push(account.id)
        }
        this.resetChecks()
        this.resetFill()
        await this.startLogin(account.id)
      } catch (error) {
        this.showToast(error instanceof Error ? error.message : String(error), 'warn')
      }
    },

    async removeAccount(accountId: string): Promise<void> {
      const account = this.accounts.find(item => item.id === accountId)
      if (!account) return
      try {
        await window.api.accounts.remove(accountId)
        this.accounts = this.accounts.filter(item => item.id !== accountId)
        this.draft.selectedAccountIds = this.draft.selectedAccountIds.filter(id => id !== accountId)
        delete this.checks[accountId]
        delete this.fill[accountId]
        if (this.login?.accountId === accountId) this.login = null
        this.showToast(`已移除 ${account.nickname}`)
      } catch (error) {
        this.showToast(error instanceof Error ? error.message : String(error), 'warn')
      }
    },

    async startLogin(accountId: string): Promise<void> {
      const account = this.accounts.find(item => item.id === accountId)
      if (!account) return
      this.login = {
        accountId,
        platform: account.platform,
        busy: true,
        message: '正在打开浏览器窗口…',
      }
      try {
        const result = await window.api.accounts.login(accountId)
        if (result.ok) {
          this.replaceAccount(result.data)
          this.checks[accountId] = 'ok'
          this.login = null
          this.showToast(`${result.data.nickname} 登录成功`)
        } else if (this.login) {
          this.login.busy = false
          this.login.error = result.error === 'CANCELLED' ? '已取消登录' : result.error
        }
      } catch (error) {
        if (this.login) {
          this.login.busy = false
          this.login.error = error instanceof Error ? error.message : String(error)
        }
      }
    },

    closeLogin(): void {
      void window.api.accounts.cancelLogin()
      this.login = null
    },

    async checkAccount(accountId: string): Promise<boolean> {
      this.checks[accountId] = 'checking'
      try {
        const result = await window.api.accounts.check(accountId)
        if (result.ok) {
          this.replaceAccount(result.data)
          this.checks[accountId] = 'ok'
          return true
        }
        this.checks[accountId] = 'fail'
        this.showToast(result.error, 'warn')
        await this.loadAccounts()
        return false
      } catch (error) {
        this.checks[accountId] = 'fail'
        this.showToast(error instanceof Error ? error.message : String(error), 'warn')
        return false
      }
    },

    async checkAll(): Promise<void> {
      const list = [...this.selectedAccounts]
      if (list.length === 0) return
      this.checkingAll = true
      try {
        for (const account of list) {
          if (this.checks[account.id] === 'checking') continue
          await this.checkAccount(account.id)
        }
      } finally {
        this.checkingAll = false
        await this.loadAccounts()
      }
    },

    async checkAllAccounts(): Promise<void> {
      if (this.accounts.length === 0) return
      this.checkingAll = true
      try {
        for (const account of [...this.accounts]) {
          await this.checkAccount(account.id)
        }
      } finally {
        this.checkingAll = false
      }
    },

    async pickVideo(): Promise<void> {
      try {
        const video = await window.api.media.pickVideo()
        if (!video) return
        this.draft.video = video
        this.videoUrl = await window.api.media.url(video.path)
        this.resetFill()
        this.touchDraft()
      } catch (error) {
        this.showToast(error instanceof Error ? error.message : String(error), 'warn')
      }
    },

    async pickScript(): Promise<void> {
      try {
        const script = await window.api.media.pickScript()
        if (!script) return
        const extracted = extractFromScript(script.content)
        this.draft.script = script
        if (extracted.title) this.draft.title = extracted.title
        if (extracted.description) this.draft.description = extracted.description
        this.showToast('已从文稿提取标题与简介')
        this.touchDraft()
      } catch (error) {
        this.showToast(error instanceof Error ? error.message : String(error), 'warn')
      }
    },

    extractSummary(): void {
      if (!this.draft.script) {
        this.showToast('请先选择本地文稿', 'warn')
        return
      }
      const extracted = extractFromScript(this.draft.script.content)
      if (!extracted.description) {
        this.showToast('没有从文稿中找到可用段落', 'warn')
        return
      }
      this.draft.description = extracted.description
      this.showToast('已从文稿提取简介')
      this.touchDraft()
    },

    async pickCover(ratio: CoverRatio): Promise<void> {
      try {
        const cover = await window.api.media.pickCover(ratio)
        if (!cover) return
        this.draft.covers[ratio] = cover
        this.coverUrls[ratio] = await window.api.media.url(cover.path)
        delete this.coverSizes[ratio]
        this.resetFill()
        this.touchDraft()
      } catch (error) {
        this.showToast(error instanceof Error ? error.message : String(error), 'warn')
      }
    },

    removeCover(ratio: CoverRatio): void {
      delete this.draft.covers[ratio]
      delete this.coverUrls[ratio]
      delete this.coverSizes[ratio]
      this.resetFill()
      this.touchDraft()
    },

    setCoverSize(ratio: CoverRatio, width: number, height: number): void {
      this.coverSizes[ratio] = { width, height }
    },

    addTag(text: string): void {
      const parts = text
        .split(/[,，#\n]+/)
        .map(part => part.trim().replace(/^#+/, ''))
        .filter(Boolean)
      if (parts.length === 0) return
      const next = [...this.draft.tags]
      for (const part of parts) {
        if (!next.includes(part) && next.length < 20) next.push(part)
      }
      this.draft.tags = next
      this.touchDraft()
    },

    removeTag(tag: string): void {
      this.draft.tags = this.draft.tags.filter(item => item !== tag)
      this.touchDraft()
    },

    ensureOverride(platform: PublishPlatform): void {
      if (!this.draft.overrides[platform]) {
        this.draft.overrides[platform] = { title: '', description: '' }
      }
    },

    resetFill(): void {
      this.fill = {}
      this.filledRevision = -1
      this.submitResult = null
    },

    async fillPages(): Promise<void> {
      if (!this.loginFresh) {
        this.showToast('请先完成所选账号的登录检查', 'warn')
        this.setStep(2)
        return
      }
      if (!this.contentComplete) {
        this.showToast('请先选择本地视频并填写标题', 'warn')
        return
      }
      const list = this.selectedAccounts
      if (list.length === 0) {
        this.showToast('请至少选择一个发布账号', 'warn')
        return
      }
      this.setStep(4)
      this.filling = true
      const startRevision = this.contentRevision
      this.fill = {}
      for (const account of list) {
        this.fill[account.id] = { status: 'filling', progress: 0, message: '准备中…' }
      }
      try {
        const result = await window.api.publish.fill({
          content: this.plainDraft(),
          accountIds: list.map(account => account.id),
        })
        if (!result.ok) {
          this.showToast(result.error, 'warn')
          for (const account of list) {
            this.fill[account.id] = {
              status: 'failed',
              progress: 0,
              message: result.error,
              error: result.error,
            }
          }
          return
        }
        for (const item of result.data) {
          this.fill[item.accountId] = {
            status: item.status,
            progress: 100,
            message: item.message,
            url: item.url,
            readback: item.readback,
            error: item.error,
            at: Date.now(),
          }
        }
        this.filledRevision = startRevision
        const failed = result.data.filter(item => item.status === 'failed')
        this.showToast(
          failed.length
            ? `${result.data.length - failed.length} 个账号已填写，${failed.length} 个失败`
            : `已在真实页面填写 ${result.data.length} 个账号，请复核后确认发布`,
          failed.length ? 'warn' : 'ok',
        )
      } catch (error) {
        this.showToast(error instanceof Error ? error.message : String(error), 'warn')
      } finally {
        this.filling = false
      }
    },

    openConfirm(): void {
      const pending = this.selectedAccounts.filter(
        account => !['published', 'manual'].includes(this.fill[account.id]?.status ?? 'idle'),
      )
      const base = pending.length > 0 ? pending : this.selectedAccounts
      this.confirmSelected = base.map(account => account.id)
      this.confirmAck = false
      this.publishMode = 'now'
      const date = new Date(Date.now() + 30 * 60_000)
      const pad = (value: number): string => String(value).padStart(2, '0')
      this.publishAt = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
      this.confirmOpen = true
    },

    closeConfirm(): void {
      if (this.submitting) return
      this.confirmOpen = false
    },

    async submitPublish(): Promise<void> {
      if (this.publishMode !== 'now') {
        this.showToast('定时发布尚未接入，本轮仅支持立即发布', 'warn')
        return
      }
      if (!this.confirmAck || this.confirmSelected.length === 0) return
      this.submitting = true
      const submittedRevision = this.contentRevision
      try {
        const result = await window.api.publish.submit({
          content: this.plainDraft(),
          accountIds: [...this.confirmSelected],
          mode: 'now',
        })
        if (!result.ok) {
          this.showToast(result.error, 'warn')
          return
        }
        this.submittedRevision = submittedRevision
        for (const item of result.data) {
          this.fill[item.accountId] = {
            status: item.status,
            progress: 100,
            message: item.message,
            url: item.url,
            readback: item.readback,
            error: item.error,
            at: Date.now(),
          }
        }
        this.submitResult = result.data
        this.submitAt = Date.now()
        this.lastTaskId = ''
        this.confirmOpen = false
        // 提交成功后，草稿记录由正式任务记录取代。
        if (this.tasks.some(task => task.id === this.draftTaskId && task.status === 'draft')) {
          try {
            await window.api.tasks.remove(this.draftTaskId)
          } catch {
            // 草稿记录已被移除时忽略
          }
        }
        this.draftTaskId = ''
        await this.loadTasks()
        const ok = result.data.filter(item => item.status === 'published' || item.status === 'manual')
        const failed = result.data.filter(item => item.status === 'failed')
        this.showToast(
          failed.length
            ? `${ok.length} 个账号已提交，${failed.length} 个失败`
            : `${ok.length} 个账号已提交发布`,
          failed.length ? 'warn' : 'ok',
        )
      } catch (error) {
        this.showToast(error instanceof Error ? error.message : String(error), 'warn')
      } finally {
        this.submitting = false
      }
    },

    async markManual(accountId: string): Promise<void> {
      try {
        await window.api.publish.markManual(accountId)
        this.fill[accountId] = {
          ...(this.fill[accountId] ?? { progress: 100, message: '' }),
          status: 'manual',
          progress: 100,
          message: '已在浏览器中手动发表',
          at: Date.now(),
        }
        this.showToast('已标记为手动发表')
      } catch (error) {
        this.showToast(error instanceof Error ? error.message : String(error), 'warn')
      }
    },

    async openPage(accountId: string): Promise<void> {
      const result = await window.api.publish.openPage(accountId)
      if (!result.ok) this.showToast(result.error, 'warn')
    },

    async openManagePage(accountId: string): Promise<void> {
      const result = await window.api.publish.openManagePage(accountId)
      if (!result.ok) this.showToast(result.error, 'warn')
    },

    async saveDraft(): Promise<void> {
      try {
        // 提交之后内容没再改动时，不再重复生成一条草稿记录。
        const taskId = await this.saveDraftNow(this.contentRevision !== this.submittedRevision)
        this.showToast(taskId ? '草稿已保存，可在任务记录中继续编辑' : '草稿已保存')
      } catch (error) {
        this.showToast(error instanceof Error ? error.message : String(error), 'warn')
      }
    },

    async detectBrowser(path?: string): Promise<void> {
      try {
        this.browser = await window.api.settings.detectBrowser(path)
        this.showToast(`已检测到 ${this.browser.kind}`)
      } catch (error) {
        this.browser = null
        this.showToast(error instanceof Error ? error.message : String(error), 'warn')
      }
    },

    async saveSettings(entries: Record<string, string>): Promise<void> {
      try {
        await window.api.settings.save(entries)
        this.settings = { ...this.settings, ...entries }
        this.showToast('设置已保存')
      } catch (error) {
        this.showToast(error instanceof Error ? error.message : String(error), 'warn')
      }
    },

    async newPublication(): Promise<void> {
      // 先把当前正在编辑的内容留在自己的草稿记录里，再开一份全新的空白草稿。
      await this.saveDraftNow(this.contentRevision !== this.submittedRevision)
      this.draftTaskId = ''
      this.draft = emptyDraft()
      this.checks = {}
      this.fill = {}
      this.submitResult = null
      this.filledRevision = -1
      this.contentRevision = 0
      this.submittedRevision = -1
      this.step = 1
      this.view = 'workspace'
      this.videoUrl = ''
      this.coverUrls = {}
      this.coverSizes = {}
      await this.saveDraftNow(false)
    },

    async resumeDraft(taskId: string): Promise<void> {
      // 切换草稿前先把当前编辑的内容落盘，避免丢失；也保证读到的是最新内容。
      await this.saveDraftNow(this.contentRevision !== this.submittedRevision)
      const task = await window.api.tasks.get(taskId)
      if (!task || task.status !== 'draft' || !task.content) {
        this.showToast('这条草稿的内容不完整，无法恢复', 'warn')
        return
      }
      const content = task.content
      this.draft = {
        ...emptyDraft(),
        ...content,
        tags: Array.isArray(content.tags) ? content.tags : [],
        covers: content.covers ?? {},
        overrides: content.overrides ?? {},
        selectedAccountIds: Array.isArray(content.selectedAccountIds)
          ? [...content.selectedAccountIds]
          : [],
      }
      this.draftTaskId = task.id
      this.contentRevision = 0
      this.submittedRevision = -1
      this.checks = {}
      this.fill = {}
      this.filledRevision = -1
      this.submitResult = null
      this.coverSizes = {}
      this.step = 1
      this.view = 'workspace'
      await this.saveDraftNow(false)
      await this.refreshMediaUrls()
      const scroll = document.querySelector('.scroll')
      if (scroll) scroll.scrollTop = 0
    },

    async deleteTask(taskId: string): Promise<void> {
      try {
        await window.api.tasks.remove(taskId)
        if (this.draftTaskId === taskId) {
          // 删除的是当前正在编辑的草稿：工作副本一并清空，避免下次编辑又把它“复活”。
          this.draftTaskId = ''
          this.draft = emptyDraft()
          this.checks = {}
          this.fill = {}
          this.filledRevision = -1
          this.contentRevision = 0
          this.submittedRevision = -1
          this.videoUrl = ''
          this.coverUrls = {}
          this.coverSizes = {}
          await this.saveDraftNow(false)
        }
        await this.loadTasks()
        this.showToast('已删除任务记录')
      } catch (error) {
        this.showToast(error instanceof Error ? error.message : String(error), 'warn')
      }
    },
  },
})
