/**
 * 视频画面：把播放核心那颗媒体元素搬进满窗播放。
 *
 * ★ **只搬不建**：画面必须是正在出声的那**一个**元素。另起一个 `<video>` 再对齐
 *   `currentTime` 会漂（原版 Web 端「静音 video 出画 + just_audio 出声」正是踩过这个）。
 * ★ 收起满窗**不能 remove**：`<video>` 离开文档会被 Chromium 暂停（实测 paused=true、
 *   时间轴不动），而这里只该停画面、不该停声音 —— 所以卸载时挪回离屏容器。
 * ★ 黑底 + object-fit: contain（letterbox）与原版一致；`is_video` 为真但流里没有视频轨时
 *   就是一块黑底，不另加提示（原版全屏视频界面的 fallback 也是纯黑）。
 * ★ 视频时整块歌词列表被画面替换，**当前歌词行叠在画面底部是歌词的唯一出口** ——
 *   所以默认显示，不给单独开关（控制栏那颗 CC 是桌面歌词窗，两回事）。
 */
import { useEffect, useRef } from 'react'

import type { LyricLine } from '@shared/lyric'

import { mediaElement, parkMediaElement } from '@/state/player-core'
import { LyricRow } from './LyricRow'

export interface VideoStageProps {
  /** 当前歌词行（未同步 / 无词时为空，画面就是纯视频） */
  line?: LyricLine
  /** 当前播放位置（秒）：逐字行内部 rAF 平滑外推，口径与歌词列表一致 */
  position: number
  /** 当前行的逐字填充兜底终点（下一行时间或曲长），与歌词列表同源 */
  fallbackEnd?: number
  showTranslation: boolean
  showRoman: boolean
}

export function VideoStage({
  line,
  position,
  fallbackEnd,
  showTranslation,
  showRoman
}: VideoStageProps): React.JSX.Element {
  const hostRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    // appendChild 对已有父节点的元素是「移过来」：切歌、重挂都不需要先 remove
    host.appendChild(mediaElement())
    return () => parkMediaElement()
  }, [])

  return (
    <div className="video-stage" ref={hostRef}>
      {line ? (
        <div className="video-subtitle" aria-hidden="true">
          {/* 复用歌词行：逐字高亮与译 / 音开关和满窗歌词列表同源，另写一份迟早只改一边 */}
          <LyricRow
            line={line}
            index={0}
            activeIndex={0}
            position={position}
            fallbackEnd={fallbackEnd}
            showTranslation={showTranslation}
            showRoman={showRoman}
          />
        </div>
      ) : null}
    </div>
  )
}
