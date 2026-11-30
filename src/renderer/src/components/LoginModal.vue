<script setup lang="ts">
import { computed } from 'vue'
import { usePublishStore } from '../stores/publish'
import { getPlatformDef } from '@shared/platforms'
import Icon from './Icon.vue'

const store = usePublishStore()

const account = computed(() =>
  store.accounts.find(item => item.id === store.login?.accountId),
)
const def = computed(() => (account.value ? getPlatformDef(account.value.platform) : null))
</script>

<template>
  <div v-if="account && def" class="overlay">
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="loginTitle">
      <div class="modal-accent"></div>
      <div class="modal-head modal-head-wrap">
        <div class="modal-eyebrow">LOCAL SIGN-IN</div>
        <h2 id="loginTitle" class="modal-title">扫码登录 {{ def.name }}</h2>
        <p class="modal-sub">
          登录态保存在本机独立浏览器 profile。请在弹出的 Chrome / Edge 窗口完成扫码或验证。
        </p>
        <button class="modal-close" type="button" aria-label="关闭" @click="store.closeLogin()">
          <Icon name="x" />
        </button>
      </div>
      <div class="modal-body">
        <div class="login-live" :class="{ error: store.login?.error }">
          <span class="platform-logo" :class="`p-${account.platform}`">{{ def.short }}</span>
          <strong>{{ account.nickname }}</strong>
          <span class="login-live-sub">{{ def.name }} · 每个账号使用独立 profile</span>
          <div v-if="store.login?.error" class="login-live-error">
            <Icon name="alert" />
            <span>{{ store.login.error }}</span>
          </div>
          <template v-else>
            <div class="spinner"></div>
            <p class="login-progress">{{ store.login?.message ?? '正在打开浏览器…' }}</p>
            <p class="login-hint">
              扫码后如果出现短信或安全验证，请在浏览器中手动完成；应用不会自动填写或绕过。
            </p>
          </template>
        </div>
      </div>
      <div class="modal-foot">
        <span class="left-note">窗口关闭或取消后，本次登录不会生效</span>
        <button class="btn" type="button" @click="store.closeLogin()">
          {{ store.login?.error ? '关闭' : '取消登录' }}
        </button>
      </div>
    </div>
  </div>
</template>
