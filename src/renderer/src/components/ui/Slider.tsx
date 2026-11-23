import { useCallback, useRef, useState } from 'react'

export interface SliderProps {
  value: number
  max: number
  onChange: (value: number) => void
  /** 拖动结束（写盘 / 发给设备），不传则只用 onChange */
  onCommit?: (value: number) => void
  ariaLabel: string
  className?: string
}

/**
 * 细线滑条（音量、迷你窗设置共用）。
 *
 * 拖动期间只回调 onChange（内存里生效），松手再 onCommit —— 每移一像素就写一次盘
 * 既没必要，也会让「拖完立刻退出」这种场景丢最后一次值。
 */
export function Slider({ value, max, onChange, onCommit, ariaLabel, className = '' }: SliderProps) {
  const ref = useRef<HTMLDivElement>(null)
  const dragging = useRef(false)
  const [, force] = useState(0)

  const ratioAt = useCallback((clientX: number): number => {
    const element = ref.current
    if (!element) return 0
    const rect = element.getBoundingClientRect()
    if (rect.width <= 0) return 0
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
  }, [])

  const down = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault()
    ref.current?.setPointerCapture(event.pointerId)
    dragging.current = true
    force((n) => n + 1)
    onChange(ratioAt(event.clientX) * max)
  }

  const move = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return
    onChange(ratioAt(event.clientX) * max)
  }

  const up = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return
    dragging.current = false
    force((n) => n + 1)
    onCommit?.(ratioAt(event.clientX) * max)
  }

  const percent = Math.max(0, Math.min(100, max > 0 ? (value / max) * 100 : 0))

  return (
    <div
      ref={ref}
      className={`slider group relative flex h-4 w-13 items-center ${className}`}
      role="slider"
      tabIndex={0}
      aria-label={ariaLabel}
      aria-valuemin={0}
      aria-valuemax={Math.round(max)}
      aria-valuenow={Math.round(value)}
      data-dragging={dragging.current}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onKeyDown={(event) => {
        if (event.key === 'ArrowRight') {
          event.preventDefault()
          onChange(Math.min(max, value + max * 0.05))
          onCommit?.(Math.min(max, value + max * 0.05))
        } else if (event.key === 'ArrowLeft') {
          event.preventDefault()
          onChange(Math.max(0, value - max * 0.05))
          onCommit?.(Math.max(0, value - max * 0.05))
        }
      }}
    >
      <div className="slider-track bg-line h-[3px] w-full overflow-hidden rounded-full">
        <div
          className="slider-fill bg-accent h-full rounded-full"
          style={{ width: `${percent}%` }}
        />
      </div>
      <div
        className="slider-knob bg-accent pointer-events-none absolute h-2 w-2 rounded-full opacity-0 transition-opacity group-hover:opacity-100 group-data-[dragging=true]:opacity-100"
        style={{ left: `calc(${percent}% - 4px)` }}
      />
    </div>
  )
}
