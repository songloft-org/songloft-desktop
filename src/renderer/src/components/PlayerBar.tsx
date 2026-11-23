import { useEffect, useRef, useState } from 'react'
import { CoverArt, Icon } from './ui/Icon'
import { CoverImg } from './ui/CoverImg'
import { QueuePanel } from './QueuePanel'
import { Tooltip } from './ui/Tooltip'
import type { Track } from '@/lib/data'

export const MODES = [
  { icon: 'i-shuffle', title: '随机' },
  { icon: 'i-repeat', title: '列表循环' },
  { icon: 'i-repeat1', title: '单曲循环' }
] as const

const ICON_BTN =
  'icon-btn [&_.icon]:h-[15px] [&_.icon]:w-[15px] [&.on]:text-accent text-ink-2 grid duration-[150ms] h-6.5 hover:bg-surface-2 hover:text-ink place-items-center rounded-md transition-all w-6.5'

export function PlayerBar({
  mode,
  onMode,
  playing,
  onToggle,
  liked,
  onLike,
  onGotoBig,
  track,
  onPrev,
  onNext,
  queue,
  curIdx,
  onPlayIdx,
  onRemoveIdx,
  onSubtitle,
  subtitleOn
}: {
  mode: number
  onMode: () => void
  playing: boolean
  onToggle: () => void
  liked: boolean
  onLike: () => void
  onGotoBig: () => void
  track: Track
  onPrev: () => void
  onNext: () => void
  queue: Track[]
  curIdx: number
  onPlayIdx: (i: number) => void
  onRemoveIdx: (i: number) => void
  onSubtitle?: () => void
  subtitleOn?: boolean
}) {
  // 队列浮层：播放条贴窗口底，浮层向上展开；点播放条以外收起，Esc 同效
  const [queueOpen, setQueueOpen] = useState(false)
  const barRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (!queueOpen) return
    const onDown = (e: MouseEvent) => {
      if (!barRef.current?.contains(e.target as Node)) setQueueOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setQueueOpen(false)
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [queueOpen])
  return (
    <div ref={barRef} className="playbar bg-surface border-line border-t relative">
      <div className="progress-top [&_i::after]:bg-accent [&_i::after]:content-[''] [&_i::after]:h-2 [&_i::after]:absolute [&_i::after]:rounded-full [&_i::after]:-right-1 [&_i::after]:top-[-2.5px] [&_i::after]:w-2 [&_i]:bg-accent [&_i]:block [&_i]:h-full [&_i]:relative [&_i]:w-[38%] bg-line h-[3px] left-0 absolute right-0 top-[-1px] z-2">
        <i></i>
      </div>
      <div className="ctrl-row [&_.icon-btn]:h-6.5 [&_.icon-btn]:w-6.5 items-center grid gap-3 grid-cols-[1fr_auto_1fr] h-14 pb-0 pt-1.5 px-4">
        <div className="ctrl-left items-center flex gap-2.5 min-w-0">
          <Tooltip content="点击进入大屏">
            <div
              className="thumb [&_.expand-hint]:bg-[rgba(0,0,0,.55)] [&_.expand-hint]:bottom-[1px] [&_.expand-hint]:text-white [&_.expand-hint]:grid [&_.expand-hint]:h-[13px] [&_.expand-hint]:place-items-center [&_.expand-hint]:absolute [&_.expand-hint]:rounded-[3px] [&_.expand-hint]:right-[1px] [&_.expand-hint]:w-[13px] [&_.expand-hint_.icon]:h-[9px] [&_.expand-hint_.icon]:stroke-[2] [&_.expand-hint_.icon]:w-[9px] [&_svg]:h-full [&_svg]:w-full cursor-pointer flex-none h-8.5 overflow-hidden relative rounded-[5px] w-8.5"
              onClick={onGotoBig}
            >
              <CoverArt />
              {/* 服务端封面（coverUrl 是原始路径，CoverImg 统一拼 access_token）；失败回退品牌占位 */}
              <CoverImg raw={track.coverUrl} width={96} />
              <span className="expand-hint">
                <Icon name="i-expand" />
              </span>
            </div>
          </Tooltip>
          <div className="meta [&_.artist]:text-ink-3 [&_.artist]:text-[11px] [&_.artist]:overflow-hidden [&_.artist]:text-ellipsis [&_.artist]:whitespace-nowrap [&_.song]:text-ink [&_.song]:text-[12px] [&_.song]:font-semibold [&_.song]:overflow-hidden [&_.song]:text-ellipsis [&_.song]:whitespace-nowrap min-w-0">
            <div className="song">{track.title}</div>
            <div className="artist">{track.artist}</div>
          </div>
          <Tooltip content="喜欢">
            <button
              className={`icon-btn heart ${ICON_BTN} [&.on]:text-accent${liked ? ' on' : ''}`}
              onClick={onLike}
            >
              <Icon name="i-heart" />
            </button>
          </Tooltip>
        </div>
        <div className="ctrl-mid [&_.divider]:bg-line [&_.divider]:h-4 [&_.divider]:mx-1 [&_.divider]:my-0 [&_.divider]:w-[1px] items-center flex gap-1.5">
          <Tooltip content="点击轮换：随机→列表循环→单曲循环">
            <button className={ICON_BTN} onClick={onMode}>
              <Icon name={MODES[mode].icon} />
            </button>
          </Tooltip>
          <span className="divider"></span>
          <Tooltip content="上一首">
            <button className={ICON_BTN} onClick={onPrev}>
              <Icon name="i-prev" />
            </button>
          </Tooltip>
          <Tooltip content="播放/暂停">
            <button
              className="play-main [&_.icon]:fill-white [&_.icon]:h-4 [&_.icon]:stroke-none [&_.icon]:w-4 bg-accent text-white grid flex-none h-7.5 hover:bg-accent-strong place-items-center rounded-full w-7.5"
              onClick={onToggle}
            >
              <Icon name={playing ? 'i-pause' : 'i-play'} />
            </button>
          </Tooltip>
          <Tooltip content="下一首">
            <button className={ICON_BTN} onClick={onNext}>
              <Icon name="i-next" />
            </button>
          </Tooltip>
          <Tooltip content="DLNA 投放">
            <button className={ICON_BTN}>
              <Icon name="i-cast" />
            </button>
          </Tooltip>
        </div>
        <div className="ctrl-right items-end flex flex-col gap-[3px]">
          <div className="time [&_b]:text-ink-2 [&_b]:font-semibold text-ink-3 text-[11px] whitespace-nowrap">
            <b>01:24</b> / {track.duration}
          </div>
          <div className="ctrl-right-actions items-center flex gap-1">
            <Tooltip content="桌面歌词">
              <button
                className={`icon-btn cc-on ${ICON_BTN}${subtitleOn ? ' on text-accent' : ''}`}
                onClick={() => onSubtitle?.()}
              >
                <Icon name="i-cc" />
              </button>
            </Tooltip>
            <Tooltip content={`播放队列（${queue.length} 首）`}>
              <button
                className={`icon-btn queue-btn ${ICON_BTN}${queueOpen ? ' on' : ''}`}
                onClick={() => setQueueOpen((v) => !v)}
              >
                <Icon name="i-queue" />
              </button>
            </Tooltip>
            <Icon name="i-volume" className="h-4 w-4" />
            <div className="volbar [&_i]:bg-accent [&_i]:block [&_i]:h-full [&_i]:w-[60%] bg-line h-[3px] ml-0.5 overflow-hidden rounded-xs w-13">
              <i></i>
            </div>
          </div>
        </div>
      </div>

      {/* 播放队列浮层：播放条贴窗口底，向上展开（标题栏在上，与迷你队列的底部标题栏不同）；
          挂在 playbar 内——点外收起的判定以整条播放条为界，点播放条其他按钮不打断 */}
      {queueOpen ? (
        <div className="pb-queue-pop absolute bottom-[calc(100%+6px)] right-2.5 z-30">
          <QueuePanel
            headTop
            rows={queue.map((t, i) => ({
              idx: String(i + 1).padStart(2, '0'),
              tt: t.title,
              dur: t.duration,
              cur: i === curIdx
            }))}
            onRowClick={onPlayIdx}
            onRemove={onRemoveIdx}
            onClose={() => setQueueOpen(false)}
          />
        </div>
      ) : null}
    </div>
  )
}
