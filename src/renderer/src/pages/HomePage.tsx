import { useCallback, useMemo } from 'react'

import { getFacets, getLibraryStats, getSongs } from '@/api/endpoints'
import { EmptyState } from '@/components/EmptyState'
import { flashTip } from '@/components/ui/Tooltip'
import { PageHeader } from '@/components/PageHeader'
import { Cover } from '@/components/ui/Cover'
import { Icon } from '@/components/ui/Icon'
import { useAsync } from '@/hooks/useAsync'
import { formatDurationLong } from '@/lib/format'
import { songCoverUrl } from '@shared/metadata'
import type { Song } from '@shared/types'
import { requireClient, useAuth } from '@/state/useAuth'
import { usePlayer } from '@/state/usePlayer'
import { usePlaylists } from '@/state/usePlaylists'
import { useUi } from '@/state/useUi'

/**
 * 首页：统计条 → 我的歌单 → 常听歌手 → 最近加入。
 *
 * 顺序是刻意的（从「我有什么」到「从哪儿接着听」）：统计给出曲库规模，
 * 歌单是最常点的入口，歌手与最近加入是「不知道听什么」时的两条随机入口。
 */
export function HomePage() {
  const status = useAuth((state) => state.status)
  const playlists = usePlaylists((state) => state.playlists)
  const navigate = useUi((state) => state.navigate)
  const player = usePlayer()
  const authenticated = status === 'authenticated'

  const stats = useAsync(
    useCallback(
      async () => (authenticated ? getLibraryStats(requireClient()) : null),
      [authenticated]
    ),
    [authenticated]
  )

  const recent = useAsync(
    useCallback(async () => {
      if (!authenticated) return [] as Song[]
      const result = await getSongs(requireClient(), {
        limit: 12,
        offset: 0,
        sort: 'added_at',
        order: 'desc'
      })
      return result.songs
    }, [authenticated]),
    [authenticated]
  )

  const artists = useAsync(
    useCallback(async () => {
      if (!authenticated) return []
      const result = await getFacets(requireClient(), 'artist', { limit: 12, sort: 'count' })
      return result.facets
    }, [authenticated]),
    [authenticated]
  )

  const mine = useMemo(
    () =>
      playlists
        .filter((item) => item.type === 'normal' && !item.labels.includes('built_in'))
        .slice(0, 8),
    [playlists]
  )

  if (!authenticated) {
    return (
      <div className="flex h-full flex-col px-6 pt-4">
        <PageHeader title="首页" subtitle="免登录模式：只听本机文件" />
        <EmptyState
          icon="i-wifi"
          title="还没有连接服务器"
          description="连上服务器之后，这里会出现曲库统计、你的歌单、常听歌手与最近加入。本机文件可以直接从「曲库 → 本地」里挑。"
          action={
            <button
              className="btn-solid mt-2"
              onClick={() => navigate({ name: 'settings', section: 'general' })}
            >
              去设置里登录
            </button>
          }
        />
      </div>
    )
  }

  const summary = stats.data

  return (
    <div className="flex min-h-full flex-col gap-4 px-6 pb-4 pt-4">
      <PageHeader
        title="首页"
        subtitle={
          summary
            ? `${summary.total_songs} 首 · ${summary.artist_count} 位歌手 · ${summary.album_count} 张专辑 · 共 ${formatDurationLong(summary.total_duration)}`
            : '正在读取曲库统计…'
        }
        actions={
          <button className="btn-soft" onClick={() => navigate({ name: 'library' })}>
            <Icon name="i-library" className="h-3 w-3" />
            打开曲库
          </button>
        }
      />

      <section className="flex flex-col gap-2">
        <h3 className="text-[12px] font-semibold text-ink">我的歌单</h3>
        {mine.length === 0 ? (
          <div className="rounded-[10px] border border-solid border-line px-4 py-5 text-[10.5px] text-ink-3">
            还没有歌单 —— 在歌单页新建一个，或在曲库里多选几首后「加入歌单」。
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(132px,1fr))] gap-2.5">
            {mine.map((playlist) => (
              <button
                key={playlist.id}
                className="group flex flex-col gap-1.5 text-left"
                onClick={() => navigate({ name: 'playlist', id: playlist.id })}
              >
                <div className="relative overflow-hidden rounded-[9px] shadow-[0_3px_10px_rgba(40,35,80,.10)]">
                  <Cover coverUrl={playlist.cover_url} width={264} size="100%" radius={9} />
                  <span className="absolute inset-0 grid place-items-center bg-[rgba(8,6,18,.24)] opacity-0 transition-opacity group-hover:opacity-100">
                    <span className="grid h-7 w-7 place-items-center rounded-full bg-white/90 text-accent">
                      <Icon name="i-play" className="h-3 w-3" />
                    </span>
                  </span>
                </div>
                <span className="truncate text-[11px] font-medium text-ink">{playlist.name}</span>
                <span className="truncate text-[9.5px] text-ink-3">{playlist.song_count} 首</span>
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="text-[12px] font-semibold text-ink">常听歌手</h3>
        <div className="flex flex-wrap gap-1.5">
          {(artists.data ?? []).map((facet) => (
            <button
              key={facet.value}
              className="chip"
              onClick={() => flashTip('原型没有搜索结果页，这一版暂不实现按歌手筛选')}
            >
              {facet.value}
              <b className="ml-1 text-[9px] opacity-60">{facet.count}</b>
            </button>
          ))}
          {artists.loading ? <span className="text-[10px] text-ink-3">正在读取…</span> : null}
        </div>
      </section>

      <section className="flex min-h-0 flex-col gap-2">
        <h3 className="text-[12px] font-semibold text-ink">最近加入</h3>
        <div className="scroll -mr-2 flex gap-2.5 overflow-x-auto pb-2 pr-2">
          {(recent.data ?? []).map((song) => (
            <button
              key={song.id}
              className="group flex w-[112px] flex-none flex-col gap-1.5 text-left"
              onClick={() => void player.playSongs([song], 0)}
            >
              <div className="relative overflow-hidden rounded-[9px]">
                <Cover coverUrl={songCoverUrl(song)} width={224} size={112} radius={9} />
                <span className="absolute inset-0 grid place-items-center bg-[rgba(8,6,18,.24)] opacity-0 transition-opacity group-hover:opacity-100">
                  <span className="grid h-7 w-7 place-items-center rounded-full bg-white/90 text-accent">
                    <Icon name="i-play" className="h-3 w-3" />
                  </span>
                </span>
              </div>
              <span className="truncate text-[10.5px] font-medium text-ink">{song.title}</span>
              <span className="truncate text-[9.5px] text-ink-3">{song.artist ?? '未知歌手'}</span>
            </button>
          ))}
          {recent.loading ? <span className="text-[10px] text-ink-3">正在读取…</span> : null}
        </div>
      </section>
    </div>
  )
}
