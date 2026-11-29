import { useCallback, useEffect, useMemo, useState } from 'react'
import type { MouseEvent } from 'react'
import type { Song as ServerSong } from '@shared/types'
import { getSongs } from '@/api/endpoints'
import { songToRow } from '@/lib/song-row'
import { useAuth } from '@/state/useAuth'
import { usePlayer } from '@/state/usePlayer'
import { usePlaylists, regularPlaylists } from '@/state/usePlaylists'
import { useSearch } from '@/state/useSearch'
import { LibraryList } from './LibraryCore'
import { Icon } from './ui/Icon'
import { toast } from '@/state/useToasts'

/* 与曲库/收藏/最近播放共用同一套内容壳、滚动与 1280px 护栏（样式挂在 .content 上） */
const LIST_CONTENT = 'content on gap-3.5 min-h-full relative'
const PAGE_SCROLL = 'flex-1 flex flex-col gap-3.5 relative'
const VHEAD = 'vhead items-end flex flex-none gap-4 justify-between'
const V_TITLE = 'vh-title text-ink text-[16px] font-bold tracking-[.2px]'
const V_SUB = 'vh-sub text-ink-3 text-[10.5px] mt-[3px]'
const LNK =
  'lnk [&_.icon]:h-3 items-center text-ink-2 flex duration-[120ms] text-[10.5px] gap-[5px] hover:bg-surface-2 hover:text-ink px-[7px] py-[3px] rounded-[5px] transition-all whitespace-nowrap'
const STATE_BOX =
  'search-state [&_.icon]:h-7 [&_.icon]:w-7 [&_b]:text-ink-2 [&_b]:text-[12px] [&_b]:font-semibold [&_span]:text-ink-3 [&_span]:text-[10px] items-center text-ink-3 flex flex-1 flex-col gap-[7px] justify-center py-16'
const SECTION_TITLE = 'text-ink text-[12px] font-semibold tracking-[.2px]'

type LoadState = 'idle' | 'loading' | 'done' | 'error'

/**
 * 标题栏搜索的结果页。
 *
 * 歌曲走后端 /songs?keyword= 真接口；歌单数量有限，直接对 usePlaylists 的缓存做
 * 名称/描述匹配（后端没有歌单搜索接口）。两个来源合并展示：有条目的分区才出现，
 * 都没有才落到「无结果」态。关键词由 useSearch.query 驱动，输入草稿不参与请求。
 */
export function SearchPane({
  active = true,
  onBack,
  onOpenPlaylist
}: {
  active?: boolean
  onBack: () => void
  onOpenPlaylist: (id: number) => void
}) {
  const query = useSearch((s) => s.query)
  const client = useAuth((s) => (s.status === 'authenticated' ? s.client : null))
  const playlists = usePlaylists((s) => s.playlists)
  const favoriteIds = usePlaylists((s) => s.favoriteIds)

  const [state, setState] = useState<LoadState>('idle')
  const [songs, setSongs] = useState<ServerSong[]>([])
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [current, setCurrent] = useState<string | null>(null)

  useEffect(() => {
    if (!active) return
    if (!query) {
      setState('idle')
      setSongs([])
      setError('')
      return
    }
    if (!client) {
      setState('error')
      setSongs([])
      setError('未连接服务器，请先连接曲库')
      return
    }
    let cancelled = false
    setState('loading')
    setError('')
    getSongs(client, { keyword: query, limit: 500 })
      .then((res) => {
        if (cancelled) return
        setSongs(res.songs)
        setState('done')
      })
      .catch((e: unknown) => {
        if (cancelled) return
        setSongs([])
        setError(e instanceof Error ? e.message : '搜索失败，请重试')
        setState('error')
      })
    return () => {
      // 换词/重试/卸载时作废旧响应，避免慢请求覆盖新结果
      cancelled = true
    }
  }, [active, client, query, attempt])

  const reload = useCallback(() => setAttempt((n) => n + 1), [])
  const rows = useMemo(() => songs.map(songToRow), [songs])
  const favs = useMemo(() => new Set(Array.from(favoriteIds, String)), [favoriteIds])
  const matchedPlaylists = useMemo(() => {
    const k = query.trim().toLowerCase()
    if (!k) return []
    return regularPlaylists(playlists).filter((p) =>
      [p.name, p.description].some((v) => (v ?? '').toLowerCase().includes(k))
    )
  }, [playlists, query])

  const playSong = (id: string) => {
    const index = songs.findIndex((s) => String(s.id) === id)
    if (index < 0 || !query) return
    void usePlayer.getState().playSongs(songs, index, { type: 'search', key: query })
  }
  const toggleFav = (id: string) => {
    const songId = Number(id)
    void usePlaylists
      .getState()
      .setFavorite(songId, !favoriteIds.has(songId))
      .catch((e: unknown) => toast(e instanceof Error ? e.message : '收藏失败'))
  }
  const onSelect = (id: string, _e: MouseEvent<HTMLElement>) => setCurrent(id)

  const loading = state === 'loading'
  const noResult = state === 'done' && rows.length === 0 && matchedPlaylists.length === 0

  return (
    <div className={LIST_CONTENT} data-pane="search">
      <div className={PAGE_SCROLL}>
        <div className={VHEAD}>
          <div className="min-w-0">
            <div className={V_TITLE}>搜索结果</div>
            <div className={V_SUB}>
              {query ? (
                <span className="block max-w-[520px] truncate">关键词「{query}」</span>
              ) : (
                '在标题栏输入关键词开始搜索'
              )}
            </div>
          </div>
          <button className={LNK} onClick={onBack}>
            <Icon name="i-back" />
            返回上一页
          </button>
        </div>

        {!query ? (
          <div className={STATE_BOX} aria-live="polite">
            <Icon name="i-search" />
            <b>输入关键词开始搜索</b>
            <span>可搜索歌曲、歌手与歌单</span>
          </div>
        ) : loading ? (
          <div className={STATE_BOX} aria-live="polite" aria-busy="true">
            <Icon name="i-refresh" className="animate-spin" />
            <b>正在搜索…</b>
            <span>关键词：{query}</span>
          </div>
        ) : state === 'error' ? (
          <div className={STATE_BOX} role="alert">
            <Icon name="i-alert" />
            <b>搜索失败</b>
            <span>{error}</span>
            <button className="btn-solid mt-1" onClick={reload}>
              重试
            </button>
          </div>
        ) : noResult ? (
          <div className={STATE_BOX} aria-live="polite">
            <Icon name="i-search" />
            <b>没有找到相关结果</b>
            <span>换个关键词试试，例如歌名、歌手或歌单名</span>
          </div>
        ) : (
          <div className="flex min-w-0 flex-col gap-4" aria-live="polite">
            {matchedPlaylists.length ? (
              <section className="flex min-w-0 flex-col gap-2">
                <div className={SECTION_TITLE}>相关歌单 · {matchedPlaylists.length}</div>
                <div className="grid grid-cols-[repeat(auto-fill,160px)] gap-3">
                  {matchedPlaylists.map((p) => (
                    <button
                      key={p.id}
                      className="items-center bg-surface-2 text-ink-2 flex gap-2 px-2 py-2 rounded-lg text-left text-[11px] transition-colors hover:bg-accent-soft hover:text-accent"
                      onClick={() => onOpenPlaylist(p.id)}
                      title={p.description || p.name}
                    >
                      <Icon name="i-list-music" className="h-3.5 w-3.5" />
                      <span className="min-w-0 flex-1 truncate">{p.name}</span>
                    </button>
                  ))}
                </div>
              </section>
            ) : null}

            {rows.length ? (
              <section className="flex min-w-0 flex-col gap-2">
                <div className={SECTION_TITLE}>
                  歌曲 · {rows.length}
                  {songs.length > rows.length ? `（仅显示前 ${rows.length} 首）` : ''}
                </div>
                <LibraryList
                  flow
                  songs={rows}
                  view="list"
                  current={current}
                  selected={null}
                  withSrc
                  withTime
                  withAct
                  favs={favs}
                  locLabel="服务器"
                  onSelect={onSelect}
                  onPlay={playSong}
                  onFav={toggleFav}
                />
              </section>
            ) : null}
          </div>
        )}
      </div>
    </div>
  )
}
