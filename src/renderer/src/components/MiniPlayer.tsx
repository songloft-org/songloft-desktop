import { useMemo } from 'react'

import { displayArtist } from '@/lib/format'
import { fallbackTitle, songCoverUrl } from '@shared/metadata'
import { useMiniView } from '@/state/useMiniView'
import { usePlayer } from '@/state/usePlayer'
import { usePlaylists } from '@/state/usePlaylists'
import { LyricsView } from './LyricsView'
import { QueuePanel, type QueueRow } from './QueuePanel'
import { MODE_LABEL, modeIcon } from './play-mode'
import { Cover } from './ui/Cover'
import { Icon } from './ui/Icon'

const CTRL =
  'grid h-6 w-6 flex-none place-items-center rounded text-ink-2 transition-colors hover:bg-[rgba(127,119,221,.12)] hover:text-accent disabled:opacity-40'

/**
 * 迷你播放条（300×48）。
 *
 * 布局照设计稿：左封面 45px，右侧两行（歌名 / 歌手），中段是传输控制与时间；
 * 指针压在中段才换出按钮，边缘留给拖窗与进度条。下方面板由 useMiniView 的
 * 「此刻那一块」高度决定，窗口高度由主进程按上报的布局算（见 MiniApp）。
 *
 * ★ 播放状态读的是 usePlayer（宿主 / 镜像的分流已在 store 层做过），
 *   所以这一条在两个身份下是同一份实现，一个分支都不必写。
 */
export function MiniPlayer() {
  const player = usePlayer()
  const panel = useMiniView((state) => state.panel)
  const togglePanel = useMiniView((state) => state.togglePanel)
  const panelHeight = useMiniView((state) => state.heights[state.panel ?? 'lyrics'])
  const favorite = useMiniView((state) => state.favorite)
  const favoriteIds = usePlaylists((state) => state.favoriteIds)
  const toggleFavorite = usePlaylists((state) => state.toggleFavorite)

  const song = useMemo(
    () =>
      player.cursor >= 0 && player.cursor < player.order.length
        ? player.queue[player.order[player.cursor]]
        : null,
    [player.cursor, player.order, player.queue]
  )

  const duration = player.duration || song?.duration || 0
  const position = player.currentTime
  const percent = duration > 0 ? Math.min(100, (position / duration) * 100) : 0
  const liked = song ? favorite || favoriteIds.has(song.id) : false

  const rows: QueueRow[] = player.order.map((queueIndex, orderIndex) => {
    const item = player.queue[queueIndex]
    return {
      key: `${orderIndex}-${queueIndex}-${item?.id ?? 0}`,
      index: queueIndex,
      title: item ? fallbackTitle(item) : '未知歌曲',
      artist: item ? displayArtist(item.artist) : '',
      duration: item?.duration ?? 0,
      current: orderIndex === player.cursor
    }
  })

  return (
    <div className="mini-player flex w-[300px] flex-col overflow-hidden rounded-[9px] border border-solid border-line bg-surface shadow-[var(--shadow)]">
      <div className="group relative h-12 flex-none overflow-hidden">
        <div className="absolute left-0 top-0 h-12 w-12 overflow-hidden rounded-l-[9px]">
          <Cover coverUrl={songCoverUrl(song)} width={96} size={48} radius={0} />
        </div>

        <div className="absolute inset-y-0 left-12 right-0 flex items-center gap-1 px-2">
          <div className="flex min-w-0 flex-1 flex-col leading-[1.25]">
            <b className="truncate text-[11px] font-semibold text-ink">
              {song ? fallbackTitle(song) : '未在播放'}
            </b>
            <span className="truncate text-[9px] text-ink-3">
              {song ? displayArtist(song.artist) : 'Songloft'}
            </span>
          </div>

          {/* 中段控制：只在指针压上来时出现（边缘留给拖窗） */}
          <div className="absolute inset-y-0 left-0 right-0 hidden items-center gap-0.5 bg-surface px-1.5 group-hover:flex">
            <button
              className={CTRL}
              onClick={() => player.cyclePlayMode()}
              aria-label={MODE_LABEL[player.playMode]}
            >
              {modeIcon(player.playMode, 'h-3.5 w-3.5')}
            </button>
            <button
              className={CTRL}
              disabled={!song}
              onClick={() => void player.previous()}
              aria-label="上一首"
            >
              <Icon name="i-prev" className="h-3.5 w-3.5" />
            </button>
            <button
              className="grid h-6 w-6 flex-none place-items-center rounded-full bg-accent text-white disabled:opacity-45"
              disabled={!song}
              onClick={() => void player.toggle()}
              aria-label={player.playing ? '暂停' : '播放'}
            >
              <Icon
                name={player.playing ? 'i-pause' : 'i-play'}
                className="h-3 w-3 fill-white stroke-none"
              />
            </button>
            <button
              className={CTRL}
              disabled={!song}
              onClick={() => void player.next(false)}
              aria-label="下一首"
            >
              <Icon name="i-next" className="h-3.5 w-3.5" />
            </button>

            <span className="mini-time ml-auto whitespace-nowrap text-[9px] text-ink-3">
              <b className="font-semibold text-ink-2">{formatTime(position)}</b>/
              {formatTime(duration)}
            </span>

            <button
              className={`${CTRL}${liked ? ' text-accent' : ''}`}
              disabled={!song}
              onClick={() => song && void toggleFavorite(song)}
              aria-label={liked ? '取消收藏' : '收藏'}
            >
              <Icon name="i-heart" className="h-3.5 w-3.5" />
            </button>
            <button
              className={`${CTRL}${panel === 'lyrics' ? ' text-accent' : ''}`}
              onClick={() => togglePanel('lyrics')}
              aria-label="歌词"
            >
              <Icon name="i-cc" className="h-3.5 w-3.5" />
            </button>
            <button
              className={`${CTRL}${panel === 'queue' ? ' text-accent' : ''}`}
              onClick={() => togglePanel('queue')}
              aria-label="播放队列"
            >
              <Icon name="i-queue" className="h-3.5 w-3.5" />
            </button>
            <button
              className={CTRL}
              onClick={() => void window.songloft.mini.setOpen(false)}
              aria-label="关闭迷你播放器"
            >
              <Icon name="i-close" className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* 进度线贴条底：点一下就是 seek（拖动留给主窗口那条完整的进度组件） */}
        <div
          className="absolute inset-x-0 bottom-0 z-[4] h-[3px] cursor-pointer bg-line"
          onClick={(event) => {
            if (duration <= 0) return
            const rect = event.currentTarget.getBoundingClientRect()
            const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width))
            player.seek(ratio * duration)
          }}
        >
          <i className="block h-full bg-accent" style={{ width: `${percent}%` }} />
        </div>
      </div>

      {panel ? (
        <div
          className="mini-panel border-line border-t border-solid"
          style={{ height: panelHeight }}
        >
          {panel === 'lyrics' ? (
            <div className="h-full overflow-hidden px-1">
              <LyricsView compact />
            </div>
          ) : (
            <div className="h-full overflow-hidden">
              <QueuePanel rows={rows} small onRowClick={(index) => player.jumpTo(index)} />
            </div>
          )}
        </div>
      ) : null}
    </div>
  )
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00'
  const total = Math.floor(seconds)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}
