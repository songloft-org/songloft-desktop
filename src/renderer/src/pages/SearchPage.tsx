import { useCallback, useEffect, useMemo, useState } from 'react'

import { getFacets, getPlaylists } from '@/api/endpoints'
import { EmptyState } from '@/components/EmptyState'
import { PageHeader } from '@/components/PageHeader'
import { SongTable } from '@/components/SongTable'
import { openSongMenu } from '@/components/SongMenu'
import { Cover } from '@/components/ui/Cover'
import { Icon } from '@/components/ui/Icon'
import { useAsync } from '@/hooks/useAsync'
import { useSongList } from '@/hooks/useSongList'
import { useSongSelection } from '@/hooks/useSongSelection'
import { requireClient } from '@/state/useAuth'
import { usePlayer } from '@/state/usePlayer'
import { useUi } from '@/state/useUi'

/**
 * 搜索：一个关键词同时打三个接口。
 *
 * 歌曲（分页）是主结果；歌单与分面（歌手 / 专辑）只取前几条做「相关结果」。
 * ★ 换关键词时**清掉选中态**：否则旧的按下标记会拿旧下标去索引新结果。
 */
export function SearchPage({ keyword }: { keyword: string }) {
  const player = usePlayer()
  const navigate = useUi((state) => state.navigate)
  const selection = useSongSelection()
  const [scope, setScope] = useState<'song' | 'playlist' | 'artist'>('song')

  // 带 keyword 时后端按相关度排，不另给 sort（那是“按某一列排”的语义）
  const query = useMemo(() => ({ keyword: keyword.trim() || undefined }), [keyword])
  const list = useSongList(query)

  const playlists = useAsync(
    useCallback(async () => {
      if (!keyword.trim()) return []
      const result = await getPlaylists(requireClient(), { keyword: keyword.trim(), limit: 6 })
      return result.playlists
    }, [keyword]),
    [keyword]
  )

  const facets = useAsync(
    useCallback(async () => {
      if (!keyword.trim()) return []
      const [artists, albums] = await Promise.all([
        getFacets(requireClient(), 'artist', { keyword: keyword.trim(), limit: 6 }),
        getFacets(requireClient(), 'album', { keyword: keyword.trim(), limit: 6 })
      ])
      return [...artists.facets, ...albums.facets]
    }, [keyword]),
    [keyword]
  )

  // 换关键词时不要把上一次的选中带过来（旧按下标记拿旧下标去索引新结果必然错位）
  const clearSelection = selection.clear
  useEffect(() => {
    clearSelection()
  }, [keyword, clearSelection])

  const trimmed = keyword.trim()
  if (!trimmed) {
    return (
      <div className="flex h-full flex-col px-6 pt-4">
        <PageHeader title="搜索" subtitle="在标题、歌手、专辑与歌单里找" />
        <EmptyState
          icon="i-search"
          title="输入一个关键词开始搜索"
          description="标题栏那个搜索框按回车就会到这里；也可以直接在命令面板里搜（Ctrl+K）。"
        />
      </div>
    )
  }

  const songs = scope === 'song' ? list.songs : []
  const loading = scope === 'song' ? list.loading : false

  return (
    <div className="flex min-h-full flex-col gap-3 px-6 pb-4 pt-4">
      <PageHeader
        title="搜索"
        subtitle={`「${trimmed}」· ${list.total + (playlists.data?.length ?? 0) + (facets.data?.length ?? 0)} 条相关结果`}
        actions={
          <>
            {(
              [
                { id: 'song', label: `歌曲 ${list.total}` },
                { id: 'playlist', label: `歌单 ${playlists.data?.length ?? 0}` },
                { id: 'artist', label: `歌手 / 专辑 ${facets.data?.length ?? 0}` }
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                className={`rounded-[7px] border border-solid px-[9px] py-[3px] text-[10px] transition-colors ${
                  scope === item.id
                    ? 'border-accent-soft bg-accent-soft font-semibold text-accent'
                    : 'border-line bg-surface text-ink-3 hover:text-accent'
                }`}
                onClick={() => setScope(item.id)}
              >
                {item.label}
              </button>
            ))}
            <button
              className="btn-solid"
              disabled={songs.length === 0}
              onClick={() => void player.playSongs(songs, 0)}
            >
              <Icon name="i-play" className="h-3 w-3" />
              播放结果
            </button>
          </>
        }
      />

      {scope === 'song' ? (
        <SongTable
          songs={list.songs}
          loading={loading}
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
              icon="i-search"
              title="没有匹配的歌曲"
              description={`「${trimmed}」在曲库里没有结果。换个关键词，或者去「歌手 / 专辑」那一栏看看相关的名字。`}
            />
          }
        />
      ) : scope === 'playlist' ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-3">
          {(playlists.data ?? []).map((playlist) => (
            <button
              key={playlist.id}
              className="flex flex-col gap-1.5 text-left"
              onClick={() => navigate({ name: 'playlist', id: playlist.id })}
            >
              <Cover coverUrl={playlist.cover_url} width={280} size="100%" radius={10} />
              <span className="truncate text-[11.5px] font-semibold text-ink">{playlist.name}</span>
              <span className="text-[9.5px] text-ink-3">{playlist.song_count} 首</span>
            </button>
          ))}
          {(playlists.data ?? []).length === 0 ? (
            <div className="col-span-full py-6 text-center text-[10.5px] text-ink-3">
              没有匹配的歌单
            </div>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {(facets.data ?? []).map((facet, index) => (
            <button
              key={`${facet.value}-${index}`}
              className="rounded-xl border border-solid border-line bg-surface px-2.5 py-1 text-[10px] text-ink-2 transition-colors hover:border-accent hover:text-accent"
              onClick={() => navigate({ name: 'search', keyword: facet.value })}
            >
              {facet.value}
              <b className="ml-1 text-[9px] opacity-60">{facet.count}</b>
            </button>
          ))}
          {(facets.data ?? []).length === 0 ? (
            <div className="py-6 text-center text-[10.5px] text-ink-3">没有匹配的歌手或专辑</div>
          ) : null}
        </div>
      )}
    </div>
  )
}
