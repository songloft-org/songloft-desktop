import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import {
  SUBTITLE_FONT_SIZE_MAX,
  SUBTITLE_FONT_SIZE_MIN,
  SUBTITLE_LYRIC_OFFSET_RANGE,
  SUBTITLE_LYRIC_OFFSET_STEP,
  SUBTITLE_LINES_MAX,
  SUBTITLE_LINES_MIN,
  SUBTITLE_TITLEBAR_HIDE_DELAY,
  SUBTITLE_WIDTH_MIN,
  type AppSettings,
  type SubtitleLyricState
} from '@shared/ipc'
import { Icon } from './components/ui/Icon'
import { Marquee } from './components/ui/Marquee'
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
 * 舞台宽度（CSS px）能到多宽：**没有配置上限**（用户明说要自由拖），唯一的边界是
 * 窗口所在显示器的屏幕宽。
 *
 * ★ 这个上限是物理的、不是审美的：比屏幕还宽的窗口没有意义（主进程的 applyBounds
 *   还会再钳一次到工作区）。渲染层在这里钳住是为了让**舞台与窗口始终同宽** ——
 *   否则拖过屏幕宽度后舞台比窗口宽，右缘的宽度手柄跑到窗口外，鼠标再也抓不到。
 * ★ screen.width 是设备无关像素，而舞台宽度是 CSS 像素（uiScale 会把布局整体 zoom），
 *   所以要除掉当前 zoom。量不到（0）就不设限，交给主进程那一层钳。
 */
function maxStageWidth(): number {
  const avail = window.screen?.width ?? 0
  if (!(avail > 0)) return Number.POSITIVE_INFINITY
  return Math.max(SUBTITLE_WIDTH_MIN, Math.floor(avail / currentZoom()))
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
 *   高度由内容撑出（字号 × 行数）—— 字幕卡（整行标题栏 + 歌词）铺满舞台；设置菜单
 *   是**悬浮叠加层**，与字幕卡叠放在同一 grid 格（见 base.css）：从标题栏里的齿轮
 *   （操作区中段）正下方向下展开、盖在字幕之上，比卡片高出的部分把舞台（窗口）
 *   向下撑大、菜单完全可见 —— 全部纯 CSS，没有任何 JS 测量或几何计算。ResizeObserver
 *   只量舞台上报 subtitle.layout（窗口尺寸只有主进程改得动，这是绕不开的唯一一份 JS）。
 *
 * ★ 标题栏内容：左「歌名 - 歌手」（TitleMarquee，超长行内滚动、不省略号截断；没在播歌
 *   显示占位）→ 右侧操作区（偏移量 ±/数值框 → 设置 → 置顶，偏移量与设置之间用空隙
 *   分组）。歌名段在 drag 区里（纯展示），拖它也是拖窗。
 *
 * ★ 宽度可拖（右缘手柄，调好落盘记住，之后锁定）；高度**不可拖**（用户明令：不给
 *   任何拖高的余地，也没有 ns/nwse 光标）—— 永远由字号与行数自动算出，文字换行
 *   行数变多时容器高度随之自动撑开。
 *
 * ★ 歌词行**不省略号截断**：宽度装不下就在容器宽度内自动换行（行高 1.5、居中、
 *   break-words 兜长单词）；换行行数变多时容器高度随之自动撑开。
 *
 * ★ 唯一的**系统级拖窗把手**是标题栏（app-region drag，见 base.css）：拖它 =
 *   合成器移动整个窗口，一次手势可达屏幕任意位置（包括顶部边缘）。歌词块体
 *   **永久 no-drag**：drag 区吞掉所有指针事件（mouseenter/mouseleave 在内），
 *   块体曾是激活态的拖窗把手，激活时悬浮信号到不了 DOM —— 摘出 drag 后鼠标
 *   事件永远流动，「鼠标在不在这个窗口上」才有可靠的电平信号（hovered）。
 *
 * ★ 标题栏与歌词区是**两个独立区域、两块底色**：字幕卡只画边框不铺底，标题栏背景
 *   只铺在标题栏上、内容区背景只铺在歌词区上，互不叠加。标题栏那块自成一档 ——
 *   显示期间不透明（按钮与歌名底下要干净）、藏起后整条完全透明（.is-hidden 的
 *   opacity:0）。内容区三档：悬停（菜单没开）不透明 / 菜单开着按用户值（调透明度
 *   时实时预览）/ 鼠标移出按用户值（0 = 完全透明，不留地板）。只动背景，文字永远
 *   100% 实色。
 *
 * ★ 标题栏显隐状态机（自动隐藏的**唯一触发条件 = 鼠标离开窗口**）：
 *   hovered（鼠标在窗口上，DOM mouseenter/mouseleave 电平，块体 no-drag 后任何
 *   状态下都可靠）/ 拖动中（主进程 move 信号兜底）/ 菜单 / 编辑偏移量任一成立
 *   即常显；鼠标真实离开窗口（含经由标题栏上/左/右哨兵条出窗，见 TB_EDGE_PX）
 *   **立即**淡出（用户拍板，不等 3 秒）；拖动结束等其它退出路径仍走 3 秒倒计时。
 *   ★ 失焦不再参与显隐：拖窗按下那一刻窗口就会失焦（Linux 上 #34967 类缺陷），
 *   焦点推断驱动隐藏正是「拖到一半标题栏消失」的根因；且块体 no-drag 后悬浮
 *   信号在激活态也可测，焦点不再是必需的判据 —— 鼠标在窗口上就常显，哪怕窗口
 *   未激活；鼠标离开（哪怕窗口还激活着）才隐藏。
 *
 * ★ 为什么悬浮不在主进程轮询光标求交：原生 Wayland 下窗口的**实际位置只有合成器
 *   知道**（客户端无法得知，getBounds 只是自己当初的请求值）—— 拿它算「光标在不
 *   在窗口里」是在跟一个幽灵矩形求交，鼠标明明不在字幕上轮询却报悬浮，标题栏
 *   就永远藏不掉。DOM 事件是渲染层自己的地面真值，与窗口在哪无关。
 *
 * ★ 颜色规则（需求原文）：已播放 + 当前句用**主题色**（--color-accent），未播放句用
 *   **默认字色**（--color-ink）；设置面板里两档各可切「跟随主题 / 自定义」。
 */

/**
 * 标题栏边缘哨兵条宽度（px，上/左/右三边共用）。
 *
 * drag 区内部出窗是事件黑洞：指针进入 drag 区那一刻舞台收到 mouseleave，此后
 * 从 drag 区出窗不再有任何 DOM 事件，「经由标题栏出窗」与「悬停标题栏」无法
 * 区分（Wayland 无窗口级悬浮 API）。哨兵条在整条 drag 区的边缘 punch 出三道
 * no-drag 窄条（.subtitle-tb-edge，用户拍板方案），指针经由这三条边出窗时 DOM
 * 能收到真实的 leave。★ 出窗判定必须**严格落在条内**（< TB_EDGE_PX，不带容差）：
 * 从哨兵条进入 drag 区的那道 leave 坐标 ≥ TB_EDGE_PX（首采样必落在 drag 区本体），
 * 从 drag 区出窗经哨兵条的 leave 坐标 < TB_EDGE_PX（末位置必落在条内）—— 6px
 * 恰好卡在标题栏 7px 内边距之外，不碰任何按钮。
 */
const TB_EDGE_PX = 6

export function SubtitleApp() {
  const stageRef = useRef<HTMLDivElement>(null)
  const gearRef = useRef<HTMLButtonElement>(null)
  /** 标题栏：整行都是 drag 区，drag 区吞掉所有指针事件（enter/leave 在内）——
      「移到标题栏上」在 DOM 眼里等于「离开了页面」，舞台的 mouseleave 会在这时
      触发，但边界事件的坐标就落在标题栏矩形附近，拿它豁免（见 onMouseLeave）。 */
  const titlebarRef = useRef<HTMLDivElement>(null)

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

  /**
   * 鼠标在不在窗口上。★ 显隐的**唯一环境判据**：块体永久 no-drag（见 base.css
   * 的 .subtitle-stage 大注），mouseenter/mouseleave 在窗口激活与否的状态下都
   * 真实流动 —— 鼠标在窗口上一票常显（用户明令：忽略其它条件），鼠标离开窗口
   * 才是自动隐藏倒计时的唯一起点。不再用焦点推断：拖窗按下即失焦（#34967），
   * 焦点信号在拖动场景必然失真。
   */
  const [hovered, setHovered] = useState(false)
  /** 标题栏隐藏态（透明与可交互性的切换都由 .is-hidden 做） */
  const [titlebarHidden, setTitlebarHidden] = useState(false)
  /**
   * 拖动中（主进程监听窗口 move 推来，见 IPC.onSubtitleDragging）。拖动期间
   * 指针事件断流（合成器接管，Linux 上按下 drag 区还会先失焦，#34967）——
   * 这段时间 DOM 的 hovered 可能冻结，拖动中强制常显是最后一份兜底（正常路径
   * 下鼠标相对窗口不动、hovered 保持 true，轮不到它）。主进程侧这份信号从第
   * 一次 move 一直保持到**重新拿回焦点**（挪到一半停手瞄准 / 极慢微调也算拖动
   * 中，见 main/subtitle-window.ts 的 dragging 注）。
   */
  const [dragging, setDragging] = useState(false)
  /**
   * 拖宽手柄时的实时宽度（null = 不在拖）。舞台宽 = dragWidth ?? 设置值：拖动期间
   * 覆盖设置值、RO 随之把新宽度上报主进程摆窗口；松手落盘 subtitleWidth 后要**等
   * 设置真正落回 store 再撤覆盖**（settings.patch 走 IPC 不是乐观更新，立即撤会让
   * 舞台闪回旧宽、窗口跟着抖两下）。高度没有对应的手柄 / 状态：字幕高度永远由
   * 字号与行数自动算出。
   */
  const [dragWidth, setDragWidth] = useState<number | null>(null)
  /**
   * 拖「背景透明度」滑条时的预览值（null = 没在拖，用设置值）。
   *
   * ★ 为什么不每动一像素就 patch：`useSettings.patch` 每次都是一趟 IPC，主进程的
   *   `mutate` 还要**现读现写**整份配置文件（见 main/store.ts）—— 拖动时每帧一次
   *   写盘既慢又毫无意义。拖动期间内容区跟着这份**本地值**走（零延迟的实时预览），
   *   松手才提交一次。
   */
  const [bgDraft, setBgDraft] = useState<number | null>(null)

  /* 窗口失焦（点了别的应用 / 本应用其它窗口）时主动退出编辑态并收起菜单：输入框
     的 DOM focus 还挂着，:focus 底线不会自己灭，必须手动 blur（触发 onBlur 提交清理）。
     例外：原生取色器（input[type=color]，GTK 独立窗口）打开时本窗口也会失焦，
     activeElement 是拾色器就别动菜单，否则选色流程直接被打断。
     ★ 失焦**不参与**标题栏显隐（显隐唯一判据是 hovered，见上）：拖窗按下即失焦
     （#34967），焦点信号在拖动场景必然失真，不能拿它驱动隐藏。 */
  useEffect(() => {
    const onWinBlur = (): void => {
      offsetInputRef.current?.blur()
      const pickingColor =
        document.activeElement instanceof HTMLInputElement &&
        document.activeElement.type === 'color'
      if (pickingColor) return
      setSettingsOpen(false)
    }
    window.addEventListener('blur', onWinBlur)
    return () => window.removeEventListener('blur', onWinBlur)
  }, [])

  /* 标题栏显隐状态机（单个 timeout 挂在 effect 上，依赖一变先清旧的再按需起新的，
     重复进出不会叠计时，也没有跨状态的残留标记）。★ 用户明令：hovered 一票
     常显、忽略其它条件；自动隐藏的**唯一起点 = 鼠标离开窗口**（mouseleave 起
     3 秒倒计时，SUBTITLE_TITLEBAR_HIDE_DELAY）：
     · 常显 = 鼠标在窗口上（hovered）∨ 拖动中（主进程 move 信号兜底）∨ 菜单
       开着 ∨ 偏移量在编辑（交互件在标题栏里）
     · 失焦不参与显隐：拖窗按下即失焦（Linux #34967），焦点信号在拖动场景必然
       失真；块体 no-drag 后悬浮信号激活态也可测，鼠标在窗口上就常显，哪怕
       窗口未激活
     · 鼠标移入窗口 → 立即恢复并取消倒计时（DOM mouseenter）
     · 鼠标移出窗口 → 3 秒倒计时到点淡出（DOM mouseleave） */
  const titlebarShown = dragging || hovered || settingsOpen || offsetDraft !== null
  useEffect(() => {
    if (titlebarShown) {
      setTitlebarHidden(false)
      return
    }
    const timer = setTimeout(() => setTitlebarHidden(true), SUBTITLE_TITLEBAR_HIDE_DELAY)
    return () => clearTimeout(timer)
  }, [titlebarShown])

  /* 菜单收起时清掉未提交的透明度预览值：正常路径松手就已提交（SubtitleSettings
     的 commitBg），这里只兜底「拖到一半窗口失焦、菜单被关掉」—— 留着会让内容区
     一直停在预览值上，且下次开菜单滑条显示一个并不存在的档位。 */
  useEffect(() => {
    if (!settingsOpen) setBgDraft(null)
  }, [settingsOpen])

  /* 设置菜单的点外关闭：开着时监听 document pointerdown（捕获），点在菜单与齿轮
     按钮之外就收起。块体永久 no-drag（见 base.css），歌词区 / 舞台的点击天然
     能到达 DOM，不再需要任何前置转 no-drag 的铺垫。 */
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
     上限只有屏幕宽（maxStageWidth），**没有配置上限** —— 见那里的注。
     高度不在其中 —— 由字号与行数撑出，主进程按上报值钉死 min=max，不可拖。 */
  const stageWidth = dragWidth ?? clamp(settings.subtitleWidth, SUBTITLE_WIDTH_MIN, maxStageWidth())

  /* 拖动预览值优先于设置值：滑条一动内容区就跟着走，不等 IPC 回来 */
  const userBg = clamp(bgDraft ?? settings.subtitleBgOpacity, 0, 100) / 100
  /* 两块背景各自独立。标题栏只有显隐两档（它不是 transparency 配置的对象）；
     内容区按「鼠标在不在窗口上 + 菜单开没开」三档渲染：
     · 悬停 / 拖动 / 编辑偏移量（常显态）且**菜单没开**：完全不透明 —— 鼠标在
       界面上时窗口整体拉满，按钮与文字底下最干净。
     · 菜单开着（正在调透明度）：按用户值渲染 —— 滑条每动一下都能立刻看到效果，
       松手后也保持（否则刚拖到底就变回不透明，等于看不到自己调成什么样）。
       菜单收起即回到上面两条规则，这正是「收起后听鼠标的」。
     · 静止态（鼠标移出、标题栏藏起）：按用户值原样渲染（0 = 完全透明，不留地板）。
     两块背景各有 250ms background-color 渐变（见 base.css），改值 / 进出各态
     都是平滑过渡，不会猛跳一档。 */
  const titlebarBg = titlebarShown ? 1 : 0
  const contentBg = titlebarShown && !settingsOpen ? 1 : userBg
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

  /* 宽度手柄（卡片右缘竖条）：按下记起点，move 里换算新宽度（只钳屏幕宽，无配置上限）
     写进 dragWidth —— 舞台宽度变、RO 随之把新宽度上报、窗口跟着指针长 / 缩。
     松手落盘 subtitleWidth，等设置真正落回 store 再撤拖宽覆盖（见 dragWidth 注，
     settings.patch 走 IPC 不是乐观更新，立即撤会让舞台闪回旧宽、窗口抖两下）。
     高度没有对应的手柄：字幕高度永远由字号与行数自动算出，不给拖的余地。 */
  const dragStartRef = useRef<{ x: number; w: number } | null>(null)
  const onResizeStart = (e: React.PointerEvent<HTMLDivElement>): void => {
    e.preventDefault()
    dragStartRef.current = { x: e.clientX, w: stageWidth }
    setDragWidth(stageWidth)
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const onResizeMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    const s = dragStartRef.current
    if (!s) return
    setDragWidth(clamp(s.w + (e.clientX - s.x), SUBTITLE_WIDTH_MIN, maxStageWidth()))
  }
  const onResizeEnd = (): void => {
    const s = dragStartRef.current
    if (!s) return
    dragStartRef.current = null
    const w = dragWidth
    if (w != null) {
      void patch({ subtitleWidth: w }).finally(() => {
        setDragWidth((cur) => (cur === w ? null : cur))
      })
    } else {
      setDragWidth(null)
    }
  }

  const prev = snap?.prev ?? ''
  const cur = snap?.cur ?? ''
  const next = snap?.next ?? ''
  const hasLyric = snap?.hasLyric ?? false
  /* 歌词拿不到时的两态：正在获取 / 取失败了。重试按钮只在失败态出现 —— 重拉发生在
     主窗口（歌词窗是纯显示窗），点了以后由常规快照把加载态与结果推回来。 */
  const lyricFailed = snap?.lyricFailed ?? false
  const lyricLoading = snap?.lyricLoading ?? false
  /* position 已含用户偏移；words 是当前句的逐字时间轴（纯文本歌词为空数组） */
  const position = snap?.position ?? 0
  const words = snap?.words ?? []
  /* 标题栏左侧的「歌名 - 歌手」：歌手缺失只显歌名，没在播歌显示占位（TitleMarquee
     里超长滚动、短了原样左对齐） */
  const songLabel = snap?.songTitle
    ? snap.songArtist
      ? `${snap.songTitle} - ${snap.songArtist}`
      : snap.songTitle
    : '未在播放'

  return (
    /* 舞台：完全透明的 grid 容器，宽度 = 字幕宽度、高度由内容撑出。
       relative 让齿轮按钮的 offsetParent 落在舞台上（菜单对齐用）。
       舞台与字幕卡**永久 no-drag**（块体曾是拖窗把手、激活时吞掉悬浮信号，
       显隐判定被焦点推断绑架 —— 见文件头与 base.css）：鼠标事件永远流动，
       onMouseEnter/Leave 就是标题栏显隐的地面真值。唯一的系统级拖窗把手是
       标题栏（.subtitle-titlebar 的 drag 区），它上面的悬浮靠 mouseleave
       坐标豁免（见 onMouseLeave）。 */
    <div
      ref={stageRef}
      className={`subtitle-stage relative${titlebarHidden ? ' subtitle-tb-hidden' : ''}`}
      style={{ width: stageWidth }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={(e) => {
        /* 标题栏整行都是 drag 区：drag 区吞掉所有指针事件（官方文档明说
           enter/exit 也在内），鼠标从歌词区挪上标题栏那一刻，DOM 视为「离开
           了页面」—— 舞台收到 mouseleave，若照常置 hovered=false，标题栏连同
           背景立刻淡出，悬停标题栏就等于悬停在窗外。
           判定（用户拍板方案，见 TB_EDGE_PX 注）：
           · leave 坐标在标题栏矩形附近（边界事件带 ±px 过冲，底边多放 8px）、且
             **不在上/左/右哨兵条内**（严格 < TB_EDGE_PX，不带容差）→ 指针移到了
             drag 区本体上：豁免，保持悬浮；
           · 坐标落在哨兵条内（指针经由标题栏三条边出窗，末位置必在条内）或矩形
             之外（左/右/下缘正常出窗）→ **真实出窗：立即隐藏**（不等 3 秒）。
           残余限制：极快的甩出可能整帧跳过哨兵条（指针事件按帧采样），那一刻
           与悬停同样静默 —— 已知物理边界，条越宽越容易捕获、但可拖区越小。
           标题栏隐藏时它不占 drag 区（.is-hidden 整条 no-drag），出窗路径
           全是普通 DOM，不豁免。 */
        if (!titlebarHidden) {
          const tb = titlebarRef.current?.getBoundingClientRect()
          if (
            tb &&
            e.clientX >= tb.left - 2 &&
            e.clientX <= tb.right + 2 &&
            e.clientY >= tb.top - 2 &&
            e.clientY <= tb.bottom + 8
          ) {
            const onEdge =
              e.clientY < tb.top + TB_EDGE_PX ||
              e.clientX < tb.left + TB_EDGE_PX ||
              e.clientX > tb.right - TB_EDGE_PX
            if (!onEdge) return // 悬停 drag 区本体：豁免
          }
        }
        setHovered(false)
        setTitlebarHidden(true) // 真实出窗：立即透明（用户拍板，不等 3 秒倒计时）
      }}
    >
      {/* 字幕卡片：标题栏（整行）+ 歌词区，两个独立区域。卡片自己**不铺底** ——
          底色由两块区域各画各的（标题栏画标题栏的、歌词区画歌词区的），互不叠加；
          卡片是永久 no-drag 的普通 DOM（悬浮信号的载体，见舞台注）。标题栏显示期间
          标题栏背景不透明；内容区悬停（菜单没开）不透明、菜单开着与鼠标移出时按
          用户值（见 contentBg 注），文字永远实色；
          不带阴影 ——
          窗口 = 舞台尺寸，阴影必然被边缘裁掉，带了只会在菜单撑高窗口时露下半圈。
          标题栏藏起后边框一并淡出（borderColor 切透明 + 250ms 渐变，见 base.css）
          —— 否则全透的标题栏虽不可见、卡片轮廓还在它外面围一圈空框。 */}
      <div
        className="subtitle-card relative flex select-none flex-col overflow-hidden rounded-menu border"
        style={{
          borderColor: titlebarHidden ? 'transparent' : 'rgba(var(--lyr-brd-rgb), 0.08)'
        }}
      >
        {/* 标题栏（整行）：系统级拖窗把手。布局 = 上/左/右边缘哨兵条 + 「歌名 - 歌手」
            跑马灯（TitleMarquee，超长滚动）+ 右侧操作区（偏移量 ±/数值框 → 设置 →
            置顶，偏移量与设置之间用空隙分组）；按钮各自摘出拖拽区（no-drag），
            click 不被吞。★ drag 区吞掉 enter/leave：悬停标题栏要靠舞台 mouseleave
            的坐标豁免兜住、经由标题栏出窗要靠哨兵条漏出真实 leave（均见舞台
            onMouseLeave 注）。真实出窗立即隐藏；拖动 / 菜单 / 编辑偏移量复位常显。 */}
        <div
          ref={titlebarRef}
          className={`subtitle-titlebar relative flex h-9 flex-none items-center gap-1 border-b px-2.5 py-[7px]${titlebarHidden ? ' is-hidden' : ''}`}
          style={{
            background: `rgba(var(--lyr-bg-rgb), ${titlebarBg})`,
            borderColor: 'rgba(var(--lyr-brd-rgb), 0.08)'
          }}
        >
          {/* 上/左/右边缘哨兵条（.subtitle-tb-edge，宽 TB_EDGE_PX）：在整条 drag 区
              的三边 punch 出 no-drag 窄条 —— drag 区内部出窗是事件黑洞，经由这三条
              边出窗时 DOM 才收得到真实的 leave（判定逻辑见舞台 onMouseLeave 注）。
              6px 恰在标题栏 7px 内边距之外，不碰任何按钮；无视觉、只占事件，
              代价是边缘 6px 抓不住拖拽（drag 区本体 24px 高不受影响）。 */}
          <div
            className="subtitle-tb-edge"
            style={{ left: 0, top: 0, right: 0, height: TB_EDGE_PX }}
          />
          <div
            className="subtitle-tb-edge"
            style={{ left: 0, top: 0, bottom: 0, width: TB_EDGE_PX }}
          />
          <div
            className="subtitle-tb-edge"
            style={{ right: 0, top: 0, bottom: 0, width: TB_EDGE_PX }}
          />
          {/* 歌名 - 歌手：超长行内滚动（TitleMarquee），没在播歌显示占位灰字。
              纯展示、无交互，整段留在标题栏 drag 区里 —— 拖歌名也能拖窗。 */}
          <TitleMarquee text={songLabel} dim={!snap?.songTitle} />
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
            className="h-5.5 w-11 bg-transparent text-center text-label font-semibold text-accent outline-none shadow-[inset_0_-1px_0_transparent] transition-shadow focus:shadow-[inset_0_-1px_0_var(--color-accent)]"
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
          {/* 偏移量与设置之间不加分隔线 —— 靠空隙分组（用户拍板），ml-1.5 让间隙比
              行内 gap-1 再宽一档，两组语义（歌词微调 vs 窗体操作）看得出来 */}
          <Tooltip content="设置">
            <button
              ref={gearRef}
              className={`ml-1.5 ${settingsOpen ? 'text-accent' : 'text-[var(--lyr-btn)]'}`}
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
          <Tooltip content={pinned ? '取消置顶' : '置顶'}>
            <button
              className={pinned ? 'text-accent' : 'text-[var(--lyr-btn)]'}
              onClick={() => void window.songloft.subtitle.pin()}
            >
              <Icon name="i-pin" />
            </button>
          </Tooltip>
          {/* 关闭歌词窗（标题栏最右）：走既有的 subtitleClose IPC —— 主进程只认
              #subtitle 这一窗发来的请求，关掉后自己的 'closed' 会把主窗口那颗
              字幕按钮的高亮一起复位。 */}
          <Tooltip content="关闭字幕">
            <button
              className="text-[var(--lyr-btn)] hover:text-[#E5534B]"
              onClick={() => void window.songloft.subtitle.close()}
            >
              <Icon name="i-close" />
            </button>
          </Tooltip>
        </div>

        {/* 歌词区（内容区）：按 subtitleLyricLines 显示 1–3 行（上一句 / 当前句 /
            下一句），当前句略大一号；行数少了窗口随之变矮（舞台高度由内容撑出）。
            三行都不省略号截断 —— 宽度装不下就在容器宽度内自动换行（LyricLine）。
            底色画在这一层自己身上（与标题栏两块独立底色、互不叠加）：悬停（菜单
            没开）时不透明，菜单开着 / 鼠标移出时按用户值（0 = 完全透明，不留地板）；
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
              : cur || (hasLyric ? '' : lyricLoading ? '正在获取歌词…' : '暂无歌词')}
          </LyricLine>
          {lines >= 2 ? (
            <LyricLine fontSize={fs} color={unplayedColor}>
              {next}
            </LyricLine>
          ) : null}
          {/* 歌词取失败时的重试：只在失败态出现（加载中由上面那行占位文案接管）。
              卡片是 select-none 的悬浮卡，按钮是它里面唯一的交互点。 */}
          {!hasLyric && lyricFailed && !lyricLoading ? (
            <div className="flex flex-none justify-center pt-1">
              <button
                type="button"
                className="lyr-retry px-2.5 py-0.5 text-micro"
                onClick={() => void window.songloft.subtitle.retryLyric()}
              >
                <Icon name="i-refresh" className="h-3 w-3" />
                重试
              </button>
            </div>
          ) : null}
        </div>

        {/* 宽度手柄：贴卡片右缘的竖条，拖它调整字幕宽度（高度没有手柄 —— 高度由
            字号与行数自动算出，不给拖的余地，也没有 ns/nwse 光标）。no-drag 摘出
            拖拽区才有指针事件（拖拽区吞一切，见 base.css），ew-resize 双向箭头
            光标、hover 亮主题色。宽到装不下时歌词自动换行，拖窄也不截断。 */}
        <div
          className="subtitle-resize subtitle-resize-w"
          title="拖动调整宽度"
          onPointerDown={onResizeStart}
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
          className={`subtitle-menu rounded-menu border shadow-lg${menuCap != null ? ' overflow-y-auto overflow-x-hidden' : ' overflow-hidden'}`}
          style={{
            marginLeft: menuPos.left,
            marginTop: menuPos.top,
            maxHeight: menuCap ?? undefined,
            background: 'rgb(var(--lyr-bg-rgb))',
            borderColor: 'rgba(var(--lyr-brd-rgb), 0.08)'
          }}
        >
          <SubtitleSettings
            settings={settings}
            onPatch={patch}
            bgDraft={bgDraft}
            setBgDraft={setBgDraft}
          />
        </div>
      ) : null}
    </div>
  )
}

/**
 * 标题栏歌曲名跑马灯：宽度装不下就在行内往返滚动，**绝不省略号截断**（用户明令）。
 *
 * 滚动本身走通用件（components/ui/Marquee.tsx —— 大屏歌名共用同一套），这里只叠
 * 歌词窗专属的字号 / 颜色 / 内边距与占位灰。
 *
 * ★ 整块在标题栏 drag 区里（纯展示、没有交互），量 offsetWidth / scrollWidth
 *   不受 app-region 影响。
 */
function TitleMarquee(props: { text: string; dim?: boolean }) {
  return (
    <Marquee
      text={props.text}
      className={`subtitle-marquee min-w-0 flex-1${props.dim ? ' subtitle-marquee-dim' : ''}`}
      innerClassName="subtitle-marquee-inner"
    />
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

/* 分段开关（「显示行数」1/2/3 与两档颜色的「跟随主题 / 自定义」共用）：与设置页
   「主题模式」分段开关同一套类串（SettingsPanel 的 MODE_SEG，源头是 WinTopBar /
   ExtendedMode 的 .segment）—— 轨道 = bg-surface-2、圆角 7px、内衬 p-0.5；滑块 =
   激活钮 bg-surface + 主题色字 + 600 字重 + 微阴影；钮 11px 字、px-2.5 / py-[3px]、
   圆角 5px、hover 变主题色。字幕菜单里的控件逐像素对齐设置页，不再用菜单自己的
   accent-soft 实心块旧样式。 */
const SEGMENT =
  '[&_button.active]:bg-surface [&_button.active]:text-accent [&_button.active]:font-semibold [&_button.active]:shadow-[0_1px_3px_rgba(0,0,0,.08)] [&_button:not(.active):hover]:text-accent [&_button]:text-ink-3 [&_button]:text-ui [&_button]:px-2.5 [&_button]:py-[3px] [&_button]:rounded-ctl [&_button]:whitespace-nowrap [&_button]:cursor-pointer items-center bg-surface-2 border-line border-solid border flex gap-0.5 p-0.5 rounded-ctl'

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
      <span className="text-ui text-ink-2">{label}</span>
      <div className="flex items-center gap-2">
        <div className={SEGMENT} role="group">
          <button className={follow ? 'active' : ''} onClick={() => onFollow(true)}>
            跟随主题
          </button>
          <button className={!follow ? 'active' : ''} onClick={() => onFollow(false)}>
            自定义
          </button>
        </div>
        {!follow ? (
          <input
            type="color"
            className="color-pick h-5.5 w-5.5 cursor-pointer overflow-hidden rounded-ctl border border-line bg-none p-0 [&::-webkit-color-swatch]:rounded-ctl [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0.5"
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
  onPatch: (patch: Partial<AppSettings>) => Promise<void>
  /** 拖动透明度滑条时的预览值（null = 没在拖；父组件据此实时渲染内容区） */
  bgDraft: number | null
  setBgDraft: React.Dispatch<React.SetStateAction<number | null>>
}) {
  const { settings, onPatch, bgDraft, setBgDraft } = props
  const fs = clamp(settings.subtitleFontSize, SUBTITLE_FONT_SIZE_MIN, SUBTITLE_FONT_SIZE_MAX)
  const bg = clamp(settings.subtitleBgOpacity, 0, 100)
  /* 滑条显示的永远是「正在看的那个值」：拖动中是本地预览值，其余按设置 */
  const shownBg = bgDraft ?? bg
  const lines = clamp(settings.subtitleLyricLines, SUBTITLE_LINES_MIN, SUBTITLE_LINES_MAX)

  /*
   * 透明度滑条的拖动预览（用户明令：拖动时窗体实时跟随，以便即时预览）。
   *
   * ★ 拖动期间只改本地 bgDraft（内容区零延迟跟着变），**松手才提交一次设置** ——
   *   patch 每走一趟都要现读现写配置文件（main/store.ts 的 mutate），按像素提交
   *   既慢又白写。键盘（方向键）没有 pointerdown，bgDraft 为 null 时直接落设置。
   * ★ 提交完成前不清 bgDraft：patch 不是乐观更新，先清会让内容区闪回旧透明度、
   *   等 IPC 回来再跳到新值。
   */
  const bgDraftRef = useRef<number | null>(null)
  const commitBg = (): void => {
    const v = bgDraftRef.current
    if (v == null) return
    bgDraftRef.current = null
    void onPatch({ subtitleBgOpacity: v }).finally(() =>
      setBgDraft((cur) => (cur === v ? null : cur))
    )
  }

  /*
   * 进度微调数值框（用户定稿：可直接编辑输入）—— 与标题栏那颗同一套草稿模式：
   * 聚焦全选、Enter / 失焦经 parseOffset 提交（clamp ±RANGE、容忍尾缀 s），
   * Esc 丢弃草稿不提交。填 0 即归零。
   */
  const [offsetDraft, setOffsetDraft] = useState<string | null>(null)
  const discardDraftRef = useRef(false)

  return (
    <div className="p-4">
      <h4 className="mb-3.5 text-body text-ink">字幕设置</h4>

      <div className="mb-3.5 flex items-center justify-between">
        <span className="text-ui text-ink-2">字号</span>
        <div className="flex flex-1 items-center justify-end gap-2">
          <input
            type="range"
            min={SUBTITLE_FONT_SIZE_MIN}
            max={SUBTITLE_FONT_SIZE_MAX}
            value={fs}
            className="h-[3px] w-[110px] cursor-pointer accent-accent [&::-webkit-slider-thumb]:cursor-pointer"
            onChange={(e) => onPatch({ subtitleFontSize: Number(e.target.value) })}
          />
          <span className="w-6.5 text-right text-label font-semibold text-accent">{fs}</span>
        </div>
      </div>

      {/* 显示行数：1 行 = 当前句；2 行 = 当前句 + 下一句；3 行 = 上一句 + 当前句 + 下一句。
          分段开关与下面两档颜色的「跟随主题 / 自定义」同一套（SEGMENT，即设置页
          「主题模式」那套轨道 / 滑块样式）。 */}
      <div className="mb-3.5 flex items-center justify-between">
        <span className="text-ui text-ink-2">显示行数</span>
        <div className={SEGMENT} role="group" aria-label="显示行数">
          {[1, 2, 3].map((n) => (
            <button
              key={n}
              title={
                n === 1 ? '仅显示当前句' : n === 2 ? '当前句 + 下一句' : '上一句 + 当前句 + 下一句'
              }
              className={lines === n ? 'active' : ''}
              onClick={() => onPatch({ subtitleLyricLines: n })}
            >
              {n} 行
            </button>
          ))}
        </div>
      </div>

      <div className="mb-3.5 flex items-center justify-between">
        <span className="text-ui text-ink-2">背景透明度</span>
        <div className="flex flex-1 items-center justify-end gap-2">
          <input
            type="range"
            min={0}
            max={100}
            value={shownBg}
            className="h-[3px] w-[110px] cursor-pointer accent-accent [&::-webkit-slider-thumb]:cursor-pointer"
            onPointerDown={() => {
              // 按下即进入预览态：此后的移动只改本地值，内容区实时跟随
              bgDraftRef.current = shownBg
              setBgDraft(shownBg)
            }}
            onChange={(e) => {
              const v = Number(e.target.value)
              if (bgDraftRef.current == null) {
                // 键盘（方向键）/ 无指针路径：没有预览态，直接落设置
                void onPatch({ subtitleBgOpacity: v })
                return
              }
              bgDraftRef.current = v
              setBgDraft(v)
            }}
            onPointerUp={commitBg}
            onPointerCancel={commitBg}
            onLostPointerCapture={commitBg}
          />
          <span className="w-6.5 text-right text-label font-semibold text-accent">{shownBg}</span>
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
        <span className="text-ui text-ink-2">进度微调</span>
        <div className="flex items-center gap-1.5">
          <button
            className="grid h-5.5 w-5.5 cursor-pointer place-items-center rounded-ctl border border-solid border-line bg-surface-2 text-ink-2 hover:border-accent hover:text-accent"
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
          <input
            type="text"
            inputMode="decimal"
            title="歌词偏移量（秒），可手动填写，回车或失焦生效，Esc 取消，填 0 归零"
            className="h-5.5 w-9 bg-transparent text-center text-label font-semibold text-accent outline-none shadow-[inset_0_-1px_0_transparent] transition-shadow focus:shadow-[inset_0_-1px_0_var(--color-accent)]"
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
                onPatch({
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
          <button
            className="grid h-5.5 w-5.5 cursor-pointer place-items-center rounded-ctl border border-solid border-line bg-surface-2 text-ink-2 hover:border-accent hover:text-accent"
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
