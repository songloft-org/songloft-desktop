import type { CSSProperties } from 'react'

import { pluginFallbackHue, pluginDisplayName, type JSPlugin } from '@shared/plugin'

export type ExtStatus = 'active' | 'error' | 'disabled'

/**
 * 扩展在界面上的那份视图（管理页 / 详情弹窗 / 商店共用）。
 *
 * ★ 后端 `JSPlugin` 是事实源，这里只做三件纯映射：状态归一（inactive → disabled）、
 *   没有图标时按名字派生一个稳定色相、把可读名字收口到 `pluginDisplayName`。
 *   不做任何缓存 —— 插件列表本来就不大，多一份镜像只会多一处会漂的副本。
 */
export interface ExtView {
  plugin: JSPlugin
  /** entryPath（排序与身份都用它，不是数字 id） */
  id: string
  name: string
  version: string
  status: ExtStatus
  enabled: boolean
  permissions: string[]
  hue: number
  entryPath: string
}

export function toExtView(plugin: JSPlugin): ExtView {
  const status: ExtStatus =
    plugin.status === 'active' ? 'active' : plugin.status === 'error' ? 'error' : 'disabled'

  return {
    plugin,
    id: plugin.entryPath,
    name: pluginDisplayName(plugin),
    version: plugin.version,
    status,
    enabled: status === 'active',
    permissions: plugin.permissions ?? [],
    hue: pluginFallbackHue(plugin.entryPath || plugin.name),
    entryPath: plugin.entryPath
  }
}

/** 头像方块的内联底色：色相由名字派生，同一个插件在任何设备上都是同一个颜色 */
export function toneStyle(hue: number): CSSProperties {
  return { background: `hsl(${hue} 42% 56%)` }
}

export const STATUS_TIP: Record<ExtStatus, string> = {
  active: '运行中',
  error: '运行异常',
  disabled: '已停用'
}
