import { useState } from 'react'
import { CoverArt, Icon } from './ui/Icon'
import { QueuePanel, type QueueRow } from './QueuePanel'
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
const M_BODY =
  'm-body [&:hover_.m-transient]:grid items-center flex gap-1 h-[45px] left-[45px] absolute px-2 py-0 right-0 top-0'
/*
 * 歌曲信息层自己声明为窗口拖拽区（用户要求 drag 落在这一层）：
 * hover 换面靠蒙版热区（no-drag，从拖拽区里挖掉）收事件，两者互不干扰。
 */
const M_D = 'm-d items-center gap-[3px] h-full w-full [-webkit-app-region:drag]'
const M_SONG =
  'm-song [&_b]:text-ink [&_b]:text-[11px] [&_b]:font-semibold [&_b]:overflow-hidden [&_b]:text-ellipsis [&_b]:whitespace-nowrap [&_span]:text-ink-3 [&_span]:text-[9px] [&_span]:overflow-hidden [&_span]:text-ellipsis [&_span]:whitespace-nowrap flex flex-1 flex-col justify-center leading-[1.25] min-w-0'
const M_TIME =
  'm-time [&_b]:text-ink-2 [&_b]:font-semibold text-ink-3 flex-none text-[10px] whitespace-nowrap'
const M_H = 'm-h items-center gap-[3px] h-full w-full'
const M_BTN_LIKE = `m-btn m-fade ${MBTN_CORE} duration-[150ms] transition-[opacity]`
/*
 * 歌曲信息上的透明热区：与下方 icon 等高（h-4.5），悬停即切到按钮态。
 * ★ 常驻 DOM、不随 state 卸载 —— 卸载悬停中的元素会让 Chromium 重算 hover
 *   并派发 leave/enter，状态来回翻转（表现为按钮闪烁）。换成 pointer-events-none：
 *   挂载态收 mouseenter；换面后不再拦截，按钮直接可点。
 */
const M_MASK =
  'm-info-mask absolute inset-x-0 top-1/2 z-3 h-4.5 -translate-y-1/2 [-webkit-app-region:no-drag]'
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

const MQ_STAGE =
  'mq-stage [&_.mini-player]:order-1 [&_.mq-compact]:order-2 [&_.mq-panel]:order-2 flex flex-col gap-1.5 w-[300px]'
const MQ_STAGE_FLIP =
  'mq-stage mq-flip [&_.mini-player]:order-2 [&_.mq-compact]:order-1 [&_.mq-panel]:order-1 flex flex-col gap-1.5 w-[300px] [&_.mq-head]:border-line [&_.mq-head]:border-b [&_.mq-head]:[border-top:0] [&_.mq-head]:order-1 [&_.mq-list]:order-2'
const MQ_COMPACT =
  'mq-compact bg-surface border-line border-solid border flex flex-col px-0 py-[3px] rounded-[9px] shadow-[0_10px_26px_rgba(40,35,80,.16)] w-[300px]'
const CQ =
  'cq [&.cur]:bg-[rgba(127,119,221,.1)] [&.cur]:text-accent [&.cur]:font-semibold [&_.ct]:flex-1 [&_.ct]:min-w-0 [&_.ct]:overflow-hidden [&_.ct]:text-ellipsis [&_.ct]:whitespace-nowrap [&_.dot]:bg-accent [&_.dot]:flex-none [&_.dot]:h-[3px] [&_.dot]:rounded-full [&_.dot]:w-[3px] [&_.dur]:text-ink-3 [&_.dur]:flex-none [&_.dur]:text-[9px] items-center text-ink-3 flex text-[10.5px] gap-[7px] h-[27px] px-2.5 py-0'

const MINI_CAP = 'mini-cap text-ink-2 text-[11px] mb-[7px]'

/** 迷你队列条目：原稿硬编码文案（时长格式 5:14 与数据集 05:14 不一致，逐字照抄故不接数据） */
type MqRow = QueueRow
const MQ_ROWS: MqRow[] = [
  { idx: '01', tt: '十七岁的雨季', dur: '5:14' },
  { idx: '02', tt: '祝你一路顺风', dur: '4:35' },
  { idx: '03', tt: '今年夏天', dur: '4:58' },
  { idx: '', tt: '不是每个恋曲都有美好回忆', dur: '5:32', cur: true },
  { idx: '05', tt: '为什么受伤的总是我', dur: '4:41' },
  { idx: '06', tt: '牵挂你的我', dur: '4:12' },
  { idx: '07', tt: '戏梦', dur: '3:58' },
  { idx: '08', tt: '稻草人', dur: '4:26' },
  { idx: '09', tt: '用心良苦', dur: '4:47' },
  { idx: '10', tt: '别了夏天', dur: '5:03' },
  { idx: '11', tt: '海阔天空', dur: '5:26' },
  { idx: '12', tt: '千千阙歌', dur: '4:59' }
]

const COMPACT_ROWS: MqRow[] = [
  { idx: '', tt: '今年夏天', dur: '4:58' },
  { idx: '', tt: '不是每个恋曲都有美好回忆', dur: '5:32', cur: true },
  { idx: '', tt: '为什么受伤的总是我', dur: '4:41' }
]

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
  onToggle,
  onPrev,
  onNext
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
  onToggle?: () => void
  onPrev?: () => void
  onNext?: () => void
}) {
  const [modeIdx, setModeIdx] = useState(1)
  const [localPlaying, setLocalPlaying] = useState(initialPlaying)
  const [infoHover, setInfoHover] = useState(false)
  const playing = playingProp ?? localPlaying
  const togglePlay = () => {
    if (onToggle) onToggle()
    else setLocalPlaying((value) => !value)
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
        <div
          className="m-info relative flex-1 h-full min-w-0 [-webkit-app-region:no-drag]"
          onMouseLeave={() => setInfoHover(false)}
        >
          {/* 盖在歌曲信息上的透明蒙版：进来就隐藏自身与歌曲信息，露出下方按钮 */}
          {!infoHover ? (
            <div className={M_MASK} onMouseEnter={() => setInfoHover(true)}></div>
          ) : null}
          <div className={`${M_D} ${infoHover ? 'hidden' : 'flex'}`}>
            <div className={M_SONG}>
              <b>{songTitle}</b>
              <span>{songArtist}</span>
            </div>
            <div className={M_TIME}>
              <b>{curTime}</b>/{totalTime}
            </div>
          </div>
          <div className={`${M_H} ${infoHover ? 'flex' : 'hidden'}`}>
            <Tooltip content="喜欢">
              <button className={`${M_BTN_LIKE} ${infoHover ? 'opacity-100' : 'opacity-0'}`}>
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
            <button
              className={M_BTN_MODE}
              onClick={() => setModeIdx((v) => (v + 1) % MODES.length)}
            >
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
            <button className={`m-btn on ${MBTN_CORE}`}>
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

/** 迷你队列浮层（方案 A / 翻转态共用；翻转态差异由 .mq-flip 的后代选择器接管） */
function MQueuePanel({ small }: { small?: boolean }) {
  const rows = small ? MQ_ROWS.slice(0, 5) : MQ_ROWS
  // 原稿收起钮是静态占位（无行为），传空函数保持视觉一致
  return <QueuePanel rows={rows} small={small} onClose={() => {}} />
}

export function MiniPlayer({ onRestoreMain }: { onRestoreMain?: () => void }) {
  return (
    <>
      <div className="mini-stage items-start flex flex-wrap gap-10 px-0.5 py-2.5">
        <div>
          <div className={MINI_CAP}>实例一 — 鼠标移到中间按钮区看悬停态；移到边缘不触发</div>
          <MiniBar
            initialPlaying={false}
            queueOn={false}
            songTitle="十七岁的雨季"
            songArtist="林志颖"
            curTime="3:49"
            totalTime="5:14"
            onRestore={onRestoreMain}
          />
        </div>
        <div>
          <div className={MINI_CAP}>实例二 — 独立验证悬停</div>
          <MiniBar
            initialPlaying={false}
            queueOn={false}
            songTitle="十七岁的雨季"
            songArtist="林志颖"
            curTime="3:49"
            totalTime="5:14"
            onRestore={onRestoreMain}
          />
        </div>
      </div>

      {/* 播放队列方案：迷你条只有 300×48px，队列必须以浮层形式脱离窗口 */}
      <div className="mq-schemes items-start flex flex-wrap gap-10 mt-6.5 px-0.5 py-1.5">
        <div>
          <div className={MINI_CAP}>
            方案 A（推荐）— 默认向下展开 · 与迷你条同宽 · 标题栏在浮层底部 · 列表内部滚动
          </div>
          <div className={MQ_STAGE}>
            <MQueuePanel />
            <MiniBar
              initialPlaying={true}
              queueOn={true}
              songTitle="不是每个恋曲都有美好回忆"
              songArtist="林志颖"
              curTime="1:12"
              totalTime="5:32"
              onRestore={onRestoreMain}
            />
          </div>
        </div>
        <div>
          <div className={MINI_CAP}>
            方案 B — 极简三行：上一首 / 当前 / 下一首，无标题栏（同样向下展开）
          </div>
          <div className={MQ_STAGE}>
            <div className={MQ_COMPACT}>
              {COMPACT_ROWS.map((row, i) => (
                <div key={i} className={`cq${row.cur ? ' cur' : ''} ${CQ}`}>
                  {row.cur ? <span className="dot"></span> : null}
                  <span className="ct">{row.tt}</span>
                  <span className="dur">{row.dur}</span>
                </div>
              ))}
            </div>
            <MiniBar
              initialPlaying={true}
              queueOn={true}
              songTitle="不是每个恋曲都有美好回忆"
              songArtist="林志颖"
              curTime="1:12"
              totalTime="5:32"
              onRestore={onRestoreMain}
            />
          </div>
        </div>
        <div>
          <div className={MINI_CAP}>
            翻转态 — 迷你条贴近屏幕底边、下方空间不足时才改为向上展开（标题栏随之回到上方）
          </div>
          <div className={MQ_STAGE_FLIP}>
            <MQueuePanel small />
            <MiniBar
              initialPlaying={true}
              queueOn={true}
              songTitle="不是每个恋曲都有美好回忆"
              songArtist="林志颖"
              curTime="1:12"
              totalTime="5:32"
              onRestore={onRestoreMain}
            />
          </div>
        </div>
      </div>
    </>
  )
}
