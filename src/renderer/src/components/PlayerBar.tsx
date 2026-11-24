import { useEffect, useRef, useState } from 'react'
import { CoverArt, Icon } from './ui/Icon'
import { CoverImg } from './ui/CoverImg'
import { PlayerProgress } from './PlayerProgress'
import { QueuePanel } from './QueuePanel'
import { Tooltip } from './ui/Tooltip'
import { Slider } from './ui/Slider'
import { formatDuration, sec } from '@/lib/format'
import { usePlayer } from '@/state/usePlayer'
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

  /*
   * 进度与时间（接真播放状态）：duration 优先用播放器实时值（流媒体的元数据时长），
   * 没有再退曲目元数据；scrub 由本组件持有，拖动期间时间行跟手（见 PlayerProgress）。
   */
  const currentTime = usePlayer((s) => s.currentTime)
  const playerDuration = usePlayer((s) => s.duration)
  const seek = usePlayer((s) => s.seek)
  const seekBy = usePlayer((s) => s.seekBy)
  const [scrub, setScrub] = useState<number | null>(null)
  const metaDuration = sec(track.duration)
  const duration =
    playerDuration > 0 ? playerDuration : Number.isNaN(metaDuration) ? 0 : metaDuration
  const position = scrub ?? currentTime

  /* 音量（接真播放状态）：静音或音量为 0 都显示静音图标；Slider 0-100，落盘在松手时 */
  const volume = usePlayer((s) => s.volume)
  const muted = usePlayer((s) => s.muted)
  const setVolume = usePlayer((s) => s.setVolume)
  const toggleMute = usePlayer((s) => s.toggleMute)
  const flushVolume = usePlayer((s) => s.flushVolume)
  const muteIcon = muted || volume === 0 ? 'i-volume-x' : 'i-volume'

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
  /*
   * 大屏入口（封面缩略图）：hover 浮现半透明蒙版 + 三层向上箭头错峰上浮（.thumb-veil，
   * 样式在 theme.css）。只有真封面（coverUrl 有值）才算「有歌可展开」—— 占位封面
   * （无歌 / 封面缺失）不给蒙版、不响应点击、也不挂 tooltip。
   */
  const expandable = Boolean(track.coverUrl)
  const thumb = (
    <div
      className={`thumb relative flex-none h-8.5 w-8.5 overflow-hidden rounded-[5px]${expandable ? ' cursor-pointer' : ''}`}
      onClick={expandable ? onGotoBig : undefined}
    >
      <CoverArt />
      {/* 服务端封面（coverUrl 是原始路径，CoverImg 统一拼 access_token）；失败回退品牌占位 */}
      <CoverImg raw={track.coverUrl} width={96} />
      {expandable ? (
        <span className="thumb-veil" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      ) : null}
    </div>
  )
  return (
    <div ref={barRef} className="playbar bg-surface border-line border-t relative">
      <PlayerProgress
        duration={duration}
        position={currentTime}
        scrub={scrub}
        onScrub={setScrub}
        onSeek={seek}
        onSeekBy={seekBy}
      />
      <div className="ctrl-row [&_.icon-btn]:h-6.5 [&_.icon-btn]:w-6.5 items-center grid gap-3 grid-cols-[1fr_auto_1fr] h-14 pb-0 pt-1.5 px-4">
        <div className="ctrl-left items-center flex gap-2.5 min-w-0">
          {expandable ? <Tooltip content="点击进入大屏">{thumb}</Tooltip> : thumb}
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
            <b>{formatDuration(position)}</b> / {formatDuration(duration)}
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
            <Tooltip content={muted ? '取消静音' : '静音'}>
              <button
                className={`icon-btn mute ${ICON_BTN}${muted ? ' on' : ''}`}
                onClick={toggleMute}
              >
                <Icon name={muteIcon} />
              </button>
            </Tooltip>
            <Slider
              value={muted ? 0 : volume * 100}
              max={100}
              onChange={(v) => setVolume(v / 100)}
              onCommit={(v) => {
                setVolume(v / 100)
                flushVolume()
              }}
              ariaLabel="音量"
            />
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
