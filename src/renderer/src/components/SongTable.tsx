import { useEffect, useRef, type ReactNode } from 'react'

import type { Song } from '@shared/types'
import { displayArtist, formatDuration } from '@/lib/format'
import { fallbackTitle, songCoverUrl } from '@shared/metadata'
import { useRowWindow } from '@/hooks/useRowWindow'
import { Cover } from './ui/Cover'
import { Icon } from './ui/Icon'

/**
 * 歌曲表：曲库、歌单详情、收藏、最近、搜索共用一份。
 *
 * ★ 行窗口化（useRowWindow）：只挂视口附近几十行，上下用等高空白撑住 ——
 *   分页能一直往下拉，而 DOM 有界。窗口怎么算是 lib/row-window 的纯函数（有单测）。
 * ★ 语义类名 `song-row` 保留：将来重写 e2e 时它是稳定锚点。
 * ★ 单击播放、Ctrl/⌘ 点击多选、复选框在「已有选中」或悬停时出现。
 */
export function SongTable({
  songs,
  loading = false,
  loadingMore = false,
  error = null,
  hasMore = false,
  onLoadMore,
  onRetry,
  onPlay,
  onMenu,
  selected,
  onToggleSelect,
  empty
}: {
  songs: readonly Song[]
  loading?: boolean
  loadingMore?: boolean
  error?: string | null
  hasMore?: boolean
  onLoadMore?: () => void
  onRetry?: () => void
  onPlay: (song: Song, index: number) => void
  onMenu?: (song: Song, event: React.MouseEvent) => void
  /** null = 没有进行多选（复选框隐藏） */
  selected?: Set<number> | null
  onToggleSelect?: (song: Song, index: number, shift: boolean) => void
  empty?: ReactNode
}) {
  const { tableRef, start, end, rowHeight } = useRowWindow(songs.length)
  const sentinelRef = useRef<HTMLDivElement>(null)

  // 滚到底自动翻页：窗口化让「表格末尾」的意义不变 —— sentinel 在表尾，视口里出现就要下一页
  useEffect(() => {
    if (!hasMore || !onLoadMore) return
    const element = sentinelRef.current
    if (!element) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) onLoadMore()
      },
      { rootMargin: '320px 0px' }
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [hasMore, onLoadMore])

  if (loading && songs.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center gap-2 text-[11px] text-ink-3">
        <Icon name="i-sparkles" className="h-4 w-4 animate-pulse" />
        正在读取曲库…
      </div>
    )
  }

  if (!loading && songs.length === 0) {
    return <>{empty}</>
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="song-head border-line border-b border-solid flex flex-none items-center gap-2 px-2 pb-1 text-[9.5px] text-ink-3">
        <span className="w-4 flex-none text-right">#</span>
        <span className="w-9 flex-none" />
        <span className="min-w-0 flex-1">标题</span>
        <span className="hidden w-[22%] flex-none truncate @[900px]:block">专辑</span>
        <span className="w-12 flex-none text-right">时长</span>
        <span className="w-6 flex-none" />
      </div>

      <div ref={tableRef} className="song-table relative">
        <div style={{ height: start * rowHeight }} />
        {songs.slice(start, end).map((song, offset) => {
          const index = start + offset
          const checked = selected?.has(song.id) ?? false
          return (
            <div
              key={song.id}
              data-song-index={index}
              className={`song-row group items-center flex h-[var(--row-h)] gap-2 px-2 text-[11px] ${checked ? 'bg-accent-soft' : 'hover:bg-surface-2'}`}
              onClick={(event) => {
                if (event.ctrlKey || event.metaKey || selected) {
                  onToggleSelect?.(song, index, event.shiftKey)
                  return
                }
                onPlay(song, index)
              }}
              onContextMenu={(event) => {
                event.preventDefault()
                onMenu?.(song, event)
              }}
            >
              <button
                className={`h-4 w-4 flex-none place-items-center rounded-[3px] border border-solid text-[9px] ${
                  checked
                    ? 'grid border-accent bg-accent text-white'
                    : 'hidden border-line bg-surface text-transparent group-hover:grid'
                }`}
                onClick={(event) => {
                  event.stopPropagation()
                  onToggleSelect?.(song, index, event.shiftKey)
                }}
                aria-label={checked ? '取消选中' : '选中'}
              >
                {checked ? <Icon name="i-check" className="h-3 w-3 stroke-[2.5]" /> : null}
              </button>

              <Cover coverUrl={songCoverUrl(song)} width={72} size={30} radius={5} />

              <div className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-medium text-ink">{fallbackTitle(song)}</span>
                <span className="truncate text-[9.5px] text-ink-3">
                  {displayArtist(song.artist)}
                  {song.format ? ` · ${song.format.toUpperCase()}` : ''}
                </span>
              </div>

              <span className="hidden w-[22%] flex-none truncate text-[10px] text-ink-3 @[900px]:block">
                {song.album ?? '—'}
              </span>
              <span className="w-12 flex-none text-right text-[10px] tabular-nums text-ink-3">
                {formatDuration(song.duration)}
              </span>
              <button
                className="grid h-6 w-6 flex-none place-items-center rounded text-ink-3 opacity-0 transition-opacity hover:bg-surface hover:text-ink group-hover:opacity-100"
                onClick={(event) => {
                  event.stopPropagation()
                  onMenu?.(song, event)
                }}
                aria-label="更多操作"
              >
                <Icon name="i-more" className="h-3.5 w-3.5" />
              </button>
            </div>
          )
        })}
        <div style={{ height: Math.max(0, songs.length - end) * rowHeight }} />
      </div>

      <div
        ref={sentinelRef}
        className="lt-foot flex flex-none items-center justify-center gap-2 px-1.5 pb-0 pt-1.5 text-[9.5px] text-ink-3"
      >
        {error ? (
          <>
            <span className="text-danger">{error}</span>
            {onRetry ? (
              <button className="btn-soft sm" onClick={onRetry}>
                重试
              </button>
            ) : null}
          </>
        ) : loadingMore ? (
          '正在加载更多…'
        ) : hasMore ? (
          onLoadMore ? (
            <button className="btn-soft sm" onClick={onLoadMore}>
              加载更多
            </button>
          ) : (
            '还有更多'
          )
        ) : (
          `共 ${songs.length} 首 · 已经到底`
        )}
      </div>
    </div>
  )
}
