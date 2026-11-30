<script setup lang="ts">
import { computed } from 'vue'
import { usePublishStore } from '../stores/publish'
import { PUBLISH_PLATFORMS, getPlatformDef } from '@shared/platforms'
import type { AccountInfo, PublishPlatform } from '@shared/types'
import Icon from './Icon.vue'

const store = usePublishStore()

const allSelected = computed(
  () =>
    store.accounts.length > 0 &&
    store.accounts.every(account => store.draft.selectedAccountIds.includes(account.id)),
)

function accountsOf(platform: PublishPlatform): AccountInfo[] {
  return store.accountsOf(platform)
}

function selectedOf(platform: PublishPlatform): AccountInfo[] {
  return accountsOf(platform).filter(account =>
    store.draft.selectedAccountIds.includes(account.id),
  )
}

function platformAllSelected(platform: PublishPlatform): boolean {
  const list = accountsOf(platform)
  return list.length > 0 && list.every(account => store.draft.selectedAccountIds.includes(account.id))
}

function platformStatus(platform: PublishPlatform): { text: string; cls: string } {
  const list = accountsOf(platform)
  if (list.length === 0) return { text: '未绑定账号', cls: 'warn' }
  if (list.every(account => account.status === 'active')) return { text: '已登录', cls: 'ok' }
  if (list.some(account => account.status === 'active')) return { text: '部分未登录', cls: 'warn' }
  return { text: '未登录', cls: 'warn' }
}

function toggle(platform: PublishPlatform): void {
  store.togglePlatform(platform)
}

function add(platform: PublishPlatform): void {
  void store.addAccount(platform)
}
</script>

<template>
  <section class="panel">
    <div class="panel-head">
      <div>
        <h2 class="panel-title">这次发布到哪里？</h2>
        <p class="panel-sub">只检查你本次选中的平台和账号。一个平台可以绑定多个账号。</p>
      </div>
      <div class="panel-head-meta">
        <span class="sel-count">已选 <b>{{ store.selectedCount }}</b> 个账号</span>
        <button class="btn btn-sm" type="button" @click="store.selectAll()">
          {{ allSelected ? '取消全选' : '全选账号' }}
        </button>
      </div>
    </div>
    <div class="panel-body">
      <div class="platform-grid">
        <article
          v-for="def in PUBLISH_PLATFORMS"
          :key="def.id"
          class="platform-card"
          :class="{ selected: selectedOf(def.id).length > 0 }"
        >
          <button
            class="platform-pick"
            type="button"
            :aria-pressed="platformAllSelected(def.id)"
            @click="toggle(def.id)"
          >
            <div class="platform-top">
              <span class="platform-logo" :class="`p-${def.id}`">{{ def.short }}</span>
              <span class="pick-check">
                <Icon v-if="platformAllSelected(def.id)" name="check" />
              </span>
            </div>
            <div class="platform-name">{{ def.name }}</div>
            <div class="platform-account-lines">
              <template v-if="accountsOf(def.id).length">
                <span
                  v-for="account in accountsOf(def.id)"
                  :key="account.id"
                  :class="{ off: account.status !== 'active' }"
                >
                  <i></i>{{ account.nickname }}
                  <em>{{ account.role === 'main' ? '主账号' : '子账号' }}</em>
                </span>
              </template>
              <span v-else class="muted">还没有绑定账号</span>
            </div>
            <div class="platform-foot">
              <span :class="platformStatus(def.id).cls">{{ platformStatus(def.id).text }}</span>
              <span>
                {{ selectedOf(def.id).length ? `已选 ${selectedOf(def.id).length} 个账号` : '点击选择' }}
              </span>
            </div>
          </button>
          <button class="platform-add" type="button" @click="add(def.id)">
            <Icon name="plus" /> 添加账号
          </button>
        </article>
      </div>
      <div class="inline-note">
        <Icon name="info" />
        <span>
          发布时会逐个账号打开真实页面。快手最多 4 个话题，B站最多 10 个；标题和封面会按各平台要求自动适配。
        </span>
      </div>
    </div>
  </section>
</template>
