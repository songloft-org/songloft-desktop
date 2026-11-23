import { useMemo, useState } from 'react'

import { addRadios } from '@/api/endpoints'
import { EmptyState } from '@/components/EmptyState'
import { LibrarySourceSwitch } from '@/components/LibrarySourceSwitch'
import { PageHeader } from '@/components/PageHeader'
import { SongTable } from '@/components/SongTable'
import { openSongMenu } from '@/components/SongMenu'
import { Icon } from '@/components/ui/Icon'
import { useSongList } from '@/hooks/useSongList'
import { useSongSelection } from '@/hooks/useSongSelection'
import { requireClient } from '@/state/useAuth'
import { useLibrary } from '@/state/useLibrary'
import { usePlayer } from '@/state/usePlayer'
import { toast } from '@/state/useToasts'
import { useUi } from '@/state/useUi'

/**
 * 电台：直播流与视频电台。
 *
 * 数据仍走 `/songs`（`type=radio`），不是另一套接口 —— 后端只有这一份曲库。
 * 「添加电台」只要一条流地址与一个标题：格式从后缀推断，码率未知就不假装知道。
 */
export function RadioPage() {
  const player = usePlayer()
  const navigate = useUi((state) => state.navigate)
  const selection = useSongSelection()
  const [keyword, setKeyword] = useState('')
  const [adding, setAdding] = useState(false)
  const [url, setUrl] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)

  const query = useMemo(
    () => ({ type: 'radio' as const, keyword: keyword.trim() || undefined }),
    [keyword]
  )
  const list = useSongList(query)

  const submit = async () => {
    const address = url.trim()
    if (!address) return
    if (!/^https?:\/\//i.test(address)) {
      toast('地址要以 http:// 或 https:// 开头', 'error')
      return
    }
    setBusy(true)
    try {
      const title = name.trim() || new URL(address).host
      await addRadios(requireClient(), [{ url: address, title }])
      toast(`已添加电台「${title}」`, 'success')
      setUrl('')
      setName('')
      setAdding(false)
      list.refresh()
      // 曲库版本号 +1：别的页面（首页统计、搜索）也要看到这条新数据
      useLibrary.setState((state) => ({ revision: state.revision + 1 }))
    } catch (error) {
      toast('添加电台失败', 'error', error instanceof Error ? error.message : undefined)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-full flex-col gap-3 px-6 pb-4 pt-4">
      <PageHeader
        title="电台"
        subtitle={`${list.total} 个电台 · 直播流播放时按 HLS 优先，解不开就请服务端转 MP3`}
        actions={
          <>
            <LibrarySourceSwitch
              value="radio"
              onChange={(next) => {
                if (next !== 'radio') navigate({ name: 'library' })
              }}
            />
            <button className="btn-soft" onClick={() => setAdding((open) => !open)}>
              <Icon name="i-plus" className="h-3 w-3" />
              添加电台
            </button>
            <button
              className="btn-solid"
              disabled={list.songs.length === 0}
              onClick={() => void player.playSongs(list.songs, 0)}
            >
              <Icon name="i-play" className="h-3 w-3" />
              播放全部
            </button>
          </>
        }
        toolbar={
          <label className="flex h-7 min-w-[180px] max-w-[300px] flex-1 items-center gap-1.5 rounded-md border border-solid border-line bg-surface px-2 text-ink-3">
            <Icon name="i-search" className="h-3 w-3" />
            <input
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              placeholder="搜索电台名称"
              className="h-full min-w-0 flex-1 bg-transparent text-[10.5px] text-ink outline-none placeholder:text-ink-3"
            />
          </label>
        }
      />

      {adding ? (
        <div className="flex flex-none items-end gap-2 rounded-[10px] border border-solid border-line bg-surface-2 p-3">
          <label className="flex min-w-0 flex-[2] flex-col gap-1">
            <span className="text-[9.5px] text-ink-3">流地址</span>
            <input
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              placeholder="https://example.com/live.m3u8"
              className="h-7 rounded-md border border-solid border-line bg-surface px-2 text-[10.5px] text-ink outline-none focus:border-accent"
            />
          </label>
          <label className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="text-[9.5px] text-ink-3">名称（可空）</span>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="例如：城市夜跑电台"
              className="h-7 rounded-md border border-solid border-line bg-surface px-2 text-[10.5px] text-ink outline-none focus:border-accent"
            />
          </label>
          <button className="btn-solid" disabled={busy} onClick={() => void submit()}>
            {busy ? '正在添加…' : '添加'}
          </button>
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
            icon="i-radio"
            title="还没有电台"
            description="点右上角「添加电台」，填一条 HLS 或 MP3 流地址就能听。直播流没有时长，进度条会一直走。"
          />
        }
      />
    </div>
  )
}
