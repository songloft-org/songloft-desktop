import { useLayoutEffect, useRef } from 'react'

import { findCurrentLine, findWordProgress } from '@shared/lyric'

import { LyricRow } from './LyricRow'
import { MQ_HEAD, MQ_LIST, MQ_PANEL_SM } from './QueuePanel'
import { Icon } from './ui/Icon'
import { Tooltip } from './ui/Tooltip'

import { usePlayer } from '@/state/usePlayer'

/**
 * 迷你窗下方面板：歌词。
 *
 * ★ 与队列面板**同一个壳**（`MQ_PANEL_SM` / `MQ_HEAD` / `MQ_LIST`，见 QueuePanel 顶部那群常量），
 *   高度由主进程按 `mini.resize` 报的数摆死，所以这里必须接一个显式 `height` ——
 *   让内容自己撑高的话，面板会比窗口长，列表反而不滚。
 * ★ 行的渲染与满窗播放共用 `LyricRow`（逐字填充、译/音比例各只一份）；这里只负责
 *   「算当前行 + 把它滚到中间 + 点一行跳过去」，不做拖动预览（面板只有几行高，
 *   拖动定位在这么大的尺度上没意义，滚轮交给列表本身）。
 * ★ 迷你窗里 `usePlayer` 是**镜像**（跟随者）或**宿主**（本地文件会话），这里不必区分 ——
 *   分流器已经决定了读到的是哪一份。
 */
export function MiniLyricsPanel({ height, onClose }: { height: number; onClose?: () => void }) {
  const lyrics = usePlayer((s) => s.lyrics)
  const position = usePlayer((s) => s.currentTime)
  const duration = usePlayer((s) => s.duration)
  const seek = usePlayer((s) => s.seek)

  const lines = lyrics.lines
  /*
   * 当前行：与满窗播放同一套判据 —— 曲末（音频时长比最后一句短）直接认末句，
   * 否则按时间找。纯文本歌词（synced=false）不参与高亮。
   */
  const activeIndex =
    lyrics.synced && lines.length > 0
      ? duration > 0 && position >= duration - 0.25
        ? lines.length - 1
        : findCurrentLine(lines, position)
      : -1
  const activeLine = activeIndex >= 0 ? lines[activeIndex] : undefined
  const activeWord =
    activeLine && activeLine.words.length > 0
      ? findWordProgress(
          activeLine.words,
          position,
          lines[activeIndex + 1]?.time ?? Math.max(duration, activeLine.time + 3)
        )
      : null

  const listRef = useRef<HTMLDivElement | null>(null)
  /*
   * 把当前行摆到面板正中：与 QueuePanel 打开时那条同一个算法（差值改 scrollTop，
   * 不用 scrollIntoView —— 那个会连页面级祖先一起滚）。切歌 / 换行都重跑。
   */
  useLayoutEffect(() => {
    const list = listRef.current
    if (!list || activeIndex < 0) return
    const row = list.querySelector<HTMLElement>(`[data-lyr="${activeIndex}"]`)
    if (!row) return
    const listRect = list.getBoundingClientRect()
    const rowRect = row.getBoundingClientRect()
    list.scrollTop += rowRect.top - listRect.top - (list.clientHeight - rowRect.height) / 2
  }, [activeIndex, lines.length])

  return (
    <div className={MQ_PANEL_SM} style={{ height }}>
      <div className={MQ_HEAD}>
        <b>歌词</b>
        <span>{lines.length} 行</span>
        {onClose ? (
          <Tooltip content="收起歌词">
            <button onClick={onClose}>
              <Icon name="i-close" />
            </button>
          </Tooltip>
        ) : null}
      </div>
      <div ref={listRef} className={MQ_LIST}>
        {lines.length > 0 ? (
          lines.map((line, i) => (
            <div
              key={i}
              className={`mq-row px-[9px] py-1${lyrics.synced ? ' clickable' : ''}`}
              onClick={
                lyrics.synced && Number.isFinite(line.time)
                  ? () =>
                      seek(duration > 0 ? Math.min(line.time, duration) : Math.max(0, line.time))
                  : undefined
              }
            >
              <LyricRow
                variant="mini"
                line={line}
                index={i}
                activeIndex={activeIndex}
                activeWord={activeWord}
                showTranslation
                showRoman={false}
              />
            </div>
          ))
        ) : (
          <div className="py-6 text-center text-ink-3 text-label">当前曲目暂未提供歌词</div>
        )}
      </div>
    </div>
  )
}
