import { useCallback, useEffect } from 'react'

/**
 * 渲染层驱动的窗口拖拽（替代 `-webkit-app-region`）。
 *
 * 用法：给可拖区域的根元素挂 `onPointerDownCapture={useWindowDrag()}`。
 *
 * ★ 为什么不用 app-region：它在容器/空白节点上反复失效（只有 LOGO 与文字这类
 *   有绘制内容的叶子生效），行为不可控。改为按下时通知主进程轮询光标移动窗口。
 * ★ 命中按钮 / 输入框 / 链接不拖：点它们还是点，不会被窗口拖动消费。
 *   用 `closest` 排除，而不是依赖 app-region 的 no-drag 减区。
 */
export function useWindowDrag(): (event: React.PointerEvent) => void {
  // 结束拖拽：松键 / 指针取消 / 窗口失焦，三个出口都通知主进程停轮询
  useEffect(() => {
    const stop = () => {
      void window.songloft.window.dragEnd()
    }
    window.addEventListener('pointerup', stop, true)
    window.addEventListener('pointercancel', stop, true)
    window.addEventListener('blur', stop)
    return () => {
      window.removeEventListener('pointerup', stop, true)
      window.removeEventListener('pointercancel', stop, true)
      window.removeEventListener('blur', stop)
    }
  }, [])

  return useCallback((event: React.PointerEvent) => {
    // 只认左键；右键菜单与中键滚动不触发
    if (event.button !== 0) return
    const target = event.target as HTMLElement
    if (target.closest('button, a, input, select, textarea, [data-no-drag]')) return
    void window.songloft.window.dragStart()
  }, [])
}
