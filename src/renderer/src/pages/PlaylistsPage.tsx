import { useState } from 'react'

import { EmptyState } from '@/components/EmptyState'
import { PageHeader } from '@/components/PageHeader'
import { Cover } from '@/components/ui/Cover'
import { Icon } from '@/components/ui/Icon'
import { usePlaylists } from '@/state/usePlaylists'
import { useUi } from '@/state/useUi'

/**
 * 歌单总览：封面网格 + 新建。
 *
 * 内置歌单（收藏 / 电台收藏）也在这一份列表里，但这里只画用户自己建的 + 收藏卡，
 * 与侧栏那份「我的歌单」共用 regularPlaylists 的过滤口径。
 */
export function PlaylistsPage() {
  const playlists = usePlaylists((state) => state.playlists)
  const create = usePlaylists((state) => state.create)
  const loading = usePlaylists((state) => state.loading)
  const navigate = useUi((state) => state.navigate)
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    const value = name.trim()
    if (!value) return
    setBusy(true)
    const created = await create({ type: 'normal', name: value })
    setBusy(false)
    if (created) {
      setName('')
      setCreating(false)
    }
  }

  return (
    <div className="flex min-h-full flex-col gap-3 px-6 pb-4 pt-4">
      <PageHeader
        title="歌单"
        subtitle={`${playlists.length} 个歌单 · 置顶的排在前面`}
        actions={
          <>
            <button className="btn-soft" onClick={() => setCreating((open) => !open)}>
              <Icon name="i-plus" className="h-3 w-3" />
              新建歌单
            </button>
            <button className="btn-solid" onClick={() => navigate({ name: 'library' })}>
              <Icon name="i-library" className="h-3 w-3" />
              去曲库挑歌
            </button>
          </>
        }
      />

      {creating ? (
        <div className="flex flex-none items-center gap-2 rounded-[10px] border border-solid border-line bg-surface-2 p-3">
          <input
            autoFocus
            value={name}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void submit()
              if (event.key === 'Escape') setCreating(false)
            }}
            placeholder="给新歌单起个名字"
            className="h-7 min-w-0 flex-1 rounded-md border border-solid border-line bg-surface px-2 text-[10.5px] text-ink outline-none focus:border-accent"
          />
          <button className="btn-solid" disabled={busy} onClick={() => void submit()}>
            {busy ? '正在创建…' : '创建'}
          </button>
        </div>
      ) : null}

      {playlists.length === 0 ? (
        <EmptyState
          icon="i-list-music"
          title={loading ? '正在读取歌单…' : '还没有歌单'}
          description="新建一个空歌单，再从曲库里多选几首「加入歌单」；也可以直接把歌拖到侧栏的歌单上。"
        />
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-3">
          {playlists.map((playlist) => (
            <button
              key={playlist.id}
              className="group flex flex-col gap-1.5 text-left"
              onClick={() => navigate({ name: 'playlist', id: playlist.id })}
            >
              <div className="relative overflow-hidden rounded-[10px] shadow-[0_3px_10px_rgba(40,35,80,.10)]">
                <Cover coverUrl={playlist.cover_url} width={280} size="100%" radius={10} />
                <span className="absolute right-1.5 top-1.5 rounded-[5px] bg-[rgba(0,0,0,.35)] px-1.5 py-0.5 text-[9px] text-white">
                  {playlist.type === 'normal' ? '歌单' : playlist.type}
                </span>
                <span className="absolute inset-0 grid place-items-center bg-[rgba(8,6,18,.24)] opacity-0 transition-opacity group-hover:opacity-100">
                  <span className="grid h-8 w-8 place-items-center rounded-full bg-white/90 text-accent">
                    <Icon name="i-play" className="h-3.5 w-3.5" />
                  </span>
                </span>
              </div>
              <span className="truncate text-[11.5px] font-semibold text-ink">{playlist.name}</span>
              <span className="truncate text-[9.5px] text-ink-3">
                {playlist.song_count} 首{playlist.labels.includes('built_in') ? ' · 内置' : ''}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
