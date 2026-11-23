import { useEffect } from 'react'
import type { RefObject } from 'react'

/*
 * 下拉（排序等）的外点收起：开着时在捕获阶段监听 pointerdown，
 * 落点不在容器内就收起。容器应包住触发钮与菜单（如 .sortdd 那层）——
 * 菜单若是 opacity/transform 淡入的常驻元素而非卸载，监听必须挂 document
 * 捕获段，才能赶在其它点击行为（如再次点开按钮的 toggle）之前收口。
 */
export function useDismissOnOutside(
  ref: RefObject<HTMLElement | null>,
  open: boolean,
  close: () => void
): void {
  useEffect(() => {
    if (!open) return
    const onDocDown = (event: PointerEvent) => {
      const target = event.target
      if (target instanceof Element && ref.current?.contains(target)) return
      close()
    }
    document.addEventListener('pointerdown', onDocDown, true)
    return () => document.removeEventListener('pointerdown', onDocDown, true)
  }, [ref, open, close])
}
