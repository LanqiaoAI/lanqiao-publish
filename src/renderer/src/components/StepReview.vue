<script setup lang="ts">
import { computed } from 'vue'
import { usePublishStore } from '../stores/publish'
import { effectiveDescription, effectiveTags, effectiveTitle } from '@shared/content'
import { getPlatformDef } from '@shared/platforms'
import type { AccountInfo, TargetStatus } from '@shared/types'
import { formatTime } from '../utils/format'
import Icon from './Icon.vue'

const store = usePublishStore()

const list = computed(() => store.selectedAccounts)

const checks = computed(() => {
  const missing = [...new Set(store.missingCovers.map(item => item.ratio))]
  return [
    { ok: Boolean(store.draft.video), label: '视频' },
    { ok: missing.length === 0, label: missing.length ? `封面缺 ${missing.join('、')}` : '封面' },
    { ok: Boolean(store.draft.title.trim()), label: '标题' },
    { ok: store.draft.tags.length > 0, label: '话题' },
    { ok: store.loginFresh, label: store.loginFresh ? '账号' : '账号待检查' },
  ]
})

function charLength(value: string): number {
  return Array.from(value).length
}

function statusMeta(status: TargetStatus): { label: string; cls: string } {
  if (status === 'filling') return { label: '填写中', cls: 'filled' }
  if (status === 'filled') return { label: '待发布', cls: 'filled' }
  if (status === 'publishing') return { label: '提交中', cls: 'filled' }
  if (status === 'published') return { label: '已发布', cls: 'published' }
  if (status === 'manual') return { label: '手动已发', cls: 'published' }
  if (status === 'failed') return { label: '失败', cls: 'failed' }
  return { label: '待填写', cls: 'idle' }
}

function stageText(account: AccountInfo): { text: string; cls: string } {
  const state = store.fill[account.id]
  const status = state?.status ?? 'idle'
  if (status === 'filling') return { text: `正在填写真实页面 · ${state?.progress ?? 0}%`, cls: 'warn' }
  if (status === 'filled') return { text: '当前阶段：已填写并暂停，请查看真实页面。', cls: 'warn' }
  if (status === 'publishing') return { text: `正在提交发布 · ${state?.progress ?? 0}%`, cls: 'warn' }
  if (status === 'published') return { text: `已于 ${formatTime(state?.at)} 提交到平台。`, cls: 'ok' }
  if (status === 'manual') return { text: `已在网页手动发表 · ${formatTime(state?.at)}`, cls: 'ok' }
  if (status === 'failed') return { text: state?.error || state?.message || '发布失败，请重新检查页面。', cls: 'warn' }
  return { text: '尚未填写。点击下方「填写并暂停」后会在真实页面中自动填写标题、简介和封面。', cls: '' }
}

function canView(account: AccountInfo): boolean {
  return (store.fill[account.id]?.status ?? 'idle') !== 'idle'
}

function done(account: AccountInfo): boolean {
  return ['published', 'manual'].includes(store.fill[account.id]?.status ?? 'idle')
}

function coversOf(account: AccountInfo): string {
  return getPlatformDef(account.platform).coverRatios.join(' + ')
}

const resultRows = computed(() => {
  if (!store.submitResult) return []
  return store.submitResult.map(item => {
    const account = store.accounts.find(entry => entry.id === item.accountId)
    return { ...item, account }
  })
})

const resultOk = computed(() => resultRows.value.filter(item => item.status !== 'failed').length)
const resultFailed = computed(() => resultRows.value.filter(item => item.status === 'failed').length)
</script>

<template>
  <div class="review-head">
    <div class="review-title-row">
      <div>
        <div class="page-eyebrow">REVIEW &amp; PUBLISH</div>
        <h2 class="review-h2">填写结果与真实页面</h2>
        <p class="page-sub">{{ store.draft.title || '未命名发布' }} · {{ list.length }} 个账号</p>
      </div>
    </div>
    <details class="material-source">
      <summary>
        <Icon name="folder" /> 素材位置 <span>引用源文件，不复制视频</span>
        <Icon name="chevron-down" cls="chev" />
      </summary>
      <div class="material-body">
        <div><span>视频</span><code>{{ store.draft.video?.path ?? '未选择' }}</code></div>
        <div><span>竖版封面</span><code>{{ store.draft.covers['3:4']?.name ?? '未选择' }}</code></div>
        <div><span>横版封面</span><code>{{ store.draft.covers['4:3']?.name ?? '未选择' }}</code></div>
        <div v-if="store.draft.covers['16:9']"><span>16:9 封面</span><code>{{ store.draft.covers['16:9']?.name }}</code></div>
      </div>
    </details>
    <div class="check-chips">
      <span v-for="check in checks" :key="check.label" class="check-chip" :class="check.ok ? 'ok' : 'warn'">
        <Icon :name="check.ok ? 'check' : 'alert'" />{{ check.label }}
      </span>
    </div>
    <div v-if="store.fillStale && store.hasFilled" class="inline-note warn" style="margin-top: 12px">
      <Icon name="alert" />
      <span>填写之后内容或账号已修改，请重新执行「填写并暂停」再发布。</span>
    </div>
  </div>

  <section class="panel">
    <div class="panel-body review-body">
      <template v-if="list.length">
        <div v-for="account in list" :key="account.id" class="review-account">
          <span class="platform-logo" :class="`p-${account.platform}`">
            {{ getPlatformDef(account.platform).short }}
          </span>
          <div class="review-info">
            <div class="review-name">
              <strong>{{ account.nickname }}</strong>
              <span class="role-tag">{{ account.role === 'main' ? '主账号' : '子账号' }}</span>
              <span v-if="account.status !== 'active'" class="pill-warn">未登录</span>
            </div>
            <div class="review-meta">
              {{ getPlatformDef(account.platform).name }} · 标题
              {{ charLength(effectiveTitle(store.draft, account.platform)) }} 字 · 话题
              {{ effectiveTags(store.draft, account.platform).length }} 个 · 封面 {{ coversOf(account) }}
            </div>
            <div class="review-stage" :class="stageText(account).cls">{{ stageText(account).text }}</div>
            <div
              v-if="['filling', 'publishing'].includes(store.fill[account.id]?.status ?? '')"
              class="row-progress"
            >
              <span :style="{ width: `${store.fill[account.id]?.progress ?? 0}%` }"></span>
            </div>
            <details
              v-if="store.fill[account.id]?.readback && ['filled', 'published', 'manual'].includes(store.fill[account.id]?.status ?? '')"
              class="readback"
            >
              <summary>查看页面读取结果</summary>
              <div class="readback-body">
                <div><span>页面标题</span><strong>{{ store.fill[account.id]?.readback?.title }}</strong></div>
                <div><span>简介字数</span><strong>{{ store.fill[account.id]?.readback?.descriptionLength }}</strong></div>
                <div><span>话题数量</span><strong>{{ store.fill[account.id]?.readback?.tagCount }}</strong></div>
                <div><span>封面</span><strong>{{ coversOf(account) }}</strong></div>
                <div><span>登录账号</span><strong>{{ account.nickname }}</strong></div>
                <div><span>读取时间</span><strong>{{ formatTime(store.fill[account.id]?.readback?.readAt) }}</strong></div>
              </div>
            </details>
          </div>
          <div class="review-right">
            <span class="status-pill" :class="statusMeta(store.fill[account.id]?.status ?? 'idle').cls">
              <i></i>{{ statusMeta(store.fill[account.id]?.status ?? 'idle').label }}
            </span>
            <div class="review-buttons">
              <button class="btn btn-sm" type="button" :disabled="!canView(account)" @click="store.openPage(account.id)">
                <Icon name="external" /> 查看真实页面
              </button>
              <button
                v-if="store.fill[account.id]?.status === 'filled'"
                class="btn btn-sm btn-ghost"
                type="button"
                @click="store.markManual(account.id)"
              >
                已在网页手动发表
              </button>
              <button
                v-if="done(account)"
                class="btn btn-sm btn-ghost"
                type="button"
                @click="store.openManagePage(account.id)"
              >
                打开作品页 <Icon name="external" />
              </button>
            </div>
            <span class="version">视频引用源文件 · 平台页面会随版本更新</span>
          </div>
        </div>
      </template>
      <div v-else class="empty-inline">
        <Icon name="users" />
        <span>还没有选择账号，请先回到「平台与账号」勾选。</span>
        <button class="btn btn-sm" type="button" @click="store.setStep(1)">去选择</button>
      </div>
    </div>
  </section>

  <section v-if="store.submitResult" class="panel result-panel">
    <div class="result-head">
      <div>
        <h2 class="panel-title">本次发布结果</h2>
        <p class="panel-sub">
          {{ resultOk }} 个账号已提交{{ resultFailed ? `，${resultFailed} 个失败` : '' }}。可在任务记录中查看。
        </p>
      </div>
      <div class="panel-head-meta">
        <span class="status-pill" :class="resultFailed ? 'failed' : 'published'">
          <i></i>{{ resultFailed ? '部分完成' : '已完成' }}
        </span>
      </div>
    </div>
    <div class="result-list">
      <div v-for="row in resultRows" :key="row.accountId" class="result-row">
        <span class="platform-logo tiny" :class="`p-${row.platform}`">{{ getPlatformDef(row.platform).short }}</span>
        <div class="result-account">
          <strong>{{ row.account?.nickname ?? row.accountId }} · {{ row.account?.role === 'sub' ? '子账号' : '主账号' }}</strong>
          <span>{{ getPlatformDef(row.platform).name }} · {{ row.message }}</span>
        </div>
        <span class="result-time">{{ formatTime(store.submitAt) }}</span>
        <button
          v-if="row.status === 'published' || row.status === 'manual'"
          class="btn btn-sm btn-ghost"
          type="button"
          @click="store.openManagePage(row.accountId)"
        >
          作品页 <Icon name="external" />
        </button>
      </div>
    </div>
  </section>

  <div class="publish-notes">
    <div class="inline-note">
      <Icon name="shield" />
      <span>发布时会打开本机 Chrome / Edge；遇到扫码、短信或安全验证，请在浏览器中手动完成。应用不会绕过验证。</span>
    </div>
    <div class="inline-note">
      <Icon name="info" />
      <span>账号会串行填写或发布；填写并暂停时会保留窗口，待你复核后再确认。</span>
    </div>
  </div>
</template>
