import type { CoverRatio } from './types'

export type { CoverRatio }

export const COVER_RATIOS = [
  { id: '3:4', label: '竖版 3:4', short: '3:4', width: 1080, height: 1440 },
  { id: '4:3', label: '横版 4:3', short: '4:3', width: 1440, height: 1080 },
  { id: '16:9', label: '横版 16:9', short: '16:9', width: 1920, height: 1080 },
] as const satisfies ReadonlyArray<{ id: CoverRatio; label: string; short: string; width: number; height: number }>

export function coverRatioLabel(ratio: CoverRatio): string {
  return COVER_RATIOS.find(item => item.id === ratio)?.label ?? ratio
}
