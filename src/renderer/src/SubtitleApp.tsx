import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import {
  SUBTITLE_FONT_SIZE_MAX,
  SUBTITLE_FONT_SIZE_MIN,
  SUBTITLE_LYRIC_OFFSET_RANGE,
  SUBTITLE_LYRIC_OFFSET_STEP,
  SUBTITLE_TITLEBAR_OPACITY_FLOOR,
  SUBTITLE_WIDTH,
  type AppSettings,
  type SubtitleLyricState
} from '@shared/ipc'
import { Icon } from './components/ui/Icon'
import { Tooltip } from './components/ui/Tooltip'
import { useSettings } from './state/useSettings'

const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v))

/** 偏移显示口径：正数带 +，0 原样（滑到 ±10s 封顶） */
const fmtOffset = (v: number): string => (v > 0 ? `+${v}s` : v < 0 ? `${v}s` : '0s')

/** 颜色输入框在「还没自定义过」（空串）时的兜底色 —— 只影响拾色器初值，不写回设置 */
const COLOR_FALLBACK = '#888888'

/** 舞台四周的透明余量：字幕块与悬浮菜单之外留的呼吸空间（也够 shadow-lg 的扩散），同时是拖动的最小位置 */
const STAGE_PAD = 14
/** 悬浮菜单与字幕块上沿的间距 */
const MENU_GAP = 8
/** 拖动启动阈值（视口像素）：没超过就当点击，不抢按钮的 click */
const DRAG_THRESHOLD = 3
/** 字幕块实测前的高度估算（首帧兜底，测量后立即被真实值覆盖） */
const CARD_HEIGHT_GUESS = 170
/** 悬浮菜单实测前的高度估算（同上） */
const MENU_HEIGHT_GUESS = 260

/** 当前 CSS zoom（uiScale）：拖动增量与尺寸上报都要在这个倍率上换算 */
function currentZoom(): number {
  return Number.parseFloat(getComputedStyle(document.documentElement).zoom || '1') || 1
}

/**
 * 桌面歌词窗的根（`#subtitle` 那一窗，见 main/subtitle-window.ts）。
 *
 * ★ 它是**纯显示**窗：歌词是主窗口算好推来的三行（SubtitleLyricState），这里一个播放
 *   状态都不持有 —— 所以不 import usePlayer（那份东西在这一窗会指向镜像/核心，都是多余）。
 *
 * ★ 布局是「舞台 + 浮块」：整个窗口是一片**完全透明的舞台容器**（.subtitle-stage），
 *   字幕块和悬浮菜单都是舞台里的 absolute 浮块。舞台尺寸 = 两者包络 + 余量（style 算死），
 *   ResizeObserver 量它上报 subtitle.layout —— 「容器受字幕或菜单增大而增大」就是这么来的：
 *   字幕拖到右/下边缘把舞台顶大，菜单展开把舞台长高，主进程照着钉窗口 min=max。
 *
 * ★ 字幕块在舞台内**自由拖动**（pointer 事件，不是 app-region）：拖动增量按 zoom 换算回
 *   layout 像素；3px 阈值之内都算点击（标题栏按钮的 click 不被抢）。左/上方向钳在
 *   STAGE_PAD（容器只朝「放下字幕」的方向生长）；拖空白处（舞台自身）仍是系统级拖窗口。
 *
 * ★ 标题栏与歌词背景**两块底色、两个透明度**：
 *   · 歌词背景 = subtitleBgOpacity，用户说了算（可以透到 0）；
 *   · 标题栏 = max(subtitleBgOpacity, 70%) —— 跟随背景但不低于 70%：拖拽把手太透抓不住。
 *
 * ★ 颜色规则（需求原文）：已播放 + 当前句用**主题色**（--color-accent），未播放句用
 *   **默认字色**（--color-ink）；设置面板里两档各可切「跟随主题 / 自定义」。
 */
export function SubtitleApp() {
  const stageRef = useRef<HTMLDivElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  /** 主窗口推来的歌词快照（null = 还没收到第一份） */
  const [snap, setSnap] = useState<SubtitleLyricState | null>(null)
  /** 置顶状态（主进程在 ready 后推来对齐；标题栏那颗图钉切换） */
  const [pinned, setPinned] = useState(true)
  const [settingsOpen, setSettingsOpen] = useState(false)

  /**
   * 字幕块左上角在舞台内的位置（layout 像素，未乘 zoom）。运行期状态，不进设置：
   * 歌词窗重开回默认位置，与置顶同一条口径。
   */
  const [pos, setPos] = useState({ x: STAGE_PAD, y: STAGE_PAD })
  /** 字幕块 / 悬浮菜单的实测高度（layout 像素；字号与菜单内容都会改变它们） */
  const [cardH, setCardH] = useState(CARD_HEIGHT_GUESS)
  const [menuH, setMenuH] = useState(MENU_HEIGHT_GUESS)

  const settings = useSettings((s) => s.settings)

  const bgOpacity = clamp(settings.subtitleBgOpacity, 0, 100) / 100
  const fs = clamp(settings.subtitleFontSize, SUBTITLE_FONT_SIZE_MIN, SUBTITLE_FONT_SIZE_MAX)
  /* 标题栏跟随背景透明度，但钳在地板上（70%）——拖拽把手太透抓不住 */
  const titlebarOpacity = Math.max(bgOpacity, SUBTITLE_TITLEBAR_OPACITY_FLOOR / 100)

  /* 两档颜色：「跟随」指向主题 token（明暗 / 换肤自动跟着变），自定义用存的那个色 */
  const playedColor =
    settings.subtitlePlayedFollow || !settings.subtitlePlayedColor
      ? 'var(--color-accent)'
      : settings.subtitlePlayedColor
  const unplayedColor =
    settings.subtitleUnplayedFollow || !settings.subtitleUnplayedColor
      ? 'var(--color-ink)'
      : settings.subtitleUnplayedColor

  /* 就绪 + 三条订阅（快照 / 置顶 / 别的窗口改出来的设置） */
  useEffect(() => {
    void useSettings
      .getState()
      .load()
      .catch(() => undefined)
    const offSettings = window.songloft.on.settingsChanged((app) =>
      useSettings.getState().apply(app)
    )
    const offState = window.songloft.subtitle.onState(setSnap)
    const offPin = window.songloft.subtitle.onPin(setPinned)
    // ready 之后主进程才显示窗口、才会来要快照 —— 越早报到越好
    void window.songloft.subtitle.ready()
    return () => {
      offSettings()
      offState()
      offPin()
    }
  }, [])

  /* 量字幕块高度：字号变化会改它，包络跟着变（菜单开合不改字幕块本身） */
  useLayoutEffect(() => {
    const el = cardRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setCardH(el.offsetHeight))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  /* 量悬浮菜单高度：只挂在 settingsOpen 时（关了就把量高度当 0，包络自动缩回去） */
  useLayoutEffect(() => {
    if (!settingsOpen) {
      setMenuH(0)
      return
    }
    const el = menuRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setMenuH(el.offsetHeight))
    ro.observe(el)
    return () => ro.disconnect()
  }, [settingsOpen])

  /* 尺寸一变就报给主进程（拖动顶大舞台、菜单展开、字号变化都算）：
     舞台矩形 = 可见面，量多少报多少 */
  useLayoutEffect(() => {
    const el = stageRef.current
    if (!el) return
    const report = (): void => {
      // uiScale（CSS zoom）会让「CSS 像素」与「窗口 DIP」差一个倍率，报上去之前换算回来
      const zoom = currentZoom()
      void window.songloft.subtitle.layout({
        width: Math.ceil(el.offsetWidth * zoom),
        height: Math.ceil(el.offsetHeight * zoom)
      })
    }
    report()
    const ro = new ResizeObserver(report)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  /* ── 字幕块在舞台内的自由拖动（pointer 事件；app-region 只留给舞台空白处拖整窗）── */

  const drag = useRef<{
    pointerId: number
    startX: number
    startY: number
    baseX: number
    baseY: number
    active: boolean
  } | null>(null)

  const onCardPointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return
    drag.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      baseX: pos.x,
      baseY: pos.y,
      active: false
    }
  }

  const onCardPointerMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    const d = drag.current
    if (!d || e.pointerId !== d.pointerId) return
    if (!d.active) {
      // 阈值之内都算点击（先不捕获指针，标题栏按钮的 click 才能正常落到按钮上）；
      // 超过阈值才接管为拖动并捕获 —— 之后指针滑出字幕块也继续跟。
      if (
        Math.abs(e.clientX - d.startX) < DRAG_THRESHOLD &&
        Math.abs(e.clientY - d.startY) < DRAG_THRESHOLD
      )
        return
      d.active = true
      cardRef.current?.setPointerCapture(e.pointerId)
    }
    // clientX 是视口像素，pos 是 layout 像素：uiScale（zoom）不为 1 时差一个倍率
    const zoom = currentZoom()
    setPos({
      x: Math.max(STAGE_PAD, d.baseX + (e.clientX - d.startX) / zoom),
      y: Math.max(STAGE_PAD, d.baseY + (e.clientY - d.startY) / zoom)
    })
  }

  const onCardPointerEnd = (e: React.PointerEvent<HTMLDivElement>): void => {
    const d = drag.current
    if (!d || e.pointerId !== d.pointerId) return
    if (d.active) cardRef.current?.releasePointerCapture(e.pointerId)
    drag.current = null
  }

  const patch = (p: Partial<AppSettings>): void => {
    void useSettings.getState().patch(p)
  }

  /* 标题栏那对 ± 的共用步进：与设置面板「进度微调」同一 clamp 口径 */
  const nudgeOffset = (dir: 1 | -1): void => {
    patch({
      subtitleLyricOffset: clamp(
        settings.subtitleLyricOffset + dir * SUBTITLE_LYRIC_OFFSET_STEP,
        -SUBTITLE_LYRIC_OFFSET_RANGE,
        SUBTITLE_LYRIC_OFFSET_RANGE
      )
    })
  }

  /* ── 舞台几何：包络 = 字幕块（和展开时的悬浮菜单）+ 余量 ── */

  const cardW = SUBTITLE_WIDTH - STAGE_PAD * 2

  /* 菜单开时若字幕块上方放不下菜单，把字幕块的**显示**位置整体下移（pos 本身不动，
     菜单一关就回到原位）。菜单顶部永远钳在舞台余量之内。 */
  const shownY = settingsOpen ? Math.max(pos.y, menuH + MENU_GAP + STAGE_PAD) : pos.y
  const menuY = shownY - menuH - MENU_GAP

  /* 舞台尺寸：字幕块顶到右/下边界时被拖动顶大（左/上方向钳在 STAGE_PAD，不朝负方向长）；
     菜单展开把舞台长高。菜单不超出字幕块的下边界，包络算字幕块就够。 */
  const stageW = Math.max(SUBTITLE_WIDTH, pos.x + cardW + STAGE_PAD)
  const stageH = shownY + cardH + STAGE_PAD

  const prev = snap?.prev ?? ''
  const cur = snap?.cur ?? ''
  const next = snap?.next ?? ''
  const hasLyric = snap?.hasLyric ?? false
  /* position 已含用户偏移；words 是当前句的逐字时间轴（纯文本歌词为空数组） */
  const position = snap?.position ?? 0
  const words = snap?.words ?? []

  const rowStyle = (px: number): React.CSSProperties => ({
    height: `${px}px`,
    lineHeight: `${px}px`
  })

  return (
    /* 舞台：完全透明的容器，字幕块在里面自由摆放。
       空白处是 app-region 拖拽区（拖空白 = 移动整个窗口，见 base.css .subtitle-stage）。 */
    <div
      ref={stageRef}
      className="subtitle-stage relative"
      style={{ width: stageW, height: stageH }}
    >
      {/* 悬浮菜单：贴着字幕块上沿弹出、不占布局流 —— 舞台为它长高的部分全是透明余量 */}
      {settingsOpen ? (
        <div
          ref={menuRef}
          className="subtitle-menu absolute overflow-hidden rounded-[10px] border shadow-lg"
          style={{
            left: pos.x,
            top: menuY,
            width: cardW,
            background: 'rgb(var(--lyr-bg-rgb))',
            borderColor: 'rgba(var(--lyr-brd-rgb), 0.08)'
          }}
        >
          <SubtitleSettings settings={settings} onPatch={patch} />
        </div>
      ) : null}

      {/* 字幕块：标题栏 + 三行歌词，整块可拖（pointer 事件），拖到边缘把舞台顶大 */}
      <div
        ref={cardRef}
        className="subtitle-card absolute cursor-grab select-none overflow-hidden rounded-[10px] border shadow-lg [touch-action:none]"
        style={{
          left: pos.x,
          top: shownY,
          width: cardW,
          background: `rgba(var(--lyr-bg-rgb), ${bgOpacity})`,
          borderColor: 'rgba(var(--lyr-brd-rgb), 0.08)'
        }}
        onPointerDown={onCardPointerDown}
        onPointerMove={onCardPointerMove}
        onPointerUp={onCardPointerEnd}
        onPointerCancel={onCardPointerEnd}
      >
        {/* 标题栏：字幕块自己的把手（整个块都能拖，这里是视觉锚点），按钮自管 click */}
        <div
          className="flex h-9 flex-none items-center gap-1 border-b px-2.5 py-[7px]"
          style={{
            background: `rgba(var(--lyr-bg-rgb), ${titlebarOpacity})`,
            borderColor: 'rgba(var(--lyr-brd-rgb), 0.08)'
          }}
        >
          <span className="mr-1.5 grid place-items-center text-[var(--lyr-btn)]">
            <Icon name="i-grip" />
          </span>
          <Tooltip content={pinned ? '取消置顶' : '置顶'}>
            <button
              className={pinned ? 'text-accent' : 'text-[var(--lyr-btn)]'}
              onClick={() => void window.songloft.subtitle.pin()}
            >
              <Icon name="i-pin" />
            </button>
          </Tooltip>
          {/* 进度微调 ±：settings 面板开都不用开，亮起跟不住/抢跑时直接在标题栏挪 */}
          <Tooltip content={`歌词提前 0.5 秒 · 当前 ${fmtOffset(settings.subtitleLyricOffset)}`}>
            <button className="text-[var(--lyr-btn)]" onClick={() => nudgeOffset(-1)}>
              <Icon name="i-minus" />
            </button>
          </Tooltip>
          <Tooltip content={`歌词延后 0.5 秒 · 当前 ${fmtOffset(settings.subtitleLyricOffset)}`}>
            <button className="text-[var(--lyr-btn)]" onClick={() => nudgeOffset(1)}>
              <Icon name="i-plus" />
            </button>
          </Tooltip>
          <Tooltip content="设置">
            <button
              className={settingsOpen ? 'text-accent' : 'text-[var(--lyr-btn)]'}
              onClick={() => setSettingsOpen((v) => !v)}
            >
              <Icon name="i-gear" />
            </button>
          </Tooltip>
          <div className="flex-1" />
          <Tooltip content="关闭">
            <button
              className="text-[var(--lyr-btn)]"
              onClick={() => void window.songloft.subtitle.close()}
            >
              <Icon name="i-close" />
            </button>
          </Tooltip>
        </div>

        {/* 歌词区：三行定高（上一句 / 当前句 / 下一句），当前句居中、略大一号 */}
        <div className="flex flex-none flex-col items-stretch px-5">
          <div
            className="truncate text-center"
            style={{ ...rowStyle(fs * 1.5), fontSize: `${fs}px`, color: unplayedColor }}
          >
            {prev}
          </div>
          <div
            className="truncate text-center font-semibold"
            style={{
              ...rowStyle((fs + 4) * 1.5),
              fontSize: `${fs + 4}px`,
              color: hasLyric ? playedColor : 'var(--color-ink-3)'
            }}
          >
            {hasLyric && words.length > 0
              ? /* 逐字亮起：已唱整词上主题色；正在唱的词按区间进度做双色渐变填充；
                   没唱到的词用未播放色。position 已含偏移（推流处换算好）。 */
                words.map((w, i) => {
                  const pct =
                    position >= w.end
                      ? 100
                      : position <= w.start
                        ? 0
                        : ((position - w.start) / (w.end - w.start)) * 100
                  const style: React.CSSProperties =
                    pct >= 100
                      ? { color: playedColor }
                      : pct > 0
                        ? {
                            color: 'transparent',
                            background: `linear-gradient(90deg, ${playedColor} ${pct}%, ${unplayedColor} ${pct}%)`,
                            WebkitBackgroundClip: 'text',
                            backgroundClip: 'text'
                          }
                        : { color: unplayedColor }
                  return (
                    <span key={i} style={style}>
                      {w.text}
                    </span>
                  )
                })
              : cur || (hasLyric ? '' : '暂无歌词')}
          </div>
          <div
            className="truncate text-center"
            style={{ ...rowStyle(fs * 1.5), fontSize: `${fs}px`, color: unplayedColor }}
          >
            {next}
          </div>
        </div>
      </div>
    </div>
  )
}

/** 「跟随主题 / 自定义」一行：两档切换 + 自定义时的拾色器 */
function FollowRow(props: {
  label: string
  follow: boolean
  color: string
  onFollow: (follow: boolean) => void
  onColor: (color: string) => void
}) {
  const { label, follow, color, onFollow, onColor } = props
  return (
    <div className="mb-3.5 flex items-center justify-between">
      <span className="text-[11px] text-ink-2">{label}</span>
      <div className="flex items-center gap-2">
        <div className="flex overflow-hidden rounded-[5px] border border-line">
          <button
            className={follow ? 'bg-accent-soft text-accent' : 'bg-surface-2 text-ink-3'}
            onClick={() => onFollow(true)}
          >
            跟随主题
          </button>
          <button
            className={!follow ? 'bg-accent-soft text-accent' : 'bg-surface-2 text-ink-3'}
            onClick={() => onFollow(false)}
          >
            自定义
          </button>
        </div>
        {!follow ? (
          <input
            type="color"
            className="color-pick h-5.5 w-5.5 cursor-pointer overflow-hidden rounded-[5px] border border-line bg-none p-0 [&::-webkit-color-swatch]:rounded-[3px] [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0.5"
            value={color || COLOR_FALLBACK}
            onChange={(e) => onColor(e.target.value)}
          />
        ) : null}
      </div>
    </div>
  )
}

/** 歌词窗自己的设置面板（gear 拉出来的悬浮菜单，挂在 SubtitleApp 的菜单浮块里） */
function SubtitleSettings(props: {
  settings: AppSettings
  onPatch: (patch: Partial<AppSettings>) => void
}) {
  const { settings, onPatch } = props
  const fs = clamp(settings.subtitleFontSize, SUBTITLE_FONT_SIZE_MIN, SUBTITLE_FONT_SIZE_MAX)
  const bg = clamp(settings.subtitleBgOpacity, 0, 100)

  return (
    <div className="p-4">
      <h4 className="mb-3.5 text-[12px] text-ink">字幕设置</h4>

      <div className="mb-3.5 flex items-center justify-between">
        <span className="text-[11px] text-ink-2">字号</span>
        <div className="flex flex-1 items-center justify-end gap-2">
          <input
            type="range"
            min={SUBTITLE_FONT_SIZE_MIN}
            max={SUBTITLE_FONT_SIZE_MAX}
            value={fs}
            className="h-[3px] w-[110px] cursor-pointer accent-accent"
            onChange={(e) => onPatch({ subtitleFontSize: Number(e.target.value) })}
          />
          <span className="w-6.5 text-right text-[10px] font-semibold text-accent">{fs}</span>
        </div>
      </div>

      <div className="mb-3.5 flex items-center justify-between">
        <span className="text-[11px] text-ink-2">背景透明度</span>
        <div className="flex flex-1 items-center justify-end gap-2">
          <input
            type="range"
            min={0}
            max={100}
            value={bg}
            className="h-[3px] w-[110px] cursor-pointer accent-accent"
            onChange={(e) => onPatch({ subtitleBgOpacity: Number(e.target.value) })}
          />
          <span className="w-6.5 text-right text-[10px] font-semibold text-accent">{bg}</span>
        </div>
      </div>

      <FollowRow
        label="已播放颜色"
        follow={settings.subtitlePlayedFollow}
        color={settings.subtitlePlayedColor}
        onFollow={(follow) => onPatch({ subtitlePlayedFollow: follow })}
        onColor={(color) => onPatch({ subtitlePlayedColor: color })}
      />
      <FollowRow
        label="未播放颜色"
        follow={settings.subtitleUnplayedFollow}
        color={settings.subtitleUnplayedColor}
        onFollow={(follow) => onPatch({ subtitleUnplayedFollow: follow })}
        onColor={(color) => onPatch({ subtitleUnplayedColor: color })}
      />

      {/* 进度微调：亮起跟不上 / 抢跑了就 ±0.5s 地挪，直到跟得上嘴。点数值一键归零。 */}
      <div className="mb-0 flex items-center justify-between">
        <span className="text-[11px] text-ink-2">进度微调</span>
        <div className="flex items-center gap-1.5">
          <button
            className="grid h-5.5 w-5.5 cursor-pointer place-items-center rounded-[5px] border border-solid border-line bg-surface-2 text-ink-2 hover:border-accent hover:text-accent"
            title="歌词提前 0.5 秒"
            onClick={() =>
              onPatch({
                subtitleLyricOffset: clamp(
                  settings.subtitleLyricOffset - SUBTITLE_LYRIC_OFFSET_STEP,
                  -SUBTITLE_LYRIC_OFFSET_RANGE,
                  SUBTITLE_LYRIC_OFFSET_RANGE
                )
              })
            }
          >
            −
          </button>
          <button
            className="w-9 cursor-pointer text-center text-[10px] font-semibold text-accent"
            title="点击归零"
            onClick={() => onPatch({ subtitleLyricOffset: 0 })}
          >
            {fmtOffset(settings.subtitleLyricOffset)}
          </button>
          <button
            className="grid h-5.5 w-5.5 cursor-pointer place-items-center rounded-[5px] border border-solid border-line bg-surface-2 text-ink-2 hover:border-accent hover:text-accent"
            title="歌词延后 0.5 秒"
            onClick={() =>
              onPatch({
                subtitleLyricOffset: clamp(
                  settings.subtitleLyricOffset + SUBTITLE_LYRIC_OFFSET_STEP,
                  -SUBTITLE_LYRIC_OFFSET_RANGE,
                  SUBTITLE_LYRIC_OFFSET_RANGE
                )
              })
            }
          >
            +
          </button>
        </div>
      </div>
    </div>
  )
}
