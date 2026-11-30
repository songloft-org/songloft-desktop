/**
 * 播放进度条 —— 贴播放条顶的那条 3px 细线（大屏 playbar 同款复用）。
 *
 * 逻辑照旧 renderer 的 PlayerProgress 原样搬来（`.Trash-0/renderer-ui2-20261123`），
 * 一句话版本：**拖动期间只动本地 scrub、松手才 seek**。抽成组件不是为了少写几行 JSX，
 * 而是这套 scrub 协议（连同 scrubbing ref、方向键）**只能有一份** —— 两处各写一遍的话，
 * 迟早只有一处还记着「松手才 seek」，另一处每移动一像素就写一次 audio.currentTime，
 * 把解码器的缓冲反复丢掉。
 *
 * scrub 状态由调用方持有（props 进出）：拖动期间时间行「已播 / 总长」也要跟着走，
 * 那份值在调用方手里。视觉沿用 `.progress-top` 的设计：3px 细线，hover / 拖动加粗到 5px，
 * accent 填充 + 端点圆点（圆点只在 hover / 拖动时显现，与 ui/Slider 的 knob 口径一致）。
 */

import { useRef } from 'react'

import { formatDuration } from '@/lib/format'
import { useSmoothProgress } from '@/lib/use-smooth-progress'

export interface PlayerProgressProps {
  /** 总时长（秒）。<= 0 时不可拖 */
  duration: number
  /** 播放器当前的位置（秒） */
  position: number
  /** 拖动中松手前的位置（秒），null = 没在拖。**由调用方持有**（见文件头） */
  scrub: number | null
  onScrub: (seconds: number | null) => void
  onSeek: (seconds: number) => void
  onSeekBy: (delta: number) => void
  /** 不画未填充段的轨道底色（bg-line）：大屏用（2026-11-28 用户定稿），主播放条不动 */
  noTrack?: boolean
}

export function PlayerProgress({
  duration,
  position,
  scrub,
  onScrub,
  onSeek,
  onSeekBy,
  noTrack = false
}: PlayerProgressProps): React.JSX.Element {
  // ★ 用 ref 而不是用 scrub 判「是否在拖」：pointermove 的闭包拿到的可能还是上一帧的 state
  const scrubbing = useRef(false)

  /** 指针横坐标 → 秒 */
  const secondsAt = (clientX: number, el: HTMLElement): number => {
    const rect = el.getBoundingClientRect()
    if (rect.width <= 0) return 0
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
    return ratio * duration
  }

  const beginScrub = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (duration <= 0) return
    event.preventDefault()
    scrubbing.current = true
    event.currentTarget.setPointerCapture(event.pointerId)
    onScrub(secondsAt(event.clientX, event.currentTarget))
  }

  const moveScrub = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (!scrubbing.current) return
    onScrub(secondsAt(event.clientX, event.currentTarget))
  }

  const endScrub = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (!scrubbing.current) return
    scrubbing.current = false
    const target = secondsAt(event.clientX, event.currentTarget)
    onScrub(null)
    onSeek(target)
  }

  const cancelScrub = (): void => {
    if (!scrubbing.current) return
    scrubbing.current = false
    onScrub(null)
  }

  /*
   * store 的 currentTime 只在 timeupdate（约 250ms 一次）更新，直接画会一跳一跳；
   * 播放中在两跳之间按速率外推、每帧刷新（见 use-smooth-progress）。拖动期间外推值
   * 让位给 scrub（scrub ?? smooth），松手 seek 后 store 值变、基点重设、无缝接上。
   */
  const smooth = useSmoothProgress(position, duration)
  const shown = scrub ?? smooth
  const pct = duration > 0 ? Math.max(0, Math.min(100, (shown / duration) * 100)) : 0

  return (
    /*
     * 命中带比视觉线高（14px，垂直居中于贴栏顶那条线），细线才好点。
     * 拖动期间只更新本地 scrub，松手才真去 seek —— 见文件头；左右方向键 ±5s。
     */
    <div
      className="progress-top group/pt absolute inset-x-0 -top-[6.5px] z-2 h-[14px] cursor-pointer select-none [touch-action:none]"
      role="slider"
      tabIndex={0}
      aria-label="播放进度"
      aria-valuemin={0}
      aria-valuemax={Math.round(duration)}
      aria-valuenow={Math.round(shown)}
      aria-valuetext={`${formatDuration(shown)} / ${formatDuration(duration)}`}
      data-dragging={scrub !== null}
      onPointerDown={beginScrub}
      onPointerMove={moveScrub}
      onPointerUp={endScrub}
      onPointerCancel={cancelScrub}
      onKeyDown={(event) => {
        if (duration <= 0) return
        if (event.key === 'ArrowRight') {
          event.preventDefault()
          onSeekBy(5)
        } else if (event.key === 'ArrowLeft') {
          event.preventDefault()
          onSeekBy(-5)
        }
      }}
    >
      {/* 视觉线：贴播放条顶（wrapper 内 top-5.5px = 播放条坐标 -1px），hover / 拖动 3px→5px。
          noTrack 时不画轨道底色，只剩 accent 填充段（大屏 2026-11-28 用户定稿） */}
      {!noTrack ? (
        <div className="absolute inset-x-0 top-[5.5px] h-[3px] bg-line transition-[height] duration-150 group-hover/pt:h-[5px] group-data-[dragging=true]/pt:h-[5px]" />
      ) : null}
      <i
        className="absolute left-0 top-[5.5px] block h-[3px] bg-accent transition-[height] duration-150 group-hover/pt:h-[5px] group-data-[dragging=true]/pt:h-[5px]"
        style={{ width: `${pct}%` }}
      />
      {/* 端点圆点：hover / 拖动时显现（与 ui/Slider 的 knob 同口径） */}
      <i
        className="absolute top-[3px] h-2 w-2 -translate-x-1/2 rounded-full bg-accent opacity-0 transition-opacity duration-150 group-hover/pt:opacity-100 group-data-[dragging=true]/pt:opacity-100"
        style={{ left: `${pct}%` }}
      />
    </div>
  )
}
