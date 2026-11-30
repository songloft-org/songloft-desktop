import { useEffect, useRef, useState } from 'react'
import { Icon, RadioCover } from './ui/Icon'
import { CoverImg } from './ui/CoverImg'
import { PlayerProgress } from './PlayerProgress'
import { QueuePanel } from './QueuePanel'
import { Tooltip } from './ui/Tooltip'
import { Slider } from './ui/Slider'
import { formatDuration, sec } from '@/lib/format'
import { useDlna } from '@/state/dlna'
import { usePlayer } from '@/state/usePlayer'
import type { Track } from '@/lib/data'

export const MODES = [
  { icon: 'i-shuffle', title: '随机' },
  { icon: 'i-repeat', title: '列表循环' },
  { icon: 'i-repeat1', title: '单曲循环' }
] as const

const ICON_BTN =
  'icon-btn [&_.icon]:h-[15px] [&_.icon]:w-[15px] [&.on]:text-accent text-ink-2 grid duration-150 h-6.5 hover:bg-surface-2 hover:text-ink place-items-center rounded-md transition-all w-6.5'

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
  /** 收藏只在连接服务器时有意义；免登录不传，红心整颗不渲染 */
  liked?: boolean
  onLike?: () => void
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

  /*
   * 状态行：歌手那一行兼任状态行。播放核心把进度写进 `status`（「正在获取音源…」
   * 「播放失败，正在切换第 2 个音源…」「缓冲中…」）、把结论写进 `error`（「无法播放：…」
   * 「连续 3 首歌曲无法播放，终止播放」），错误优先。
   * ★ 这两个字段曾经**没有任何消费方**：失败时界面一声不响，用户只看到「点了没反应」。
   *   所以别再把状态只写进 store —— 要么接到这两处，要么就别写。
   */
  const status = usePlayer((s) => s.status)
  const error = usePlayer((s) => s.error)
  const statusLine = error ?? status

  /*
   * 投送（DLNA）：那颗投送钮无论投送与否都只是打开选择框（切换/取消出口全在框里点，
   * 见 DlnaDialog）。投送期间「音量」这个概念的所指已换成设备音量（state/dlna 的
   * applyStatus 把它写进 player.volume，滑条不必分流），但「静音」要分流 ——
   * 音箱是另一台设备，本机的 muted 对它无效，只能把音量真的设到最小再还原。
   * volume < 0 = 这台设备没有 RenderingControl，那还是本机语义。
   */
  const dlnaCasting = useDlna((s) => s.casting)
  const dlnaDeviceName = useDlna((s) => s.activeDevice?.name ?? '音箱')
  const dlnaVolume = useDlna((s) => s.status?.volume ?? -1)
  const dlnaMuted = useDlna((s) => s.mutedOnDevice)
  const toggleDeviceMute = useDlna((s) => s.toggleDeviceMute)
  const openDlnaDialog = useDlna((s) => s.openDialog)
  const volumeOnDevice = dlnaCasting && dlnaVolume >= 0
  const muteIcon = volumeOnDevice
    ? // 设备上：是否静音由我们这边记着（小爱会把 0 收成 1，回读值判不出静音）
      dlnaMuted
      ? 'i-volume-x'
      : 'i-volume'
    : muted || volume === 0
      ? 'i-volume-x'
      : 'i-volume'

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
   * 大屏入口（封面缩略图）：hover 浮现半透明蒙版 + 单个向上的静态 ^（.thumb-veil，
   * 样式在 theme.css）。任何在播的歌都给入口 —— 缺省封面（gradOf 渐变）也是封面，
   * 大屏里展示的是同一套渐变，不算「没内容可亮」；只有队列空着（EMPTY_TRACK，
   * title 为空）才不给蒙版、不响应点击、也不挂 tooltip。电台播放态也排除：
   * 控制栏显示的是与电台列表一致的缺省台标（RadioCover），大屏的真封面逻辑接不上它。
   */
  const hasTrack = Boolean(track.title)
  const expandable = !track.radio && hasTrack
  // 队列空着（EMPTY_TRACK）时露主题色纯色封面；有歌但缺封面仍走 gradOf 品牌渐变
  const coverClass = hasTrack ? track.cover : 'cover-empty'
  const thumb = (
    <div
      className={`thumb ${coverClass} relative flex-none h-8.5 w-8.5 overflow-hidden rounded-ctl${expandable ? ' cursor-pointer' : ''}`}
      onClick={expandable ? onGotoBig : undefined}
    >
      {track.radio ? (
        // 电台播放态：缺省台标，与电台列表同一套渐变 + 图标（cover 就是 gradOf(台名)）
        <RadioCover grad={track.cover} className="absolute inset-0" />
      ) : (
        // 服务端封面（coverUrl 是原始路径，CoverImg 统一拼 access_token）盖在渐变上；
        // 缺图 / 加载失败露 gradOf(歌名) 的品牌渐变 —— 与曲库列表行同一套默认封面
        <CoverImg raw={track.coverUrl} width={96} />
      )}
      {expandable ? (
        <span className="thumb-veil" aria-hidden="true">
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
          <div className="meta [&_.artist]:text-ink-3 [&_.artist]:text-ui [&_.artist]:overflow-hidden [&_.artist]:text-ellipsis [&_.artist]:whitespace-nowrap [&_.song]:text-ink [&_.song]:text-body [&_.song]:font-semibold [&_.song]:overflow-hidden [&_.song]:text-ellipsis [&_.song]:whitespace-nowrap min-w-0">
            <div className="song">{track.title}</div>
            {/* 有状态就先报状态（错误用危险色）。外层 `.artist` 的 `text-ink-3` 是父级
                选择器给的，内层 span 自己的颜色才压得住 —— 别把 text-danger 直接写在
                `.artist` 上，会被 `[&_.artist]:text-ink-3` 盖回去。 */}
            <div className="artist" title={statusLine ?? undefined}>
              {statusLine ? (
                <span
                  className={error ? 'text-danger' : undefined}
                  role={error ? 'alert' : 'status'}
                >
                  {statusLine}
                </span>
              ) : (
                track.artist
              )}
            </div>
          </div>
          {liked !== undefined && onLike ? (
            <Tooltip content="喜欢">
              <button
                className={`icon-btn heart ${ICON_BTN} [&.on]:text-accent [&.on_.icon]:fill-current${liked ? ' on' : ''}`}
                onClick={onLike}
              >
                <Icon name="i-heart" />
              </button>
            </Tooltip>
          ) : null}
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
          <Tooltip
            content={dlnaCasting ? `正在投送到「${dlnaDeviceName}」，点击更换` : 'DLNA 投放'}
          >
            <button
              /* 激活色挂 .on 变体（同迷你条 MBTN_CORE 口径）：裸 text-accent 与
                 ICON_BTN 的 text-ink-2 同特异性，谁生效看编译顺序 —— 不可靠 */
              className={`icon-btn dlna ${ICON_BTN} [&.on]:text-accent${dlnaCasting ? ' on' : ''}`}
              onClick={openDlnaDialog}
            >
              <Icon name="i-cast" />
            </button>
          </Tooltip>
        </div>
        <div className="ctrl-right items-end flex flex-col gap-[3px]">
          <div className="time [&_b]:text-ink-2 [&_b]:font-semibold text-ink-3 text-ui whitespace-nowrap">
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
            <Tooltip
              content={
                volumeOnDevice
                  ? dlnaMuted
                    ? '取消音箱静音'
                    : '音箱静音'
                  : muted
                    ? '取消静音'
                    : '静音'
              }
            >
              <button
                className={`icon-btn mute ${ICON_BTN}${muted || dlnaMuted ? ' on' : ''}`}
                onClick={() => {
                  if (volumeOnDevice) toggleDeviceMute()
                  else toggleMute()
                }}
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
              cur: i === curIdx,
              cv: t.coverUrl ?? null,
              cg: t.cover,
              artist: t.artist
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
