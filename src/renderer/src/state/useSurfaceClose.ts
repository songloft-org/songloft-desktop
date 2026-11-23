import { useLayoutEffect, useRef } from 'react'

import { useUi } from './useUi'

/**
 * 内容面（音乐 / 扩展）切换时关掉挂在自己身上的浮层。
 *
 * ★ 为什么需要它：tooltip / 下拉 / 弹窗都是 **portal 到 `.win`** 的 ——
 *   它们不在 `.surface` 的子树里，所以 `[data-hidden]` 的 visibility 管不到它们。
 *   用户在顶栏点「扩展 →」时，鼠标还悬在按钮上，tooltip 会留在新界面上，
 *   直到指针移动才消失 —— 看起来就是「切过去闪一下旧界面的东西」。
 * ★ 用 `useLayoutEffect` 而不是 `useEffect`：它和 DOM 的 `data-hidden` 在同一次提交里、
 *   浏览器绘制之前跑完，浮层与旧界面在同一帧消失，不会先画一帧残留。
 * ★ 用「上一次的面」比较而不是首次挂载就回调：首帧不该关掉任何东西。
 */
export function useCloseOnSurfaceChange(close: () => void): void {
  const surface = useUi((state) => state.surface)
  const latest = useRef(close)
  latest.current = close
  const previous = useRef(surface)

  useLayoutEffect(() => {
    if (previous.current === surface) return
    previous.current = surface
    latest.current()
  }, [surface])
}
