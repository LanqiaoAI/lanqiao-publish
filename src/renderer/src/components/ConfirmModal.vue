<script setup lang="ts">
import { computed } from 'vue'
import { usePublishStore } from '../stores/publish'
import { getPlatformDef } from '@shared/platforms'
import Icon from './Icon.vue'

const store = usePublishStore()

const list = computed(() => store.selectedAccounts)
const chosen = computed(() =>
  list.value.filter(account => store.confirmSelected.includes(account.id)),
)
const hasSub = computed(() =>
  chosen.value.some(account => account.platform === 'shipin' && account.role === 'sub'),
)
const anyPublished = computed(() =>
  chosen.value.some(account => ['published', 'manual'].includes(store.fill[account.id]?.status ?? 'idle')),
)

function previous(accountId: string): boolean {
  return ['published', 'manual'].includes(store.fill[accountId]?.status ?? 'idle')
}

function toggle(accountId: string): void {
  if (store.confirmSelected.includes(accountId)) {
    store.confirmSelected = store.confirmSelected.filter(id => id !== accountId)
  } else {
    store.confirmSelected = [...store.confirmSelected, accountId]
  }
}

const canSubmit = computed(
  () =>
    store.confirmAck &&
    chosen.value.length > 0 &&
    store.publishMode === 'now' &&
    !store.submitting,
)

function submit(): void {
  if (!canSubmit.value) return
  void store.submitPublish()
}
</script>

<template>
  <div class="overlay" @click.self="store.closeConfirm()">
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="confirmTitle">
      <div class="modal-accent"></div>
      <div class="modal-head modal-head-wrap">
        <div class="modal-eyebrow">FINAL CONFIRMATION</div>
        <h2 id="confirmTitle" class="modal-title">统一确认发布</h2>
        <p class="modal-sub">勾选本次发布账号。已经提交过的账号请取消勾选，避免重复作品。</p>
        <button class="modal-close" type="button" aria-label="关闭" @click="store.closeConfirm()">
          <Icon name="x" />
        </button>
      </div>
      <div class="modal-body">
        <div class="confirm-accounts">
          <label
            v-for="account in list"
            :key="account.id"
            class="confirm-account"
            role="checkbox"
            :aria-checked="store.confirmSelected.includes(account.id)"
            @click="toggle(account.id)"
          >
            <span class="check-box" :class="{ checked: store.confirmSelected.includes(account.id) }">
              <Icon v-if="store.confirmSelected.includes(account.id)" name="check" />
            </span>
            <span class="platform-logo sm" :class="`p-${account.platform}`">
              {{ getPlatformDef(account.platform).short }}
            </span>
            <span class="ca-info">
              <strong>
                {{ account.nickname }}
                <em>（{{ account.role === 'main' ? '主账号' : '子账号' }}）</em>
              </strong>
              <small>{{ getPlatformDef(account.platform).name }} · 登录态已检查</small>
            </span>
            <span v-if="previous(account.id)" class="pill-warn">此前已提交</span>
          </label>
        </div>

        <div v-if="anyPublished" class="inline-note warn">
          <Icon name="alert" />
          <span>所选账号中有已经提交过的账号。重复发布可能产生重复作品，请确认。</span>
        </div>

        <div class="segmented" role="group" aria-label="发布方式">
          <button
            type="button"
            :class="{ active: store.publishMode === 'now' }"
            @click="store.publishMode = 'now'"
          >
            <Icon name="play" />立即发布
          </button>
          <button
            type="button"
            :class="{ active: store.publishMode === 'schedule' }"
            @click="store.publishMode = 'schedule'"
          >
            <Icon name="calendar" />定时发布
          </button>
        </div>

        <div v-if="store.publishMode === 'schedule'" class="schedule-field">
          <label>
            发布时间
            <input v-model="store.publishAt" type="datetime-local" />
          </label>
          <p>定时发布界面已预留，本轮尚未接入实际预约；请使用立即发布。</p>
        </div>

        <div class="confirm-table">
          <div class="ct-row">
            <span>第一轮</span>
            <span>{{ store.publishMode === 'now' ? '点击执行时立即提交' : '按所选时间提交（本轮未接入）' }}</span>
          </div>
          <div v-if="hasSub" class="ct-row">
            <span>视频号子账号</span>
            <span>定时发布接入后，第一轮基准时间 + 60 分钟；本轮立即发布不会延后</span>
          </div>
          <div class="ct-row">
            <span>本次账号</span>
            <span>{{ chosen.length }} / {{ list.length }} 个</span>
          </div>
        </div>

        <label class="ack-row" @click="store.confirmAck = !store.confirmAck">
          <span class="check-box" :class="{ checked: store.confirmAck }">
            <Icon v-if="store.confirmAck" name="check" />
          </span>
          <span>我已检查所选账号的真实页面内容，确认发布。</span>
        </label>

        <div class="inline-note">
          <Icon name="info" />
          <span>发布时会打开本机 Chrome / Edge；安全验证需在浏览器中手动完成。应用不会绕过验证。</span>
        </div>
      </div>
      <div class="modal-foot">
        <span class="left-note">
          {{ store.publishMode === 'now' ? '立即串行提交' : '定时发布尚未接入' }}
        </span>
        <button class="btn" type="button" :disabled="store.submitting" @click="store.closeConfirm()">取消</button>
        <button class="btn btn-primary" type="button" :disabled="!canSubmit" @click="submit">
          {{ store.submitting ? '正在提交…' : store.publishMode === 'now' ? '确认发布' : '确认预约' }}
          <Icon name="arrow-right" />
        </button>
      </div>
    </div>
  </div>
</template>
