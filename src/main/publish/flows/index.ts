import type { PublishPlatform } from '@shared/types'
import type { PlatformAdapter } from './common'
import { bilibiliAdapter } from './bilibili'
import { douyinAdapter } from './douyin'
import { kuaishouAdapter } from './kuaishou'
import { shipinAdapter } from './shipin'
import { xiaohongshuAdapter } from './xiaohongshu'

export const ADAPTERS: Record<PublishPlatform, PlatformAdapter> = {
  douyin: douyinAdapter,
  kuaishou: kuaishouAdapter,
  shipin: shipinAdapter,
  xiaohongshu: xiaohongshuAdapter,
  bilibili: bilibiliAdapter,
}
