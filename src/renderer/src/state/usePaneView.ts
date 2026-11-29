/**
 * 内容页视图档的记忆与恢复（数据在 useSettings.viewModes，见 shared/ipc.ts）。
 *
 * 为什么是「派生 + 覆盖」而不是把 hook 的初值设成缓存：
 * settings 是异步加载的（load 回来前 viewModes 是空对象）——初值定死会让首帧读到空、
 * 之后再也不更新。派生（cached → 校验 → view）天然跟随加载完成；而「程序性改显」
 * （曲库切到电台页签时 fold 不可用，见 LibraryPane）走 override，**不落盘** ——
 * 那不是用户选的视图，写回缓存会把用户在服务器页签选好的 fold 记忆抹掉。
 */
import { useCallback, useState } from 'react'

import {
  PANE_VIEW_DEFAULT,
  PANE_VIEW_MODES,
  type PaneViewKey,
  type PaneViewMode
} from '@shared/ipc'

import { useSettings } from './useSettings'

/**
 * 纯解析：override 优先，其次校验过的缓存，最后默认档。
 * hook 的薄内核拆出来是为了能脱离 React 单测（校验口径与 normalizePaneViewModes 对齐）。
 */
export function resolvePaneView(
  key: PaneViewKey,
  cached: unknown,
  override: PaneViewMode | null
): PaneViewMode {
  if (override !== null && PANE_VIEW_MODES[key].includes(override)) return override
  if (cached !== undefined && PANE_VIEW_MODES[key].includes(cached as PaneViewMode)) {
    return cached as PaneViewMode
  }
  return PANE_VIEW_DEFAULT
}

/**
 * 某一页的视图档：`view` 当前档；`choose` 用户切换（落盘）；`show` 程序性改显（不落盘）。
 *
 * ★ choose 必须从 getState() 取最新 viewModes 再展开：patch 是**整份覆盖**这个键
 *   （主进程浅合并），用渲染闭包里的旧值会把别的窗口 / 别处刚写进的页档冲掉。
 */
export function usePaneView(key: PaneViewKey): {
  view: PaneViewMode
  choose: (mode: PaneViewMode) => void
  show: (mode: PaneViewMode) => void
} {
  const cached = useSettings((s) => s.settings.viewModes?.[key])
  const [override, setOverride] = useState<PaneViewMode | null>(null)
  const view = resolvePaneView(key, cached, override)

  const choose = useCallback(
    (mode: PaneViewMode) => {
      setOverride(null)
      const { settings, patch } = useSettings.getState()
      void patch({ viewModes: { ...settings.viewModes, [key]: mode } })
    },
    [key]
  )

  const show = useCallback((mode: PaneViewMode) => setOverride(mode), [])

  return { view, choose, show }
}
