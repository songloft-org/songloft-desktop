import { useState } from 'react'
import { CoverArt, Icon } from './ui/Icon'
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
const M_BTN_LIKE = `m-btn m-fade ${MBTN_CORE}`
const M_BTN_MODE = `m-btn mode-on m-transient text-ink-2 ${MBTN_CORE_HIDDEN}`
const M_BTN_CAST = `m-btn m-transient ${MBTN_CORE_HIDDEN}`
const M_BTN = `m-btn ${MBTN_CORE}`
const M_BTN_PLAY = `m-btn play ${MBTN_CORE}`
const M_VOL =
  'm-vol [&_.icon]:text-ink-2 [&_.icon]:flex-none [&_.icon]:h-3.5 [&_.icon]:w-3.5 items-center flex flex-1 gap-[5px] min-w-0'

/*
 * 整条都是窗口拖拽区（封面 + 按钮之外的空白都能拖窗口）；
 * 里面的 button 由 base.css 的 `.titlebar button` 规则统一 no-drag，保证可点。
 */
const MINI_PLAYER =
  'mini-player titlebar bg-surface border-line border-solid border h-12 overflow-hidden relative rounded-[9px] shadow-[var(--shadow)] w-[300px]'
const M_PROG =
  "m-prog [&_i::after]:bg-accent [&_i::after]:content-[''] [&_i::after]:h-1.5 [&_i::after]:absolute [&_i::after]:rounded-full [&_i::after]:right-[-3px] [&_i::after]:top-[-1.5px] [&_i::after]:w-1.5 [&_i]:bg-accent [&_i]:block [&_i]:h-full [&_i]:relative [&_i]:w-[44%] before:-bottom-0.5 before:content-[''] before:left-0 before:absolute before:right-0 before:-top-1 bg-line bottom-0 h-[3px] left-0 absolute right-0 z-4"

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
  onSubtitle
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
}) {
  const [localModeIdx, setLocalModeIdx] = useState(1)
  const [localPlaying, setLocalPlaying] = useState(initialPlaying)
  const playing = playingProp ?? localPlaying
  const modeIdx = mode ?? localModeIdx
  const togglePlay = () => {
    if (onToggle) onToggle()
    else setLocalPlaying((value) => !value)
  }
  const cycleMode = () => {
    if (onMode) onMode()
    else setLocalModeIdx((v) => (v + 1) % MODES.length)
  }

  return (
    <div className={MINI_PLAYER}>
      <div className={M_COVER}>
        <CoverArt />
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
              <button className={M_BTN_LIKE}>
                <Icon name="i-heart" />
              </button>
            </Tooltip>
            <div className={M_VOL}>
              <Icon name="i-volume" />
              <div className="m-volbar [&_i]:bg-accent [&_i]:block [&_i]:h-full [&_i]:w-[64%] bg-line flex-1 h-[3px] min-w-0 overflow-hidden rounded-xs">
                <i></i>
              </div>
            </div>
          </div>
        </div>
        <div className="m-transport items-center flex flex-none gap-[3px]">
          <Tooltip content={MODES[modeIdx].title}>
            <button className={M_BTN_MODE} onClick={cycleMode}>
              <Icon name={MODES[modeIdx].icon} />
            </button>
          </Tooltip>
          <Tooltip content="DLNA 投放">
            <button className={M_BTN_CAST}>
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
      <div className={M_PROG}>
        <i></i>
      </div>
    </div>
  )
}
