<script setup lang="ts">
import { computed } from 'vue'
import { usePublishStore } from '../stores/publish'
import { getPlatformDef } from '@shared/platforms'
import type { AccountInfo } from '@shared/types'
import { formatTime } from '../utils/format'
import Icon from './Icon.vue'

const store = usePublishStore()

const list = computed(() => store.selectedAccounts)
const allOk = computed(
  () => list.value.length > 0 && list.value.every(account => store.checks[account.id] === 'ok'),
)

function stateOf(account: AccountInfo): { cls: string; text: string } {
  const checked = store.checks[account.id] ?? 'idle'
  if (checked === 'checking') return { cls: 'checking', text: '检查中…' }
  if (checked === 'ok') return { cls: 'ok', text: '已登录 · 本次已检查' }
  if (checked === 'fail') return { cls: 'err', text: '需要重新登录' }
  if (account.status !== 'active') return { cls: 'err', text: '未登录' }
  return { cls: 'stale', text: `已登录 · 上次检查 ${formatTime(account.lastCheckedAt)}` }
}

function login(accountId: string): void {
  void store.startLogin(accountId)
}
</script>

<template>
  <section class="panel">
    <div class="panel-head">
      <div>
        <h2 class="panel-title">本次发布账号</h2>
        <p class="panel-sub">逐一确认登录状态。检查只读取登录态，不会发布内容。</p>
      </div>
      <div class="panel-head-meta"><span class="badge-soft">{{ list.length }} 个账号</span></div>
    </div>
    <div class="panel-body">
      <div v-if="list.length" class="login-list">
        <div v-for="account in list" :key="account.id" class="login-row">
          <span class="platform-logo sm" :class="`p-${account.platform}`">
            {{ getPlatformDef(account.platform).short }}
          </span>
          <div class="login-info">
            <strong>
              {{ account.nickname }}
              <span class="role-tag">{{ account.role === 'main' ? '主账号' : '子账号' }}</span>
            </strong>
            <span>
              {{ getPlatformDef(account.platform).name }} ·
              {{ account.status === 'active' ? '登录态保存在本机' : '需要扫码登录' }}
            </span>
          </div>
          <span class="login-state" :class="stateOf(account).cls">
            <i></i>{{ stateOf(account).text }}
          </span>
          <div class="login-actions">
            <button
              class="btn btn-sm"
              type="button"
              :disabled="store.checkingAll || store.checks[account.id] === 'checking'"
              @click="login(account.id)"
            >
              {{ account.status === 'active' ? '重新登录' : '扫码登录' }}
            </button>
          </div>
        </div>
      </div>
      <div v-else class="empty-inline">
        <Icon name="users" />
        <span>还没有选择账号，请先回到「平台与账号」勾选。</span>
        <button class="btn btn-sm" type="button" @click="store.setStep(1)">去选择</button>
      </div>

      <div v-if="allOk" class="inline-note ok">
        <Icon name="check" />
        <span>全部账号登录正常，可以继续准备内容。</span>
      </div>
      <div v-else class="inline-note">
        <Icon name="info" />
        <span>首次使用需要扫码登录；之后会复用本机浏览器 profile，无需重复扫码。检查时会短暂打开浏览器窗口。</span>
      </div>
    </div>
  </section>
</template>
