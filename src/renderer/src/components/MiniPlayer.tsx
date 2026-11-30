import { useRef, useState } from 'react'
import { CoverArt, Icon, RadioCover } from './ui/Icon'
import { CoverImg } from './ui/CoverImg'
import { Slider } from './ui/Slider'

/** 播放模式轮换：随机 → 列表循环 → 单曲循环（与原稿全局 script 一致，默认列表循环） */
const MODES = [
  { icon: 'i-shuffle', title: '随机' },
  { icon: 'i-repeat', title: '列表循环' },
  { icon: 'i-repeat1', title: '单曲循环' }
] as const

const MBTN_CORE =
  '[&.on]:text-accent [&.play]:bg-accent [&.play]:text-white [&.play]:h-6 [&.play]:rounded-full [&.play]:w-6 [&.play_.icon]:fill-white [&.play_.icon]:h-[13px] [&.play_.icon]:stroke-none [&.play_.icon]:w-[13px] [&_.icon]:h-[15px] [&_.icon]:w-[15px] text-ink-2 grid flex-none h-4.5 place-items-center w-4.5'

const M_COVER =
  'm-cover [&_svg]:h-full [&_svg]:w-full h-[45px] left-0 overflow-hidden absolute rounded-[8px_0_0_0] top-0 w-[45px]'
/*
 * 窗口控制层（右上角）：只放「恢复窗口」一颗按钮。容器不显式声明 app-region
 * （落回 .titlebar drag 基线），按钮由 base.css 的 `.titlebar button` 规则摘出。
 */
const M_WIN_ACTIONS =
  'm-win-actions [&_.icon]:h-2.5 [&_.icon]:stroke-[2] [&_.icon]:w-2.5 [&_button:hover]:text-ink [&_button]:text-ink-3 [&_button]:grid [&_button]:h-[13px] [&_button]:place-items-center [&_button]:w-3.5 items-center flex gap-1.5 h-[13px] justify-end left-[45px] pr-1.5 absolute right-0 top-0 z-2'
/*
 * 信息层 = 「背景」（2026-11-27 用户定稿：隐藏改 100% 透明、可触发 hover）：
 * 绝对定位铺在封面右侧，垫在控制层（.m-h）底下 —— DOM 顺序在前、同为定位元素，
 * 按钮层自然盖在它上面。右边界收到**常显按钮簇**之前（right-[113px]：五颗可见钮
 * prev/play/next/歌词/列表 + 分隔线 + 间距合计 113px，探针实测从 x=186 起）——
 * 文字不许铺到常显钮底下；透明按钮区（收藏/音量/播放顺序/DLNA 占位段）可以垫，
 * 它们不悬浮时不可见。.m-h hover 时整层淡出（判据在 base.css），与显形组原地
 * 交叉换面，无布局跳变。落 .titlebar drag 基线（其露出的窄条可拖窗）。
 */
const M_INFO =
  'm-info left-[45px] right-[113px] absolute top-0 flex h-[45px] items-center pl-2 pr-1 transition-opacity duration-150'
/* 信息层内容（歌曲 + 时间）：opacity 由 base.css 的 .m-body:has(.m-h:hover) 判据压到 0（元素常驻，不是 display 切换） */
const M_D = 'm-d items-center flex gap-[3px] h-full w-full'
const M_SONG =
  'm-song [&_b]:text-ink [&_b]:text-ui [&_b]:font-semibold [&_b]:overflow-hidden [&_b]:text-ellipsis [&_b]:whitespace-nowrap [&_span]:text-ink-3 [&_span]:text-micro [&_span]:overflow-hidden [&_span]:text-ellipsis [&_span]:whitespace-nowrap flex flex-1 flex-col justify-center leading-[1.25] min-w-0'
const M_TIME =
  'm-time [&_b]:text-ink-2 [&_b]:font-semibold min-w-0 overflow-hidden text-ellipsis text-ink-3 text-label whitespace-nowrap'
/*
 * 控制层（.m-h）：一行九颗按钮 —— 收藏 / 音量 / 播放顺序 / DLNA / 上一首 /
 * 播放暂停 / 下一首 / 歌词 / 播放列表。绝对定位右锚、整幅覆盖信息层之上，整层
 * 显式 no-drag（层内混着 role=slider 的音量条，不在 `.titlebar button/input`
 * 规则射程内，必须整层摘出拖拽区，音量拖动才到得了指针事件）。
 * ★ 宽度恒等于九钮全显的宽度（236px）：隐藏组靠 opacity 透明占位（base.css），
 *   常驻布局、常驻命中 —— 悬浮透明按钮 / 背景信息区都能触发 .m-h:hover 显形
 *   （用户 2026-11-27 明令：隐藏改 100% 透明、可触发 hover），显形无布局跳变。
 */
const M_H =
  'm-h absolute right-0 top-0 flex h-[45px] items-center gap-[2px] pr-1.5 [-webkit-app-region:no-drag]'
const M_BTN_LIKE = `m-btn m-fade m-transient [&.on_.icon]:fill-current ${MBTN_CORE}`
const M_BTN_MODE = `m-btn mode-on m-transient text-ink-2 ${MBTN_CORE}`
const M_BTN_CAST = `m-btn m-transient ${MBTN_CORE}`
const M_BTN = `m-btn ${MBTN_CORE}`
const M_BTN_PLAY = `m-btn play ${MBTN_CORE}`
const M_VOL =
  'm-vol m-transient flex flex-none items-center gap-[5px] [&_.icon]:text-ink-2 [&_.icon]:flex-none [&_.icon]:h-3.5 [&_.icon]:w-3.5'
const M_MUTE =
  'm-mute cursor-pointer grid flex-none h-4.5 place-items-center w-4.5 [&_.icon]:h-3.5 [&_.icon]:w-3.5 [&.on]:text-accent text-ink-2'

/*
 * 根 = .m-body（2026-11-27 用户给定的 DOM 结构）：默认整块是拖拽区（.titlebar
 * drag）—— 封面、歌曲信息 / 时间落在基线内（可拖窗）；控制层（.m-h）与进度条
 * （.m-prog）各自显式 no-drag，恢复窗口按钮由 `.titlebar button` 规则摘出。
 * ★ 阴影与主播放器同一套：不自绘外阴影（已撤）—— 窗口矩形 = 可见面，
 *   投影交给系统（窗口 hasShadow，见 windows.ts / mini-window.ts / window-form.ts）。
 */
const MINI_BODY =
  'm-body mini-player titlebar bg-surface border-line border-solid border relative flex h-12 items-start overflow-hidden rounded-card w-[300px]'
/*
 * 进度条：贴在条底的 3px 细线（无轨道底色，只有 accent 填充线），填充 `i` 的宽度由**真实播放
 * 进度**决定（受控时）；`before` 是向上多出的隐形命中带（同旧版），拖拽 / 点击都在
 * 这里发生 —— 协议与 PlayerProgress 一致：拖动期间只动本地 scrub、松手才 seek。
 * ★ 未接真实状态时（原型演示）保持 44% 的静态填充，视觉与原稿一致。
 */
const M_PROG =
  "m-prog group/prog [&_i]:bg-accent [&_i]:block [&_i]:h-full [&_i]:relative [&_i::after]:bg-accent [&_i::after]:content-[''] [&_i::after]:h-1.5 [&_i::after]:absolute [&_i::after]:rounded-full [&_i::after]:right-[-3px] [&_i::after]:top-[-1.5px] [&_i::after]:w-1.5 [&_i::after]:opacity-0 group-data-[scrubbing=true]/prog:[&_i::after]:opacity-100 group-hover/prog:[&_i::after]:opacity-100 before:absolute before:-bottom-0.5 before:content-[''] before:left-0 before:right-0 before:-top-1 bottom-0 cursor-pointer h-[3px] left-0 absolute right-0 z-4 [touch-action:none] [-webkit-app-region:no-drag]"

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
  radio,
  coverGrad,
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
  onToggleMute,
  castOn,
  onCast,
  showCast = true,
  showSubtitle = true,
  showLike = true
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
   * 电台播放态（与 Track.radio 同源）：封面改用缺省台标 RadioCover（与电台列表
   * 同一套渐变 + 图标），优先级高于 coverUrl —— 列表从不用真封面，这里也不看。
   */
  radio?: boolean
  /** 电台台标的渐变档（gradOf(台名)，与列表同一把键） */
  coverGrad?: 'g1' | 'g2' | 'g3' | 'g4'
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
  onToggleMute?: () => void
  /** DLNA 投送：开着时高亮（点击始终只是打开选择框） */
  castOn?: boolean
  onCast?: () => void
  /**
   * 投送 / 歌词窗两颗钮显不显示。
   *
   * 独立迷你窗里这两条路都不存在（它不持有会话，DLNA 拿不到设备；歌词窗的推流在主窗口那侧），
   * 传 false 把它们整个摘掉 —— 留一颗点了没反应的按钮比没有它更糟。
   */
  showCast?: boolean
  showSubtitle?: boolean
  /** 收藏那颗心：本地文件会话里没有收藏表，传 false 摘掉（点了没反应比没有更糟） */
  showLike?: boolean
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
  /*
   * 进度填充：可拖时用真实比例；**给了时长但为 0**（还没取到元数据 / 直播流无时长）画空条，
   * 不要落回 0.44 —— 那是原型演示的静态填充，真窗口里看着就像「放到一半」。
   */
  const ratio = canScrub
    ? (scrubRatio ?? Math.max(0, Math.min(1, position / duration)))
    : duration !== undefined
      ? 0
      : 0.44

  return (
    /*
     * 根 = .m-body（2026-11-27 用户给定的 DOM 结构，五个子层平级）：
     * · m-cover / m-info 落在 .titlebar drag 基线内（可拖窗）；
     * · m-prog / m-h 各自显式 no-drag；m-win-actions 的按钮由 `.titlebar button`
     *   规则摘出；
     * · 换面判据在 .m-h 自己的 hover 上，见 base.css。
     */
    <div className={MINI_BODY}>
      <div className={M_COVER}>
        {radio ? (
          // 电台播放态：缺省台标与电台列表一致（渐变键来自调用方传的 coverGrad）
          <RadioCover grad={coverGrad ?? 'g1'} className="absolute inset-0" />
        ) : (
          <>
            <CoverArt />
            {/* 服务端封面（原始路径 → CoverImg 拼 token）；失败回退品牌占位，与主播放条同口径 */}
            <CoverImg raw={coverUrl} width={96} />
          </>
        )}
      </div>
      {/* 信息层：歌曲 + 时间，默认显示；.m-h hover 时整层淡出（判据在 base.css） */}
      <div className={M_INFO}>
        <div className={M_D}>
          <div className={M_SONG}>
            <b>{songTitle}</b>
            <span>{songArtist}</span>
          </div>
          <div className={M_TIME}>
            <b>{curTime}</b>/{totalTime}
          </div>
        </div>
      </div>
      {/* 进度条：贴条底的 3px 细线，显式 no-drag（scrub 指针事件可达） */}
      <div
        ref={progRef}
        className={M_PROG}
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
      {/* 控制层：九颗按钮一行 —— 收藏 / 音量 / 播放顺序 / DLNA 透明占位（opacity 0），
          .m-h hover 时淡入（判据在 base.css）；分隔线与后五颗常显 */}
      <div className={M_H}>
        {showLike ? (
          <button className={`${M_BTN_LIKE}${likedOn ? ' on' : ''}`} onClick={toggleLike}>
            <Icon name="i-heart" />
          </button>
        ) : null}
        <div className={M_VOL}>
          <button className={`${M_MUTE}${muteOn ? ' on' : ''}`} onClick={() => onToggleMute?.()}>
            <Icon name={muteIcon ?? 'i-volume'} />
          </button>
          {volume !== undefined && onVolume !== undefined ? (
            <div className="flex min-w-0 items-center">
              <Slider
                value={volume}
                max={100}
                onChange={onVolume}
                onCommit={onVolumeCommit}
                ariaLabel="音量"
                /* 收窄到 44px：九颗按钮 + 音量条一行要塞进 253px 的条内宽度 */
                className="w-11!"
              />
            </div>
          ) : (
            <div className="m-volbar [&_i]:bg-accent [&_i]:block [&_i]:h-full [&_i]:w-[64%] bg-line h-[3px] w-11 overflow-hidden rounded-xs">
              <i></i>
            </div>
          )}
        </div>
        <button className={M_BTN_MODE} onClick={cycleMode}>
          <Icon name={MODES[modeIdx].icon} />
        </button>
        {showCast ? (
          <button className={`${M_BTN_CAST}${castOn ? ' on' : ''}`} onClick={() => onCast?.()}>
            <Icon name="i-cast" />
          </button>
        ) : null}
        <button className={M_BTN} onClick={() => onPrev?.()}>
          <Icon name="i-prev" />
        </button>
        <button className={M_BTN_PLAY} onClick={togglePlay}>
          <Icon name={playing ? 'i-pause' : 'i-play'} />
        </button>
        <button className={M_BTN} onClick={() => onNext?.()}>
          <Icon name="i-next" />
        </button>
        <div className="m-sep bg-line flex-none h-[13px] w-[1px]"></div>
        {showSubtitle ? (
          <button
            className={`m-btn${(subtitleOn ?? true) ? ' on' : ''} ${MBTN_CORE}`}
            onClick={() => onSubtitle?.()}
          >
            <Icon name="i-cc" />
          </button>
        ) : null}
        <button className={`m-btn${queueOn ? ' on' : ''} ${MBTN_CORE}`} onClick={() => onQueue?.()}>
          <Icon name="i-queue" />
        </button>
      </div>
      {/* 窗口控制层：右上角只放「恢复窗口」 */}
      <div className={M_WIN_ACTIONS}>
        <button onClick={() => onRestore?.()}>
          <Icon name="i-restore" />
        </button>
      </div>
    </div>
  )
}
