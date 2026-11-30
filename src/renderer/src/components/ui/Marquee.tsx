/**
 * 行内跑马灯：宽度装不下就在行内往返滚动，**绝不省略号截断**。
 *
 * ★ 溢出判定在 JS（内层 scrollWidth > 外层 clientWidth），外层挂 data-scroll：
 *   内层起 CSS 动画（见 base.css 的 .marquee），位移量与时长按溢出像素由 JS 写进
 *   CSS 变量（35px/s，两端有停顿便于阅读，时长钳 6–20s）。量测时机：文本变化
 *   （切歌）与外层尺寸变化（窗口缩放 / 拖宽手柄）—— 装得下就是一段普通文本，不动。
 * ★ 短文本的居中：外层不写 text-align，继承外层的对齐（大屏歌名居中）；一旦
 *   进入滚动态，切成左对齐（否则超宽文本居中放会两端各切掉一半，动画方向也不对）。
 * ★ 这是纯展示件：不接受交互、不参与焦点顺序。
 */

import { useLayoutEffect, useRef } from 'react'

export function Marquee(props: {
  text: string
  /** 外层类名（尺寸约束在这里给：min-w-0 / flex-initial 之类） */
  className?: string
  /** 内层类名（字体与内边距） */
  innerClassName?: string
}) {
  const outerRef = useRef<HTMLDivElement>(null)
  const innerRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const outer = outerRef.current
    const inner = innerRef.current
    if (!outer || !inner) return

    const apply = (): void => {
      const shift = Math.ceil(inner.scrollWidth - outer.clientWidth)
      if (shift > 0) {
        outer.dataset.scroll = 'true'
        const dur = Math.min(20, Math.max(6, shift / 35))
        inner.style.setProperty('--marquee-shift', `${-shift}px`)
        inner.style.setProperty('--marquee-dur', `${dur.toFixed(1)}s`)
      } else {
        delete outer.dataset.scroll
        inner.style.removeProperty('--marquee-shift')
        inner.style.removeProperty('--marquee-dur')
      }
    }

    apply()
    const observer = new ResizeObserver(apply)
    observer.observe(outer)
    return () => observer.disconnect()
  }, [props.text])

  return (
    <div ref={outerRef} className={`marquee${props.className ? ` ${props.className}` : ''}`}>
      <div
        ref={innerRef}
        className={`marquee-inner${props.innerClassName ? ` ${props.innerClassName}` : ''}`}
      >
        {props.text}
      </div>
    </div>
  )
}
