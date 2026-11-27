import { useLayoutEffect, useRef, useState } from 'react'

/**
 * 浮层的挂载宿主：组件最近的 `.win` 祖先。
 *
 * `.win` 就是应用窗体卡片（也是 Electron 的 BrowserWindow），浮层用
 * `absolute inset-0` 盖住的应当是窗体而不是整个文档。
 *
 * ★ 解析必须**每次渲染后都重跑**（不能只跑一次）：模态家族几乎都是「关闭态
 *   返回 null」—— 挂载那一刻 ref 上还没有任何节点，空依赖 effect 跑完 host
 *   永远是 null，portal 分支成了死代码，浮层一直原地渲染；原地藏在一个
 *   `display:none` 祖先（如迷你形态的 form-main）里时整个不可见 —— 迷你形态
 *   点 DLNA「没反应」即此。打开那一帧 ref 附上了节点，这里立刻补上宿主，
 *   useLayoutEffect 先于绘制，下一渲染就 portal 进 .win，无闪烁。
 *   setHost 同值时 React 直接 bail out，常驻组件（如 Tooltip）零额外渲染。
 */
export function useWinHost<T extends HTMLElement>() {
  const ref = useRef<T | null>(null)
  const [host, setHost] = useState<HTMLElement | null>(null)

  useLayoutEffect(() => {
    setHost(ref.current?.closest<HTMLElement>('.win') ?? null)
  })

  return { ref, host }
}
