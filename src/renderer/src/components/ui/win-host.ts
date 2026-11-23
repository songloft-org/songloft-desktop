import { useLayoutEffect, useRef, useState } from 'react'

/**
 * 浮层的挂载宿主：组件最近的 `.win` 祖先。
 *
 * `.win` 就是应用窗体卡片（也是 Electron 的 BrowserWindow），浮层用
 * `absolute inset-0` 盖住的应当是窗体而不是整个文档。解析放在 useLayoutEffect 里，
 * 保证首帧绘制前就有宿主，弹层不会先闪在原位置。
 */
export function useWinHost<T extends HTMLElement>() {
  const ref = useRef<T | null>(null)
  const [host, setHost] = useState<HTMLElement | null>(null)

  useLayoutEffect(() => {
    setHost(ref.current?.closest<HTMLElement>('.win') ?? null)
  }, [])

  return { ref, host }
}
