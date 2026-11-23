import { usePlaylists } from '@/state/usePlaylists'
import { PlaylistSongsPanel } from '@/components/PlaylistSongsPanel'
import { EmptyState } from '@/components/EmptyState'
import { useUi } from '@/state/useUi'

/** 歌单详情：标题 / 描述 / 播放全部 / 排序与筛选，列表本身与「我的收藏」共用一份实现 */
export function PlaylistDetailPage({ id }: { id: number }) {
  const playlist = usePlaylists((state) => state.playlists.find((item) => item.id === id) ?? null)
  const loaded = usePlaylists((state) => state.playlists.length > 0)
  const navigate = useUi((state) => state.navigate)

  if (!playlist) {
    return (
      <div className="flex h-full flex-col px-6 pt-4">
        <EmptyState
          icon="i-list-music"
          title={loaded ? '这个歌单已经不在了' : '正在读取歌单…'}
          description={loaded ? '它可能已经被删除。回到歌单页看看现在的列表。' : undefined}
          action={
            loaded ? (
              <button className="btn-soft mt-2" onClick={() => navigate({ name: 'playlists' })}>
                回到歌单页
              </button>
            ) : null
          }
        />
      </div>
    )
  }

  return (
    <PlaylistSongsPanel
      playlist={playlist}
      playlistId={playlist.id}
      subtitle={`${playlist.song_count} 首${playlist.description ? ` · ${playlist.description}` : ''}`}
    />
  )
}
