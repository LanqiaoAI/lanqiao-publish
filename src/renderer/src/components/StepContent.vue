<script setup lang="ts">
import { computed, ref } from 'vue'
import { usePublishStore } from '../stores/publish'
import { COVER_RATIOS } from '@shared/constants'
import { getPlatformDef } from '@shared/platforms'
import type { CoverRatio, PublishPlatform } from '@shared/types'
import { formatSize } from '../utils/format'
import Icon from './Icon.vue'

const store = usePublishStore()
const tagInput = ref('')
const videoOpen = ref(false)
const coverPreview = ref<CoverRatio | null>(null)
const expanded = ref<PublishPlatform | null>(null)

const COVER_ORDER: CoverRatio[] = ['4:3', '3:4', '16:9']

const coverRatios = computed(() => COVER_ORDER.filter(ratio => store.requiredRatios.includes(ratio)))
const missingRatios = computed(() => [...new Set(store.missingCovers.map(item => item.ratio))])

function charLength(value: string): number {
  return Array.from(value).length
}

function scriptSize(): string {
  const script = store.draft.script
  if (!script) return ''
  return formatSize(new TextEncoder().encode(script.content).length)
}

function coverUsers(ratio: CoverRatio): string {
  return store
    .platformsUsingRatio(ratio)
    .map(platform => getPlatformDef(platform).name)
    .join(' / ')
}

function coverShape(ratio: CoverRatio): string {
  return ratio === '3:4' ? 'vertical' : ratio === '16:9' ? 'wide' : ''
}

function coverLabel(ratio: CoverRatio): string {
  return COVER_RATIOS.find(item => item.id === ratio)?.label ?? ratio
}

function addTag(): void {
  const value = tagInput.value.trim()
  if (!value) return
  store.addTag(value)
  tagInput.value = ''
}

function onTagKeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter' || event.key === ',') {
    event.preventDefault()
    addTag()
  }
}

function togglePlatform(platform: PublishPlatform): void {
  expanded.value = expanded.value === platform ? null : platform
  if (expanded.value) store.ensureOverride(platform)
}

function overrideTitle(platform: PublishPlatform): string {
  return store.draft.overrides[platform]?.title ?? ''
}

function overrideDescription(platform: PublishPlatform): string {
  return store.draft.overrides[platform]?.description ?? ''
}

function setOverride(
  platform: PublishPlatform,
  field: 'title' | 'description',
  event: Event,
): void {
  store.ensureOverride(platform)
  const target = event.target as HTMLInputElement | HTMLTextAreaElement
  const override = store.draft.overrides[platform]
  if (override) override[field] = target.value
}

function restoreTitle(platform: PublishPlatform): void {
  store.ensureOverride(platform)
  const override = store.draft.overrides[platform]
  if (override) override.title = ''
}

function onCoverLoad(ratio: CoverRatio, event: Event): void {
  const image = event.target as HTMLImageElement
  if (image.naturalWidth && image.naturalHeight) {
    store.setCoverSize(ratio, image.naturalWidth, image.naturalHeight)
  }
}

function coverMeta(ratio: CoverRatio): string {
  const size = store.coverSizes[ratio]
  if (size) return `${size.width} × ${size.height}`
  const asset = store.draft.covers[ratio]
  return asset ? formatSize(asset.size) : '—'
}
</script>

<template>
  <section class="panel">
    <div class="panel-head">
      <div>
        <h2 class="panel-title">公共内容</h2>
        <p class="panel-sub">填写一次，标题、简介和话题自动同步到所选平台。</p>
      </div>
      <div class="panel-head-meta">
        <span class="badge-soft">{{ store.selectedPlatforms.length }} 个平台 · {{ store.selectedCount }} 个账号</span>
      </div>
    </div>
    <div class="panel-body">
      <div class="source-row">
        <div class="source-card">
          <div class="source-icon"><Icon name="file-text" /></div>
          <div class="source-copy">
            <div class="source-name">{{ store.draft.script?.name ?? '还没有选择文稿' }}</div>
            <div class="source-meta">
              {{ store.draft.script
                ? `文稿 · ${scriptSize()} · 可提取标题与简介`
                : '选择一个 .md 或 .txt 文稿，自动提取标题与简介' }}
            </div>
          </div>
          <button class="btn btn-sm" type="button" @click="store.pickScript()">
            {{ store.draft.script ? '更换文稿' : '选择文稿' }}
          </button>
        </div>
        <div class="source-card">
          <button
            v-if="store.draft.video"
            class="video-thumb"
            type="button"
            aria-label="预览本地视频"
            @click="videoOpen = true"
          >
            <Icon name="play" />
          </button>
          <div v-else class="source-icon"><Icon name="video" /></div>
          <div class="source-copy">
            <div class="source-name">{{ store.draft.video?.name ?? '还没有选择视频' }}</div>
            <div class="source-meta">
              {{ store.draft.video
                ? `${formatSize(store.draft.video.size)} · 引用源文件，不复制、不转码`
                : '从本机选择一条已经剪好的视频' }}
            </div>
          </div>
          <button class="btn btn-sm" type="button" @click="store.pickVideo()">
            {{ store.draft.video ? '重新选择' : '选择视频' }}
          </button>
        </div>
      </div>
      <div v-if="store.draft.video" class="video-path">
        <Icon name="folder" /><span>{{ store.draft.video.path }}</span>
      </div>

      <div class="field">
        <div class="field-head">
          <label class="field-label" for="commonTitle">标题</label>
          <span class="field-hint">
            {{ charLength(store.draft.title) }} 字 · {{ store.strictest.name }}上限 {{ store.strictest.limit }} 字，发布时自动适配
          </span>
        </div>
        <input
          id="commonTitle"
          v-model="store.draft.title"
          class="input title-input"
          placeholder="输入公共标题"
        />
        <div v-if="charLength(store.draft.title) > store.strictest.limit" class="field-foot">
          <span class="field-hint warn">
            公共标题超过{{ store.strictest.name }}上限，发布会按平台自动截断；可在下方平台专属设置中单独改写。
          </span>
        </div>
      </div>

      <div class="field">
        <div class="field-head">
          <label class="field-label" for="commonDescription">简介</label>
          <div class="field-inline">
            <button class="btn btn-sm" type="button" @click="store.extractSummary()">
              <Icon name="sparkles" />从文稿提取
            </button>
            <span class="api-hint">本地提取，不调用 AI</span>
          </div>
        </div>
        <textarea
          id="commonDescription"
          v-model="store.draft.description"
          class="textarea"
          rows="4"
          maxlength="500"
          placeholder="输入视频简介"
        ></textarea>
        <div class="field-foot">
          <span class="field-hint">发布前会按各平台简介上限自动截断。</span>
          <span class="char-counter">{{ charLength(store.draft.description) }} / 500</span>
        </div>
      </div>

      <div class="field">
        <div class="field-head">
          <span class="field-label">话题</span>
          <span class="field-hint">{{ store.draft.tags.length }} 个 · 各平台按上限取前 N 个</span>
        </div>
        <div class="tag-box">
          <span v-for="tag in store.draft.tags" :key="tag" class="tag-chip">
            {{ tag }}
            <button type="button" :aria-label="`删除话题 ${tag}`" @click="store.removeTag(tag)">
              <Icon name="x" />
            </button>
          </span>
          <input
            v-model="tagInput"
            class="tag-input"
            placeholder="输入话题，回车添加"
            aria-label="输入话题"
            @keydown="onTagKeydown"
          />
        </div>
        <div class="field-hint hint-block">支持逗号分隔和批量粘贴；发布时按平台上限取前 N 个。</div>
      </div>
    </div>
  </section>

  <section class="panel">
    <div class="panel-head">
      <div>
        <h2 class="panel-title">封面素材</h2>
        <p class="panel-sub">按所选平台的要求选择封面，保持原图，不自动裁剪。</p>
      </div>
      <div class="panel-head-meta">
        <span class="badge-soft">{{ coverRatios.map(coverLabel).join(' + ') || '暂无要求' }}</span>
      </div>
    </div>
    <div class="panel-body">
      <div class="cover-grid" :class="{ three: coverRatios.includes('16:9') }">
        <div v-for="ratio in coverRatios" :key="ratio" class="cover-card">
          <div class="cover-card-head">
            <div class="cover-card-title">
              <div class="cover-label">{{ coverLabel(ratio) }}</div>
              <div class="cover-sub">
                {{ coverUsers(ratio) ? `自动用于 ${coverUsers(ratio)}` : '当前所选平台未使用此比例' }}
              </div>
            </div>
            <button class="btn btn-sm" type="button" @click="store.pickCover(ratio)">
              {{ store.draft.covers[ratio] ? '替换' : '选择' }}
            </button>
          </div>
          <div
            v-if="store.draft.covers[ratio]"
            class="cover-shot"
            :class="coverShape(ratio)"
            role="button"
            tabindex="0"
            :aria-label="`预览${coverLabel(ratio)}`"
            @click="coverPreview = ratio"
          >
            <img
              v-if="store.coverUrls[ratio]"
              class="cover-image"
              :src="store.coverUrls[ratio]"
              :alt="coverLabel(ratio)"
              @load="onCoverLoad(ratio, $event)"
            />
            <div v-else class="cover-empty wide" style="position: absolute; inset: 0">
              <Icon name="image" /><span>无法预览，请重新选择</span>
            </div>
            <button
              class="cover-x"
              type="button"
              :aria-label="`移除${coverLabel(ratio)}`"
              @click.stop="store.removeCover(ratio)"
            >
              <Icon name="x" />
            </button>
          </div>
          <button
            v-else
            class="cover-empty"
            :class="coverShape(ratio)"
            type="button"
            @click="store.pickCover(ratio)"
          >
            <Icon name="image" />
            <span>选择{{ coverLabel(ratio) }}</span>
            <span>保持原图，不裁剪</span>
          </button>
          <div class="cover-foot">
            <span class="cover-file">{{ store.draft.covers[ratio]?.name ?? '未选择' }}</span>
            <span>{{ store.draft.covers[ratio] ? coverMeta(ratio) : '—' }}</span>
          </div>
          <div class="cover-hint">
            <Icon name="image" />
            {{
              coverUsers(ratio)
                ? `${coverUsers(ratio)}要求 ${ratio}，保持原图，不自动裁剪。`
                : '当前所选平台未使用此比例。'
            }}
          </div>
        </div>
      </div>
      <div v-if="missingRatios.length" class="inline-note warn">
        <Icon name="alert" />
        <span>
          缺少 {{ missingRatios.map(coverLabel).join('、') }}；发布时平台会改用视频首帧，建议先补齐。
        </span>
      </div>
    </div>
  </section>

  <section class="panel">
    <div class="panel-head">
      <div>
        <h2 class="panel-title">平台专属设置</h2>
        <p class="panel-sub">公共标题、简介、话题和封面已自动继承，这里只需补充平台差异。</p>
      </div>
      <div class="panel-head-meta"><span class="badge-soft">{{ store.selectedPlatforms.length }} 个平台</span></div>
    </div>
    <div class="panel-body">
      <template v-if="store.selectedPlatforms.length">
        <div
          v-for="platform in store.selectedPlatforms"
          :key="platform"
          class="pset"
          :class="{ open: expanded === platform }"
        >
          <button
            class="pset-head"
            type="button"
            :aria-expanded="expanded === platform"
            @click="togglePlatform(platform)"
          >
            <span class="platform-logo sm" :class="`p-${platform}`">
              {{ getPlatformDef(platform).short }}
            </span>
            <span class="pset-title">
              <strong>{{ getPlatformDef(platform).name }}</strong>
              <small>
                {{ store.accountsOf(platform).filter(a => store.draft.selectedAccountIds.includes(a.id)).length }} 个账号 ·
                标题上限 {{ getPlatformDef(platform).titleLimit }} 字 ·
                话题上限 {{ getPlatformDef(platform).tagLimit }} 个 ·
                封面 {{ getPlatformDef(platform).coverRatios.map(ratio => `${ratio}`).join(' + ') }}
              </small>
            </span>
            <span class="pset-chips">
              <span v-if="overrideTitle(platform).trim()" class="pill-warn">标题已覆盖</span>
              <span v-else class="pill-soft">继承公共内容</span>
            </span>
            <Icon :name="expanded === platform ? 'chevron-up' : 'chevron-down'" />
          </button>
          <div v-if="expanded === platform" class="pset-body">
            <div class="pset-grid">
              <div class="field">
                <div class="field-head">
                  <label class="field-label">标题</label>
                  <span class="char-counter">
                    {{ charLength(overrideTitle(platform) || store.draft.title) }} / {{ getPlatformDef(platform).titleLimit }}
                  </span>
                </div>
                <input
                  class="input"
                  :value="overrideTitle(platform)"
                  :maxlength="getPlatformDef(platform).titleLimit"
                  :placeholder="store.draft.title || '继承公共标题'"
                  @input="setOverride(platform, 'title', $event)"
                />
                <div class="mini-note">
                  <template v-if="overrideTitle(platform).trim()">
                    已覆盖公共标题
                    <button class="link-btn" type="button" @click="restoreTitle(platform)">恢复</button>
                  </template>
                  <template v-else>继承公共标题，修改后仅对当前平台生效</template>
                </div>
              </div>
              <div class="field">
                <div class="field-head">
                  <label class="field-label">简介</label>
                  <span class="char-counter">{{ charLength(overrideDescription(platform)) }} / 500</span>
                </div>
                <textarea
                  class="textarea compact"
                  maxlength="500"
                  :value="overrideDescription(platform)"
                  :placeholder="store.draft.description.slice(0, 50)"
                  @input="setOverride(platform, 'description', $event)"
                ></textarea>
                <div class="mini-note">留空则继承公共简介</div>
              </div>
            </div>
            <div class="pset-extra">
              <div class="mini-note">
                原创声明、位置、合集、分区等平台选项由发布流程按平台默认值处理；后续版本再开放逐项设置。
              </div>
            </div>
            <div class="pset-foot">
              <span>
                话题继承公共话题：共 {{ store.draft.tags.length }} 个，发布时取前
                {{ getPlatformDef(platform).tagLimit }} 个
              </span>
              <span>封面：{{ getPlatformDef(platform).coverRatios.join(' + ') }} · 保持原图</span>
            </div>
          </div>
        </div>
      </template>
      <div v-else class="empty-inline">
        <Icon name="users" />
        <span>还没有选择平台。回到「平台与账号」勾选后会在这里出现专属设置。</span>
        <button class="btn btn-sm" type="button" @click="store.setStep(1)">去选择</button>
      </div>
    </div>
  </section>

  <div v-if="videoOpen && store.draft.video" class="overlay" @click.self="videoOpen = false">
    <div class="modal modal-wide" role="dialog" aria-modal="true">
      <div class="modal-accent"></div>
      <div class="modal-head modal-head-wrap">
        <div class="modal-eyebrow">LOCAL VIDEO</div>
        <h2 class="modal-title">{{ store.draft.video.name }}</h2>
        <p class="modal-sub">{{ formatSize(store.draft.video.size) }} · 引用本地源文件，不复制、不转码</p>
        <button class="modal-close" type="button" aria-label="关闭" @click="videoOpen = false">
          <Icon name="x" />
        </button>
      </div>
      <div class="modal-body">
        <video v-if="store.videoUrl" class="video-preview" controls :src="store.videoUrl"></video>
        <div v-else class="inline-note warn"><Icon name="alert" /><span>视频文件无法读取，请重新选择。</span></div>
      </div>
      <div class="modal-foot">
        <span class="left-note">{{ store.draft.video.path }}</span>
        <button class="btn" type="button" @click="videoOpen = false">关闭</button>
      </div>
    </div>
  </div>

  <div v-if="coverPreview" class="overlay" style="background: rgba(10, 10, 10, 0.72)" @click.self="coverPreview = null">
    <button class="modal-overlay-close" type="button" aria-label="关闭" @click="coverPreview = null">
      <Icon name="x" />
    </button>
    <div class="cover-lightbox">
      <img v-if="store.coverUrls[coverPreview]" :src="store.coverUrls[coverPreview]" :alt="coverLabel(coverPreview)" />
    </div>
  </div>
</template>
