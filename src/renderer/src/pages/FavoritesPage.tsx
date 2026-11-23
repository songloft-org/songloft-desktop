import { PlaylistSongsPanel } from '@/components/PlaylistSongsPanel'
import { EmptyState } from '@/components/EmptyState'
import { FAVORITE_PLAYLIST_ID, usePlaylists } from '@/state/usePlaylists'

/**
 * 我的收藏 = 内置歌单 1。
 *
 * 不另造一套收藏数据结构：加心 / 去心就是往歌单 1 加歌 / 移除，
 * 于是「已收藏」高亮、歌单页的收藏卡片、这里的列表天然是同一份事实。
 */
export function FavoritesPage() {
  const playlist = usePlaylists(
    (state) => state.playlists.find((item) => item.id === FAVORITE_PLAYLIST_ID) ?? null
  )

  if (!playlist) {
    return (
      <div className="flex h-full flex-col px-6 pt-4">
        <EmptyState
          icon="i-heart"
          title="正在读取收藏…"
          description="收藏是一个内置歌单；连上服务器之后才会出现。"
        />
      </div>
    )
  }

  return (
    <PlaylistSongsPanel
      playlist={playlist}
      playlistId={playlist.id}
      title="我的收藏"
      subtitle={`${playlist.song_count} 首 · 点歌曲右侧的心形即可取消收藏`}
      icon="i-heart"
    />
  )
}
