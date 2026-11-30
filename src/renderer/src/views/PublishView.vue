<script setup lang="ts">
import { computed } from 'vue'
import { usePublishStore } from '../stores/publish'
import { getPlatformDef } from '@shared/platforms'
import Icon from '../components/Icon.vue'
import StepPlatforms from '../components/StepPlatforms.vue'
import StepLogin from '../components/StepLogin.vue'
import StepContent from '../components/StepContent.vue'
import StepReview from '../components/StepReview.vue'

const store = usePublishStore()

const STEPS = [
  { no: '01', title: '平台与账号', eyebrow: 'PLATFORMS & ACCOUNTS' },
  { no: '02', title: '登录检查', eyebrow: 'SESSION CHECK' },
  { no: '03', title: '发布内容', eyebrow: 'PUBLICATION CONTENT' },
  { no: '04', title: '检查与发布', eyebrow: 'REVIEW & PUBLISH' },
]

const platformNames = computed(
  () => store.selectedPlatforms.map(platform => getPlatformDef(platform).name).join(' / ') || '未选择平台',
)

function stepDone(step: number): boolean {
  if (step === 1) return store.selectedCount > 0
  if (step === 2) return store.loginFresh
  if (step === 3) return store.contentComplete
  return store.allDone
}

const primaryLabel = computed(() => {
  if (store.step === 1) return '下一步：登录检查'
  if (store.step === 2) return '下一步：发布内容'
  if (store.step === 3) return '下一步：检查与发布'
  if (store.allDone) return '本次已完成'
  if (store.filling) return '正在填写…'
  if (store.fillStale && store.hasFilled) return '重新填写'
  if (store.hasFilled || store.allFilled) return '确认发布'
  return '填写并暂停'
})

const primaryDisabled = computed(() => {
  if (store.step === 4 && store.allDone) return true
  if (store.step === 4 && store.filling) return true
  if (store.selectedCount === 0) return true
  return false
})

const checkLabel = computed(() => {
  if (store.checkingAll) return '正在检查…'
  const anyChecked = store.selectedAccounts.some(account => store.checks[account.id] === 'ok')
  return anyChecked ? '重新检查' : '检查登录状态'
})

function goStep(step: number): void {
  store.setStep(step)
  const scroll = document.querySelector('.scroll')
  if (scroll) scroll.scrollTop = 0
}

function primary(): void {
  if (store.step < 4) {
    goStep(store.step + 1)
    return
  }
  if (store.allDone) return
  if (store.filling) return
  if (store.fillStale && store.hasFilled) {
    void store.fillPages()
    return
  }
  if (store.hasFilled || store.allFilled) {
    store.openConfirm()
    return
  }
  void store.fillPages()
}
</script>

<template>
  <div v-if="store.needsCheck && store.step > 2" class="banner">
    <Icon name="alert" />
    <div>
      <strong>所选账号中有未检查的账号，请先完成本次登录检查。</strong>
      上次检查结果不会直接用于本次发布。
    </div>
    <button type="button" @click="goStep(2)">去检查 →</button>
  </div>

  <div class="page-head">
    <div class="page-eyebrow">NEW PUBLICATION</div>
    <h1 class="page-title" style="font-size: 30px">新建发布</h1>
    <p class="page-sub">选择本地视频，检查账号，准备内容，在真实页面复核后发布。</p>
  </div>

  <div class="steps" role="tablist" aria-label="发布流程">
    <button
      v-for="(step, index) in STEPS"
      :key="step.no"
      class="step-tab"
      :class="{ active: store.step === index + 1, done: stepDone(index + 1) && store.step !== index + 1 }"
      type="button"
      role="tab"
      :aria-selected="store.step === index + 1"
      @click="goStep(index + 1)"
    >
      <span class="step-no">
        <Icon v-if="stepDone(index + 1) && store.step !== index + 1" name="check" />
        <template v-else>{{ step.no }}</template>
      </span>
      <span class="step-label">{{ step.title }}<small>{{ step.eyebrow }}</small></span>
    </button>
  </div>

  <StepPlatforms v-if="store.step === 1" />
  <StepLogin v-else-if="store.step === 2" />
  <StepContent v-else-if="store.step === 3" />
  <StepReview v-else />

  <div class="actionbar">
    <div class="action-summary">
      <span class="sum-strong">{{ store.selectedCount }} 个账号</span>
      <span class="sum-dot"></span>
      <span>{{ platformNames }}</span>
      <span v-if="store.loginFresh" class="sum-ok"><Icon name="check" />登录已检查</span>
      <button v-else type="button" class="sum-warn" @click="goStep(2)">
        <Icon name="alert" />登录待检查
      </button>
      <span v-if="store.missingCovers.length" class="sum-warn"><Icon name="alert" />封面待补齐</span>
      <span v-if="store.fillStale && store.hasFilled" class="sum-warn"><Icon name="alert" />内容已修改，需重新填写</span>
    </div>
    <div class="action-buttons">
      <button v-if="store.step > 1" class="btn" type="button" @click="goStep(store.step - 1)">
        <Icon name="arrow-left" />上一步
      </button>
      <button
        v-if="store.step === 2"
        class="btn"
        type="button"
        :disabled="store.checkingAll || store.selectedCount === 0"
        @click="store.checkAll()"
      >
        <Icon v-if="store.checkingAll" name="refresh" cls="spin" />
        <Icon v-else name="shield" />
        {{ checkLabel }}
      </button>
      <button class="btn" type="button" @click="store.saveDraft()">保存草稿</button>
      <button class="btn btn-primary" type="button" :disabled="primaryDisabled" @click="primary">
        <Icon v-if="store.step === 4 && (store.hasFilled || store.allFilled) && !store.allDone" name="arrow-right" />
        <Icon v-else-if="store.step < 4" name="arrow-right" />
        {{ primaryLabel }}
      </button>
    </div>
  </div>
</template>
