import { useRef, useState } from 'react'
import { CoverArt, Icon } from './ui/Icon'
import { CoverImg } from './ui/CoverImg'
import { Slider } from './ui/Slider'
import { Tooltip } from './ui/Tooltip'

/** 播放模式轮换：随机 → 列表循环 → 单曲循环（与原稿全局 script 一致，默认列表循环） */
const MODES = [
  { icon: 'i-shuffle', title: '随机' },
  { icon: 'i-repeat', title: '列表循环' },
  { icon: 'i-repeat1', title: '单曲循环' }
] as const

const MBTN_CORE =
  '[&.on]:text-accent [&.play]:bg-accent [&.play]:text-white [&.play]:h-6 [&.play]:rounded-full [&.play]:w-6 [&.play_.icon]:fill-white [&.play_.icon]:h-[13px] [&.play_.icon]:stroke-none [&.play_.icon]:w-[13px] [&_.icon]:h-[15px] [&_.icon]:w-[15px] text-ink-2 grid flex-none h-4.5 place-items-center w-4.5'
const MBTN_CORE_HIDDEN =
  '[&.on]:text-accent [&.play]:bg-accent [&.play]:text-white [&.play]:h-6 [&.play]:rounded-full [&.play]:w-6 [&.play_.icon]:fill-white [&.play_.icon]:h-[13px] [&.play_.icon]:stroke-none [&.play_.icon]:w-[13px] [&_.icon]:h-[15px] [&_.icon]:w-[15px] hidden flex-none h-4.5 place-items-center w-4.5'

const M_COVER =
  'm-cover [&_svg]:h-full [&_svg]:w-full h-[45px] left-0 overflow-hidden absolute rounded-[8px_0_0_0] top-0 w-[45px]'
const M_TOP =
  'm-top [&_.icon]:h-2.5 [&_.icon]:stroke-[2] [&_.icon]:w-2.5 [&_button:hover]:text-ink [&_button]:text-ink-3 [&_button]:grid [&_button]:h-[13px] [&_button]:place-items-center [&_button]:w-3.5 items-center flex gap-1.5 h-[13px] justify-end left-[45px] pr-1.5 absolute right-0 top-0 z-2'
/*
 * 交互带：中栏 + 播放控件整行，整块退出拖拽区（旧版 .mini-stage 的「能操作的洞」同款）——
 * 悬停换层与点钮都只在这一行里成立；带上下的空带、封面仍是拖拽区。
 */
const M_BODY =
  'm-body [&:hover_.m-transient]:grid items-center flex gap-1 h-[45px] left-[45px] absolute px-2 py-0 right-0 top-0 [-webkit-app-region:no-drag]'
/* 常态两行：换面时由 base.css 的判据把 opacity 压到 0（元素常驻，不是 display 切换） */
const M_D = 'm-d items-center flex gap-[3px] h-full w-full'
const M_SONG =
  'm-song [&_b]:text-ink [&_b]:text-[11px] [&_b]:font-semibold [&_b]:overflow-hidden [&_b]:text-ellipsis [&_b]:whitespace-nowrap [&_span]:text-ink-3 [&_span]:text-[9px] [&_span]:overflow-hidden [&_span]:text-ellipsis [&_span]:whitespace-nowrap flex flex-1 flex-col justify-center leading-[1.25] min-w-0'
const M_TIME =
  'm-time [&_b]:text-ink-2 [&_b]:font-semibold text-ink-3 flex-none text-[10px] whitespace-nowrap'
/*
 * 盖在常态两行上面的控制层（旧版 renderer-ui2 的 .mini-info-hover 同款结构）：
 * absolute inset-0 铺满中栏，默认 opacity:0 且不拦事件；判据命中时淡入并交还指针。
 * ★ 与旧版一致用 **opacity 淡入**而不是 display 切换 —— 两层都常驻布局，没有元素
 *   增删，Chromium 的 hover 链不会因换面被重算，也就没有闪烁问题。
 */
const M_H =
  'm-h absolute inset-0 z-2 flex items-center gap-[3px] opacity-0 pointer-events-none transition-opacity duration-150'
const M_BTN_LIKE = `m-btn m-fade [&.on_.icon]:fill-current ${MBTN_CORE}`
const M_BTN_MODE = `m-btn mode-on m-transient text-ink-2 ${MBTN_CORE_HIDDEN}`
const M_BTN_CAST = `m-btn m-transient ${MBTN_CORE_HIDDEN}`
const M_BTN = `m-btn ${MBTN_CORE}`
const M_BTN_PLAY = `m-btn play ${MBTN_CORE}`
const M_VOL =
  'm-vol [&_.icon]:text-ink-2 [&_.icon]:flex-none [&_.icon]:h-3.5 [&_.icon]:w-3.5 items-center flex flex-1 gap-[5px] min-w-0'
const M_MUTE =
  'm-mute cursor-pointer grid flex-none h-4.5 place-items-center w-4.5 [&_.icon]:h-3.5 [&_.icon]:w-3.5 [&.on]:text-accent text-ink-2'

/*
 * 整条都是窗口拖拽区（封面 + 按钮之外的空白都能拖窗口）；
 * 里面的 button 由 base.css 的 `.titlebar button` 规则统一 no-drag，保证可点。
 */
const MINI_PLAYER =
  'mini-player titlebar bg-surface border-line border-solid border h-12 overflow-hidden relative rounded-[9px] shadow-[var(--shadow)] w-[300px]'
/*
 * 进度条：贴在条底的 3px 细线（容器自带 bg-line 轨道），填充 `i` 的宽度由**真实播放
 * 进度**决定（受控时）；`before` 是向上多出的隐形命中带（同旧版），拖拽 / 点击都在
 * 这里发生 —— 协议与 PlayerProgress 一致：拖动期间只动本地 scrub、松手才 seek。
 * ★ 未接真实状态时（原型演示）保持 44% 的静态填充，视觉与原稿一致。
 */
const M_PROG =
  "m-prog group/prog [&_i]:bg-accent [&_i]:block [&_i]:h-full [&_i]:relative [&_i::after]:bg-accent [&_i::after]:content-[''] [&_i::after]:h-1.5 [&_i::after]:absolute [&_i::after]:rounded-full [&_i::after]:right-[-3px] [&_i::after]:top-[-1.5px] [&_i::after]:w-1.5 [&_i::after]:opacity-0 group-data-[scrubbing=true]/prog:[&_i::after]:opacity-100 group-hover/prog:[&_i::after]:opacity-100 before:absolute before:-bottom-0.5 before:content-[''] before:left-0 before:right-0 before:-top-1 bg-line bottom-0 cursor-pointer h-[3px] left-0 absolute right-0 z-4 [touch-action:none]"

/** 单个迷你播放器条（原稿五个实例的公共结构；hover 换面全靠 class 串里的 CSS 变体，无需 JS） */
export function MiniBar({
  initialPlaying,
  queueOn,
  onQueue,
  songTitle,
  songArtist,
  curTime,
  totalTime,
  onRestore,
  playing: playingProp,
  mode,
  onMode,
  onToggle,
  onPrev,
  onNext,
  subtitleOn,
  onSubtitle,
  coverUrl,
  position,
  duration,
  onSeek,
  onSeekBy,
  onScrubChange,
  liked,
  onLike,
  volume,
  onVolume,
  onVolumeCommit,
  muteIcon,
  muteOn,
  muteTip,
  onToggleMute,
  castOn,
  castTip,
  onCast
}: {
  initialPlaying: boolean
  queueOn: boolean
  songTitle: string
  songArtist: string
  curTime: string
  totalTime: string
  onRestore?: () => void
  onQueue?: () => void
  /** 传入时受控（主窗口切形态时用同一份播放状态） */
  playing?: boolean
  /**
   * 播放模式档位（0 随机 / 1 列表循环 / 2 单曲循环，与 MODES 对齐）。
   * 传入 = 受控：档位读真实播放器、由 onMode 轮换；不传 = 原型演示的本地状态。
   */
  mode?: number
  onMode?: () => void
  onToggle?: () => void
  onPrev?: () => void
  onNext?: () => void
  /**
   * 桌面歌词窗开着没（与主播放条同一颗按钮、同一个独立窗口 —— 迷你形态与主形态
   * 是同一个 BrowserWindow 同一棵 React 树，歌词快照推流也一直在跑，无需另接）。
   * 不传 = 原型演示的常亮态。
   */
  subtitleOn?: boolean
  onSubtitle?: () => void
  /** 服务端封面原始路径（CoverImg 统一拼 token）；不传 / 加载失败露出品牌占位 */
  coverUrl?: string | null
  /**
   * 进度条的真实位置 / 时长（秒）。两者都传且 duration > 0 才可拖拽（协议同
   * PlayerProgress：拖动只动本地 scrub、松手 onSeek）；不传 = 原型演示的静态 44%。
   */
  position?: number
  duration?: number
  onSeek?: (seconds: number) => void
  onSeekBy?: (delta: number) => void
  /**
   * 拖动期间的位置回报（秒；松手 / 取消回 null）——调用方拿它让时间读数跟手
   * （与 PlayerBar 把 scrub 提到调用方是同一件事，只是方向反过来）。
   */
  onScrubChange?: (seconds: number | null) => void
  /** 喜欢（当前曲目收没收藏）。不传 = 原型演示的本地开关 */
  liked?: boolean
  onLike?: () => void
  /**
   * 音量滑条 0–100（受控）。不传 = 原型演示的静态条。拖动 onChange、松手
   * onCommit（落盘 / 发给设备，见 ui/Slider）。
   */
  volume?: number
  onVolume?: (v: number) => void
  onVolumeCommit?: (v: number) => void
  /** 静音钮的图标与高亮（投送期间由 MiniForm 分流成设备语义，见 PlayerBar 同款口径） */
  muteIcon?: 'i-volume' | 'i-volume-x'
  muteOn?: boolean
  muteTip?: string
  onToggleMute?: () => void
  /** DLNA 投送：开着时高亮，tooltip 说明投到哪台设备（点击始终只是打开选择框） */
  castOn?: boolean
  castTip?: string
  onCast?: () => void
}) {
  const [localModeIdx, setLocalModeIdx] = useState(1)
  const [localPlaying, setLocalPlaying] = useState(initialPlaying)
  const [localLiked, setLocalLiked] = useState(false)
  const playing = playingProp ?? localPlaying
  const modeIdx = mode ?? localModeIdx
  const likedOn = liked ?? localLiked
  const togglePlay = () => {
    if (onToggle) onToggle()
    else setLocalPlaying((value) => !value)
  }
  const cycleMode = () => {
    if (onMode) onMode()
    else setLocalModeIdx((v) => (v + 1) % MODES.length)
  }
  const toggleLike = () => {
    if (onLike) onLike()
    else setLocalLiked((value) => !value)
  }

  /*
   * 进度条 scrub：拖动期间只更新本地比例（填充跟手、不碰播放器），松手一次性 seek ——
   * 与 PlayerProgress 同一条协议（每像素写 currentTime 会丢解码缓冲）。
   */
  const progRef = useRef<HTMLDivElement>(null)
  const dragging = useRef(false)
  const [scrubRatio, setScrubRatio] = useState<number | null>(null)
  const canScrub =
    position !== undefined && duration !== undefined && duration > 0 && onSeek !== undefined
  const ratioAt = (clientX: number): number => {
    const el = progRef.current
    if (!el) return 0
    const rect = el.getBoundingClientRect()
    if (rect.width <= 0) return 0
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
  }
  const ratio = canScrub ? (scrubRatio ?? Math.max(0, Math.min(1, position / duration))) : 0.44

  return (
    <div className={MINI_PLAYER}>
      <div className={M_COVER}>
        <CoverArt />
        {/* 服务端封面（原始路径 → CoverImg 拼 token）；失败回退品牌占位，与主播放条同口径 */}
        <CoverImg raw={coverUrl} width={96} />
      </div>
      <div className={M_TOP}>
        <Tooltip content="还原为主窗口">
          <button onClick={() => onRestore?.()}>
            <Icon name="i-restore" />
          </button>
        </Tooltip>
      </div>
      <div className={M_BODY}>
        {/* 中栏：文本层与控制层**两层并存**（旧版 renderer-ui2 的 .mini-info 同款结构）；
            换层判据在交互带（.m-body）的框上，见 base.css。 */}
        <div className="m-info relative flex-1 h-full min-w-0">
          <div className={M_D}>
            <div className={M_SONG}>
              <b>{songTitle}</b>
              <span>{songArtist}</span>
            </div>
            <div className={M_TIME}>
              <b>{curTime}</b>/{totalTime}
            </div>
          </div>
          <div className={M_H}>
            <Tooltip content="喜欢">
              <button className={`${M_BTN_LIKE}${likedOn ? ' on' : ''}`} onClick={toggleLike}>
                <Icon name="i-heart" />
              </button>
            </Tooltip>
            <div className={M_VOL}>
              <Tooltip content={muteTip ?? (muteOn ? '取消静音' : '静音')}>
                <button
                  className={`${M_MUTE}${muteOn ? ' on' : ''}`}
                  onClick={() => onToggleMute?.()}
                >
                  <Icon name={muteIcon ?? 'i-volume'} />
                </button>
              </Tooltip>
              {volume !== undefined && onVolume !== undefined ? (
                <div className="flex min-w-0 flex-1 items-center">
                  <Slider
                    value={volume}
                    max={100}
                    onChange={onVolume}
                    onCommit={onVolumeCommit}
                    ariaLabel="音量"
                  />
                </div>
              ) : (
                <div className="m-volbar [&_i]:bg-accent [&_i]:block [&_i]:h-full [&_i]:w-[64%] bg-line flex-1 h-[3px] min-w-0 overflow-hidden rounded-xs">
                  <i></i>
                </div>
              )}
            </div>
          </div>
        </div>
        <div className="m-transport items-center flex flex-none gap-[3px]">
          <Tooltip content={MODES[modeIdx].title}>
            <button className={M_BTN_MODE} onClick={cycleMode}>
              <Icon name={MODES[modeIdx].icon} />
            </button>
          </Tooltip>
          <Tooltip content={castTip ?? 'DLNA 投放'}>
            <button className={`${M_BTN_CAST}${castOn ? ' on' : ''}`} onClick={() => onCast?.()}>
              <Icon name="i-cast" />
            </button>
          </Tooltip>
          <Tooltip content="上一首">
            <button className={M_BTN} onClick={() => onPrev?.()}>
              <Icon name="i-prev" />
            </button>
          </Tooltip>
          <Tooltip content={playing ? '暂停' : '播放'}>
            <button className={M_BTN_PLAY} onClick={togglePlay}>
              <Icon name={playing ? 'i-pause' : 'i-play'} />
            </button>
          </Tooltip>
          <Tooltip content="下一首">
            <button className={M_BTN} onClick={() => onNext?.()}>
              <Icon name="i-next" />
            </button>
          </Tooltip>
        </div>
        <div className="m-sep bg-line flex-none h-[13px] w-[1px]"></div>
        <div className="m-actions items-center flex flex-none gap-[3px]">
          <Tooltip content="桌面歌词">
            <button
              className={`m-btn${(subtitleOn ?? true) ? ' on' : ''} ${MBTN_CORE}`}
              onClick={() => onSubtitle?.()}
            >
              <Icon name="i-cc" />
            </button>
          </Tooltip>
          <Tooltip content="队列">
            <button
              className={`m-btn${queueOn ? ' on' : ''} ${MBTN_CORE}`}
              onClick={() => onQueue?.()}
            >
              <Icon name="i-queue" />
            </button>
          </Tooltip>
        </div>
      </div>
      <div
        ref={progRef}
        className={M_PROG}
        /* 进度条自己有一套 pointer scrub（按住就动）：舞台化宿主的拖动准入按
           data-nodrag 把它排除，拖进度不会连带拖走整个迷你条（见 lib/use-free-drag） */
        data-nodrag=""
        data-scrubbing={scrubRatio !== null}
        role={canScrub ? 'slider' : undefined}
        tabIndex={canScrub ? 0 : undefined}
        aria-label="播放进度"
        aria-valuemin={0}
        aria-valuemax={canScrub ? Math.round(duration) : undefined}
        aria-valuenow={canScrub ? Math.round((scrubRatio ?? 0) * (duration ?? 0)) : undefined}
        onPointerDown={(e) => {
          if (!canScrub) return
          e.preventDefault()
          progRef.current?.setPointerCapture(e.pointerId)
          dragging.current = true
          const r = ratioAt(e.clientX)
          setScrubRatio(r)
          onScrubChange?.(r * (duration ?? 0))
        }}
        onPointerMove={(e) => {
          if (!dragging.current) return
          const r = ratioAt(e.clientX)
          setScrubRatio(r)
          onScrubChange?.(r * (duration ?? 0))
        }}
        onPointerUp={(e) => {
          if (!dragging.current || duration === undefined) return
          dragging.current = false
          const r = ratioAt(e.clientX)
          setScrubRatio(null)
          onScrubChange?.(null)
          onSeek?.(r * duration)
        }}
        onPointerCancel={() => {
          dragging.current = false
          setScrubRatio(null)
          onScrubChange?.(null)
        }}
        onKeyDown={(e) => {
          if (!canScrub) return
          if (e.key === 'ArrowRight') {
            e.preventDefault()
            onSeekBy?.(5)
          } else if (e.key === 'ArrowLeft') {
            e.preventDefault()
            onSeekBy?.(-5)
          }
        }}
      >
        <i style={{ width: `${Math.max(0, Math.min(1, ratio)) * 100}%` }}></i>
      </div>
    </div>
  )
}
