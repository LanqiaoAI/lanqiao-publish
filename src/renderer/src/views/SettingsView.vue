<script setup lang="ts">
import { computed, ref } from 'vue'
import { usePublishStore } from '../stores/publish'
import { formatSize } from '../utils/format'
import Icon from '../components/Icon.vue'

const store = usePublishStore()
const browserPath = ref(store.settings['browser.path'] ?? '')

const workspace = computed(() => `${store.appInfo?.userData ?? '—'}/tasks`)
const browserText = computed(() => {
  if (!store.browser) return '未检测到可用浏览器'
  const kind = store.browser.kind === 'chrome' ? 'Google Chrome' : store.browser.kind
  return `${kind} · ${store.browser.source === 'detected' ? '自动检测' : '手动指定'}`
})

function detect(): void {
  void store.detectBrowser(browserPath.value.trim() || undefined)
}

function save(): void {
  void store.saveSettings({ 'browser.path': browserPath.value.trim() })
}
</script>

<template>
  <div class="page-head">
    <div class="page-head-row">
      <div>
        <div class="page-eyebrow">ENVIRONMENT &amp; SETTINGS</div>
        <h1 class="page-title" style="font-size: 30px">设置与环境检查</h1>
        <p class="page-sub">发布只使用本机浏览器和本地文件。视频引用源文件，不复制、不转码。</p>
      </div>
      <div class="page-head-actions">
        <button class="btn btn-sm" type="button" @click="detect"><Icon name="refresh" />重新检查</button>
      </div>
    </div>
  </div>

  <div class="settings-grid">
    <div class="settings-card">
      <div class="settings-card-head">
        <h2>发布环境</h2>
        <p>这些设置只保存在这台电脑。</p>
      </div>
      <div class="settings-card-body">
        <div class="setting-row">
          <div class="setting-copy">
            <strong>本地工作空间</strong>
            <span>任务、封面副本与运行日志的保存位置。</span>
          </div>
          <div class="path-box" style="max-width: 300px">
            <Icon name="folder" /><span>{{ workspace }}</span>
          </div>
        </div>
        <div class="setting-row">
          <div class="setting-copy">
            <strong>发布浏览器</strong>
            <span>使用本机 Chrome / Edge，登录态保存在每个账号独立的 profile。</span>
          </div>
          <div class="browser-field">
            <input v-model="browserPath" class="input" placeholder="留空自动检测，或填写浏览器可执行文件绝对路径" />
            <button class="btn btn-sm" type="button" @click="detect">检测</button>
          </div>
        </div>
        <div class="setting-row">
          <div class="setting-copy">
            <strong>视频引用方式</strong>
            <span>引用本地源文件，不复制、不转码；移动源文件后需重新选择。</span>
          </div>
          <span class="badge-soft">引用源文件</span>
        </div>
        <div class="setting-row">
          <div class="setting-copy">
            <strong>发布方式</strong>
            <span>填写后在真实页面暂停，由你复核并确认；本轮仅支持立即发布。</span>
          </div>
          <span class="badge-soft">立即发布</span>
        </div>
        <div class="setting-row">
          <div class="setting-copy">
            <strong>定时发布</strong>
            <span>确认弹窗已预留立即 / 定时切换和子账号 +60 分钟说明，实际预约将在后续版本接入。</span>
          </div>
          <span class="badge-soft">界面预留</span>
        </div>
        <div class="settings-foot">
          <span class="save-hint">{{ browserText }}</span>
          <button class="btn btn-sm" type="button" @click="save">保存设置</button>
        </div>
      </div>
    </div>

    <div class="settings-card">
      <div class="settings-card-head">
        <h2>环境检查</h2>
        <p>发布前还会自动复查，失败时给出可操作的提示。</p>
      </div>
      <div class="settings-card-body">
        <div class="env-list">
          <div class="env-row">
            <i class="env-dot" :class="{ warn: !store.browser }"></i>
            <div class="env-copy">
              <strong>Chrome / Edge</strong>
              <span>{{ browserText }}</span>
            </div>
            <span class="env-tag" :style="store.browser ? '' : 'color: var(--amber)'">
              {{ store.browser ? 'OK' : 'MISSING' }}
            </span>
          </div>
          <div class="env-row">
            <i class="env-dot"></i>
            <div class="env-copy">
              <strong>登录 profile</strong>
              <span>browser-data/accounts/&lt;账号&gt; · 每个账号独立</span>
            </div>
            <span class="env-tag">OK</span>
          </div>
          <div class="env-row">
            <i class="env-dot" :class="{ warn: !store.draft.video }"></i>
            <div class="env-copy">
              <strong>源视频文件</strong>
              <span>
                {{ store.draft.video ? `${store.draft.video.name} · ${formatSize(store.draft.video.size)}` : '尚未选择' }}
              </span>
            </div>
            <span class="env-tag" :style="store.draft.video ? '' : 'color: var(--amber)'">
              {{ store.draft.video ? 'OK' : 'PENDING' }}
            </span>
          </div>
          <div class="env-row">
            <i class="env-dot" :class="{ warn: store.missingCovers.length > 0 }"></i>
            <div class="env-copy">
              <strong>封面素材</strong>
              <span>
                {{ store.missingCovers.length ? `缺少 ${store.missingCovers.map(item => item.ratio).join('、')}` : '已按所选平台准备' }}
              </span>
            </div>
            <span class="env-tag" :style="store.missingCovers.length ? 'color: var(--amber)' : ''">
              {{ store.missingCovers.length ? 'ADVISORY' : 'OK' }}
            </span>
          </div>
          <div class="env-row">
            <i class="env-dot warn"></i>
            <div class="env-copy">
              <strong>定时发布</strong>
              <span>界面已实现，实际预约尚未接入</span>
            </div>
            <span class="env-tag" style="color: var(--amber)">PENDING</span>
          </div>
        </div>
        <div class="inline-note">
          <Icon name="info" />
          <span>环境检查不会登录账号，也不会发布内容。遇到安全验证时，请在浏览器中手动完成。</span>
        </div>
      </div>
    </div>
  </div>

  <section class="panel panel-note" style="margin-top: 16px">
    <div class="panel-body note-list">
      <div class="inline-note">
        <Icon name="info" />
        <span>澜桥发布工作台 v{{ store.appInfo?.version ?? '0.1.0' }} · 只做发布管理，不做视频制作与剪辑。</span>
      </div>
    </div>
  </section>
</template>
