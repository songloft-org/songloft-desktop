import { useCallback, useMemo } from 'react'

import { getDirectories } from '@/api/endpoints'
import { EmptyState } from '@/components/EmptyState'
import { PageHeader } from '@/components/PageHeader'
import { SongTable } from '@/components/SongTable'
import { openSongMenu } from '@/components/SongMenu'
import { Icon } from '@/components/ui/Icon'
import { useAsync } from '@/hooks/useAsync'
import { useSongList } from '@/hooks/useSongList'
import { requireClient } from '@/state/useAuth'
import { usePlayer } from '@/state/usePlayer'
import { useUi } from '@/state/useUi'

/**
 * 文件夹：按目录浏览。
 *
 * 目录与歌曲是两条读法：目录走 `/scan/directories`（只回子目录名与有没有子级），
 * 歌曲走 `/songs?path_prefix=` —— 一条目录一层铺开，而不是把整棵树先拉下来。
 */
export function FoldersView({ path }: { path: string }) {
  const player = usePlayer()
  const navigate = useUi((state) => state.navigate)

  const dirs = useAsync(
    useCallback(async () => (path ? null : getDirectories(requireClient(), '')), [path]),
    [path]
  )
  const current = useAsync(
    useCallback(async () => (path ? getDirectories(requireClient(), path) : null), [path]),
    [path]
  )

  const query = useMemo(() => ({ path_prefix: path || undefined }), [path])
  const list = useSongList(query, 100)

  const breadcrumbs = path.split('/').filter(Boolean)
  const parent = breadcrumbs.slice(0, -1).join('/')

  return (
    <div className="flex min-h-full flex-col gap-3 px-6 pb-4 pt-4">
      <PageHeader
        title="文件夹"
        subtitle={path || '服务器的音乐目录'}
        actions={
          <button className="btn-soft" onClick={() => navigate({ name: 'library' })}>
            <Icon name="i-library" className="h-3 w-3" />
            返回曲库
          </button>
        }
        toolbar={
          <>
            <button
              className="btn-soft sm"
              disabled={!path}
              onClick={() => navigate({ name: 'folders', path: parent })}
            >
              <Icon name="i-back" className="h-3 w-3" />
              上一级
            </button>
            <div className="scroll flex min-w-0 flex-1 items-center gap-1 overflow-x-auto text-[10px] text-ink-3">
              <button
                className="whitespace-nowrap px-1 hover:text-accent"
                onClick={() => navigate({ name: 'folders', path: '' })}
              >
                根目录
              </button>
              {breadcrumbs.map((segment, index) => (
                <span key={`${segment}-${index}`} className="flex items-center gap-1">
                  <Icon name="i-chev-down" className="h-2.5 w-2.5 -rotate-90 opacity-50" />
                  <button
                    className="whitespace-nowrap px-1 hover:text-accent"
                    onClick={() =>
                      navigate({ name: 'folders', path: breadcrumbs.slice(0, index + 1).join('/') })
                    }
                  >
                    {segment}
                  </button>
                </span>
              ))}
            </div>
          </>
        }
      />

      {!path && dirs.data ? (
        <div className="flex flex-col gap-1">
          {dirs.data.directories.map((dir) => (
            <button
              key={dir.path}
              className="folder-row flex items-center gap-2 rounded-md px-2 py-2 text-left hover:bg-surface-2"
              onClick={() => navigate({ name: 'folders', path: dir.path })}
            >
              <Icon name="i-folder" className="h-3.5 w-3.5 text-ink-3" />
              <span className="min-w-0 flex-1 truncate text-[11px] text-ink">{dir.name}</span>
              <Icon name="i-chev-down" className="h-3 w-3 -rotate-90 text-ink-3" />
            </button>
          ))}
        </div>
      ) : null}

      {path && current.data && current.data.directories.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {current.data.directories.map((dir) => (
            <button
              key={dir.path}
              className="btn-soft sm"
              onClick={() => navigate({ name: 'folders', path: dir.path })}
            >
              <Icon name="i-folder" className="h-3 w-3" />
              {dir.name}
            </button>
          ))}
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
        onPlay={(song) => void player.playSongs([song], 0)}
        onMenu={(song, event) => openSongMenu(song, event)}
        empty={
          <EmptyState
            icon="i-folder"
            title={path ? '这个目录里没有直接存放的歌曲' : '还没有可浏览的目录'}
            description={
              path
                ? '子目录在上方，点进去看看；也有可能这一层只放了子文件夹。'
                : '去设置页配置音乐目录并扫描一次，之后这里会出现按目录铺开的曲库。'
            }
          />
        }
      />
    </div>
  )
}
