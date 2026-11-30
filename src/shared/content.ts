import {
  getPlatformDef,
  sanitizeTitleFor,
  truncateTitle,
} from './platforms'
import type { DraftContent, PublishPlatform } from './types'

export function effectiveTitle(content: DraftContent, platform: PublishPlatform): string {
  const def = getPlatformDef(platform)
  const override = content.overrides[platform]?.title?.trim()
  const raw = override || content.title
  return truncateTitle(sanitizeTitleFor(platform, raw), def.titleLimit)
}

export function effectiveDescription(content: DraftContent, platform: PublishPlatform): string {
  const override = content.overrides[platform]?.description?.trim()
  return override || content.description.trim()
}

export function effectiveTags(content: DraftContent, platform: PublishPlatform): string[] {
  const def = getPlatformDef(platform)
  return content.tags
    .map(tag => tag.trim().replace(/^#+/, ''))
    .filter(Boolean)
    .slice(0, def.tagLimit)
}

/** Content is complete enough to open real publish pages. */
export function contentComplete(content: DraftContent): boolean {
  return !!content.video && effectiveTitle(content, 'douyin').length > 0
}

export function missingCovers(
  content: DraftContent,
  platforms: PublishPlatform[],
): Array<{ platform: PublishPlatform; ratio: keyof DraftContent['covers'] }> {
  const missing: Array<{ platform: PublishPlatform; ratio: keyof DraftContent['covers'] }> = []
  for (const platform of platforms) {
    for (const ratio of getPlatformDef(platform).coverRatios) {
      if (!content.covers[ratio]) missing.push({ platform, ratio })
    }
  }
  return missing
}
