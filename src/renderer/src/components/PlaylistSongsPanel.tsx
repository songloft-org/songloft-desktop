import { useCallback, useMemo, useState } from 'react'

import { usePageActive } from '@/hooks/usePageActive'
import { usePlaylistSongs } from '@/hooks/usePlaylistSongs'
import { useSelectAllShortcut } from '@/hooks/useSelectAllShortcut'
import { useSongSelection } from '@/hooks/useSongSelection'
import type { Playlist } from '@shared/types'
import { usePlayer } from '@/state/usePlayer'
import { EmptyState } from './EmptyState'
import { PageHeader } from './PageHeader'
import { SelectionBar } from './SelectionBar'
import { SongTable } from './SongTable'
import { openSongMenu } from './SongMenu'
import { Icon } from './ui/Icon'

const SORTS = [
  { id: 'position', label: '歌单顺序' },
  { id: 'title', label: '名称' },
  { id: 'artist', label: '歌手' },
  { id: 'album', label: '专辑' },
  { id: 'added_at', label: '加入时间' },
  { id: 'duration', label: '时长' }
] as const

/**
 * 歌单内的歌曲列表（歌单详情与「我的收藏」共用）。
 *
 * 收藏在原实现里就是内置歌单 1，所以两页走同一条读路径 —— 不另造一套收藏数据结构，
 * 否则「加心 / 去心」与「从歌单移除」会变成两份会漂移的事实。
 */
export function PlaylistSongsPanel({
  playlist,
  title,
  subtitle,
  icon = 'i-list-music'
}: {
  playlist: Playlist
  /** 由页面传进来（与 playlist.id 一致）；留着是为了让调用点显式说出「这一页在放哪个歌单」 */
  playlistId: number
  title?: string
  subtitle?: string
  icon?: string
}) {
  const active = usePageActive()
  const player = usePlayer()
  const selection = useSongSelection()
  const [sort, setSort] = useState<string>('position')
  const [order, setOrder] = useState<'asc' | 'desc'>('asc')
  const [keyword, setKeyword] = useState('')

  const list = usePlaylistSongs(playlist.id, {
    sort,
    order,
    keyword: keyword.trim() || undefined
  })

  const selectedSongs = useMemo(
    () => list.songs.filter((song) => selection.ids?.has(song.id)),
    [list.songs, selection.ids]
  )

  useSelectAllShortcut({
    active,
    songs: list.songs,
    total: list.total,
    hasMore: list.hasMore,
    onSelectAllRows: () => selection.selectLoaded(list.songs),
    onSelectAllIds: async () => selection.selectIds(await list.fetchAllIds())
  })

  const resolveAll = useCallback(async (): Promise<typeof list.songs> => {
    if (!selection.serverWide) return selectedSongs
    try {
      return await list.fetchAll()
    } catch {
      return selectedSongs
    }
  }, [selection.serverWide, selectedSongs, list])

  return (
    <div className="relative flex min-h-full flex-col gap-3 px-6 pb-4 pt-4">
      <PageHeader
        title={title ?? playlist.name}
        subtitle={
          subtitle ?? `${list.total} 首${playlist.description ? ` · ${playlist.description}` : ''}`
        }
        actions={
          <>
            <button className="btn-soft" onClick={() => list.refresh()}>
              <Icon name="i-refresh" className="h-3 w-3" />
              刷新
            </button>
            <button
              className="btn-solid"
              disabled={list.songs.length === 0}
              onClick={() =>
                void player.playSongs(list.songs, 0, { type: 'playlist', key: String(playlist.id) })
              }
            >
              <Icon name="i-play" className="h-3 w-3" />
              播放全部
            </button>
          </>
        }
        toolbar={
          <>
            <div className="flex h-7 min-w-[150px] max-w-[260px] flex-1 items-center gap-1.5 rounded-md border border-solid border-line bg-surface px-2 text-ink-3">
              <Icon name="i-search" className="h-3 w-3" />
              <input
                value={keyword}
                onChange={(event) => setKeyword(event.target.value)}
                placeholder="在歌单内筛选"
                className="h-full min-w-0 flex-1 bg-transparent text-[10.5px] text-ink outline-none placeholder:text-ink-3"
              />
            </div>
            <select
              className="h-7 flex-none rounded-md border border-solid border-line bg-surface px-2 text-[10.5px] text-ink outline-none"
              value={sort}
              onChange={(event) => setSort(event.target.value)}
            >
              {SORTS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
            <button
              className="btn-soft sm"
              onClick={() => setOrder((value) => (value === 'asc' ? 'desc' : 'asc'))}
            >
              {order === 'asc' ? '升序' : '降序'}
            </button>
          </>
        }
      />
      {sort === 'position' ? (
        <div className="text-[9.5px] text-ink-3">
          歌单顺序下才是可拖拽排序的那一份；换到别的排序时顺序由服务端给出，拖拽不会生效。
        </div>
      ) : null}

      <SongTable
        songs={list.songs}
        loading={list.loading}
        loadingMore={list.loadingMore}
        error={list.error}
        hasMore={list.hasMore}
        onLoadMore={list.loadMore}
        onRetry={list.refresh}
        selected={selection.ids}
        onToggleSelect={(song) => selection.toggle(song.id)}
        onPlay={(song) => void player.playSongs([song], 0)}
        onMenu={(song, event) => openSongMenu(song, event)}
        empty={
          <EmptyState
            icon={icon}
            title="这里还没有歌"
            description={
              keyword.trim()
                ? `「${keyword.trim()}」在这个歌单里没有结果。`
                : '在曲库里选中几首，右键「加入歌单」就能放进来。'
            }
          />
        }
      />

      <SelectionBar
        songs={selectedSongs}
        onClear={selection.clear}
        onPlay={() => {
          void resolveAll().then((songs) => player.playSongs(songs, 0))
        }}
        onEnqueue={() => {
          void resolveAll().then((songs) => player.addToQueue(songs, 'end'))
        }}
      />
    </div>
  )
}
