import { useRef } from 'react'

import { formatDuration } from '@/lib/format'

export interface PlayerProgressProps {
  /** 总时长（秒）。<= 0 时不可拖 */
  duration: number
  /** 播放器当前的位置（秒） */
  position: number
  /** 拖动中松手前的位置（秒），null = 没在拖。由调用方持有（那行时长也要跟着走） */
  scrub: number | null
  onScrub: (seconds: number | null) => void
  onSeek: (seconds: number) => void
  onSeekBy: (delta: number) => void
  className?: string
}

/**
 * 播放进度条：底栏、满窗、迷你条共用。
 *
 * ★ 抽出来的理由不是少写几行 JSX，而是「拖动期间只动本地 scrub、松手才 seek」
 *   这一套**只能有一份** —— 两处各写一遍，迟早只有一处还记着松手才 seek，
 *   另一处每移一像素就写一次 currentTime，把解码器的缓冲反复丢掉。
 */
export function PlayerProgress({
  duration,
  position,
  scrub,
  onScrub,
  onSeek,
  onSeekBy,
  className = ''
}: PlayerProgressProps) {
  // ★ 用 ref 判「是否在拖」：pointermove 的闭包拿到的可能还是上一帧的 state
  const scrubbing = useRef(false)

  const secondsAt = (clientX: number, element: HTMLElement): number => {
    const rect = element.getBoundingClientRect()
    if (rect.width <= 0) return 0
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
    return ratio * duration
  }

  const begin = (event: React.PointerEvent<HTMLDivElement>) => {
    if (duration <= 0) return
    event.preventDefault()
    scrubbing.current = true
    event.currentTarget.setPointerCapture(event.pointerId)
    onScrub(secondsAt(event.clientX, event.currentTarget))
  }

  const move = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!scrubbing.current) return
    onScrub(secondsAt(event.clientX, event.currentTarget))
  }

  const end = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!scrubbing.current) return
    scrubbing.current = false
    const target = secondsAt(event.clientX, event.currentTarget)
    onScrub(null)
    onSeek(target)
  }

  const cancel = () => {
    if (!scrubbing.current) return
    scrubbing.current = false
    onScrub(null)
  }

  const shown = scrub ?? position
  const percent = duration > 0 ? (shown / duration) * 100 : 0

  return (
    <div
      className={`playerbar-progress group absolute inset-x-0 top-[-1px] z-[2] h-[3px] cursor-pointer ${className}`}
      role="slider"
      tabIndex={0}
      aria-label="播放进度"
      aria-valuemin={0}
      aria-valuemax={Math.round(duration)}
      aria-valuenow={Math.round(shown)}
      aria-valuetext={`${formatDuration(shown)} / ${formatDuration(duration)}`}
      data-dragging={scrub !== null}
      onPointerDown={begin}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={cancel}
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
      <div className="absolute inset-0 bg-line" />
      <div
        className="playerbar-progress-fill bg-accent absolute inset-y-0 left-0"
        style={{ width: `${percent}%` }}
      >
        <i className="bg-accent absolute -right-1 top-[-2.5px] h-2 w-2 rounded-full opacity-0 transition-opacity group-hover:opacity-100 group-data-[dragging=true]:opacity-100" />
      </div>
    </div>
  )
}
