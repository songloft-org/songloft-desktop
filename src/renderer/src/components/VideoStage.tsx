import { useEffect, useState } from 'react'

import { findCurrentLine, findCurrentWord } from '@shared/lyric'
import { LyricLineView } from './LyricsView'
import { mediaElement, parkMediaElement } from '@/state/player-core'
import { usePlayer } from '@/state/usePlayer'
import { useSettings } from '@/state/useSettings'

/**
 * 视频画面：把播放核心那颗媒体元素**搬进**界面。
 *
 * ★ 只搬不建：画面必须是正在出声的那**一个**元素。另起一个 `<video>` 再对齐
 *   currentTime 会漂，所以这里做的是 appendChild / 挪回离屏容器。
 * ★ 媒体元素离开文档**不会暂停**（离开 DOM 才会）—— 收起满窗只是不再画，声音照旧。
 */
export function VideoStage({ subtitle = false }: { subtitle?: boolean }) {
  const [host, setHost] = useState<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!host) return
    host.appendChild(mediaElement())
    return () => {
      // 收起时挪回离屏容器，绝不能 remove：<video> 离开文档会被 Chromium 暂停
      parkMediaElement()
    }
  }, [host])

  return (
    <div className="video-stage h-full w-full" ref={setHost}>
      {subtitle ? <VideoSubtitle /> : null}
    </div>
  )
}

/**
 * 叠加字幕 = 当前歌词行。
 *
 * 视频时整块歌词列表被画面替换，字幕是歌词**唯一**的出口 —— 所以满窗那边字幕默认打开。
 */
function VideoSubtitle() {
  const lyrics = usePlayer((state) => state.lyrics)
  const currentTime = usePlayer((state) => state.currentTime)
  const settings = useSettings((state) => state.settings)

  const activeIndex = lyrics.synced ? findCurrentLine(lyrics.lines, currentTime) : -1
  if (activeIndex < 0) return null
  const line = lyrics.lines[activeIndex]
  const activeWordIndex = line.words.length ? findCurrentWord(line.words, currentTime) : -1

  return (
    <div
      className="video-subtitle absolute inset-x-0 bottom-6 z-[2] flex justify-center px-8 text-center"
      aria-hidden="true"
    >
      <div className="max-w-[80%] rounded-lg bg-[rgba(0,0,0,.45)] px-4 py-2 text-white backdrop-blur-sm">
        <LyricLineView
          line={line}
          active
          activeWordIndex={activeWordIndex}
          showTranslation={settings.lyricShowTranslation}
          showRoman={settings.lyricShowRoman}
          // 字幕不给点：它盖在画面上，误触一次就 seek 很难受
          synced={false}
          onClick={() => undefined}
        />
      </div>
    </div>
  )
}
