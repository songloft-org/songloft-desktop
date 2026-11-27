import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import {
  SUBTITLE_FONT_SIZE_MAX,
  SUBTITLE_FONT_SIZE_MIN,
  SUBTITLE_LYRIC_OFFSET_RANGE,
  SUBTITLE_LYRIC_OFFSET_STEP,
  SUBTITLE_LINES_MAX,
  SUBTITLE_LINES_MIN,
  SUBTITLE_CONTENT_OPACITY_FLOOR,
  SUBTITLE_HEIGHT_MAX,
  SUBTITLE_HEIGHT_MIN,
  SUBTITLE_TITLEBAR_HIDE_DELAY,
  SUBTITLE_TITLEBAR_OPACITY_FLOOR,
  SUBTITLE_WIDTH_MAX,
  SUBTITLE_WIDTH_MIN,
  type AppSettings,
  type SubtitleLyricState
} from '@shared/ipc'
import { Icon } from './components/ui/Icon'
import { Tooltip } from './components/ui/Tooltip'
import { useSettings } from './state/useSettings'

const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v))

/** 偏移显示口径：正数带 +，0 原样（滑到 ±10s 封顶） */
const fmtOffset = (v: number): string => (v > 0 ? `+${v}s` : v < 0 ? `${v}s` : '0s')

/**
 * 解析标题栏手动填写的偏移量：容忍尾缀 s 与正负号（"+4.5s" / "-3" / "2"），
 * clamp 到 ±RANGE；解析不出来（空串 / 乱填）就保持原值不动。
 */
const parseOffset = (raw: string, fallback: number): number => {
  const n = Number.parseFloat(raw.trim().replace(/s$/i, ''))
  return Number.isFinite(n)
    ? clamp(n, -SUBTITLE_LYRIC_OFFSET_RANGE, SUBTITLE_LYRIC_OFFSET_RANGE)
    : fallback
}

/** 颜色输入框在「还没自定义过」（空串）时的兜底色 —— 只影响拾色器初值，不写回设置 */
const COLOR_FALLBACK = '#888888'

/** 设置菜单宽度（与 base.css .subtitle-menu 的 width 同值，改时两边同步） */
const MENU_WIDTH = 260
/** 菜单与齿轮按钮之间的缝：从按钮正下方展开、盖过整行标题栏的下半部 */
const MENU_GAP = 4

/** 当前 CSS zoom（uiScale）：尺寸上报要在这个倍率上换算 */
function currentZoom(): number {
  return Number.parseFloat(getComputedStyle(document.documentElement).zoom || '1') || 1
}

/**
 * 桌面歌词窗的根（`#subtitle` 那一窗，见 main/subtitle-window.ts）。
 *
 * ★ 它是**纯显示**窗：歌词是主窗口算好推来的三行（SubtitleLyricState），这里一个播放
 *   状态都不持有 —— 所以不 import usePlayer（那份东西在这一窗会指向镜像/核心，都是多余）。
 *   快照恒为三行，显示几行由 subtitleLyricLines 决定（渲染层自行取舍，主进程不参与）。
 *
 * ★ 布局是「舞台 = 字幕卡」：舞台（.subtitle-stage）是一片**完全透明的 grid 容器**，
 *   宽度 = 用户拖右缘手柄调出来并记住的 subtitleWidth（拖动期间由拖宽状态实时接管）、
 *   高度 = max(用户拖底缘手柄调出的下限 subtitleHeight, 内容实际高度) —— 字幕卡
 *   （整行标题栏 + 歌词）铺满舞台；设置菜单是**悬浮叠加层**，与字幕卡叠放在同一
 *   grid 格（见 base.css）：从标题栏里的齿轮正下方向下展开、盖在字幕之上，比卡片
 *   高出的部分把舞台（窗口）向下撑大、菜单完全可见 —— 全部纯 CSS，没有任何 JS
 *   测量或几何计算。ResizeObserver 只量舞台上报 subtitle.layout（窗口尺寸只有主
 *   进程改得动，这是绕不开的唯一一份 JS）。
 *
 * ★ 宽高都可拖（标题栏右缘手柄调宽、底缘手柄调高、右下角两手一起）：按下记起点，
 *   move 里把新宽 / 高写进 dragWidth / dragHeight → 舞台变 → RO 把新尺寸上报主进程
 *   摆窗口 —— 窗口跟着指针长 / 缩，松手落盘 subtitleWidth / subtitleHeight。
 *   宽度是精确值；高度是**下限**（卡片 min-height）：文字换行行数变多时内容撑开
 *   容器、高度自动增高，实际高度 = max(下限, 内容)，宽高调好都落盘记住。
 *
 * ★ 歌词行**不省略号截断**：宽度装不下就在容器宽度内自动换行（行高 1.5、居中、
 *   break-words 兜长单词）；换行行数变多时容器高度随之自动撑开。
 *
 * ★ 舞台、标题栏与字幕块都是**系统级拖窗把手**（app-region drag，见 base.css）：
 *   拖哪里 = 合成器移动整个窗口。窗口除可见面外全透明，视觉上「拖块」与「拖窗」
 *   完全等价 —— 一次手势就能到达屏幕任意位置（包括顶部边缘），原生 Wayland 下也
 *   不会撞墙（拖动由合成器执行，没有「指针出 surface 断流」这回事）。标题栏最左
 *   的 grip 是拖动把手的视觉锚点；按钮各自摘出拖拽区。
 *
 * ★ 标题栏与歌词区是**两个独立区域、两块底色**：字幕卡只画边框不铺底，标题栏背景
 *   只铺在标题栏上、内容区背景只铺在歌词区上，互不叠加。subtitleBgOpacity 是用户
 *   值；标题栏显示期间标题栏背景钳 70% 地板、内容区钳 50% 地板（按钮要一直看得清、
 *   头字底下不能花）—— 只动背景，文字永远 100% 实色；标题栏藏起后标题栏整体
 *   完全透明（.is-hidden 的 opacity:0），内容区不设地板、按用户值原样渲染（可透到 0）。
 *
 * ★ 标题栏显隐状态机（悬浮 = DOM mouseenter/mouseleave，只在窗口未激活时可测，
 *   见 base.css 的 .subtitle-unfocused）：
 *   有焦点 / 拖动中（主进程 move 信号）/ 悬浮 / 菜单 / 编辑偏移量任一成立即常显；
 *   失焦与鼠标移出同走 3 秒倒计时（拖窗按下那一刻也会失焦，立即隐藏会让标题栏
 *   拖到一半消失，见 IPC.onSubtitleDragging 注），未激活时移入立即恢复 ——
 *   全程 opacity 渐变，无瞬隐。
 *
 * ★ 为什么悬浮不在主进程轮询光标求交：原生 Wayland 下窗口的**实际位置只有合成器
 *   知道**（客户端无法得知，getBounds 只是自己当初的请求值）—— 拿它算「光标在不
 *   在窗口里」是在跟一个幽灵矩形求交，鼠标明明不在字幕上轮询却报悬浮，标题栏
 *   就永远藏不掉。DOM 事件只在 no-drag 区域流动，所以未激活时把块体转 no-drag，
 *   悬浮判定就成了渲染层自己的地面真值，与窗口在哪无关。
 *
 * ★ 颜色规则（需求原文）：已播放 + 当前句用**主题色**（--color-accent），未播放句用
 *   **默认字色**（--color-ink）；设置面板里两档各可切「跟随主题 / 自定义」。
 */
export function SubtitleApp() {
  const stageRef = useRef<HTMLDivElement>(null)
  const gearRef = useRef<HTMLButtonElement>(null)

  /** 主窗口推来的歌词快照（null = 还没收到第一份） */
  const [snap, setSnap] = useState<SubtitleLyricState | null>(null)
  /** 置顶状态（主进程在 ready 后推来对齐；标题栏那颗图钉切换） */
  const [pinned, setPinned] = useState(true)
  const [settingsOpen, setSettingsOpen] = useState(false)
  /** 标题栏偏移量输入框的编辑草稿（null = 非编辑态，显示格式化后的当前值） */
  const [offsetDraft, setOffsetDraft] = useState<string | null>(null)
  /** Escape 退出编辑时不提交草稿（onBlur 据此区分「失焦提交」与「Esc 取消」） */
  const discardDraftRef = useRef(false)
  const offsetInputRef = useRef<HTMLInputElement>(null)
  /** 设置菜单浮块：点外关闭时用它判断「点在菜单里」 */
  const menuRef = useRef<HTMLDivElement>(null)
  /**
   * 菜单的最大高度（CSS px；null = 不设限，向下展开把窗口撑大 —— 现行为）。
   *
   * 「下方放不放得下」的判定：菜单顶在窗口内是固定几何，够不够只差「窗口底下
   * 还有多少屏幕」。开菜单前向主进程要一份 room（窗口顶到所在显示器工作区底的
   * DIP 距离，见 IPC.subtitleMenuRoom 的 Wayland 幽灵位置注），换算出菜单可用
   * 高度上限 = room / zoom - menuTop - 8（菜单顶以下、工作区底以上 —— 窗口能
   * 向下长的极限）。放不下就钳 maxHeight + 内部滚动：菜单收在窗内（视觉上向
   * 上收，不再伸到屏幕外被裁），条目永远滚得到。★ 原生 Wayland 下窗口不能
   * 自行上移 / 向上长（xdg_toplevel 位置归合成器），「反转菜单 + 窗口上移」
   * 的经典做法在这里走不通，钳高滚动是唯一既完整又可靠的落地方式。
   */
  const [menuCap, setMenuCap] = useState<number | null>(null)
  /** 开菜单那一刻拉到的 room（ref 存放，不参与渲染） */
  const menuRoomRef = useRef(Number.POSITIVE_INFINITY)

  /** 歌词窗此刻有没有焦点。初始按「有焦点」算 —— 窗口 show() 会拿到焦点；
      mount 时窗口还藏着，hasFocus() 此刻必然是 false，拿它初始化会让标题栏
      一露面就开始倒计时。 */
  const [focused, setFocused] = useState(true)
  /** 鼠标悬浮在字幕内容区上没有。★ 只在窗口**未激活**时可测：激活时块体是 drag 区，
      drag 区吞掉所有指针事件（mouseenter/mouseleave 也在内），悬浮信号到不了 DOM；
      未激活时块体转 no-drag（.subtitle-unfocused，见 base.css），鼠标事件真实流动。
      激活时标题栏本来就常显、悬浮信号用不上 —— 所以 focus 时必须把 hovered 复位成
      false：drag 期间事件停流，这份值会冻结，失焦后若还留着 true，titlebarShown
      永远为真，标题栏就藏不掉了（本轮「不会隐藏」的另一半根因）。 */
  const [hovered, setHovered] = useState(false)
  /** 标题栏隐藏态（透明与可交互性的切换都由 .is-hidden 做） */
  const [titlebarHidden, setTitlebarHidden] = useState(false)
  /**
   * 拖动中（主进程监听窗口 move 推来，见 IPC.onSubtitleDragging）。按下 drag 区
   * 开始拖窗的那一刻窗口会先失焦（Linux 上 Electron #34967 类缺陷：mouse down
   * 可拖动区 → blur，mouse up 才重新 focus），合成器接管拖动期间指针事件又完全
   * 断流 —— 这段时间 hovered / focused 都不可信，拖动中强制常显，否则标题栏
   * 拖到一半就没了。主进程侧这份信号从第一次 move 一直保持到**重新拿回焦点**
   * （挪到一半停手瞄准 / 极慢微调也算拖动中，见 main/subtitle-window.ts 的
   * dragging 注）—— 长拖中途不再被 3 秒倒计时藏掉。
   */
  const [dragging, setDragging] = useState(false)
  /**
   * 拖手柄时的实时尺寸（null = 不在拖）。舞台宽 = dragWidth ?? 设置值、卡片高下限 =
   * dragHeight ?? 设置值：拖动期间覆盖设置值、RO 随之把新尺寸上报主进程摆窗口；
   * 松手落盘 subtitleWidth / subtitleHeight 后要**等设置真正落回 store 再撤覆盖**
   * （settings.patch 走 IPC 不是乐观更新，立即撤会让舞台闪回旧尺寸、窗口跟着抖两下）。
   */
  const [dragWidth, setDragWidth] = useState<number | null>(null)
  const [dragHeight, setDragHeight] = useState<number | null>(null)

  /* 窗口失焦（点了别的应用 / 本应用其它窗口）时主动退出编辑态并收起菜单：输入框
     的 DOM focus 还挂着，:focus 底线不会自己灭，必须手动 blur（触发 onBlur 提交清理）。
     例外：原生取色器（input[type=color]，GTK 独立窗口）打开时本窗口也会失焦，
     activeElement 是拾色器就别动菜单，否则选色流程直接被打断。 */
  useEffect(() => {
    const onWinBlur = (): void => {
      setFocused(false)
      offsetInputRef.current?.blur()
      const pickingColor =
        document.activeElement instanceof HTMLInputElement &&
        document.activeElement.type === 'color'
      // 失焦不在这里触发隐藏 —— 它与鼠标移出走同一条 3 秒倒计时（见下）：按下
      // drag 区拖窗那一刻也会失焦（Linux 上 #34967 类缺陷），立即隐藏会让标题栏
      // 在拖动一开始就消失。取色器例外（见下）。
      if (pickingColor) return
      setSettingsOpen(false)
    }
    const onWinFocus = (): void => {
      setFocused(true)
      // 激活后块体转回 drag 区、鼠标事件停流，hovered 从此冻结 —— 必须复位，
      // 否则这份陈旧的 true 会在下次失焦后把标题栏永久钉住（见 hovered 注）
      setHovered(false)
    }
    window.addEventListener('blur', onWinBlur)
    window.addEventListener('focus', onWinFocus)
    return () => {
      window.removeEventListener('blur', onWinBlur)
      window.removeEventListener('focus', onWinFocus)
    }
  }, [])

  /* 标题栏显隐状态机（单个 timeout 挂在 effect 上，依赖一变先清旧的再按需起新的，
     重复进出 / 反复失焦聚焦不会叠计时，也没有跨状态的残留标记）：
     · 常显 = 有焦点 ∨ 拖动中（主进程 move 信号）∨ 鼠标在内容区 ∨ 菜单开着 ∨
       偏移量在编辑（交互件在标题栏里）
     · 失焦与鼠标移出内容区**同走一条 3 秒倒计时**：失焦不再立即隐藏 —— 按下
       drag 区拖窗那一刻也会失焦（Linux 上 #34967 类缺陷），且合成器接管拖动期间
       指针事件断流，渲染层无从分辨「拖窗的瞬态失焦」与「真的切走」；立即隐藏
       会让标题栏拖到一半消失。倒计时路径下短拖全程常显，拖完焦点回来立即恢复
     · 未激活时鼠标移入内容区 → 立即恢复并取消倒计时（DOM mouseenter）
     · 未激活时鼠标移出内容区 → 3 秒倒计时到点淡出（DOM mouseleave） */
  const titlebarShown = focused || dragging || hovered || settingsOpen || offsetDraft !== null
  useEffect(() => {
    if (titlebarShown) {
      setTitlebarHidden(false)
      return
    }
    const timer = setTimeout(() => setTitlebarHidden(true), SUBTITLE_TITLEBAR_HIDE_DELAY)
    return () => clearTimeout(timer)
  }, [titlebarShown])

  /* 设置菜单的点外关闭：开着时监听 document pointerdown（捕获），点在菜单与齿轮
     按钮之外就收起。前提与输入框编辑态相同 —— 菜单开着时块体转 no-drag
     （.subtitle-menu-open，见 base.css），歌词区 / 舞台的点击才能到达 DOM。 */
  useEffect(() => {
    if (!settingsOpen) return
    const onDocPointerDown = (e: PointerEvent): void => {
      const target = e.target as Node | null
      if (menuRef.current?.contains(target)) return
      if (gearRef.current?.contains(target)) return // 齿轮自己 toggle，别抢
      setSettingsOpen(false)
    }
    document.addEventListener('pointerdown', onDocPointerDown, true)
    return () => document.removeEventListener('pointerdown', onDocPointerDown, true)
  }, [settingsOpen])

  /**
   * 设置菜单的摆放（相对舞台）：左缘对齐齿轮按钮、顶边紧贴按钮下方 —— 菜单从
   * 触发它的按钮正下方展开（盖过标题栏下半部，不整条跳过标题栏）；按钮靠左
   * 而菜单向右放不下时改右对齐（右缘对齐按钮右缘、向左展开）。
   * 标题栏全是固定尺寸的图标按钮（无文本、几何恒定），mount 测一次即可。
   */
  const [menuPos, setMenuPos] = useState({ left: 0, top: 0 })

  const settings = useSettings((s) => s.settings)

  /* 舞台宽度：拖宽手柄期间用实时值，其余时候用设置值（clamp 防旧数据越界）。
     高度下限同口径：卡片 min-height = max(它, 内容自然高度) —— 内容更高就随
     内容撑开（换行行数变多自动增高），下限更高就按拖出来的尺寸铺满。 */
  const stageWidth =
    dragWidth ?? clamp(settings.subtitleWidth, SUBTITLE_WIDTH_MIN, SUBTITLE_WIDTH_MAX)
  const minCardHeight =
    dragHeight ?? clamp(settings.subtitleHeight, SUBTITLE_HEIGHT_MIN, SUBTITLE_HEIGHT_MAX)

  const userBg = clamp(settings.subtitleBgOpacity, 0, 100) / 100
  /* 显隐两态的透明度规则相互独立：
     · 显示态：标题栏 / 内容区两块背景**各画各的、互不叠加**（见 .subtitle-card
       结构与文件头 ★ 注），各自钳在地板之上（用户值更高就随用户）
     · 隐藏态：标题栏整体 opacity:0 完全隐藏（.is-hidden 兜底）；内容区不设地板、
       按用户值原样渲染
     地板切换发生在 .is-hidden 置位那一刻，与标题栏淡出同步（两块背景各有 250ms
     background-color 渐变，见 base.css），不会猛跳一档。 */
  const titlebarBg = Math.max(userBg, SUBTITLE_TITLEBAR_OPACITY_FLOOR / 100)
  const contentBg = titlebarHidden ? userBg : Math.max(userBg, SUBTITLE_CONTENT_OPACITY_FLOOR / 100)
  const fs = clamp(settings.subtitleFontSize, SUBTITLE_FONT_SIZE_MIN, SUBTITLE_FONT_SIZE_MAX)
  /* 显示行数：1 = 仅当前句；2 = 当前句 + 下一句；3 = 上一句 + 当前句 + 下一句 */
  const lines = clamp(settings.subtitleLyricLines, SUBTITLE_LINES_MIN, SUBTITLE_LINES_MAX)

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
    const offDragging = window.songloft.subtitle.onDragging(setDragging)
    // ready 之后主进程才显示窗口、才会来要快照 —— 越早报到越好
    void window.songloft.subtitle.ready()
    return () => {
      offSettings()
      offState()
      offPin()
      offDragging()
    }
  }, [])

  /* 测齿轮按钮的几何（相对舞台 = offsetParent，见舞台上的 relative）：
     左对齐优先，右侧放不下改右对齐；顶边紧贴按钮下方。mount 一次 + 窗口宽度
     一变重算 —— 宽度可拖之后，左/右对齐的判定随窗口宽度翻转。 */
  useLayoutEffect(() => {
    const measure = (): void => {
      const gear = gearRef.current
      const stage = stageRef.current
      if (!gear || !stage) return
      const gearRight = gear.offsetLeft + gear.offsetWidth
      const left =
        gearRight + MENU_WIDTH <= stage.offsetWidth ? gear.offsetLeft : gearRight - MENU_WIDTH
      setMenuPos({ left, top: gear.offsetTop + gear.offsetHeight + MENU_GAP })
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])

  /* 尺寸一变就报给主进程（菜单展开撑高舞台、字号变化都算）：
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

  /* 菜单放不放得下（见 menuCap 注）：菜单 mount 后量自然高（此刻未钳），与 room
     换算出的可用高度上限比。layout effect 里同步算完（setState 发生在 paint 前），
     不会先闪一个超尺寸的窗口再收回。关闭时撤钳，下次开重新量。 */
  useLayoutEffect(() => {
    if (!settingsOpen) {
      setMenuCap(null)
      return
    }
    const menu = menuRef.current
    if (!menu) return
    const cap = menuRoomRef.current / currentZoom() - menuPos.top - 8
    setMenuCap(menu.offsetHeight > cap ? cap : null)
  }, [settingsOpen, menuPos])

  const patch = (p: Partial<AppSettings>): Promise<void> => useSettings.getState().patch(p)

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

  /* 三条缩放手柄（右缘调宽、底缘调高、右下角两手一起）：按下记起点与生效轴，
     move 里换算新尺寸（clamp 到各自设置范围）写进 dragWidth / dragHeight ——
     舞台变、RO 随之把新尺寸上报、窗口跟着指针长 / 缩。松手落盘 subtitleWidth /
     subtitleHeight，等设置真正落回 store 再撤拖动覆盖（见 dragWidth 注，
     settings.patch 走 IPC 不是乐观更新，立即撤会让舞台闪回旧尺寸、窗口抖两下）。
     高度是下限不是精确值：拖到比内容矮时舞台停在内容自然高度上（手柄顶住），
     文字换行变多时照样自动撑开。 */
  const dragStartRef = useRef<{
    x: number
    y: number
    w: number
    h: number
    /** 生效轴：w = 只调宽、h = 只调高、wh = 角柄两手一起 */
    axes: 'w' | 'h' | 'wh'
  } | null>(null)
  const onResizeStart =
    (axes: 'w' | 'h' | 'wh') =>
    (e: React.PointerEvent<HTMLDivElement>): void => {
      e.preventDefault()
      dragStartRef.current = { x: e.clientX, y: e.clientY, w: stageWidth, h: minCardHeight, axes }
      setDragWidth(stageWidth)
      if (axes !== 'w') setDragHeight(minCardHeight)
      e.currentTarget.setPointerCapture(e.pointerId)
    }
  const onResizeMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    const s = dragStartRef.current
    if (!s) return
    if (s.axes !== 'h') {
      setDragWidth(clamp(s.w + (e.clientX - s.x), SUBTITLE_WIDTH_MIN, SUBTITLE_WIDTH_MAX))
    }
    if (s.axes !== 'w') {
      setDragHeight(clamp(s.h + (e.clientY - s.y), SUBTITLE_HEIGHT_MIN, SUBTITLE_HEIGHT_MAX))
    }
  }
  const onResizeEnd = (): void => {
    const s = dragStartRef.current
    if (!s) return
    dragStartRef.current = null
    const w = dragWidth
    const h = dragHeight
    const p: Partial<AppSettings> = {}
    if (s.axes !== 'h' && w != null) p.subtitleWidth = w
    if (s.axes !== 'w' && h != null) p.subtitleHeight = h
    if (p.subtitleWidth != null || p.subtitleHeight != null) {
      void patch(p).finally(() => {
        setDragWidth((cur) => (s.axes !== 'h' && cur === w ? null : cur))
        setDragHeight((cur) => (s.axes !== 'w' && cur === h ? null : cur))
      })
    } else {
      setDragWidth(null)
      setDragHeight(null)
    }
  }

  const prev = snap?.prev ?? ''
  const cur = snap?.cur ?? ''
  const next = snap?.next ?? ''
  const hasLyric = snap?.hasLyric ?? false
  /* position 已含用户偏移；words 是当前句的逐字时间轴（纯文本歌词为空数组） */
  const position = snap?.position ?? 0
  const words = snap?.words ?? []

  return (
    /* 舞台：完全透明的 grid 容器，宽度 = 字幕宽度、高度由内容撑出。
       relative 让齿轮按钮的 offsetParent 落在舞台上（菜单对齐用）。
       舞台与字幕块都是 app-region 拖拽区（拖哪里 = 移动整个窗口，见 base.css）；
       偏移量输入框编辑期间挂 .subtitle-editing、设置菜单开着挂 .subtitle-menu-open、
       窗口未激活挂 .subtitle-unfocused —— 拖拽区吞所有指针事件，这三种状态下把
       块体转 no-drag：编辑 / 菜单是为了点歌词区能失焦、能点外关闭，未激活是为了
       mouseenter/mouseleave 能流动（标题栏悬浮显隐的悬浮信号，见文件头）。
       onMouseEnter/Leave 只在未激活时有意义（激活时事件被 drag 区吞掉），但它
       无害 —— 激活时标题栏本来就常显，hovered 用不上。 */
    <div
      ref={stageRef}
      className={`subtitle-stage relative${offsetDraft !== null ? ' subtitle-editing' : ''}${settingsOpen ? ' subtitle-menu-open' : ''}${focused ? '' : ' subtitle-unfocused'}${titlebarHidden ? ' subtitle-tb-hidden' : ''}`}
      style={{ width: stageWidth }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {/* 字幕卡片：标题栏（整行）+ 歌词区，两个独立区域。卡片自己**不铺底** ——
          底色由两块区域各画各的（标题栏画标题栏的、歌词区画歌词区的），互不叠加；
          整块是系统级拖窗把手（app-region drag，见 base.css）：拖它 = 合成器移动
          整个窗口，一次手势可达屏幕任意位置（包括屏幕顶部边缘）。标题栏显示期间
          标题栏背景钳 70% 地板、内容区钳 50%（用户值更高就随用户），文字永远实色；
          不带阴影 ——
          窗口 = 舞台尺寸，阴影必然被边缘裁掉，带了只会在菜单撑高窗口时露下半圈。
          标题栏藏起后边框一并淡出（borderColor 切透明 + 250ms 渐变，见 base.css）
          —— 否则全透的标题栏虽不可见、卡片轮廓还在它外面围一圈空框。 */}
      <div
        className="subtitle-card relative flex select-none flex-col overflow-hidden rounded-[10px] border"
        style={{
          borderColor: titlebarHidden ? 'transparent' : 'rgba(var(--lyr-brd-rgb), 0.08)',
          /* 高度下限：max(它, 内容自然高度) —— 拖高的成果（卡片铺满、内容区居中填充），
             文字换行变多时内容自然高度反超它、容器跟着撑开（见 minCardHeight 注） */
          minHeight: minCardHeight
        }}
      >
        {/* 标题栏（整行）：系统级拖窗把手，最左 grip 是拖动图标的视觉锚点；
            按钮各自摘出拖拽区（no-drag），click 不被吞。失焦 / 鼠标移出 3 秒
            整条淡出（.is-hidden，见 base.css），拿回焦点 / 拖动 / 菜单 / 编辑
            偏移量都会复位常显。 */}
        <div
          className={`subtitle-titlebar flex h-9 flex-none items-center gap-1 border-b px-2.5 py-[7px]${titlebarHidden ? ' is-hidden' : ''}`}
          style={{
            background: `rgba(var(--lyr-bg-rgb), ${titlebarBg})`,
            borderColor: 'rgba(var(--lyr-brd-rgb), 0.08)'
          }}
        >
          {/* 拖动图标：窗口拖动把手的视觉锚点（拖动本身由标签 / 衬底的 drag 区完成） */}
          <span className="grid place-items-center text-[var(--lyr-btn)]">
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
          <Tooltip content="设置">
            <button
              ref={gearRef}
              className={settingsOpen ? 'text-accent' : 'text-[var(--lyr-btn)]'}
              onClick={() => {
                if (settingsOpen) {
                  setSettingsOpen(false)
                  return
                }
                // 先拿 room 再开菜单：钳高判定在菜单 mount 的 layout effect 里做，
                // room 不到就开窗会先撑大窗口再收回、闪一下（本地 IPC，毫秒级）
                void (async () => {
                  try {
                    menuRoomRef.current = await window.songloft.subtitle.menuRoom()
                  } catch {
                    menuRoomRef.current = Number.POSITIVE_INFINITY // 查不到就维持现行为
                  }
                  setSettingsOpen(true)
                })()
              }}
            >
              <Icon name="i-gear" />
            </button>
          </Tooltip>
          {/* 分隔符：置顶 / 设置是窗体操作，± / 偏移量是歌词微调 —— 两组之间画一道竖线
              （与 PlayerBar 的 divider 同一套：1px 竖线、行内高度；色用字幕自己的边框变量） */}
          <span
            className="mx-0.5 h-3.5 w-px flex-none"
            style={{ background: 'rgba(var(--lyr-brd-rgb), 0.35)' }}
          />
          {/* 进度微调 ±：settings 面板开都不用开，亮起跟不住/抢跑时直接在标题栏挪；
              中间的数值框直接显示当前偏移量、也可手动填写（Enter / 失焦生效） */}
          <Tooltip content={`歌词提前 0.5 秒`}>
            <button className="text-[var(--lyr-btn)]" onClick={() => nudgeOffset(-1)}>
              <Icon name="i-minus" />
            </button>
          </Tooltip>
          <input
            ref={offsetInputRef}
            type="text"
            inputMode="decimal"
            title="歌词偏移量（秒），可手动填写，回车或失焦生效，Esc 取消"
            className="h-5.5 w-11 bg-transparent text-center text-[10px] font-semibold text-accent outline-none shadow-[inset_0_-1px_0_transparent] transition-shadow focus:shadow-[inset_0_-1px_0_var(--color-accent)]"
            value={offsetDraft ?? fmtOffset(settings.subtitleLyricOffset)}
            onFocus={(e) => {
              setOffsetDraft(fmtOffset(settings.subtitleLyricOffset))
              e.target.select()
            }}
            onChange={(e) => setOffsetDraft(e.target.value)}
            onBlur={() => {
              if (discardDraftRef.current) {
                discardDraftRef.current = false // Esc 取消：丢弃草稿不提交
              } else if (offsetDraft !== null) {
                patch({
                  subtitleLyricOffset: parseOffset(offsetDraft, settings.subtitleLyricOffset)
                })
              }
              setOffsetDraft(null)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
              if (e.key === 'Escape') {
                discardDraftRef.current = true
                e.currentTarget.blur()
              }
            }}
          />
          <Tooltip content={`歌词延后 0.5 秒`}>
            <button className="text-[var(--lyr-btn)]" onClick={() => nudgeOffset(1)}>
              <Icon name="i-plus" />
            </button>
          </Tooltip>
        </div>

        {/* 歌词区（内容区）：按 subtitleLyricLines 显示 1–3 行（上一句 / 当前句 /
            下一句），当前句略大一号；行数少了窗口随之变矮（舞台高度由内容撑出）。
            三行都不省略号截断 —— 宽度装不下就在容器宽度内自动换行（LyricLine）。
            底色画在这一层自己身上（与标题栏两块独立底色、互不叠加）：标题栏显示
            期间钳在 50% 地板之上，标题栏藏起后按用户配置值原样渲染（不设下限）；
            藏起后还整块补 10px 全圆角（.subtitle-tb-hidden，见 base.css）——
            卡片的 overflow 圆角只裁最外圈，裁不到这块的顶角。 */}
        <div
          className="subtitle-content flex flex-1 flex-col items-stretch justify-center px-5"
          style={{
            background: `rgba(var(--lyr-bg-rgb), ${contentBg})`,
            /* 最小高度 = 当前句单行行高：cur 空串（句间空隙等）时该行没有 line
               box、高为 0，内容区会塌陷下去；钳在单行高度上，无内容 / 行数切换
               时区域不再收缩（高度下限见卡片 minHeight，这里是更底层的兜底） */
            minHeight: (fs + 4) * 1.5
          }}
        >
          {lines >= 3 ? (
            <LyricLine fontSize={fs} color={unplayedColor}>
              {prev}
            </LyricLine>
          ) : null}
          <LyricLine
            fontSize={fs + 4}
            color={hasLyric ? playedColor : 'var(--color-ink-3)'}
            className="font-semibold"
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
          </LyricLine>
          {lines >= 2 ? (
            <LyricLine fontSize={fs} color={unplayedColor}>
              {next}
            </LyricLine>
          ) : null}
        </div>

        {/* 三条缩放手柄：右缘竖条调宽、底缘横条调高、右下角块两手一起。各自
            no-drag 摘出拖拽区才有指针事件（拖拽区吞一切，见 base.css），光标
            ew-resize / ns-resize / nwse-resize、hover 亮主题色（见 base.css）。
            高度是下限：拖到比内容矮时手柄顶在内容自然高度上，拖高则卡片铺满、
            歌词居中填充。 */}
        <div
          className="subtitle-resize subtitle-resize-w"
          title="拖动调整宽度"
          onPointerDown={onResizeStart('w')}
          onPointerMove={onResizeMove}
          onPointerUp={onResizeEnd}
          onPointerCancel={onResizeEnd}
        />
        <div
          className="subtitle-resize subtitle-resize-h"
          title="拖动调整高度"
          onPointerDown={onResizeStart('h')}
          onPointerMove={onResizeMove}
          onPointerUp={onResizeEnd}
          onPointerCancel={onResizeEnd}
        />
        <div
          className="subtitle-resize subtitle-resize-c"
          title="拖动调整宽高"
          onPointerDown={onResizeStart('wh')}
          onPointerMove={onResizeMove}
          onPointerUp={onResizeEnd}
          onPointerCancel={onResizeEnd}
        />
      </div>

      {/* 设置菜单（点击齿轮弹出的悬浮菜单）：与字幕卡叠放在同一 grid 格、盖在上层，
          左缘对齐齿轮、顶边紧贴按钮下方（menuPos），就地向下展开盖在字幕上；
          标题栏上半部露在菜单外面，随时可点齿轮收回。
          舞台随菜单实际高度自动撑大（纯 CSS grid，见 base.css）。 */}
      {settingsOpen ? (
        <div
          ref={menuRef}
          className={`subtitle-menu rounded-[10px] border shadow-lg${menuCap != null ? ' overflow-y-auto overflow-x-hidden' : ' overflow-hidden'}`}
          style={{
            marginLeft: menuPos.left,
            marginTop: menuPos.top,
            maxHeight: menuCap ?? undefined,
            background: 'rgb(var(--lyr-bg-rgb))',
            borderColor: 'rgba(var(--lyr-brd-rgb), 0.08)'
          }}
        >
          <SubtitleSettings settings={settings} onPatch={patch} />
        </div>
      ) : null}
    </div>
  )
}

/**
 * 歌词行：宽度装不下就在容器宽度内自动换行，**绝不省略号截断**。行高 1.5、
 * 居中、break-words 兜住比容器还长的单词（中文逐字断行天然可行，不用管）。
 * 高度自然撑出（可折多行）——容器高度随之自动增高，固定行高是跑马灯时代的遗留。
 */
function LyricLine(props: {
  fontSize: number
  color: string
  className?: string
  children: React.ReactNode
}) {
  return (
    <div
      className={`text-center leading-normal break-words${props.className ? ` ${props.className}` : ''}`}
      style={{ fontSize: `${props.fontSize}px`, color: props.color }}
    >
      {props.children}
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
  const lines = clamp(settings.subtitleLyricLines, SUBTITLE_LINES_MIN, SUBTITLE_LINES_MAX)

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

      {/* 显示行数：1 行 = 当前句；2 行 = 当前句 + 下一句；3 行 = 上一句 + 当前句 + 下一句。
          分段按钮与下面两档颜色的「跟随主题 / 自定义」同一套样式。 */}
      <div className="mb-3.5 flex items-center justify-between">
        <span className="text-[11px] text-ink-2">显示行数</span>
        <div className="flex overflow-hidden rounded-[5px] border border-line">
          {[1, 2, 3].map((n) => (
            <button
              key={n}
              title={
                n === 1 ? '仅显示当前句' : n === 2 ? '当前句 + 下一句' : '上一句 + 当前句 + 下一句'
              }
              className={lines === n ? 'bg-accent-soft text-accent' : 'bg-surface-2 text-ink-3'}
              onClick={() => onPatch({ subtitleLyricLines: n })}
            >
              {n} 行
            </button>
          ))}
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
