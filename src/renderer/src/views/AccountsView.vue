<script setup lang="ts">
import { usePublishStore } from '../stores/publish'
import { PUBLISH_PLATFORMS } from '@shared/platforms'
import type { AccountInfo, PublishPlatform } from '@shared/types'
import { formatTime } from '../utils/format'
import Icon from '../components/Icon.vue'

const store = usePublishStore()

function accountsOf(platform: PublishPlatform): AccountInfo[] {
  return store.accountsOf(platform)
}

function statusText(platform: PublishPlatform): string {
  const list = accountsOf(platform)
  if (list.length === 0) return '未绑定账号'
  if (list.every(account => account.status === 'active')) return '已登录'
  if (list.some(account => account.status === 'active')) return '部分未登录'
  return '未登录'
}

function remove(account: AccountInfo): void {
  const ok = window.confirm(`确定移除 ${account.nickname}？这会删除该账号在本机的登录 profile。`)
  if (ok) void store.removeAccount(account.id)
}
</script>

<template>
  <div class="page-head">
    <div class="page-head-row">
      <div>
        <div class="page-eyebrow">LOCAL ACCOUNTS</div>
        <h1 class="page-title" style="font-size: 30px">账号管理</h1>
        <p class="page-sub">每个账号使用独立的浏览器 profile 保存登录态，扫码一次后可长期复用。</p>
      </div>
      <div class="page-head-actions">
        <button
          class="btn btn-sm"
          type="button"
          :disabled="store.checkingAll || store.accounts.length === 0"
          @click="store.checkAllAccounts()"
        >
          <Icon name="refresh" :cls="store.checkingAll ? 'spin' : ''" />
          {{ store.checkingAll ? '正在检查…' : '刷新状态' }}
        </button>
      </div>
    </div>
  </div>

  <div class="account-grid">
    <article v-for="def in PUBLISH_PLATFORMS" :key="def.id" class="account-card">
      <div class="account-card-head">
        <span class="platform-logo" :class="`p-${def.id}`">{{ def.short }}</span>
        <div class="account-card-title">
          <strong>{{ def.name }}</strong>
          <span>{{ accountsOf(def.id).length }} 个账号 · {{ statusText(def.id) }}</span>
        </div>
        <button class="btn btn-sm" type="button" @click="store.addAccount(def.id)">
          <Icon name="plus" />添加账号
        </button>
      </div>
      <div class="account-list">
        <template v-if="accountsOf(def.id).length">
          <div v-for="account in accountsOf(def.id)" :key="account.id" class="account-item">
            <span class="account-avatar">{{ account.nickname.slice(0, 1) || '账' }}</span>
            <div class="account-item-info">
              <strong>{{ account.nickname }}</strong>
              <span :class="account.status === 'active' ? 'on' : 'off'">
                {{ account.role === 'main' ? '主账号' : '子账号' }} ·
                {{ account.status === 'active' ? `已登录 · ${formatTime(account.lastCheckedAt)}` : '未登录，需要扫码' }}
              </span>
            </div>
            <div class="account-item-actions">
              <button class="btn btn-sm" type="button" @click="store.startLogin(account.id)">
                {{ account.status === 'active' ? '重新登录' : '扫码登录' }}
              </button>
              <button class="btn btn-sm btn-ghost" type="button" title="移除账号" @click="remove(account)">
                <Icon name="trash" />
              </button>
            </div>
          </div>
        </template>
        <div v-else class="account-item">
          <span class="empty-inline" style="border: 0; background: transparent; padding: 8px 0">
            <Icon name="user" />还没有绑定账号
          </span>
        </div>
      </div>
      <div class="account-card-foot">
        <span>登录态保存在本机浏览器 profile</span>
        <span class="mono">{{ def.publishUrl.replace('https://', '').split('/')[0] }}</span>
      </div>
    </article>
  </div>

  <section class="panel panel-note" style="margin-top: 16px">
    <div class="panel-body note-list">
      <div class="inline-note">
        <Icon name="info" />
        <span>
          登录态只保存在本机 <code>browser-data/accounts/&lt;账号&gt;</code>，不会写入数据库，也不会暴露给渲染层。
        </span>
      </div>
      <div class="inline-note warn">
        <Icon name="alert" />
        <span>遇到短信或安全验证时，请在浏览器窗口中手动完成；应用不会自动填写或绕过验证。</span>
      </div>
    </div>
  </section>
</template>
