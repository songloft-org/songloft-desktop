import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent
} from 'react'
import { Icon } from './ui/Icon'
import { CoverImg } from './ui/CoverImg'
import { Marquee } from './ui/Marquee'
import { ManualLyricSearch } from './ManualLyricSearch'
import { MODES } from './PlayerBar'
import { PlayerProgress } from './PlayerProgress'
import { LyricRow } from './LyricRow'
import { VideoStage } from './VideoStage'
import { QueuePanel, type QueueRow } from './QueuePanel'
import { Slider } from './ui/Slider'
import { Tooltip } from './ui/Tooltip'
import { fetchCoverLuminance } from '@/lib/accent'
import { formatDuration, sec } from '@/lib/format'
import { clampLineIndex, lineIndexAtY, wheelToPixels, type LineRectLike } from '@/lib/lyric-scrub'
import { scrollRowToCenter } from '@/lib/scroll'
import { findCurrentLine } from '@shared/lyric'
import type { Song } from '@shared/types'
import { buildCoverUrl } from '@/lib/url'
import { useAuth } from '@/state/useAuth'
import { useDlna } from '@/state/dlna'
import { usePlayer } from '@/state/usePlayer'
import type { Track } from '@/lib/data'

const ICON_BTN =
  'icon-btn [&_.icon]:h-[15px] [&_.icon]:w-[15px] text-ink-2 grid duration-150 h-6.5 hover:bg-surface-2 hover:text-ink place-items-center rounded-md transition-all w-6.5'

/** 「收起大屏」：左上角与左下角（收藏左侧）两处共用同一份外观 ——
    尺寸 / 悬停底 / 命中区（base.css 里 .exit-big::after 纵向扩到 40px）完全一致，
    位置不同、动作相同（退场动画 → onBack）。 */
const EXIT_BTN =
  'exit-big [&_.icon]:h-3.5 [&_.icon]:w-3.5 text-ink-3 grid duration-150 h-6.5 hover:bg-[rgba(127,119,221,.1)] hover:text-accent place-items-center rounded-md transition-all w-6.5'

/** 无障碍：系统开了「减少动态效果」时，退场与歌词滚动同步退化为即时完成 */
const reducedMotion = (): boolean =>
  typeof window !== 'undefined' &&
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
const motionScroll = (behavior: ScrollBehavior): ScrollBehavior =>
  reducedMotion() ? 'instant' : behavior

/** 歌词区悬浮胶囊（回到当前行）外观：磨砂底 + 细描边 + 入场动画 */
const LYRIC_PILL =
  'bg-surface/90 border border-line text-ink-2 rounded-full shadow-[var(--tip-shadow)] backdrop-blur-[6px] animate-tip'

/** 译 / 音文字开关共用外观；选中态的后置类（bg/text/border）盖在它之上 */
const LYRIC_TOGGLE =
  'rounded-full border border-transparent min-w-6 px-2 py-0.5 text-center text-ui leading-4 font-medium transition-colors'

/** 滑动切歌阈值：横向位移超过它且横向主导（盖过纵向）才算一次滑动 */
const SWIPE_MIN = 60

/** 歌词滚轮：每积累这么多像素前进一行（一格 120px ≈ 一行，触控板小 delta 累加） */
const WHEEL_LINE_PX = 100

/* 整窗洗色按封面平均亮度分三档：亮封面多洗一点保字，暗封面少洗一点留氛围。
   都是 Tailwind 静态字面量，保证 JIT 能生成；三档共用同一层渐变，没有内容区蒙版。 */
const BG_TONE = {
  light: {
    scrim: 'bg-linear-to-b from-surface/38 via-surface/62 to-surface/85',
    edge: 'bg-[radial-gradient(ellipse_at_50%_42%,transparent_42%,rgba(24,20,42,0.16)_100%)]'
  },
  balanced: {
    scrim: 'bg-linear-to-b from-surface/20 via-surface/40 to-surface/65',
    edge: 'bg-[radial-gradient(ellipse_at_50%_42%,transparent_42%,rgba(24,20,42,0.10)_100%)]'
  },
  dark: {
    scrim: 'bg-linear-to-b from-surface/10 via-surface/24 to-surface/48',
    edge: 'bg-[radial-gradient(ellipse_at_50%_42%,transparent_42%,rgba(24,20,42,0.05)_100%)]'
  }
} as const

/** 歌词上下边缘淡出带：只有真的可滚时才挂，短歌词不淡 */
const LYRIC_FADE_PX = 26
const LYRIC_FADE_STYLE: CSSProperties = {
  WebkitMaskImage: `linear-gradient(to bottom, transparent 0, #000 ${LYRIC_FADE_PX}px, #000 calc(100% - ${LYRIC_FADE_PX}px), transparent 100%)`,
  maskImage: `linear-gradient(to bottom, transparent 0, #000 ${LYRIC_FADE_PX}px, #000 calc(100% - ${LYRIC_FADE_PX}px), transparent 100%)`
}

/**
 * 形态三：大屏播放（原稿 #s-big 的 .win.bigscreen）
 * 原稿 script 行为：播放模式轮换（随机→列表循环→单曲循环）、
 * 「退出大屏」data-goto 返回音乐模式（此处走 onBack prop）。
 * 播放状态与 App 共享：歌名/歌手/时长/播放暂停/喜欢/切歌都来自顶部播放条的同一份队列。
 * 交互：横向滑动切歌（拖拽跟手、松手弹回）、封面点击播放/暂停、Esc 退出；
 * 歌词可拖动 / 滚轮定位：预览期间只改 scrub，松手 / 停滚才 seek；
 * 进场动画随 display 切换自动重放，退出先播退场动画再回落音乐模式。
 */
export function BigScreen({
  track,
  playing,
  onToggle,
  onPrev,
  onNext,
  liked,
  onLike,
  mode,
  onMode,
  onBack,
  queue,
  curIdx,
  onPlayIdx,
  onRemoveIdx,
  subtitleOn,
  onSubtitle
}: {
  track: Track
  playing: boolean
  onToggle: () => void
  onPrev: () => void
  onNext: () => void
  /** 收藏只在连接服务器时有意义；免登录不传，红心整颗不渲染 */
  liked?: boolean
  onLike?: () => void
  mode: number
  onMode: () => void
  onBack?: () => void
  queue?: Track[]
  curIdx?: number
  onPlayIdx?: (i: number) => void
  onRemoveIdx?: (i: number) => void
  subtitleOn?: boolean
  onSubtitle?: () => void
}) {
  // —— 进出场：closing 态挂退场动画类，播完再回落；closingRef 防 Esc 连按重入
  const [closing, setClosing] = useState(false)
  const closingRef = useRef(false)
  // 队列浮层：与主播放条同款 QueuePanel，打开期间 Esc / 点外 / 切歌都要收起
  const [queueOpen, setQueueOpen] = useState(false)

  /*
   * 进度 / 时间 / 音量（接真播放状态）：与播放条同一套口径 —— scrub 本地持有、
   * 拖动期间时间行跟手；duration 优先播放器实时值，无则退曲目元数据。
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
  const volume = usePlayer((s) => s.volume)
  const muted = usePlayer((s) => s.muted)
  const setVolume = usePlayer((s) => s.setVolume)
  const toggleMute = usePlayer((s) => s.toggleMute)
  const flushVolume = usePlayer((s) => s.flushVolume)
  const muteIcon = muted || volume === 0 ? 'i-volume-x' : 'i-volume'

  /*
   * 状态行：与底栏同一条口径 —— 歌手 · 专辑那一行兼任状态行，`error` 优先于 `status`。
   * 大屏是切歌失败时用户最可能停留的地方（点了下一首却没动静），这一行不报状态就等于没报。
   */
  const status = usePlayer((s) => s.status)
  const error = usePlayer((s) => s.error)
  const statusLine = error ?? status

  /* 真歌词（player-core 已按当前曲目加载）：歌词区参照旧 renderer FullPlayer ——
     列表撑满剩余高度自己滚、当前行 accent 放大；无词时一行弱灰占位（旧版是假数据）。
     ★ 歌词同时是「拖动 / 滚轮定位播放进度」的把手：预览期间只写 scrub（时间行、
       进度线与高亮同步跟手），松手 / 停滚才 seek —— 与 PlayerProgress 的 scrub 协议
       完全同构，不碰 store 的播放/切歌逻辑。 */
  const lyrics = usePlayer((s) => s.lyrics)
  const lyricLoading = usePlayer((s) => s.lyricsLoading)
  const lyricFailed = usePlayer((s) => s.lyricFailed)
  const reloadLyrics = usePlayer((s) => s.reloadLyrics)
  const lyricLines = lyrics.lines
  /*
   * 手动检索歌词的弹窗：歌词区占位处「手动搜索歌词」打开它。
   * ★ 取的是**当前正在放**的那首（getState 而非订阅 —— 弹窗开合不需要跟着队列变）。
   */
  const [manualSong, setManualSong] = useState<Song | null>(null)
  const openManualSearch = (): void => {
    const song = usePlayer.getState().currentSong()
    if (song) setManualSong(song)
  }
  const activeIdx =
    lyrics.synced && lyricLines.length > 0
      ? // 曲末（含音频时长比最后一句时间戳短的情况）直接认末句，
        // 否则最后一句会因为找不到当前行而永远停在屏幕外、无法居中。
        duration > 0 && position >= duration - 0.25
        ? lyricLines.length - 1
        : findCurrentLine(lyricLines, position)
      : -1
  const lyricsRef = useRef<HTMLDivElement | null>(null)

  /* 逐字歌词：shared/lyric 已经把 lxlyric 并进 LyricLine.words，这里只负责渲染。
     译 / 音按行里有没有数据显隐，开关状态跨歌保留（用户偏好，不随切歌重置）。 */
  const hasTranslation = lyricLines.some((l) => l.translation)
  const hasRoman = lyricLines.some((l) => l.roman)
  const [showTranslation, setShowTranslation] = useState(true)
  const [showRoman, setShowRoman] = useState(false)
  const activeLine = activeIdx >= 0 ? lyricLines[activeIdx] : undefined
  /* 逐字行的填充兜底终点：下一行时间；末行用曲长（无曲长退 3 秒）兜底。
     平滑外推与渐变都在 LyricRow 内部（叶子组件），这里只给位置与终点。 */
  const fallbackEndOf = (i: number): number =>
    lyricLines[i + 1]?.time ?? Math.max(duration, lyricLines[i]!.time + 3)

  type LyricPreviewKind = 'pointer' | 'wheel'
  interface LyricPreview {
    index: number
    time: number
    kind: LyricPreviewKind
  }
  const previewRef = useRef<LyricPreview | null>(null)
  const lyricDragRef = useRef(false)
  // 拖动期间改用 pointer 手势：State 而非只改 ref，容器 class 要跟着重绘；
  // body 上再兜一层，指针移出歌词区（或掠过回中按钮）时也保持手掌。
  const [lyricDragging, setLyricDragging] = useState(false)
  /** 拖动起点：按下时的指针 Y 与 scrollTop，之后按位移滚列表 */
  const dragScrollRef = useRef<{ startY: number; startTop: number } | null>(null)
  const wheelAccRef = useRef(0)
  const wheelTimerRef = useRef<number | null>(null)
  const activeIdxRef = useRef(activeIdx)
  const lyricLinesRef = useRef(lyricLines)
  activeIdxRef.current = activeIdx
  lyricLinesRef.current = lyricLines

  /* 浏览增强：超长歌词可 Shift+滚轮纯滚动；拖动时歌词列表跟手滚动，
     并提供「回到当前行」把播放中的那句重新居中。 */
  const [lyricsOverflow, setLyricsOverflow] = useState(false)
  const [showBackToCurrent, setShowBackToCurrent] = useState(false)
  /* 末行也要能居中：列表底部垫半个可视高度的占位块，否则最后一行永远贴边。
     用占位块而不是容器 padding —— padding 不能压缩，窗口缩小时会把容器顶住。
     ★ 顶部**不垫**（2026-11-28 用户要求）：信息块下面就接第一句，中间不留空行。
       代价是前几句没法再往上滚、居中不了 —— 靠「滚到顶就停住、当前行走到中线
       才开始跟随」的时机控制来收敛，视觉上就是歌词自顶部顺次流出。
     ★ 高度不走 state：measure() 里直接写 DOM 样式，与紧接着的回中在同一个
       同步块里生效。走 state 时「回中先跑、占位高度后提交」会让居中读到旧高度，
       缩放窗口后当前行被夹住、偏出中央（实测 1600×1000 偏差 -119px）。 */
  const lyricPadBottomRef = useRef<HTMLDivElement>(null)
  const centerTimerRef = useRef<number | null>(null)
  const manualScrollRef = useRef(false)
  /* 落点固定在歌词区垂直中央：拖动滚的是歌词，落点本身不随内容位移。
     这样「中央压住哪句」与松手会跳到哪句始终一致（横线提示已按用户要求去掉）。 */

  const clearWheelTimer = () => {
    if (wheelTimerRef.current !== null) window.clearTimeout(wheelTimerRef.current)
    wheelTimerRef.current = null
  }
  const clearCenterTimer = () => {
    if (centerTimerRef.current !== null) window.clearTimeout(centerTimerRef.current)
    centerTimerRef.current = null
  }
  /** 当前行是否完整落在「去掉淡出带」的可读区里，决定要不要显示回中按钮 */
  const updateBackButton = () => {
    const el = lyricsRef.current
    const idx = activeIdxRef.current
    const row = idx >= 0 ? (el?.querySelector<HTMLElement>(`[data-lyr="${idx}"]`) ?? null) : null
    if (!el || !row) {
      setShowBackToCurrent(false)
      return
    }
    const box = el.getBoundingClientRect()
    const text = row.getBoundingClientRect()
    // 首尾行可能被夹在容器边界、没法再滚，这时虽然落在淡出带里也算「已回中」
    const canScrollUp = el.scrollTop > 1
    const canScrollDown = el.scrollTop < el.scrollHeight - el.clientHeight - 1
    setShowBackToCurrent(
      (text.top < box.top + LYRIC_FADE_PX - 2 && canScrollUp) ||
        (text.bottom > box.bottom - LYRIC_FADE_PX + 2 && canScrollDown)
    )
  }

  /** 把指定行摆到歌词区正中（不判断「是否看得见」）。
      settle 用于平滑滚动被窗口失焦 / 无头环境打断时补一次即时落位，
     保证高亮行最终一定停在正中，而不是停在半路。 */
  const centerLyricRow = (index: number, behavior: ScrollBehavior, settle = false) => {
    const row = () => lyricsRef.current?.querySelector<HTMLElement>(`[data-lyr="${index}"]`) ?? null
    if (!scrollRowToCenter(row(), behavior)) return
    if (!settle || reducedMotion()) return
    clearCenterTimer()
    centerTimerRef.current = window.setTimeout(() => {
      centerTimerRef.current = null
      scrollRowToCenter(row(), 'instant')
      updateBackButton()
    }, 320)
  }

  /** 预览某一行：只改 scrub，不写播放器；center 用于滚轮跨行时把目标带回视野 */
  const previewLine = (index: number, kind: LyricPreviewKind, center = false) => {
    const line = lyricLinesRef.current[index]
    if (!line || !Number.isFinite(line.time)) return
    const time = duration > 0 ? Math.min(line.time, duration) : Math.max(0, line.time)
    previewRef.current = { index, time, kind }
    setScrub(time)
    if (center) {
      clearCenterTimer()
      centerLyricRow(index, motionScroll('smooth'))
    }
  }

  /** 松手 / 停滚：把预览时间真正写进播放器，再撤掉 scrub */
  const commitPreview = () => {
    const preview = previewRef.current
    if (!preview) return
    clearWheelTimer()
    wheelAccRef.current = 0
    previewRef.current = null
    const line = lyricLinesRef.current[preview.index]
    if (line && Number.isFinite(line.time)) {
      seek(duration > 0 ? Math.min(line.time, duration) : Math.max(0, line.time))
    }
    setScrub(null)
    // 松手 / 停滚后把目标行钉回正中。此时它本来就贴在中央落点上（差几像素），
    // 用即时对齐而不是平滑动画 —— 否则这段动画会和随后的自动跟随在同一帧打架。
    centerLyricRow(preview.index, 'instant')
  }

  // 自动跟随只服务正常播放；手势预览 / 手动浏览期间由用户接管 scrollTop。
  // ★ 无条件居中：当前行换一行，整份歌词列表就跟着挪一行，高亮始终停在可视区中央。
  // ★ **必须即时落位**，不能用平滑滚动：一段 smooth 要跑 300ms 以上，而下一句高亮
  //   是当场就换的 —— 动画期间「高亮已经在第 N 句、列表还停在第 N-1 句」，
  //   看起来就是高亮跑得比歌词快、两句都歪在一边。改成 instant 后，位置与高亮
  //   在同一个 commit 里一起变（layout effect 内、paint 之前），不可能错位。
  useLayoutEffect(() => {
    if (previewRef.current || manualScrollRef.current) return
    centerLyricRow(activeIdx, 'instant')
    // centerLyricRow 每次渲染都是新函数，收进依赖会让这个 effect 每帧重跑；
    // 它读的只有 ref 与 DOM，真正的触发条件就是下面这三个。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIdx, showTranslation, showRoman])

  // 容器可视高度决定首尾占位块：在 layout 阶段量、同步重渲染，避免先按无留白滚一次再跳。
  // 短歌词没有内容可滚时仍不戴 mask。
  useLayoutEffect(() => {
    const el = lyricsRef.current
    if (!el) return
    const measure = () => {
      const pad = `${Math.round(el.clientHeight / 2)}px`
      const bottom = lyricPadBottomRef.current
      if (bottom && bottom.style.height !== pad) bottom.style.height = pad
      // 底部占位块让 scrollHeight 恒大于可视高度，判断「是否可滚」只能看歌词自身：
      // 首行顶到末行底的高度真的超出可视区，才挂淡出遮罩。
      const rows = el.querySelectorAll<HTMLElement>('[data-lyr]')
      const content =
        rows.length > 0
          ? rows[rows.length - 1].getBoundingClientRect().bottom -
            rows[0].getBoundingClientRect().top
          : 0
      setLyricsOverflow(lyricLines.length > 0 && content > el.clientHeight + 4)
      updateBackButton()
      /* 尺寸变化后每一行都可能换行、行高整片变过，当前行就不再是居中的了。
         ResizeObserver 在容器尺寸真的变了时（窗口缩放、译/音开关、切歌）都会走到，
         这里补一次即时回中；手势接管期间不动，免得把用户正在拖的位置抢回来。 */
      if (!previewRef.current && !manualScrollRef.current) {
        const idx = activeIdxRef.current
        scrollRowToCenter(
          idx >= 0 ? el.querySelector<HTMLElement>(`[data-lyr="${idx}"]`) : null,
          'instant'
        )
      }
    }
    measure()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(el)
    return () => observer?.disconnect()
  }, [lyricLines.length, showTranslation, showRoman])

  // 切歌 / 卸载时丢弃未提交的预览，免得旧歌的时间被 seek 到新歌上。
  useEffect(() => {
    clearWheelTimer()
    clearCenterTimer()
    wheelAccRef.current = 0
    previewRef.current = null
    setScrub(null)
    manualScrollRef.current = false
    setShowBackToCurrent(false)
    // 切歌可能在拖动中发生（队列点歌），别把 pointer 手势留在 body 上
    lyricDragRef.current = false
    dragScrollRef.current = null
    setLyricDragging(false)
    document.body.style.cursor = ''
    // 切歌后队列面板里的「当前行」已经变了，收起免得留着旧高亮误导
    setQueueOpen(false)
  }, [track.title])

  // 队列浮层点外收起；按钮自身带 .queue-btn，别在打开那一下把自己关掉
  useEffect(() => {
    if (!queueOpen) return
    const onDocDown = (event: globalThis.PointerEvent) => {
      const target = event.target as HTMLElement | null
      if (target?.closest('.bs-queue-pop, .queue-btn')) return
      setQueueOpen(false)
    }
    document.addEventListener('pointerdown', onDocDown)
    return () => document.removeEventListener('pointerdown', onDocDown)
  }, [queueOpen])
  useEffect(
    () => () => {
      if (wheelTimerRef.current !== null) window.clearTimeout(wheelTimerRef.current)
      if (centerTimerRef.current !== null) window.clearTimeout(centerTimerRef.current)
      document.body.style.cursor = ''
    },
    []
  )

  // 滚轮走原生非 passive 监听：React 的 onWheel 是 passive，preventDefault 挡不住外层滚动。
  useEffect(() => {
    const el = lyricsRef.current
    if (!el || !lyrics.synced || lyricLines.length === 0) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      event.stopPropagation()
      const row = el.querySelector<HTMLElement>('[data-lyr="0"]')
      const delta = wheelToPixels(event.deltaY, event.deltaMode, row?.offsetHeight ?? 0)
      if (event.shiftKey) {
        /* Shift+滚轮 = 纯浏览：只滚容器，不改播放位置也不提交旧预览。 */
        clearWheelTimer()
        clearCenterTimer()
        wheelAccRef.current = 0
        if (previewRef.current) {
          previewRef.current = null
          setScrub(null)
        }
        manualScrollRef.current = true
        el.scrollTop += delta
        updateBackButton()
        return
      }
      manualScrollRef.current = false
      wheelAccRef.current += delta
      const step = Math.trunc(wheelAccRef.current / WHEEL_LINE_PX)
      if (step === 0) return
      wheelAccRef.current -= step * WHEEL_LINE_PX
      const start =
        previewRef.current?.index ?? (activeIdxRef.current >= 0 ? activeIdxRef.current : 0)
      const next = clampLineIndex(start + step, lyricLinesRef.current.length)
      if (next < 0 || next === start) return
      previewLine(next, 'wheel', true)
      clearWheelTimer()
      wheelTimerRef.current = window.setTimeout(() => {
        wheelTimerRef.current = null
        commitPreview()
      }, 480)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lyrics.synced, lyricLines.length, duration])

  const collectLineRects = (): LineRectLike[] => {
    const el = lyricsRef.current
    if (!el) return []
    return Array.from(el.querySelectorAll<HTMLElement>('[data-lyr]')).map((node) => {
      const rect = node.getBoundingClientRect()
      return { top: rect.top, bottom: rect.bottom }
    })
  }

  /** 固定落点 = 歌词区垂直中央。拖动时滚的是列表，落点钉在原地，
      以此刻压在中央的那行作为预览目标 —— 所见与松手后的跳点始终一致。 */
  const previewAtCenter = () => {
    const el = lyricsRef.current
    if (!el) return
    const box = el.getBoundingClientRect()
    const index = lineIndexAtY(collectLineRects(), box.top + box.height / 2)
    if (index >= 0) previewLine(index, 'pointer')
  }

  const onLyricDown = (event: PointerEvent<HTMLDivElement>) => {
    if (!lyrics.synced || lyricLines.length === 0 || event.button !== 0) return
    // 拦住冒泡，否则 big-main 的横向切歌手势会被同一次按下启动。
    event.stopPropagation()
    event.preventDefault()
    clearWheelTimer()
    clearCenterTimer()
    manualScrollRef.current = false
    const el = event.currentTarget
    // 按下哪句就把哪句摆到中央落点处，再以这一刻为拖动起点
    const index = lineIndexAtY(collectLineRects(), event.clientY)
    if (index >= 0) centerLyricRow(index, 'instant')
    dragScrollRef.current = { startY: event.clientY, startTop: el.scrollTop }
    lyricDragRef.current = true
    setLyricDragging(true)
    document.body.style.cursor = 'pointer'
    try {
      el.setPointerCapture(event.pointerId)
    } catch {
      /* 合成事件没有真实 pointerId，无碍 */
    }
    /* 目标就是按下的那一行，不取「居中后压在中线上的那行」：
       顶部没有占位块，靠前的几句滚不上去、居中会被 scrollTop=0 夹住，
       这时中线压的是后面几行 —— 取中线会让按第 2 句却跳到第 8 句。
       没被夹住时两者本来就重合（刚居中的就是按下的那行）。 */
    if (index >= 0) previewLine(index, 'pointer')
  }

  const onLyricMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!lyricDragRef.current) return
    event.stopPropagation()
    const drag = dragScrollRef.current
    const el = lyricsRef.current
    if (!drag || !el) return
    // 内容跟手：指针向下 ⇒ scrollTop 减小，歌词往下走，中央落点逐行换目标
    const before = el.scrollTop
    el.scrollTop = drag.startTop - (event.clientY - drag.startY)
    /* 夹在顶部（没垫占位块，靠前的句子滚不上去）或底部时列表其实没动，
       目标也不该跟着换 —— 否则在顶边往下拖会把目标跳到后面几行。 */
    if (el.scrollTop === before) return
    previewAtCenter()
  }

  const onLyricUp = (event: PointerEvent<HTMLDivElement>) => {
    if (!lyricDragRef.current) return
    event.stopPropagation()
    lyricDragRef.current = false
    dragScrollRef.current = null
    setLyricDragging(false)
    document.body.style.cursor = ''
    commitPreview()
  }

  /** 键盘定位：直接 seek 到目标行，不做预览 —— 键盘用户要的是即时反馈 */
  const seekToLine = (index: number) => {
    const line = lyricLines[index]
    if (!line || !Number.isFinite(line.time)) return
    clearWheelTimer()
    clearCenterTimer()
    lyricDragRef.current = false
    dragScrollRef.current = null
    previewRef.current = null
    setScrub(null)
    manualScrollRef.current = false
    seek(duration > 0 ? Math.min(line.time, duration) : Math.max(0, line.time))
    centerLyricRow(index, 'instant')
    setShowBackToCurrent(false)
  }

  const onLyricKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!lyrics.synced || lyricLines.length === 0) return
    const current = activeIdx >= 0 ? activeIdx : 0
    let target: number
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowRight':
        target = Math.min(current + 1, lyricLines.length - 1)
        break
      case 'ArrowUp':
      case 'ArrowLeft':
        target = Math.max(current - 1, 0)
        break
      case 'PageDown':
        target = Math.min(current + 5, lyricLines.length - 1)
        break
      case 'PageUp':
        target = Math.max(current - 5, 0)
        break
      case 'Home':
        target = 0
        break
      case 'End':
        target = lyricLines.length - 1
        break
      default:
        return
    }
    // 别让方向键冒泡到外层播放条 / 全局快捷键（它们也可能拿方向键切歌）
    event.preventDefault()
    event.stopPropagation()
    seekToLine(target)
  }

  /** 回到播放中的那句：撤掉手动浏览状态，强制居中（哪怕只是贴着边缘半露着） */
  const backToCurrent = (event: PointerEvent<HTMLButtonElement>) => {
    event.stopPropagation()
    clearWheelTimer()
    clearCenterTimer()
    wheelAccRef.current = 0
    previewRef.current = null
    setScrub(null)
    manualScrollRef.current = false
    // 用界面上正在高亮的那行，不用 currentTime 重算：回中的目标必须和用户看到的「当前行」一致
    centerLyricRow(activeIdxRef.current, motionScroll('smooth'), true)
    updateBackButton()
    setShowBackToCurrent(false)
  }

  /* 投送（DLNA）：与播放条同一颗语义 —— 点它只开选择框，投送中高亮并提示当前设备 */
  const dlnaCasting = useDlna((s) => s.casting)
  const dlnaDialogOpen = useDlna((s) => s.dialogOpen)
  const dlnaDeviceName = useDlna((s) => s.activeDevice?.name ?? '音箱')
  const openDlnaDialog = useDlna((s) => s.openDialog)

  /*
   * 背景：同一张封面糊成的大色块（旧 renderer `.fullplayer-bg` 的同款做法，见
   * .Trash-0/renderer-ui2-20261123 的 FullPlayer / components.css:1090）。
   *
   * ★ 为什么不用 backdrop-filter 的毛玻璃：大屏是透明无边框窗口里的全窗浮层，
   *   backdrop-filter 要整窗采样底下主界面 —— 这条链在 Wayland / iGPU 上不可靠
   *   （经常整层失效只剩半透明底色，窗口越大越明显，最大化时几乎必挂）。
   *   改成「不透明底 + 一张 96px 小图糊开」：模糊只发生在小图上，任何窗口尺寸
   *   都稳定，观感即旧版满窗播放的那层氛围。
   *
   * 只问 96px：它要被糊到 60px 以上，给原图纯粹是白拉几百 KB。解构两个字符串当
   * 依赖：useAuth 的组合选择器每次返回新对象，直接依赖会每帧重算。
   */
  const bgBaseUrl = useAuth((s) => s.client?.getMediaBaseUrl() ?? s.baseUrl ?? '')
  const bgAccessToken = useAuth((s) => s.accessToken)
  const coverBgUrl = useMemo(
    () =>
      track.coverUrl && bgBaseUrl
        ? buildCoverUrl(track.coverUrl, { baseUrl: bgBaseUrl, accessToken: bgAccessToken }, 96)
        : '',
    [track.coverUrl, bgBaseUrl, bgAccessToken]
  )
  /* 洗色强度跟着封面亮度走：同一张 96px 图已经由主题取色链取过字节，这里拿缓存结果，
     不额外发请求。取不到（本地曲 / 解码失败）退回 balanced，观感和改动前一致。 */
  const [coverLuminance, setCoverLuminance] = useState<number | null>(null)
  useEffect(() => {
    let alive = true
    setCoverLuminance(null)
    if (!coverBgUrl) return
    void fetchCoverLuminance(coverBgUrl).then((value) => {
      if (alive) setCoverLuminance(value)
    })
    return () => {
      alive = false
    }
  }, [coverBgUrl])
  // WCAG 平均亮度 0.22 就已是常见浅色封面（sRGB 灰度约 0.5），别按纯白的 0.5 去卡
  const bgTone =
    coverLuminance === null
      ? 'balanced'
      : coverLuminance >= 0.22
        ? 'light'
        : coverLuminance <= 0.12
          ? 'dark'
          : 'balanced'

  // 退场动画播完才卸载：延时 = --animate-big-out 的 0.22s（见 theme.css）
  const exit = () => {
    if (closingRef.current) return
    closingRef.current = true
    // CSS 已把退场动画压到 0.01ms，不必再空等 220ms 才卸载
    if (reducedMotion()) {
      closingRef.current = false
      onBack?.()
      return
    }
    setClosing(true)
    setTimeout(() => {
      closingRef.current = false
      setClosing(false)
      onBack?.()
    }, 220)
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      // Esc 优先级：队列浮层 → DLNA 对话框 → 退出大屏。
      // DLNA 框自己监听 document 关框，别把大屏一起退了。
      if (queueOpen) {
        setQueueOpen(false)
        return
      }
      if (dlnaDialogOpen) return
      exit()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dlnaDialogOpen, queueOpen])

  // —— 滑动切歌：pointerdown 起点记 ref，move 更新 dragX 让封面+信息跟手；
  //    up 时过阈值则按方向切歌（dx<0 左滑=下一首），swipedRef 短暂置位挡掉同一次操作的 click
  const dragRef = useRef<{ x: number; y: number } | null>(null)
  const swipedRef = useRef(false)
  const [dragX, setDragX] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [dir, setDir] = useState<1 | -1>(1)
  const switchTrack = (d: 1 | -1) => {
    setDir(d)
    ;(d > 0 ? onNext : onPrev)()
  }
  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    dragRef.current = { x: e.clientX, y: e.clientY }
    // 捕获指针保证移出手势区也能收到 move/up；合成事件没有真实 pointerId，失败无碍
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      /* noop */
    }
    setDragging(true)
  }
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return
    setDragX(e.clientX - dragRef.current.x)
  }
  const onUp = (e: PointerEvent<HTMLDivElement>) => {
    const start = dragRef.current
    dragRef.current = null
    setDragging(false)
    setDragX(0)
    if (!start) return
    const dx = e.clientX - start.x
    const dy = e.clientY - start.y
    if (Math.abs(dx) > SWIPE_MIN && Math.abs(dx) > Math.abs(dy)) {
      swipedRef.current = true
      setTimeout(() => (swipedRef.current = false))
      switchTrack(dx < 0 ? 1 : -1)
    }
  }

  return (
    // 容器声明必须放在 win 外层：容器查询查不到容器自身。
    // ★ 主窗最小 810×495（main/windows.ts），所以 1000 / 820 两档断点都可达；
    //   560/640 宽度变体在生产中永不触发，已移除。高度自适应交给 clamp(...vh)。
    // h-full：App 里的 overlay 是 absolute inset-0（高度定值），这一层若不给高度
    // 就是 auto，内层 .bigscreen 的 h-full 解析不出来 —— 大屏塌成内容高，底下主界面露出
    <div className="@container/big h-full">
      {/* 控制栏左右留白不再单独覆盖：与主播放条同一个 px-4（2026-11-28 用户定稿
          「大屏控制栏要和主播放器控制栏一样的左右 padding」）。曾用 px-15 对齐
          .big-main 的边距，但主播放条是 16px，两边不一致反而更显突兀。 */}
      <div
        className={`bigscreen [&.rel]:relative overflow-hidden bg-surface shadow-[inset_0_1px_0_0_rgba(255,255,255,.16)] [&_.playbar]:bg-transparent flex h-full flex-col relative ${closing ? 'animate-big-out' : 'animate-big-in'}`}
        data-video={track.video ? 'true' : undefined}
      >
        {/* 沉浸背景层（2026-11-28 定稿：整窗一体化，内容区不挂独立蒙版）：
            ① 远场色晕 + 近场纹理两层同一张封面，低频色彩打底、高频色块留形，
               比单层 blur 64 更有「毛玻璃厚度」；② 全窗纵向洗色上浅下深，
               底部稍重给控制栏/时间行留对比，强度按封面平均亮度三档自适应，
               仍是一整片、不是内容区面板；③ 极轻边缘压暗收束视线；
               ④ accent 光晕降为点缀，不抢歌词。 */}
        <div className="big-ambient pointer-events-none absolute inset-0 z-0 overflow-hidden">
          <div
            aria-hidden="true"
            className="absolute inset-[-16%] bg-cover bg-center opacity-45 [filter:blur(112px)_saturate(1.5)]"
            style={coverBgUrl ? { backgroundImage: `url("${coverBgUrl}")` } : undefined}
          />
          <div
            aria-hidden="true"
            className="absolute inset-[-8%] bg-cover bg-center opacity-30 [filter:blur(52px)_saturate(1.25)]"
            style={coverBgUrl ? { backgroundImage: `url("${coverBgUrl}")` } : undefined}
          />
          <div aria-hidden="true" className={`absolute inset-0 ${BG_TONE[bgTone].scrim}`}></div>
          <div aria-hidden="true" className={`absolute inset-0 ${BG_TONE[bgTone].edge}`}></div>
          <div className="bg-accent/10 blur-3xl h-[230px] rounded-full w-[230px] absolute -left-20 top-[24%]"></div>
          <div className="bg-accent/8 blur-3xl h-[200px] rounded-full w-[200px] absolute -right-16 top-[58%]"></div>
        </div>
        <div className="big-top items-center flex justify-between px-5 py-3.5 relative z-1">
          {/* 退出大屏（2026-11-28 用户定稿：只留图标）—— 文字收进 Tooltip，
              尺寸/悬停对齐 ICON_BTN 口径，交互（退场动画 → onBack）原样 */}
          <Tooltip content="收起大屏">
            <button className={EXIT_BTN} onClick={exit}>
              <Icon name="i-chev-down" />
            </button>
          </Tooltip>
          {/* 窗口控制：与 WinTopBar 同一颗 class 串、同三个动作 —— 大屏盖住了顶栏，
              这三颗是全窗唯一能最小化 / 最大化 / 关闭的入口，缺了点击就没人响应 */}
          <div className="win-ctrls [&_.icon]:h-[13px] [&_.icon]:w-[13px] [&_button.close:hover]:bg-[#E5534B] [&_button.close:hover]:text-white [&_button:hover]:bg-surface-2 [&_button]:text-ink-2 [&_button]:grid [&_button]:h-6 [&_button]:place-items-center [&_button]:rounded-ctl [&_button]:w-6 items-center flex gap-0.5 ml-0.5">
            <Tooltip content="最小化">
              <button onClick={() => void window.songloft.window.minimize()}>
                <Icon name="i-min" />
              </button>
            </Tooltip>
            <Tooltip content="最大化">
              <button onClick={() => void window.songloft.window.toggleMaximize()}>
                <Icon name="i-max" />
              </button>
            </Tooltip>
            <Tooltip content="关闭">
              <button className="close" onClick={() => void window.songloft.window.close()}>
                <Icon name="i-close" />
              </button>
            </Tooltip>
          </div>
        </div>
        {/* 滑动手势区：仅封面+信息+歌词；select-none 防拖拽选字，pan-y 保留纵向页面滚动 */}
        <div
          className="big-main items-center flex flex-1 justify-center min-h-0 px-15 @max-[820px]/big:px-8 pb-2 relative z-1 cursor-grab select-none active:cursor-grabbing [touch-action:pan-y]"
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
        >
          {/* 内容直接坐在整窗一体化背景上（2026-11-28 用户定稿：不挂独立蒙版/面板）——
              这层只是排版容器：限宽限高 + 双栏居中，无任何视觉样式。
              ★ flex 列 + h-full：歌词区要 flex-1 撑满剩余高度自己滚（旧 renderer
              .fullplayer-lyrics 的同款前提 —— 外面得先是 flex 列，那句 flex:1 才有处生效），
              h-full 提供确定的高度；不再设 max-h —— 大窗把多出来的高度全给歌词。 */}
          {track.video ? (
            /*
             * 视频歌曲（is_video）：整块「左封面右歌词」让给画面 —— 与原版桌面端一致。
             * 字幕 = 当前歌词行（与歌词列表同源：position / fallbackEnd 同口径，
             * 逐字平滑外推收在 LyricRow 内部）。
             * VideoStage 只负责把播放核心那颗 <video> append 进来，不另建元素。
             */
            <VideoStage
              line={activeLine}
              position={position}
              fallbackEnd={activeIdx >= 0 ? fallbackEndOf(activeIdx) : undefined}
              showTranslation={showTranslation}
              showRoman={showRoman}
            />
          ) : (
            <div className="flex h-full w-full max-w-[1240px] flex-col relative">
              {/* 双栏网格：左列 = 封面 + 信息（略窄），右列 = 歌词（略宽、整列占满高度）。
                items-stretch 而不是 items-center —— 歌词列要拿到整列高度才能 flex-1 撑满；
                左列自己在内部 justify-center 居中，信息块长高不会再牵动右栏。
                间距与内边距按容器宽度收放；顶部不留白（贴住窗口上沿，把高度让给歌词），
                底部留白随窗口高度 clamp(8px,2vh,20px)。 */}
              <div
                className="big-swiper relative z-1 grid w-full min-w-0 min-h-0 flex-1 grid-cols-[minmax(0,0.88fr)_minmax(0,1.12fr)] items-stretch gap-[clamp(32px,5vw,80px)] px-9 pb-[clamp(8px,2vh,20px)] @max-[1000px]/big:gap-[clamp(24px,3.6vw,52px)] @max-[1000px]/big:px-7 @max-[820px]/big:grid-cols-[minmax(0,0.94fr)_minmax(0,1.06fr)] @max-[820px]/big:gap-5 @max-[820px]/big:px-5 @max-[820px]/big:pb-2"
                style={
                  {
                    transform: `translateX(${dragX * 0.18}px)`,
                    transition: dragging ? 'none' : 'transform .25s cubic-bezier(.33, 1, .4, 1)',
                    '--dir': dir
                  } as CSSProperties
                }
              >
                {/* 左栏：封面 + 封面下方的曲目信息（歌名 / 歌手 · 专辑 / 译·音开关）。
                  key 随曲目变化重挂 → 切歌时整块按 --dir 方向滑入（track-in）。
                  信息块跟着封面走，右栏因此可以整列交给歌词，不再被顶部信息条
                  固定占掉一行高度（2026-11-28 用户要求）。 */}
                <div
                  key={`cover:${track.title}`}
                  className="flex min-h-0 min-w-0 flex-col items-center justify-center gap-[clamp(12px,2vh,22px)]"
                >
                  <div
                    role="button"
                    aria-label={playing ? '暂停' : '播放'}
                    tabIndex={0}
                    className="big-cover-wrap animate-track-in group relative flex-none cursor-pointer rounded-pill outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
                    onClick={() => {
                      if (!swipedRef.current) onToggle()
                    }}
                    onKeyDown={(event) => {
                      if (event.key !== 'Enter' && event.key !== ' ') return
                      event.preventDefault()
                      event.stopPropagation()
                      onToggle()
                    }}
                  >
                    {/* 封面环境投影：accent 光晕垫底，让封面从背景层上「浮」起来。
                      播放时全亮、暂停时减半 —— 只动不透明度，作为播放状态的弱提示 */}
                    <div
                      className={`bg-accent/30 blur-[38px] h-full inset-2 rounded-full scale-95 absolute translate-y-5 w-full transition-opacity duration-500 ${
                        playing ? 'opacity-100' : 'opacity-50'
                      }`}
                    ></div>
                    {/* 封面由**高度**定大小、宽度 aspect-ratio 推出来（旧 renderer
                      .fullplayer-art-box 的口径：min(52vh,100%)）—— 不能宽高都给定值，
                      窗口一宽就长成柱子。clamp(150px,min(44vh,30vw),420px)：
                      信息块挪到封面下方后，左列整列都归封面 + 说明文字，
                      高度给到 44vh（比原来还大一档）仍能保证 810×495 矮窗放得下；
                      非方封面由 CoverImg 的 object-cover 居中裁切。 */}
                    <div
                      className={`big-cover ${track.cover} aspect-square h-[clamp(150px,min(44vh,30vw),420px)] w-auto overflow-hidden rounded-pill ring-1 ring-white/20 shadow-[0_24px_60px_rgba(40,35,80,.28)] relative transition-[transform,box-shadow] duration-300 ease-out group-hover:scale-[1.015] group-hover:shadow-[0_30px_72px_rgba(40,35,80,.34)] group-active:scale-[0.985]`}
                    >
                      {/* 服务端封面（coverUrl 原始路径 → CoverImg 拼 access_token）；缺图 / 加载失败
                        露 gradOf(歌名) 的品牌渐变 —— 与曲库列表 / 播放条缩略图同一套默认封面。
                        封面现在能到 ~420px，原图宽度提到 512（旧版满窗口径：大封面要原图级） */}
                      <CoverImg raw={track.coverUrl} width={512} />
                      {/* 玻璃高光：左上角一道极轻的斜向反光，给封面加一层「面」的质感；
                        纯装饰层，不拦截指针 */}
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 bg-linear-to-br from-white/16 via-white/0 to-transparent"
                      ></div>
                    </div>
                  </div>
                  {/* 曲目信息：封面正下方居中排。层级仍是歌名 → 歌手 · 专辑，
                  两行就够（译 / 音开关并进元数据行右端），不再占右栏的固定高度。
                  歌名是整页标题，字号给到 clamp(20px,2.8vw,38px)（上限 38、下限 20，
                  比歌词当前行还大一档）、字重 700、字距收到 -0.028em —— 与歌词明确分层，
                  不再和正在唱的那一句同量级。宽度随封面列，超长用 truncate 守住一行。 */}
                  <div className="big-info animate-track-in flex w-full max-w-[440px] min-w-0 flex-col items-center gap-1.5 text-center">
                    <div className="bt flex max-w-full min-w-0 items-center gap-2.5 text-ink text-[clamp(20px,2.8vw,38px)] font-[700] leading-[1.2] tracking-[-0.028em]">
                      {/* 歌名超长不截断：跑马灯往返滚动（通用件，与歌词窗标题栏同一套）。
                        min-w-0 + flex-initial —— 放得下时宽度就是文字本身（EQ 图标仍紧邻），
                        放不下时收缩到可用宽度再滚动。 */}
                      <Marquee text={track.title} className="min-w-0 flex-initial max-w-full" />
                      {playing ? (
                        <span
                          className="eq items-end flex flex-none gap-[2.5px] h-3.5"
                          aria-hidden="true"
                        >
                          <i className="animate-eq bg-accent h-full origin-bottom rounded-full w-[3px]"></i>
                          <i className="animate-eq bg-accent h-full origin-bottom rounded-full w-[3px] [animation-delay:.15s]"></i>
                          <i className="animate-eq bg-accent h-full origin-bottom rounded-full w-[3px] [animation-delay:.3s]"></i>
                        </span>
                      ) : null}
                    </div>
                    <div className="ba flex max-w-full min-w-0 items-center justify-center gap-2 text-ink-2 text-[clamp(12.5px,1.15vw,15px)]">
                      {/* 有状态就先报状态（错误用危险色，信息行本身是 text-ink-2，
                        所以颜色要挂在里层 span 上） */}
                      <span className="truncate" title={statusLine ?? undefined}>
                        {statusLine ? (
                          <span
                            className={error ? 'text-danger' : undefined}
                            role={error ? 'alert' : 'status'}
                          >
                            {statusLine}
                          </span>
                        ) : (
                          `${track.artist} · ${track.album}`
                        )}
                      </span>
                      {/* 译 / 音开关并入元数据行；按钮在 swipe 区内，pointerdown 必须摘出来，
                      否则点开关会同时启动 big-main 的横向切歌手势 */}
                      {hasTranslation || hasRoman ? (
                        <span className="flex flex-none items-center gap-1">
                          {hasTranslation ? (
                            <button
                              type="button"
                              aria-label="显示翻译歌词"
                              aria-pressed={showTranslation}
                              className={`${LYRIC_TOGGLE} ${
                                showTranslation
                                  ? 'bg-accent/12 text-accent border-accent/25'
                                  : 'text-ink-3 hover:bg-surface-2 hover:text-ink'
                              }`}
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation()
                                setShowTranslation((v) => !v)
                              }}
                            >
                              译
                            </button>
                          ) : null}
                          {hasRoman ? (
                            <button
                              type="button"
                              aria-label="显示罗马音"
                              aria-pressed={showRoman}
                              className={`${LYRIC_TOGGLE} ${
                                showRoman
                                  ? 'bg-accent/12 text-accent border-accent/25'
                                  : 'text-ink-3 hover:bg-surface-2 hover:text-ink'
                              }`}
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation()
                                setShowRoman((v) => !v)
                              }}
                            >
                              音
                            </button>
                          ) : null}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </div>
                {/* 右栏：整列只放歌词 —— 没有固定信息栏，歌词从列顶铺到列底，
                  拖动落点因此恒在整列垂直正中（原来它被信息条往下压了一段）。 */}
                <div className="flex min-h-0 min-w-0 flex-col">
                  {/* 歌词区：参照旧 renderer FullPlayer —— 撑满剩余高度自己滚
                    （flex-1 + overflow-y-auto，细滚动条）。当前行 accent / ink 放大；
                    其余行按距离分相邻 / 远两档（LYRIC_TONE），远近分明又都读得清。
                    限宽 720 防止超宽窗里一行拉太长，窄窗字号/行距再降一档。
                    字号比例：当前行 32 / 非当前行 22（≈1.45 倍）把焦点压到正在唱的那句，
                    两档都整体降了一档 —— 非当前行的上限 22 恒定小于歌名（clamp 20→38），
                    层级从头到尾都是「歌名 > 歌词」，窄窗也一样（下限 14 < 歌名下限 20）；
                    译文 0.62em、音译 0.56em 依次退一级，不再和正文抢视线。
                    ★ 整块也是进度把手：pointer 拖动按落点选行，wheel 按行步进；
                      预览时只动 scrub（进度线/高亮同步，不弹时间浮标），松手/停滚才 seek。
                    ★ 浏览增强：可滚时上下淡出、拖动时歌词跟手滚动、Shift+滚轮纯浏览；
                      回中按钮挂在滚动容器外，不随内容滚也不被 mask 淡掉。
                    ★ 拖动时不再画落点虚线（2026-11-28 用户要求）：落点仍是「容器垂直正中」
                      那一行，只是不再有横线提示 —— 拖动时高亮行本身就在正中，即所见落点。 */}
                  <div className="relative flex min-h-0 max-w-[720px] flex-1 flex-col">
                    <div
                      ref={lyricsRef}
                      role="slider"
                      tabIndex={0}
                      aria-label="歌词进度，方向键逐行定位，Home 与 End 跳首尾"
                      aria-valuemin={0}
                      aria-valuemax={Math.round(duration)}
                      aria-valuenow={Math.round(position)}
                      aria-valuetext={`${formatDuration(position)}，${activeLine?.text ?? '暂无歌词'}`}
                      className={`big-lyrics scroll relative flex min-h-0 flex-1 flex-col gap-[clamp(12px,1.2vw,18px)] overflow-y-auto pr-3 outline-none focus-visible:ring-1 focus-visible:ring-accent/60 touch-none [overflow-anchor:none] @max-[820px]/big:gap-[clamp(9px,1vw,14px)] ${
                        /* 手势：整块大屏是「抓」（grab），歌词区曾用上下双箭头（ns-resize）
                         提示可纵向拖动 —— 用户要求改回手掌，拖动中为「抓住」（grabbing） */
                        lyricDragging ? 'cursor-grabbing' : 'cursor-grab'
                      }`}
                      style={(lyricsOverflow ? LYRIC_FADE_STYLE : {}) as CSSProperties}
                      onScroll={updateBackButton}
                      onKeyDown={onLyricKeyDown}
                      onPointerDown={onLyricDown}
                      onPointerMove={onLyricMove}
                      onPointerUp={onLyricUp}
                      onPointerCancel={onLyricUp}
                    >
                      {/* 曲目信息（歌名 / 歌手 · 专辑）挂在滚动内容的最上方：它跟歌词一起
                        滚走，不是 fixed / sticky、也不盖在列表上，只有往上滚到最前面才看得见。
                        pt-[26px] 恰好等于上下淡出带的宽度 —— 滚到顶时被 mask 淡掉的是这段
                        留白，标题不会被切掉一截。字号刻意压在歌名之下、非当前歌词之上。
                        pointerdown 不外抛：点这块信息不该被当成「按停某句歌词」而跳转。 */}
                      {lyricLines.length > 0 ? (
                        <div
                          data-lyric-head="true"
                          className="flex-none pt-[26px] pb-[clamp(16px,2.6vh,26px)] text-left"
                          onPointerDown={(e) => e.stopPropagation()}
                        >
                          <div className="text-ink truncate text-[clamp(15px,2vw,24px)] font-[650] leading-[1.3] tracking-[-0.02em] @max-[820px]/big:text-[clamp(13px,2vw,19px)]">
                            {track.title}
                          </div>
                          <div className="mt-1 flex min-w-0 items-baseline gap-1.5 text-[clamp(12px,1.05vw,14px)]">
                            <span className="text-ink-2 min-w-0 truncate font-medium">
                              {track.artist}
                            </span>
                            {track.album ? (
                              <>
                                <span aria-hidden="true" className="text-ink-3 flex-none">
                                  ·
                                </span>
                                <span className="text-ink-3 min-w-0 truncate">{track.album}</span>
                              </>
                            ) : null}
                          </div>
                        </div>
                      ) : null}
                      {/* 顶部**不垫占位块**：信息块下面直接接第一句，读者不会看到一条
                        凭空多出来的空行。歌词因此从顶部顺次往下流，当前行走到中线以前
                        列表不动（scrollTop 夹在 0），过了中线才开始跟随居中 —— 首句居中
                        让位给「不留空行」，这是 2026-11-28 用户定下的取舍。
                        底部仍需占位块：末句要能滚到正中，否则永远贴边。
                        （占位块而不是容器 padding：padding 不可压缩，窗口一缩容器
                        会被顶住，歌词就溢出到控制栏下面。） */}
                      {lyricLines.length > 0 ? (
                        lyricLines.map((line, i) => (
                          <LyricRow
                            key={i}
                            line={line}
                            index={i}
                            activeIndex={activeIdx}
                            position={position}
                            fallbackEnd={fallbackEndOf(i)}
                            showTranslation={showTranslation}
                            showRoman={showRoman}
                          />
                        ))
                      ) : (
                        <div className="flex flex-1 flex-col items-center justify-center gap-1.5 py-8 text-center">
                          <span className="text-ink-2 text-[clamp(14px,1.78vw,22px)] opacity-80">
                            {lyricLoading ? '正在获取歌词…' : '暂无歌词'}
                          </span>
                          {lyricFailed && !lyricLoading ? (
                            <span className="text-ink-3 text-body">歌词获取失败</span>
                          ) : (
                            <span className="text-ink-3 text-body">当前曲目暂未提供歌词</span>
                          )}
                          {/* 两条出路：自动重试（丢掉缓存再取一次）与手工检索（改歌名/歌手）。
                            pointerdown 要摘出来（.big-main 的横向切歌手势与歌词区的
                            拖动定位都在 pointerdown 上，见译 / 音开关同一做法） */}
                          {!lyricLoading ? (
                            <div className="mt-1 flex items-center gap-2">
                              <button
                                type="button"
                                className="lyr-retry"
                                onPointerDown={(e) => e.stopPropagation()}
                                onClick={() => void reloadLyrics()}
                              >
                                <Icon name="i-refresh" className="h-3 w-3" />
                                重试
                              </button>
                              <button
                                type="button"
                                className="lyr-retry"
                                onPointerDown={(e) => e.stopPropagation()}
                                onClick={openManualSearch}
                              >
                                <Icon name="i-search" className="h-3 w-3" />
                                手动搜索歌词
                              </button>
                            </div>
                          ) : null}
                        </div>
                      )}
                      {lyricLines.length > 0 ? (
                        <div aria-hidden="true" ref={lyricPadBottomRef} className="flex-none"></div>
                      ) : null}
                    </div>
                    {showBackToCurrent ? (
                      <button
                        type="button"
                        className={`${LYRIC_PILL} hover:text-accent absolute bottom-1 right-1 z-2 flex items-center gap-1 px-2.5 py-1 text-label transition-colors`}
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={backToCurrent}
                      >
                        <Icon name="i-chev-down" className="h-3 w-3 rotate-180" />
                        回到当前行
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
        {/* 队列浮层：右侧贴控制栏展开，复用主播放条同款 QueuePanel。
            Esc / 点外 / 切歌都会收起；行点击直接切歌并关闭，避免继续遮歌词。 */}
        {queueOpen && queue ? (
          <div className="bs-queue-pop absolute bottom-[68px] right-5 z-3">
            <QueuePanel
              headTop
              rows={queue.map((t, i): QueueRow => ({
                idx: String(i + 1).padStart(2, '0'),
                tt: t.title,
                dur: t.duration,
                cur: i === curIdx,
                cv: t.coverUrl ?? null,
                cg: t.cover,
                artist: t.artist
              }))}
              onRowClick={(i) => {
                onPlayIdx?.(i)
                setQueueOpen(false)
              }}
              onRemove={onRemoveIdx}
              onClose={() => setQueueOpen(false)}
            />
          </div>
        ) : null}
        {/* 不画 border-t：栏顶的分割线在未播放时（进度 accent 线宽度为 0）会裸露成
            一条突兀的横线；去掉后控制区与大屏背景一体化，播放时只留 accent 进度线 */}
        <div className="playbar bg-surface relative z-1">
          <PlayerProgress
            duration={duration}
            position={currentTime}
            scrub={scrub}
            onScrub={setScrub}
            onSeek={seek}
            onSeekBy={seekBy}
            /* 大屏不定稿轨道底色：未填充段透明，只留 accent 填充线（2026-11-28 用户定稿） */
            noTrack
          />
          <div className="ctrl-row [&_.icon-btn]:h-6.5 [&_.icon-btn]:w-6.5 items-center grid gap-3 grid-cols-[1fr_auto_1fr] h-14 pb-0 pt-1.5 px-4">
            <div className="ctrl-left items-center flex gap-2.5 min-w-0">
              {/* 左下角「收起」：与左上角那颗同一份外观与动作（EXIT_BTN），
                  摆在收藏左边 —— 收起是「离开这个页面」的动作，跟收藏一起放左边，
                  右侧留给音量 / 桌面歌词这些「页面内」的开关 */}
              <Tooltip content="收起大屏">
                <button className={EXIT_BTN} onClick={exit}>
                  <Icon name="i-chev-down" />
                </button>
              </Tooltip>
              {liked !== undefined && onLike ? (
                <Tooltip content="喜欢">
                  <button
                    className={`${ICON_BTN} heart [&.on]:text-accent [&.on_.icon]:fill-current${liked ? ' on' : ''}`}
                    onClick={onLike}
                  >
                    <Icon name="i-heart" />
                  </button>
                </Tooltip>
              ) : null}
            </div>
            <div className="ctrl-mid [&_.divider]:bg-line [&_.divider]:h-4 [&_.divider]:mx-1 [&_.divider]:my-0 [&_.divider]:w-[1px] items-center flex gap-1.5">
              <Tooltip content="点击轮换播放模式">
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
                  className="play-main [&_.icon]:fill-white [&_.icon]:h-4.5 [&_.icon]:stroke-none [&_.icon]:w-4.5 bg-accent text-white grid flex-none h-8.5 hover:bg-accent-strong place-items-center rounded-full w-8.5 shadow-[0_8px_24px_rgba(124,92,255,.35)]"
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
              <Tooltip content={dlnaCasting ? `正在投送到「${dlnaDeviceName}」，点击更换` : 'DLNA'}>
                <button
                  /* 激活色挂 .on 变体（同迷你条口径）：裸 text-accent 会被 ICON_BTN 的
                     text-ink-2 按编译顺序压掉 —— 投送中颜色不动就是这个原因 */
                  className={`${ICON_BTN} [&.on]:text-accent${dlnaCasting ? ' on' : ''}`}
                  onClick={openDlnaDialog}
                >
                  <Icon name="i-cast" />
                </button>
              </Tooltip>
            </div>
            <div className="ctrl-right items-end flex flex-col gap-[3px]">
              {/* 时间行：已播 b 加粗 ink-2；总时长 2026-11-28 用户定稿从 ink-3 提到 ink-2 ——
                  弱灰在深色背景（封面/环境）上几乎看不清 */}
              <div className="time [&_b]:text-ink-2 [&_b]:font-semibold text-ink-2 text-body tabular-nums whitespace-nowrap">
                <b>{formatDuration(position)}</b> / {formatDuration(duration)}
              </div>
              <div className="ctrl-right-actions items-center flex gap-1">
                <Tooltip content={subtitleOn ? '关闭桌面歌词' : '打开桌面歌词'}>
                  <button
                    className={`${ICON_BTN} cc-on [&.on]:text-accent${subtitleOn ? ' on' : ''}`}
                    aria-pressed={subtitleOn ?? false}
                    onClick={onSubtitle}
                  >
                    <Icon name="i-cc" />
                  </button>
                </Tooltip>
                <Tooltip content={`播放队列（${queue?.length ?? 0} 首）`}>
                  <button
                    className={`${ICON_BTN} queue-btn [&.on]:text-accent${queueOpen ? ' on' : ''}`}
                    aria-pressed={queueOpen}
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
        </div>
      </div>
      {/* 手动检索歌词（改歌名/歌手去公共歌词库搜）。弹窗自己 portal 到 .win，
          所以挂在哪一层都不影响层级 —— 放在最外层只是因为它与播放无关。 */}
      {manualSong ? (
        <ManualLyricSearch song={manualSong} onClose={() => setManualSong(null)} />
      ) : null}
    </div>
  )
}
