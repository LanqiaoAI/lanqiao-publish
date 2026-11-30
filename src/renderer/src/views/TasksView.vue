<script setup lang="ts">
import { computed, ref } from 'vue'
import { usePublishStore } from '../stores/publish'
import { getPlatformDef } from '@shared/platforms'
import type { TaskRecord } from '@shared/types'
import { formatDateTime } from '../utils/format'
import Icon from '../components/Icon.vue'

const store = usePublishStore()
const selected = ref<TaskRecord | null>(null)

const tasks = computed(() => store.filteredTasks)

function statusMeta(status: TaskRecord['status']): { label: string; cls: string } {
  if (status === 'draft') return { label: '草稿', cls: 'draft' }
  if (status === 'published') return { label: '已发布', cls: 'published' }
  if (status === 'filled') return { label: '待发布', cls: 'filled' }
  if (status === 'partial') return { label: '部分失败', cls: 'failed' }
  return { label: '失败', cls: 'failed' }
}

function platformText(task: TaskRecord): string {
  return task.platforms.map(platform => getPlatformDef(platform).name).join(' / ') || '—'
}

function open(task: TaskRecord): void {
  if (task.status === 'draft') {
    void store.resumeDraft(task.id)
    return
  }
  selected.value = task
}

function removeDraft(task: TaskRecord): void {
  if (!window.confirm(`删除草稿「${task.title}」？删除后无法恢复。`)) return
  void store.deleteTask(task.id)
}

function create(): void {
  void store.newPublication()
}
</script>

<template>
  <div class="page-head">
    <div class="page-head-row">
      <div>
        <div class="page-eyebrow">PUBLISH RECORDS</div>
        <h1 class="page-title" style="font-size: 30px">任务记录</h1>
        <p class="page-sub">每次提交发布生成一条记录。任务数据和结果保存在本机。</p>
      </div>
      <div class="page-head-actions">
        <button class="btn btn-sm" type="button" @click="create"><Icon name="plus" />新建发布</button>
      </div>
    </div>
  </div>

  <div class="table-card">
    <div class="table-toolbar">
      <input v-model="store.taskQuery" class="input" placeholder="搜索标题、平台或任务 ID" aria-label="搜索任务" />
      <select v-model="store.taskFilter" class="select" aria-label="按状态筛选">
        <option value="all">全部状态</option>
        <option value="active">未完成</option>
        <option value="done">已完成</option>
        <option value="failed">有失败</option>
      </select>
      <span class="count">共 {{ tasks.length }} 条 · 本机保存</span>
    </div>
    <div class="table-wrap">
      <table class="table">
        <thead>
          <tr><th>任务</th><th>平台 / 账号</th><th>状态</th><th>更新时间</th><th></th></tr>
        </thead>
        <tbody>
          <tr v-for="task in tasks" :key="task.id" @click="open(task)">
            <td>
              <div class="task-title">
                <strong>{{ task.title }}</strong>
                <span>{{ task.id.slice(0, 8) }}</span>
              </div>
            </td>
            <td>
              <div class="task-platform">
                {{ platformText(task) }}
                <span>{{ task.accountCount }} 个账号 · {{ task.targets.filter(item => item.status === 'published' || item.status === 'manual').length }} 个成功</span>
              </div>
            </td>
            <td>
              <span class="status-pill" :class="statusMeta(task.status).cls">
                <i></i>{{ statusMeta(task.status).label }}
              </span>
            </td>
            <td class="task-time">{{ formatDateTime(task.updatedAt) }}</td>
            <td>
              <div class="task-actions">
                <button
                  v-if="task.status === 'draft'"
                  class="btn btn-sm btn-ghost"
                  type="button"
                  title="删除草稿"
                  aria-label="删除草稿"
                  @click.stop="removeDraft(task)"
                >
                  <Icon name="trash" />
                </button>
                <button class="btn btn-sm" type="button" @click.stop="open(task)">
                  {{ task.status === 'draft' ? '继续编辑' : '打开' }}
                </button>
              </div>
            </td>
          </tr>
          <tr v-if="!tasks.length">
            <td colspan="5">
              <div class="empty-state">
                <Icon name="list" />
                <strong>没有匹配的任务</strong>
                <span>换个关键词或状态再试试。</span>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>

  <div v-if="selected" class="overlay" @click.self="selected = null">
    <div class="modal modal-lg" role="dialog" aria-modal="true">
      <div class="modal-accent"></div>
      <div class="modal-head modal-head-wrap">
        <div class="modal-eyebrow">TASK DETAIL</div>
        <h2 class="modal-title">{{ selected.title }}</h2>
        <p class="modal-sub">
          {{ formatDateTime(selected.updatedAt) }} · {{ platformText(selected) }} ·
          {{ selected.accountCount }} 个账号
        </p>
        <button class="modal-close" type="button" aria-label="关闭" @click="selected = null">
          <Icon name="x" />
        </button>
      </div>
      <div class="modal-body">
        <div class="task-detail-list">
          <div v-for="target in selected.targets" :key="target.accountId" class="task-detail-row">
            <span class="platform-logo sm" :class="`p-${target.platform}`">
              {{ getPlatformDef(target.platform).short }}
            </span>
            <div class="task-detail-info">
              <strong>{{ target.nickname }} · {{ target.role === 'main' ? '主账号' : '子账号' }}</strong>
              <span>{{ getPlatformDef(target.platform).name }} · {{ target.status }}</span>
              <span v-if="target.error" class="warn">{{ target.error }}</span>
            </div>
            <span class="task-detail-time">{{ target.at ? formatDateTime(target.at) : '—' }}</span>
            <button
              v-if="target.status === 'published' || target.status === 'manual'"
              class="btn btn-sm btn-ghost"
              type="button"
              @click="store.openManagePage(target.accountId)"
            >
              作品页 <Icon name="external" />
            </button>
          </div>
        </div>
      </div>
      <div class="modal-foot">
        <span class="left-note">任务 ID {{ selected.id.slice(0, 8) }}</span>
        <button class="btn" type="button" @click="selected = null">关闭</button>
      </div>
    </div>
  </div>
</template>
