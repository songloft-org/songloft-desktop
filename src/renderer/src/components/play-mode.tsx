/**
 * 播放模式（列表循环 / 单曲循环 / 随机）在界面上长什么样。
 *
 * ★ 单开一个模块：底栏、满窗播放、迷你条**三处**共用。放进其中任何一个，
 *   另外两处就得 import「主播放器的界面」—— 而迷你条跑在另一个窗口里，
 *   那一下等于让迷你窗反向依赖主窗口。
 * ★ 每一档必须各有一颗不同的图标：模式是「点一下换一档」的循环，界面上只有图标
 *   在示意当前是哪一档；两档共用一颗，那一次点击看上去就是「没反应」。
 */
import type { PlayMode } from '@shared/types'

import { Icon } from './ui/Icon'

export function modeIcon(mode: PlayMode, className?: string): React.ReactNode {
  switch (mode) {
    case 'loop':
      return <Icon name="i-repeat" className={className} />
    case 'single':
      return <Icon name="i-repeat1" className={className} />
    case 'random':
      return <Icon name="i-shuffle" className={className} />
  }
}

/** 底栏 / 满窗那一档的图标 */
export const MODE_ICON: Record<PlayMode, React.ReactNode> = {
  loop: modeIcon('loop'),
  single: modeIcon('single'),
  random: modeIcon('random')
}

/** 播放模式 → 文案（tooltip 与 aria-label 共用同一份说法） */
export const MODE_LABEL: Record<PlayMode, string> = {
  loop: '列表循环',
  single: '单曲循环',
  random: '随机播放'
}
