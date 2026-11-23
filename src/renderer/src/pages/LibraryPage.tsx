import { useCallback, useMemo, useState } from 'react'

import { LibrarySourceSwitch, type LibrarySource } from '@/components/LibrarySourceSwitch'
import { PageHeader } from '@/components/PageHeader'
import { SelectionBar } from '@/components/SelectionBar'
import { SongTable } from '@/components/SongTable'
import { openSongMenu } from '@/components/SongMenu'
import { EmptyState } from '@/components/EmptyState'
import { Icon } from '@/components/ui/Icon'
import { usePageActive } from '@/hooks/usePageActive'
import { useSelectAllShortcut } from '@/hooks/useSelectAllShortcut'
import { useSongList } from '@/hooks/useSongList'
import { useSongSelection } from '@/hooks/useSongSelection'
import type { Song, SongQuery, SongSortField, SongType } from '@shared/types'
import { usePlayer } from '@/state/usePlayer'
import { useUi } from '@/state/useUi'

const TYPES: { id: SongType | 'all'; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'local', label: '本地' },
  { id: 'remote', label: '网络' },
  { id: 'radio', label: '电台' }
]

const SORTS: { id: SongSortField; label: string }[] = [
  { id: 'added_at', label: '加入时间' },
  { id: 'title', label: '名称' },
  { id: 'artist', label: '歌手' },
  { id: 'album', label: '专辑' },
  { id: 'duration', label: '时长' }
]

/**
 * 曲库（服务器那一份）：类型筛选 + 关键词 + 排序 + 多选。
 *
 * ★ 这一页的每一样条件都必须活过「切走再切回」（页面槽常驻）：关键词、类型、排序、
 *   滚动位置、已加载的分页都是本地 state，不放进任何全局路由里。
 * ★ 全选的两层语义见 hooks/useSelectAllShortcut；这里只负责「手上这批」与「整份筛选」
 *   分别落到哪儿。
 */
export function LibraryPage() {
  const active = usePageActive()
  const player = usePlayer()
  const [keyword, setKeyword] = useState('')
  /** 原型的第一层来源：本地 / 服务器（电台是另一条路由） */
  const [source, setSource] = useState<LibrarySource>('server')
  const [type, setType] = useState<SongType | 'all'>('all')
  const [sort, setSort] = useState<SongSortField>('added_at')
  const [order, setOrder] = useState<'asc' | 'desc'>('desc')
  const selection = useSongSelection()
  const navigate = useUi((state) => state.navigate)

  const search = keyword.trim()
  // 「本地」那一档压过类型筛选：它本身就是「只看服务器磁盘上的文件」
  const query = useMemo<SongQuery>(
    () => ({
      type: source === 'local' ? 'local' : type,
      keyword: search || undefined,
      sort,
      order
    }),
    [source, type, search, sort, order]
  )
  const list = useSongList(query)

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

  /** 多选之后要「全部」时：整份筛选的 id 在手，先去后台把余下的拉完再播/入队 */
  const resolveAll = useCallback(async (): Promise<Song[]> => {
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
        title="曲库"
        subtitle={`${list.total} 首 · 按加入时间倒序`}
        actions={
          <>
            <LibrarySourceSwitch
              value={source}
              onChange={(next) => {
                if (next === 'radio') navigate({ name: 'radio' })
                else setSource(next)
              }}
            />
            <button className="btn-soft" onClick={() => list.refresh()}>
              <Icon name="i-refresh" className="h-3 w-3" />
              刷新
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
          <>
            <div className="flex flex-none items-center gap-0.5 rounded-[7px] border border-solid border-line bg-surface-2 p-0.5">
              {TYPES.map((item) => (
                <button
                  key={item.id}
                  className={`rounded-[5px] px-[9px] py-[3px] text-[10px] transition-colors ${
                    type === item.id
                      ? 'bg-surface font-semibold text-accent shadow-[0_1px_3px_rgba(0,0,0,.08)]'
                      : 'text-ink-3 hover:text-accent'
                  }`}
                  onClick={() => setType(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <label className="flex h-7 min-w-[160px] max-w-[280px] flex-1 items-center gap-1.5 rounded-md border border-solid border-line bg-surface px-2 text-ink-3">
              <Icon name="i-search" className="h-3 w-3" />
              <input
                value={keyword}
                onChange={(event) => setKeyword(event.target.value)}
                placeholder="在曲库里搜索标题、歌手、专辑"
                className="h-full min-w-0 flex-1 bg-transparent text-[10.5px] text-ink outline-none placeholder:text-ink-3"
              />
            </label>

            <select
              className="h-7 flex-none rounded-md border border-solid border-line bg-surface px-2 text-[10.5px] text-ink outline-none"
              value={sort}
              onChange={(event) => setSort(event.target.value as SongSortField)}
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
              <Icon name={order === 'asc' ? 'i-sort' : 'i-sort'} className="h-3 w-3" />
              {order === 'asc' ? '升序' : '降序'}
            </button>
            <button
              className="btn-soft sm"
              disabled={list.songs.length === 0}
              onClick={() => selection.selectLoaded(list.songs)}
            >
              全选本页
            </button>
          </>
        }
      />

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
            icon="i-library"
            title={search ? '没有匹配的歌曲' : '曲库还是空的'}
            description={
              search
                ? `「${search}」在${type === 'all' ? '整个曲库' : '当前类型'}里没有结果，换个关键词或清掉类型筛选试试。`
                : '去设置页配置扫描目录并重新扫描，曲库里有歌之后这里就会出现列表。'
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
