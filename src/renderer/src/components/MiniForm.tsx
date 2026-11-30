import { useState } from 'react'

import type { Track } from '@/lib/data'
import { sec } from '@/lib/format'
import { useDlna } from '@/state/dlna'
import { usePlayer } from '@/state/usePlayer'

import { MiniBar } from './MiniPlayer'

/** 迷你条时间读数 m:ss（原型口径：分钟不补零，如 1:12 / 5:32） */
function fmtMiniTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00'
  const m = Math.floor(seconds / 60)
  const s = Math.floor(seconds) % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

/**
 * 迷你形态的播放条（**两种容器共用**：主窗口缩成迷你形态、以及独立的迷你窗）。
 *
 * ★ 时间读数（currentTime）只在**这一层**订阅 —— 迷你条每秒都要刷新读数，让外层订阅的话，
 *   那棵界面树（主窗口是 12 个页面槽 + 侧栏 + 播放条）都要跟着每秒重渲。
 * ★ 音量 / 收藏 / DLNA / seek 的接线与 PlayerBar 同一套口径（见 PlayerBar 里的说明）：
 *   滑条不必按投送分流（applyStatus 已把设备音量写进 player.volume），「静音」必须分流
 *   （音箱是另一台设备，本机 muted 对它无效）。
 * ★ `standalone` = 独立迷你窗（**本地文件会话**：双击音频文件起的那一趟，没有主窗口）：
 *   那一趟**没有会话**，所以投送（DLNA 拿不到设备）与收藏（没有收藏表）两颗钮直接不渲染 ——
 *   留一颗点了没反应的按钮比没有它更糟。
 *   歌词那颗钮**保留**：主窗口形态里它开的是桌面歌词窗，独立迷你窗里由调用方接成
 *   「展开下方那块歌词面板」（同一个 cc 图标，同一个位置）。
 */
export function MiniForm({
  track,
  playing,
  onToggle,
  onPrev,
  onNext,
  mode,
  onMode,
  queueOn,
  onRestore,
  onQueue,
  subtitleOn,
  onSubtitle,
  liked,
  onLike,
  onCast,
  standalone = false
}: {
  track: Track
  playing: boolean
  onToggle: () => void
  onPrev: () => void
  onNext: () => void
  /** 播放模式档位（0 随机 / 1 列表循环 / 2 单曲循环）：受控，与主播放条同一份状态 */
  mode: number
  onMode: () => void
  queueOn: boolean
  onRestore: () => void
  onQueue: () => void
  /** 桌面歌词窗开着没 + 开关（与主播放条同一个独立歌词窗，迷你形态共用同一份推流） */
  subtitleOn?: boolean
  onSubtitle?: () => void
  /** 喜欢（当前曲目收没收藏 + 切换）：与主播放条同一份事实源；免登录不传则整颗不渲染 */
  liked?: boolean
  onLike?: () => void
  /**
   * 投送钮点击。缺省直接打开 DLNA 框（store）；迷你形态传入包装版做面板互斥
   * （开框先收队列）—— 互斥知识在 App 根（队列 state 在那儿），MiniForm 不背。
   */
  onCast?: () => void
  /** 独立迷你窗（本地文件会话）：藏掉投送与收藏两颗钮（见文件头） */
  standalone?: boolean
}) {
  const currentTime = usePlayer((s) => s.currentTime)
  const playerDuration = usePlayer((s) => s.duration)
  const seek = usePlayer((s) => s.seek)
  const seekBy = usePlayer((s) => s.seekBy)
  const volume = usePlayer((s) => s.volume)
  const muted = usePlayer((s) => s.muted)
  const setVolume = usePlayer((s) => s.setVolume)
  const toggleMute = usePlayer((s) => s.toggleMute)
  const flushVolume = usePlayer((s) => s.flushVolume)

  const dlnaCasting = useDlna((s) => s.casting)
  const dlnaVolume = useDlna((s) => s.status?.volume ?? -1)
  const dlnaMuted = useDlna((s) => s.mutedOnDevice)
  const toggleDeviceMute = useDlna((s) => s.toggleDeviceMute)
  const openDlnaDialog = useDlna((s) => s.openDialog)
  const volumeOnDevice = dlnaCasting && dlnaVolume >= 0
  const muteIcon = volumeOnDevice
    ? dlnaMuted
      ? 'i-volume-x'
      : 'i-volume'
    : muted || volume === 0
      ? 'i-volume-x'
      : 'i-volume'
  const muteOn = muted || (volumeOnDevice && dlnaMuted)

  // 进度：duration 优先播放器实时值（流媒体元数据时长），退曲目元数据 —— 与 PlayerBar 同口径
  const metaDuration = sec(track.duration)
  const duration =
    playerDuration > 0 ? playerDuration : Number.isNaN(metaDuration) ? 0 : metaDuration
  // 拖动进度条期间时间读数跟手（scrub 由 MiniBar 持有，经 onScrubChange 回报）
  const [scrubAt, setScrubAt] = useState<number | null>(null)
  const curTime = fmtMiniTime(scrubAt ?? currentTime)
  const totalTime = duration > 0 ? fmtMiniTime(duration) : track.duration
  return (
    <MiniBar
      initialPlaying={playing}
      playing={playing}
      queueOn={queueOn}
      songTitle={track.title}
      songArtist={track.artist}
      curTime={curTime}
      totalTime={totalTime}
      onToggle={onToggle}
      onPrev={onPrev}
      onNext={onNext}
      mode={mode}
      onMode={onMode}
      onRestore={onRestore}
      onQueue={onQueue}
      subtitleOn={subtitleOn}
      onSubtitle={onSubtitle}
      coverUrl={track.coverUrl ?? null}
      radio={track.radio}
      coverGrad={track.cover}
      position={currentTime}
      duration={duration}
      onSeek={seek}
      onSeekBy={seekBy}
      onScrubChange={setScrubAt}
      showLike={!standalone && liked !== undefined && onLike !== undefined}
      liked={liked}
      onLike={onLike}
      volume={muted ? 0 : volume * 100}
      onVolume={(v) => setVolume(v / 100)}
      onVolumeCommit={(v) => {
        setVolume(v / 100)
        flushVolume()
      }}
      muteIcon={muteIcon}
      muteOn={muteOn}
      onToggleMute={() => {
        if (volumeOnDevice) toggleDeviceMute()
        else toggleMute()
      }}
      showCast={!standalone}
      castOn={dlnaCasting}
      onCast={onCast ?? openDlnaDialog}
    />
  )
}
