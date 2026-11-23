import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { findCurrentLine, findCurrentWord, type LyricLine } from '@shared/lyric'
import { Icon } from './ui/Icon'
import { usePlayer } from '@/state/usePlayer'
import { useSettings } from '@/state/useSettings'

/**
 * 歌词视图：逐字高亮 + 点行跳转 + 手动滚动优先。
 *
 * 「当前行始终在视野里」由三处共同保证，缺一处高亮行就会跑到框外：
 *   · 位置用**两个矩形相减**算（见 centerActive），不用 offsetTop —— 后者的原点是最近的
 *     定位祖先，面板里上面还压着封面与歌名，目标一偏就是几百像素；
 *   · 程序性滚动要能认出来（否则跟随会把自己当成「用户在滚」而暂停）；
 *   · 换歌、以及容器尺寸变化后各归位一次。
 */
export function LyricsView({ compact = false }: { compact?: boolean }) {
  const lyrics = usePlayer((state) => state.lyrics)
  const loading = usePlayer((state) => state.lyricsLoading)
  const failed = usePlayer((state) => state.lyricFailed)
  const currentTime = usePlayer((state) => state.currentTime)
  const seek = usePlayer((state) => state.seek)
  const reloadLyrics = usePlayer((state) => state.reloadLyrics)
  const settings = useSettings((state) => state.settings)
  // 迷你窗那一块用它自己的字号：380px 宽的挂件与满窗合适的大小本来就差一档
  const fontSize = compact ? settings.miniLyricFontSize : settings.lyricFontSize

  /*
   * 滚动容器用回调 ref（state）而不是 useRef 对象：歌词是异步来的，首帧渲染的是
   * 「正在加载歌词…」，那时容器还不存在 —— 空依赖的 effect 会在容器出现前跑完并 bail，
   * 监听永远挂不上。
   */
  const [container, setContainer] = useState<HTMLDivElement | null>(null)
  const activeRef = useRef<HTMLDivElement>(null)
  const userScrolling = useRef(false)
  const resumeTimer = useRef<number | null>(null)
  const selfScrolling = useRef(false)
  const selfTimer = useRef<number | null>(null)
  const lastLyrics = useRef<typeof lyrics | null>(null)

  const activeIndex = useMemo(
    () => (lyrics.synced ? findCurrentLine(lyrics.lines, currentTime) : -1),
    [lyrics, currentTime]
  )

  const centerActive = useCallback(
    (smooth: boolean): void => {
      const line = activeRef.current
      if (!container || !line) return
      const rect = container.getBoundingClientRect()
      const lineRect = line.getBoundingClientRect()
      const delta = lineRect.top - rect.top - container.clientHeight / 2 + lineRect.height / 2

      selfScrolling.current = true
      // 'instant' 而不是 'auto'：CSS 里写了 scroll-behavior: smooth，'auto' 的含义是「听 CSS 的」
      container.scrollTo({
        top: Math.max(0, container.scrollTop + delta),
        behavior: smooth ? 'smooth' : 'instant'
      })
      if (selfTimer.current !== null) window.clearTimeout(selfTimer.current)
      selfTimer.current = window.setTimeout(() => {
        selfScrolling.current = false
      }, 1000)
    },
    [container]
  )

  useEffect(() => {
    if (!container) return

    const resume = (): void => {
      userScrolling.current = false
      resumeTimer.current = null
      centerActive(true)
    }
    const pause = (): void => {
      userScrolling.current = true
      if (resumeTimer.current !== null) window.clearTimeout(resumeTimer.current)
      resumeTimer.current = window.setTimeout(resume, 3000)
    }
    /*
     * scroll 事件分不出是谁滚的：自动跟随每滚一次都会把它叫醒 —— 一律当成「用户在滚」
     * 就会把跟随自己暂停 3 秒。所以自己滚的那段时间直接忽略，结束由 scrollend 通知；
     * wheel 则一定是人滚的。
     */
    const onScroll = (): void => {
      if (selfScrolling.current) return
      pause()
    }
    const onScrollEnd = (): void => {
      selfScrolling.current = false
    }

    container.addEventListener('scroll', onScroll, { passive: true })
    container.addEventListener('scrollend', onScrollEnd)
    container.addEventListener('wheel', pause, { passive: true })
    return () => {
      container.removeEventListener('scroll', onScroll)
      container.removeEventListener('scrollend', onScrollEnd)
      container.removeEventListener('wheel', pause)
      if (resumeTimer.current !== null) window.clearTimeout(resumeTimer.current)
      resumeTimer.current = null
      userScrolling.current = false
    }
  }, [container, centerActive])

  useEffect(() => {
    if (!lyrics.synced || activeIndex < 0) return
    const songChanged = lastLyrics.current !== lyrics
    lastLyrics.current = lyrics
    // 「换了首歌」与上一首滚到哪无关：新歌第一行无论如何都该在视野里
    if (!songChanged && userScrolling.current) return
    centerActive(!songChanged)
  }, [
    activeIndex,
    lyrics,
    centerActive,
    fontSize,
    settings.lyricShowTranslation,
    settings.lyricShowRoman
  ])

  useEffect(() => {
    if (!container) return
    const observer = new ResizeObserver(() => {
      if (userScrolling.current) return
      centerActive(false)
    })
    observer.observe(container)
    return () => observer.disconnect()
  }, [container, centerActive])

  if (loading) {
    return (
      <div className="lyrics-empty items-center flex h-full flex-col justify-center gap-2.5 text-[11px] text-ink-3">
        <Icon name="i-sparkles" className="h-5 w-5 animate-pulse" />
        正在加载歌词…
      </div>
    )
  }

  if (lyrics.lines.length === 0) {
    return (
      <div className="lyrics-empty items-center flex h-full flex-col justify-center gap-2 text-center text-[11px] leading-[1.6] text-ink-3">
        {failed ? (
          <>
            歌词加载失败
            <br />
            多半是后端没连上，可以检查服务器设置后重试
            <button className="btn-soft mt-2" onClick={() => void reloadLyrics()} type="button">
              重试
            </button>
          </>
        ) : (
          <>
            这首歌还没有歌词
            <br />
            后端曲库里这首歌还没有关联到歌词
          </>
        )}
      </div>
    )
  }

  const activeLine = activeIndex >= 0 ? lyrics.lines[activeIndex] : null
  const activeWordIndex = activeLine?.words.length
    ? findCurrentWord(activeLine.words, currentTime)
    : -1

  return (
    <div ref={setContainer} className="lyrics h-full overflow-y-auto" style={{ fontSize }}>
      {lyrics.lines.map((line, index) => (
        <LyricLineView
          key={`${line.time}-${index}`}
          line={line}
          active={index === activeIndex}
          activeWordIndex={index === activeIndex ? activeWordIndex : -1}
          showTranslation={settings.lyricShowTranslation}
          showRoman={settings.lyricShowRoman}
          synced={lyrics.synced}
          onClick={() => {
            if (lyrics.synced) seek(line.time)
          }}
          ref={index === activeIndex ? activeRef : undefined}
        />
      ))}
    </div>
  )
}

interface LyricLineViewProps {
  line: LyricLine
  active: boolean
  activeWordIndex: number
  showTranslation: boolean
  showRoman: boolean
  synced: boolean
  onClick: () => void
  ref?: React.Ref<HTMLDivElement>
}

/**
 * 一行歌词。
 *
 * 导出是为了**视频字幕**复用同一份渲染：逐字高亮与「翻译 / 音译」两档偏好在字幕上
 * 必须与歌词页一模一样，另写一份迟早只改一边。
 */
export function LyricLineView({
  line,
  active,
  activeWordIndex,
  showTranslation,
  showRoman,
  synced,
  onClick,
  ref
}: LyricLineViewProps) {
  return (
    <div
      ref={ref}
      className="lyric-line"
      data-active={active}
      style={{ cursor: synced ? 'pointer' : 'default' }}
      onClick={onClick}
    >
      <div className="lyric-main">
        {line.words.length > 0 ? (
          line.words.map((word, index) => (
            <span
              key={`${word.time}-${index}`}
              className="lyric-word"
              data-sung={index <= activeWordIndex && active}
            >
              {word.text}
            </span>
          ))
        ) : (
          <>{line.text}</>
        )}
      </div>
      {showRoman && line.roman ? <div className="lyric-roman">{line.roman}</div> : null}
      {showTranslation && line.translation ? (
        <div className="lyric-translation">{line.translation}</div>
      ) : null}
    </div>
  )
}
