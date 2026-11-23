import { useCallback, useMemo } from 'react'

import { getSong } from '@/api/endpoints'
import { EmptyState } from '@/components/EmptyState'
import { PageHeader } from '@/components/PageHeader'
import { SongTable } from '@/components/SongTable'
import { openSongMenu } from '@/components/SongMenu'
import { Icon } from '@/components/ui/Icon'
import { useAsync } from '@/hooks/useAsync'
import { mapLimit } from '@/lib/concurrency'
import type { Song } from '@shared/types'
import { requireClient } from '@/state/useAuth'
import { usePlayer } from '@/state/usePlayer'
import { useSettings } from '@/state/useSettings'

/**
 * 最近播放。
 *
 * ★ 数据来自**本机设置**里的 `recentSongIds`（最多 200 条，最新在前），不是后端的
 *   `/play-history` —— 那个是按上下文（某张歌单 / 某次检索）算的，与「我最近听了什么」不是一回事。
 * ★ 按 id 反查歌曲详情，并发限 8：一次几十个请求会把本地后端打满。
 * ★ 失效的 id（歌被删了）换不到对象，顺手从列表里让开 —— 不能让它占着一行空白。
 */
export function RecentPage() {
  const player = usePlayer()
  const ids = useSettings((state) => state.settings.recentSongIds)
  const key = ids.join(',')

  const result = useAsync(
    useCallback(async () => {
      if (ids.length === 0) return [] as Song[]
      const all = await mapLimit(ids.slice(0, 100), 8, async (id) => {
        try {
          return await getSong(requireClient(), id)
        } catch {
          return null
        }
      })
      return all.filter((song): song is Song => song !== null)
    }, [key]), // eslint-disable-line react-hooks/exhaustive-deps
    [key]
  )

  const songs = useMemo(() => result.data ?? [], [result.data])

  return (
    <div className="flex min-h-full flex-col gap-3 px-6 pb-4 pt-4">
      <PageHeader
        title="最近播放"
        subtitle={
          songs.length > 0
            ? `最近 ${songs.length} 首 · 只记在这台机器上`
            : '听过的歌会按时间倒序出现在这里'
        }
        actions={
          <>
            <button className="btn-soft" onClick={result.reload}>
              <Icon name="i-refresh" className="h-3 w-3" />
              刷新
            </button>
            <button
              className="btn-solid"
              disabled={songs.length === 0}
              onClick={() => void player.playSongs(songs, 0)}
            >
              <Icon name="i-play" className="h-3 w-3" />
              按顺序播放
            </button>
          </>
        }
      />

      <SongTable
        songs={songs}
        loading={result.loading}
        error={result.error}
        onRetry={result.reload}
        onPlay={(song) => void player.playSongs([song], 0)}
        onMenu={(song, event) => openSongMenu(song, event)}
        empty={
          <EmptyState
            icon="i-clock"
            title="还没有播放记录"
            description="听一首歌就会出现在这里。记录只落在本机，换台机器不会带过去。"
          />
        }
      />
    </div>
  )
}
