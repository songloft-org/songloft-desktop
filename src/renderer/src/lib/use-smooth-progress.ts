import { useEffect, useRef, useState } from 'react'

import { audioElement, usePlayer } from '@/state/usePlayer'

/**
 * 平滑的播放进度显示。
 *
 * store 的 `currentTime` 只在 `timeupdate`（Chromium 约 250ms 一次）时更新，直接拿它画
 * 进度条会一跳一跳。这里在两次更新之间做线性外推：显示值 = 基点 + 距基点时刻 × 播放速率，
 * 每帧（rAF）刷新一次；`position` 一变（timeupdate / seek / 切歌）就把基点重设一次，
 * 显示值不会漂。暂停时不外推，直接显示 store 值。
 *
 * ★ 刻意放进进度条组件里调用（PlayerProgress / MiniBar）：每帧一次 setState 只重渲染
 *   进度条这一小块；提到 PlayerBar / BigScreen / MiniForm 那层去，整棵外壳就会跟着 60fps
 *   重渲染（BigScreen 的歌词、队列都在里面）。
 */
export function useSmoothProgress(position: number, duration: number): number {
  const playing = usePlayer((s) => s.playing)
  const [shown, setShown] = useState(position)

  /* 基点：store 值与收到它的时刻。prop 一变就重设，外推从新的基点重新起步 */
  const base = useRef(position)
  const baseAt = useRef(0)
  useEffect(() => {
    base.current = position
    baseAt.current = performance.now()
    setShown(position)
  }, [position])

  useEffect(() => {
    /* 暂停 ↔ 恢复都把基点时刻重置到「现在」：暂停期间 position 不再步进，
       baseAt 还停在暂停前，恢复时不重置会把整段暂停时长外推进去（进度条
       先跳到几十秒外、等下一个 timeupdate 才弹回来）。base 不动，只是换起点。 */
    baseAt.current = performance.now()
  }, [playing])

  useEffect(() => {
    if (!playing) return
    let raf = 0
    const tick = (): void => {
      const rate = audioElement?.playbackRate || 1
      setShown(
        Math.min(base.current + ((performance.now() - baseAt.current) / 1000) * rate, duration)
      )
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing, duration])

  return playing ? shown : position
}
