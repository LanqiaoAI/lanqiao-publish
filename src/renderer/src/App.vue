<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { usePublishStore } from './stores/publish'
import { formatClock } from './utils/format'
import Icon from './components/Icon.vue'
import PublishView from './views/PublishView.vue'
import AccountsView from './views/AccountsView.vue'
import TasksView from './views/TasksView.vue'
import SettingsView from './views/SettingsView.vue'
import LoginModal from './components/LoginModal.vue'
import ConfirmModal from './components/ConfirmModal.vue'

const store = usePublishStore()
const clock = ref(formatClock(Date.now()))
let clockTimer: ReturnType<typeof setInterval> | null = null

const VIEW_META: Record<string, { crumb: string }> = {
  workspace: { crumb: '新建发布' },
  accounts: { crumb: '账号管理' },
  tasks: { crumb: '任务记录' },
  settings: { crumb: '设置与环境检查' },
}

const crumb = computed(() => VIEW_META[store.view]?.crumb ?? '新建发布')
const browserLabel = computed(() => {
  if (!store.browser) return 'BROWSER MISSING'
  const kind = store.browser.kind === 'chrome' ? 'CHROME' : store.browser.kind.toUpperCase()
  return `${kind} READY`
})

function go(view: typeof store.view): void {
  store.view = view
  if (view === 'tasks') void store.loadTasks()
}

onMounted(async () => {
  await store.bootstrap()
  store.bindEvents()
  watch(
    () => store.draft,
    () => store.touchDraft(),
    { deep: true },
  )
  clockTimer = setInterval(() => {
    clock.value = formatClock(Date.now())
  }, 60_000)
})

onUnmounted(() => {
  if (clockTimer) clearInterval(clockTimer)
})
</script>

<template>
  <svg class="sprite" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
    <symbol id="i-plus" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" /></symbol>
    <symbol id="i-check" viewBox="0 0 24 24"><path d="m5 12 4.5 4.5L19 7" /></symbol>
    <symbol id="i-x" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18" /></symbol>
    <symbol id="i-user" viewBox="0 0 24 24"><circle cx="12" cy="8" r="3.5" /><path d="M4.5 21c.4-4 3.5-6 7.5-6s7.1 2 7.5 6" /></symbol>
    <symbol id="i-users" viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.2" /><path d="M2.8 20c.3-3.6 2.8-5.4 6.2-5.4s5.9 1.8 6.2 5.4" /><path d="M16 5.2a3.2 3.2 0 0 1 0 6.2M17.6 14.9c2.2.4 3.5 2 3.7 4.6" /></symbol>
    <symbol id="i-list" viewBox="0 0 24 24"><path d="M8 6h12M8 12h12M8 18h12" /><circle cx="4" cy="6" r=".8" fill="currentColor" stroke="none" /><circle cx="4" cy="12" r=".8" fill="currentColor" stroke="none" /><circle cx="4" cy="18" r=".8" fill="currentColor" stroke="none" /></symbol>
    <symbol id="i-sliders" viewBox="0 0 24 24"><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="8" cy="17" r="2" /></symbol>
    <symbol id="i-clock" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" /><path d="M12 7v5l3 2" /></symbol>
    <symbol id="i-chevron-down" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6" /></symbol>
    <symbol id="i-chevron-up" viewBox="0 0 24 24"><path d="m6 15 6-6 6 6" /></symbol>
    <symbol id="i-chevron-right" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6" /></symbol>
    <symbol id="i-external" viewBox="0 0 24 24"><path d="M14 5h5v5M19 5l-8 8" /><path d="M19 14v4a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 18V7a1.5 1.5 0 0 1 1.5-1.5H10" /></symbol>
    <symbol id="i-play" viewBox="0 0 24 24"><path d="M8 5v14l11-7z" fill="currentColor" stroke="none" /></symbol>
    <symbol id="i-video" viewBox="0 0 24 24"><rect x="3" y="6" width="13" height="12" rx="2" /><path d="m16 10 5-2.5v9L16 14" /></symbol>
    <symbol id="i-image" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="8.5" cy="9.5" r="1.5" /><path d="m21 16-5-5L5 20" /></symbol>
    <symbol id="i-folder" viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></symbol>
    <symbol id="i-file-text" viewBox="0 0 24 24"><path d="M5 3h9l5 5v13H5z" /><path d="M14 3v5h5M8 12h8M8 16h6" /></symbol>
    <symbol id="i-sparkles" viewBox="0 0 24 24"><path d="m12 3 1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6zM18.5 14l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z" /></symbol>
    <symbol id="i-refresh" viewBox="0 0 24 24"><path d="M20 11a8 8 0 0 0-14.9-3M4 5v4h4M4 13a8 8 0 0 0 14.9 3M20 19v-4h-4" /></symbol>
    <symbol id="i-shield" viewBox="0 0 24 24"><path d="M12 3 5 6v5c0 4.6 3 8.2 7 10 4-1.8 7-5.4 7-10V6z" /><path d="m9 12 2 2 4-4" /></symbol>
    <symbol id="i-alert" viewBox="0 0 24 24"><path d="M12 4 3 20h18z" /><path d="M12 9v5M12 17.2v.1" /></symbol>
    <symbol id="i-info" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5M12 8v.1" /></symbol>
    <symbol id="i-calendar" viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15.5" rx="2" /><path d="M8 3v4M16 3v4M3.5 10h17" /></symbol>
    <symbol id="i-copy" viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" /></symbol>
    <symbol id="i-arrow-right" viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6" /></symbol>
    <symbol id="i-arrow-left" viewBox="0 0 24 24"><path d="M19 12H5M11 6l-6 6 6 6" /></symbol>
    <symbol id="i-trash" viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5" /></symbol>
    <symbol id="i-lock" viewBox="0 0 24 24"><rect x="4.5" y="10" width="15" height="10" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></symbol>
    <symbol id="i-monitor" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="13" rx="2" /><path d="M8 21h8M12 17v4" /></symbol>
    <symbol id="i-search" viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.5 15.5 5 5" /></symbol>
    <symbol id="i-upload" viewBox="0 0 24 24"><path d="M12 16V4M7 9l5-5 5 5" /><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" /></symbol>
    <symbol id="i-eye" viewBox="0 0 24 24"><path d="M2.5 12S6 6.5 12 6.5 21.5 12 21.5 12 18 17.5 12 17.5 2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="2.5" /></symbol>
  </svg>

  <div class="app">
    <aside class="sidebar">
      <div class="brand">
        <div class="brand-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24"><path d="M7 17 17 7M8 7h9v9" /></svg>
        </div>
        <div class="brand-copy">
          <div class="brand-name">澜桥发布工作台</div>
          <div class="brand-sub">LOCAL PUBLISHING STUDIO</div>
        </div>
      </div>

      <div class="side-label">工作空间</div>
      <nav class="side-nav" aria-label="主导航">
        <button class="side-item" :class="{ active: store.view === 'workspace' }" type="button" title="新建发布" @click="go('workspace')">
          <Icon name="plus" /><span>新建发布</span>
        </button>
        <button class="side-item" :class="{ active: store.view === 'accounts' }" type="button" title="账号管理" @click="go('accounts')">
          <Icon name="users" /><span>账号管理</span>
        </button>
        <button class="side-item" :class="{ active: store.view === 'tasks' }" type="button" title="任务记录" @click="go('tasks')">
          <Icon name="list" /><span>任务记录</span><span v-if="store.taskBadge" class="side-badge">{{ store.taskBadge }}</span>
        </button>
        <div class="side-sep"></div>
        <button class="side-item" :class="{ active: store.view === 'settings' }" type="button" title="设置与环境检查" @click="go('settings')">
          <Icon name="sliders" /><span>设置与环境检查</span>
        </button>
      </nav>

      <div class="side-bottom">
        <div class="local-head"><span class="local-sq"></span>本地工作空间</div>
        <p class="local-copy">素材与账号保存在这台电脑<br />发布前由你亲自确认</p>
        <div class="local-status"><i></i><span>{{ browserLabel }} · {{ clock }}</span></div>
      </div>
    </aside>

    <main class="main">
      <header class="topbar">
        <div class="crumbs">
          <span>工作空间</span><span class="crumb-sep">/</span><strong>{{ crumb }}</strong>
        </div>
        <div class="top-meta">
          <span class="live-dot"></span><span class="top-meta-label">本机运行</span>
          <span class="top-divider"></span>
          <Icon name="clock" /><span>北京时间 · UTC+8</span>
          <span class="proto-badge" style="cursor: default">本地版 · 仅立即发布</span>
        </div>
      </header>
      <div class="scroll">
        <div class="page">
          <div v-if="!store.ready" class="empty-state" style="min-height: 60vh">
            <Icon name="refresh" cls="spin" /><strong>正在读取本机数据…</strong>
          </div>
          <PublishView v-else-if="store.view === 'workspace'" />
          <AccountsView v-else-if="store.view === 'accounts'" />
          <TasksView v-else-if="store.view === 'tasks'" />
          <SettingsView v-else />
        </div>
      </div>
    </main>
  </div>

  <div v-if="store.toast.message" class="toast show" :class="store.toast.kind" role="status" aria-live="polite">
    <Icon :name="store.toast.kind === 'warn' ? 'alert' : 'check'" />
    <span>{{ store.toast.message }}</span>
  </div>

  <LoginModal v-if="store.login" />
  <ConfirmModal v-if="store.confirmOpen" />
</template>
