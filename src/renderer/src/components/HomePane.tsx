import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { Song as ServerSong, LibraryStats, SongFacet } from '@shared/types'
import {
  getFacets,
  getLibraryStats,
  getPlaylistSongs,
  getRandomSongs,
  getSongs
} from '@/api/endpoints'
import { gradOf } from '@/lib/grad-of'
import { mapLimit } from '@/lib/concurrency'
import { markFresh, useStaleReload } from '@/lib/stale'
import { formatRelative } from '@/lib/format'
import { useAuth } from '@/state/useAuth'
import { usePlaylistCreate } from '@/state/usePlaylistCreate'
import { usePlayer } from '@/state/usePlayer'
import { FAVORITE_PLAYLIST_ID, usePlaylists, regularPlaylists } from '@/state/usePlaylists'
import { useSettings } from '@/state/useSettings'
import { Icon } from './ui/Icon'
import { CoverImg } from './ui/CoverImg'

const SECTION_HEAD =
  'sec-head flex-none [&_.link:hover]:text-accent [&_.link]:text-ink-3 [&_.link]:text-[10px] [&_b]:text-ink [&_b]:text-[11.5px] [&_b]:font-semibold items-baseline flex justify-between mb-2'
const SEG_BTN =
  'sgb [&.on]:bg-surface [&.on]:text-ink [&.on]:font-semibold [&.on]:shadow-[0_1px_3px_rgba(40,35,80,.12)] [&:not(.on):hover]:text-accent cursor-pointer text-ink-3 text-[9.5px] px-2 py-[2.5px] rounded-[10px] transition-all'

/** 歌单排序口径：记忆在 localStorage，跨会话沿用 */
type PlSort = 'updated' | 'name' | 'count'
const PL_SORT_KEY = 'home:pl-sort'
const PL_SORTS: Array<{ id: PlSort; label: string }> = [
  { id: 'updated', label: '最近更新' },
  { id: 'name', label: '名称' },
  { id: 'count', label: '首曲数' }
]
function readPlSort(): PlSort {
  try {
    const v = localStorage.getItem(PL_SORT_KEY)
    if (v === 'name' || v === 'count') return v
  } catch {
    /* localStorage 不可用（禁存储等）：用默认口径 */
  }
  return 'updated'
}

/** 累计收听时长：一小时以上给小时（一位小数），否则给分钟 */
function listenDuration(seconds: number): string {
  if (seconds >= 3600) return `${(seconds / 3600).toFixed(1)}h`
  if (seconds >= 60) return `${Math.round(seconds / 60)} 分钟`
  return '0 分钟'
}

export function HomePane({
  active = true,
  onRandom,
  onNavigate,
  onOpenPlaylist
}: {
  active?: boolean
  onRandom: () => void
  /** 区头链接跳转（App 的 setPane；不传就只是摆设） */
  onNavigate?: (pane: 'liked' | 'recent' | 'playlists' | 'library') => void
  /** 歌单卡点击 → 打开歌单详情（App 的 openPlaylist） */
  onOpenPlaylist?: (id: number) => void
}) {
  const authStatus = useAuth((s) => s.status)
  const openCreate = usePlaylistCreate((s) => s.openCreate)
  const client = useAuth((s) => (s.status === 'authenticated' ? s.client : null))
  const recentIds = useSettings((s) => s.settings.recentSongIds)
  const favoriteIds = usePlaylists((s) => s.favoriteIds)
  const playlists = usePlaylists((s) => s.playlists)

  // ── 最近播放（与 RecentPane 同源：本机偏好 recentSongIds → 反查详情）──
  const idsKey = useMemo(() => recentIds.slice(0, 10).join(','), [recentIds])
  const [recent, setRecent] = useState<ServerSong[]>([])
  const recentReqRef = useRef(0)
  const loadHomeRecent = useCallback(() => {
    if (!client || !idsKey) {
      setRecent([])
      return
    }
    const token = ++recentReqRef.current
    const ids = idsKey.split(',')
    mapLimit(ids, 8, (id) => client.request<ServerSong>(`/songs/${id}`).catch(() => null)).then(
      (songs) => {
        if (token !== recentReqRef.current) return
        markFresh('home:recent')
        setRecent(songs.filter((s): s is ServerSong => s !== null))
      }
    )
  }, [client, idsKey])
  useEffect(() => {
    loadHomeRecent()
  }, [loadHomeRecent])

  // ── 最近加入（GET /songs?sort=added_at&order=desc，按专辑去重）──
  const [recentAdded, setRecentAdded] = useState<ServerSong[]>([])
  const addedReqRef = useRef(0)
  const loadHomeAdded = useCallback(() => {
    if (!client) {
      setRecentAdded([])
      return
    }
    const token = ++addedReqRef.current
    getSongs(client, { sort: 'added_at', order: 'desc', limit: 50 }).then((res) => {
      if (token !== addedReqRef.current) return
      const seen = new Set<string>()
      const albums: ServerSong[] = []
      for (const s of res.songs) {
        const key = s.album || s.title // 无专辑信息的歌用歌名自己占一张卡
        if (seen.has(key)) continue
        seen.add(key)
        albums.push(s)
        if (albums.length >= 6) break
      }
      markFresh('home:added')
      setRecentAdded(albums)
    })
  }, [client])
  useEffect(() => {
    loadHomeAdded()
  }, [loadHomeAdded])

  // ── 曲库统计（页头小字；宽屏档还铺成瓦片）──
  const [stats, setStats] = useState<LibraryStats | null>(null)
  const statsReqRef = useRef(0)
  const loadHomeStats = useCallback(() => {
    if (!client) {
      setStats(null)
      return
    }
    const token = ++statsReqRef.current
    getLibraryStats(client)
      .then((res) => {
        if (token !== statsReqRef.current) return
        markFresh('home:stats')
        setStats(res)
      })
      .catch(() => {})
  }, [client])
  useEffect(() => {
    loadHomeStats()
  }, [loadHomeStats])

  // ── 常听歌手（曲库聚合 /songs/facets?field=artist，按曲目数排）──
  const [artists, setArtists] = useState<SongFacet[]>([])
  const artistsReqRef = useRef(0)
  const loadHomeArtists = useCallback(() => {
    if (!client) {
      setArtists([])
      return
    }
    const token = ++artistsReqRef.current
    getFacets(client, 'artist', { sort: 'count', order: 'desc', limit: 10 })
      .then((res) => {
        if (token !== artistsReqRef.current) return
        markFresh('home:artists')
        setArtists(res.facets.filter((f) => f.value))
      })
      .catch(() => {})
  }, [client])
  useEffect(() => {
    loadHomeArtists()
  }, [loadHomeArtists])

  // 档位机制已删（单列上下结构不分支）：收藏与随机的条数给足一屏横带
  const FAV_LIMIT = 10
  const [favSongs, setFavSongs] = useState<ServerSong[]>([])
  const favsReqRef = useRef(0)
  const loadHomeFavs = useCallback(() => {
    if (!client) {
      setFavSongs([])
      return
    }
    const token = ++favsReqRef.current
    getPlaylistSongs(client, FAVORITE_PLAYLIST_ID, { limit: 500 })
      .then((res) => {
        if (token !== favsReqRef.current) return
        markFresh('home:favs')
        setFavSongs(res.songs.slice(0, FAV_LIMIT))
      })
      .catch(() => {})
  }, [client, FAV_LIMIT])
  useEffect(() => {
    loadHomeFavs()
  }, [loadHomeFavs])

  // ── 随便听听（/songs/random 一小批，「换一批」重拉；整批作为播放队列）──
  const RAND_LIMIT = 10
  const [randSongs, setRandSongs] = useState<ServerSong[]>([])
  const randReqRef = useRef(0)
  const loadHomeRandom = useCallback(() => {
    if (!client) {
      setRandSongs([])
      return
    }
    const token = ++randReqRef.current
    getRandomSongs(client, { limit: RAND_LIMIT })
      .then((res) => {
        if (token !== randReqRef.current) return
        setRandSongs(res.songs)
      })
      .catch(() => {})
  }, [client, RAND_LIMIT])
  useEffect(() => {
    loadHomeRandom()
  }, [loadHomeRandom])

  // ── 我的歌单排序（localStorage 记忆）：先按所选口径稳定排序，再把置顶稳定提到最前 ──
  const [plSort, setPlSortState] = useState<PlSort>(readPlSort)
  const setPlSort = (s: PlSort) => {
    setPlSortState(s)
    try {
      localStorage.setItem(PL_SORT_KEY, s)
    } catch {
      /* 写不进去就只记忆本次会话 */
    }
  }
  const sortedPls = useMemo(() => {
    const bySort = [...regularPlaylists(playlists)].sort((a, b) => {
      if (plSort === 'name') return a.name.localeCompare(b.name, 'zh')
      if (plSort === 'count') return b.song_count - a.song_count
      return (b.updated_at || '').localeCompare(a.updated_at || '')
    })
    return [...bySort].sort((a, b) => Number(!!b.pinned_at) - Number(!!a.pinned_at))
  }, [playlists, plSort])

  // 页面保活后的切回：首页数据过期才静默重拉（首页没有刷新钮，切回即兜底）
  useStaleReload(active, [
    { key: 'home:recent', reload: () => loadHomeRecent() },
    { key: 'home:added', reload: () => loadHomeAdded() },
    { key: 'home:stats', reload: () => loadHomeStats() },
    { key: 'home:artists', reload: () => loadHomeArtists() },
    { key: 'home:favs', reload: () => loadHomeFavs() },
    { key: 'home:rand', reload: () => loadHomeRandom() }
  ])

  const playRecent = (id: string) => {
    const idx = recent.findIndex((s) => String(s.id) === id)
    if (idx < 0) return
    void usePlayer.getState().playSongs(recent, idx, { type: 'recent', key: 'home' })
  }

  /** 收藏行起播：整份收藏的前 N 条为队列，上下文与 LikedPane 同口径 */
  const playFav = (id: string) => {
    const idx = favSongs.findIndex((s) => String(s.id) === id)
    if (idx < 0) return
    void usePlayer.getState().playSongs(favSongs, idx, { type: 'liked', key: 'favorite' })
  }

  /** 随便听听点卡：这一批随机歌就是队列（上下文 random，与页头随机播放同口径） */
  const playRand = (id: string) => {
    const idx = randSongs.findIndex((s) => String(s.id) === id)
    if (idx < 0) return
    void usePlayer.getState().playSongs(randSongs, idx, { type: 'random', key: 'shuffle' })
  }

  /** 歌单卡 hover ▶：拉整单歌曲起播（与歌单详情同一 PlaybackContext 口径） */
  const playPlaylist = (id: number) => {
    if (!client) return
    getPlaylistSongs(client, id, { limit: 500 })
      .then((res) => {
        if (res.songs.length > 0) {
          void usePlayer.getState().playSongs(res.songs, 0, { type: 'playlist', key: String(id) })
        }
      })
      .catch(() => {})
  }

  const plCount = regularPlaylists(playlists).length
  const favCount = authStatus === 'authenticated' ? favoriteIds.size : 0
  const statSub =
    stats === null
      ? authStatus === 'authenticated'
        ? '正在读取曲库统计…'
        : '连接服务器后，这里会显示你的曲库概览'
      : `本地歌曲 ${stats.total_songs} · 歌单 ${plCount} · 收藏 ${favCount} · 累计收听 ${listenDuration(stats.total_duration)}`

  // 歌单卡固定宽度（auto-fill 定宽列，卡片不随窗口缩放）；条数给足两行上限
  const plLimit = 12

  /* ── 共用渲染片段（compact / wide 两态复用，只换容器与数量）────────────── */

  const playlistHead = (
    <div
      className={`${SECTION_HEAD} [&_.cnt]:ml-1 [&_.cnt]:text-[9.5px] [&_.cnt]:text-ink-3 [&>div]:flex [&>div]:items-center [&>div]:gap-1`}
    >
      <div>
        <b>我的歌单</b>
        <span className="cnt">{sortedPls.length}</span>
        <div className="ml-2.5 flex items-center gap-0.5 rounded-[12px] border border-line border-solid bg-surface-2 p-[1.5px]">
          {PL_SORTS.map((s) => (
            <button
              key={s.id}
              className={`${SEG_BTN}${plSort === s.id ? ' on' : ''}`}
              onClick={() => setPlSort(s.id)}
            >
              {s.label}
            </button>
          ))}
        </div>
        <button
          className="cursor-pointer rounded-[12px] bg-accent-soft px-2.5 py-[3px] text-[10px] text-accent transition-all hover:bg-accent hover:text-white"
          onClick={openCreate}
        >
          ＋ 新建
        </button>
      </div>
      <button className="link cursor-pointer" onClick={() => onNavigate?.('playlists')}>
        全部
      </button>
    </div>
  )

  const plCards = (limit: number) => (
    <>
      {sortedPls.slice(0, limit).map((p) => (
        <div
          key={p.id}
          className="plcard group min-w-0 cursor-pointer"
          title={p.description || p.name}
          onClick={() => onOpenPlaylist?.(p.id)}
        >
          <div
            className={`pl-cv relative aspect-square overflow-hidden rounded-[10px] shadow-[0_3px_10px_rgba(40,35,80,.1)] transition-all duration-150 group-hover:shadow-[0_6px_16px_rgba(40,35,80,.18)] ${
              p.cover_url ? 'bg-surface-2' : gradOf(p.name)
            }`}
          >
            {p.cover_url ? (
              <CoverImg raw={p.cover_url} width={256} />
            ) : (
              <span className="grid h-full place-items-center text-[rgba(255,255,255,.9)] [&_.icon]:h-5 [&_.icon]:w-5">
                <Icon name="i-list-music" />
              </span>
            )}
            <button
              className="pl-play absolute bottom-2 right-2 grid h-7 w-7 place-items-center rounded-full bg-[rgba(255,255,255,.94)] text-accent opacity-0 shadow-[0_2px_8px_rgba(30,25,70,.28)] transition-all duration-150 group-hover:opacity-100 hover:scale-105 [&_.icon]:h-3 [&_.icon]:w-3 [&_.icon]:fill-current [&_.icon]:stroke-none"
              title="播放整个歌单"
              onClick={(e) => {
                e.stopPropagation()
                playPlaylist(p.id)
              }}
            >
              <Icon name="i-play" />
            </button>
          </div>
          <b className="mt-1.5 block truncate text-[11px] font-semibold text-ink">{p.name}</b>
          <span className="block truncate text-[9.5px] text-ink-3">
            {p.song_count} 首 · {formatRelative(p.updated_at)}
          </span>
        </div>
      ))}
      {/* 新建歌单：与卡片同形的虚线位 —— 点开全局创建弹窗（不再绕道歌单页） */}
      <div className="plcard min-w-0 cursor-pointer" onClick={openCreate}>
        <div className="grid aspect-square place-items-center rounded-[10px] border-[1.5px] border-dashed border-line text-[16px] text-ink-3 transition-all duration-150 hover:border-accent hover:text-accent">
          ＋
        </div>
        <b className="mt-1.5 block text-[11px] font-medium text-ink-3">新建歌单</b>
        <span className="block text-[9.5px] text-ink-3">起个名就行</span>
      </div>
      {sortedPls.length === 0 ? (
        <div className="self-center px-1 text-[10px] leading-[1.7] text-ink-3">
          {authStatus === 'authenticated'
            ? '还没有歌单。点「＋ 新建」建第一个歌单，把常听的歌归到一起。'
            : '连接服务器后可以创建歌单。'}
        </div>
      ) : null}
    </>
  )

  const artistCell = (f: SongFacet, size: number) => (
    <div
      key={f.value}
      className="arcell min-w-0 flex-none cursor-pointer text-center"
      title={`${f.value} · ${f.count} 首`}
      onClick={() => onNavigate?.('library')}
    >
      <div
        className={`relative mx-auto grid place-items-center overflow-hidden rounded-full shadow-[0_2px_8px_rgba(40,35,80,.18)] ${
          size === 64 ? 'h-16 w-16' : 'h-[58px] w-[58px]'
        } ${f.cover_url ? 'bg-surface-2' : gradOf(f.value)}`}
      >
        {f.cover_url ? (
          <CoverImg raw={f.cover_url} width={128} />
        ) : (
          <span
            className={`font-semibold text-white ${size === 64 ? 'text-[19px]' : 'text-[17px]'}`}
          >
            {f.value.charAt(0).toUpperCase()}
          </span>
        )}
        <span className="absolute bottom-0 right-0 grid h-4 min-w-4 place-items-center rounded-full border border-line bg-surface px-1 text-[8.5px] font-semibold tabular-nums text-ink-2">
          {f.count}
        </span>
      </div>
      <span
        className={`mt-1 block truncate text-ink-2 ${size === 64 ? 'text-[10.5px]' : 'text-[10px]'}`}
      >
        {f.value}
      </span>
    </div>
  )

  const artistAllCell = (size: number) => (
    <div
      className="arcell min-w-0 flex-none cursor-pointer text-center"
      onClick={() => onNavigate?.('library')}
    >
      <div
        className={`mx-auto grid place-items-center rounded-full border-[1.5px] border-dashed border-line bg-surface-2 text-ink-3 ${
          size === 64 ? 'h-16 w-16 text-[15px]' : 'h-[58px] w-[58px] text-[14px]'
        }`}
      >
        ⋯
      </div>
      <span
        className={`mt-1 block truncate text-ink-2 ${size === 64 ? 'text-[10.5px]' : 'text-[10px]'}`}
      >
        全部歌手
      </span>
    </div>
  )

  /** 歌曲缩略卡横带：封面 + 歌名 + 歌手（随便听听 / 收藏 / 最近播放共用形态） */
  const songCards = (songs: ServerSong[], play: (id: string) => void, emptyText: string) => (
    <div className="flex flex-none flex-wrap gap-3.5">
      {songs.map((s) => (
        <div
          key={s.id}
          className="group w-[110px] min-w-0 flex-none cursor-pointer"
          title={`${s.title} · ${s.artist || ''}`}
          onClick={() => play(String(s.id))}
        >
          <div
            className={`relative aspect-square overflow-hidden rounded-[10px] shadow-[0_3px_10px_rgba(40,35,80,.1)] transition-all duration-150 group-hover:shadow-[0_6px_16px_rgba(40,35,80,.18)] ${
              s.cover_url || s.source_cover_url ? 'bg-surface-2' : gradOf(s.title)
            }`}
          >
            {s.cover_url || s.source_cover_url ? (
              <CoverImg raw={s.cover_url || s.source_cover_url} width={128} />
            ) : (
              <span className="grid h-full place-items-center text-[rgba(255,255,255,.85)] [&_.icon]:h-4 [&_.icon]:w-4">
                <Icon name="i-disc" />
              </span>
            )}
            <span className="absolute bottom-1.5 right-1.5 grid h-6 w-6 place-items-center rounded-full bg-[rgba(255,255,255,.94)] text-accent opacity-0 shadow-[0_2px_8px_rgba(30,25,70,.28)] transition-all duration-150 group-hover:opacity-100 [&_.icon]:h-2.5 [&_.icon]:w-2.5 [&_.icon]:fill-current [&_.icon]:stroke-none">
              <Icon name="i-play" />
            </span>
          </div>
          <b className="mt-1.5 block truncate text-[10.5px] font-semibold text-ink">{s.title}</b>
          <span className="block truncate text-[9.5px] text-ink-3">{s.artist || ''}</span>
        </div>
      ))}
      {songs.length === 0 ? (
        <div className="px-1 py-2 text-[10px] text-ink-3">{emptyText}</div>
      ) : null}
    </div>
  )

  /** 区头：标题 + 右侧动作位（查看全部 / 换一批） */
  const headWith = (title: string, action?: { label: string; onClick: () => void }) => (
    <div className={SECTION_HEAD}>
      <b>{title}</b>
      {action ? (
        <button className="link cursor-pointer" onClick={action.onClick}>
          {action.label}
        </button>
      ) : null}
    </div>
  )

  /** 最近加入：专辑缩略卡网格（封面 + 专辑名 + 歌手），点击进曲库 */
  const albumCards = () => (
    <div className="grid flex-none grid-cols-[repeat(auto-fill,140px)] gap-x-3.5 gap-y-3 min-w-0">
      {recentAdded.map((s) => (
        <div
          key={s.id}
          className="group min-w-0 cursor-pointer"
          title={`${s.album || s.title} · ${s.artist || ''}`}
          onClick={() => onNavigate?.('library')}
        >
          <div
            className={`relative aspect-square overflow-hidden rounded-[10px] shadow-[0_3px_10px_rgba(40,35,80,.1)] transition-all duration-150 group-hover:shadow-[0_6px_16px_rgba(40,35,80,.18)] ${
              s.cover_url || s.source_cover_url ? 'bg-surface-2' : gradOf(s.album || s.title)
            }`}
          >
            {s.cover_url || s.source_cover_url ? (
              <CoverImg raw={s.cover_url || s.source_cover_url} width={256} />
            ) : (
              <span className="grid h-full place-items-center text-[rgba(255,255,255,.85)] [&_.icon]:h-4 [&_.icon]:w-4">
                <Icon name="i-disc" />
              </span>
            )}
          </div>
          <b className="mt-1.5 block truncate text-[10.5px] font-semibold text-ink">
            {s.album || s.title}
          </b>
          <span className="block truncate text-[9.5px] text-ink-3">{s.artist || ''}</span>
        </div>
      ))}
      {recentAdded.length === 0 ? (
        <div className="px-1 py-2 text-[10px] text-ink-3">
          {authStatus === 'authenticated' ? '曲库还没有内容' : '连接服务器后这里会显示最新专辑'}
        </div>
      ) : null}
    </div>
  )

  const statTiles = stats ? (
    <div className="stgrid grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2">
      {[
        { v: String(stats.total_songs), l: '本地歌曲' },
        { v: String(stats.album_count), l: '专辑' },
        { v: String(favCount), l: '收藏' },
        { v: String(stats.artist_count), l: '歌手' },
        { v: listenDuration(stats.total_duration), l: '累计收听' }
      ].map((t) => (
        <div
          key={t.l}
          className="rounded-[9px] border border-line border-solid bg-surface-2 px-3 pb-2 pt-2.5"
        >
          <b className="block text-[16px] font-bold tabular-nums text-ink">{t.v}</b>
          <span className="mt-0.5 block text-[9.5px] text-ink-3">{t.l}</span>
        </div>
      ))}
      <button
        className="cursor-pointer rounded-[9px] border-[1.5px] border-dashed border-line text-[10.5px] text-accent transition-all hover:border-accent"
        onClick={() => onNavigate?.('library')}
      >
        打开曲库 →
      </button>
    </div>
  ) : (
    <div className="px-1 py-2 text-[10px] text-ink-3">正在读取曲库统计…</div>
  )

  return (
    <div
      className="content home on [&.home]:flex-col gap-3.5 [&[data-gview='grid']_.lt]:hidden [&[data-gview='grid']_.sgv]:flex [&_.sgv]:hidden flex-1 min-h-0 overflow-hidden relative"
      data-pane="home"
    >
      <div className="home-head items-baseline flex flex-none gap-2.5 justify-between">
        <div className="flex min-w-0 items-baseline gap-2.5">
          <b className="text-ink text-[17px] font-bold tracking-[.2px]">首页</b>
          <span className="text-ink-3 truncate text-[10.5px]">{statSub}</span>
        </div>
        <button
          className="btn-soft [&_.icon]:h-3 [&_.icon]:w-3 bg-accent items-center flex duration-[150ms] flex-none text-[10.5px] gap-1.5 text-white px-3 py-[5px] rounded-[14px] transition-all hover:bg-accent-strong border border-solid border-transparent shadow-[0_2px_6px_rgba(127,119,221,.3)]"
          onClick={onRandom}
        >
          <Icon name="i-shuffle" />
          随机播放
        </button>
      </div>

      {/* ── 单列上下结构：曲库概览 → 我的歌单 → 常听歌手 → 随便听听 → 收藏 → 最近播放 → 最近加入
          整页一个纵向滚动容器，各区块 flex-none 保持自然高度（不用 [&>*] 变体——
          Tailwind 扫描器不提取裸 >* 候选） ── */}
      <div className="flex min-h-0 flex-1 flex-col gap-[18px] overflow-y-auto overflow-x-hidden pr-0.5">
        <section data-sec="stats" className="flex min-w-0 flex-none flex-col">
          {headWith('曲库概览', { label: '打开曲库', onClick: () => onNavigate?.('library') })}
          {statTiles}
        </section>

        <section data-sec="playlists" className="flex min-w-0 flex-none flex-col">
          {playlistHead}
          <div className="pl-grid grid flex-none grid-cols-[repeat(auto-fill,160px)] gap-x-3 gap-y-3.5 min-w-0">
            {plCards(plLimit)}
          </div>
        </section>

        <section data-sec="artists" className="flex min-w-0 flex-none flex-col">
          <div className={SECTION_HEAD}>
            <b>常听歌手</b>
            <span className="text-[9.5px] text-ink-3">按曲库曲目数排序</span>
            <button className="link cursor-pointer" onClick={() => onNavigate?.('library')}>
              全部歌手
            </button>
          </div>
          <div data-artist-band className="flex flex-wrap items-start gap-6">
            {artists.slice(0, 10).map((f) => artistCell(f, 64))}
            {artistAllCell(64)}
            {artists.length === 0 ? (
              <div className="px-1 py-2 text-[10px] text-ink-3">
                {authStatus === 'authenticated'
                  ? '曲库里还没有歌手信息'
                  : '连接服务器后这里会显示常听歌手'}
              </div>
            ) : null}
          </div>
        </section>

        <section data-sec="rand" className="flex min-w-0 flex-none flex-col">
          {headWith('随便听听', { label: '换一批', onClick: () => loadHomeRandom() })}
          {songCards(
            randSongs,
            playRand,
            authStatus === 'authenticated' ? '曲库还没有内容' : '连接服务器后这里会推荐歌曲'
          )}
        </section>

        <section data-sec="favs" className="flex min-w-0 flex-none flex-col">
          {headWith('收藏的歌曲', { label: '查看全部', onClick: () => onNavigate?.('liked') })}
          {songCards(
            favSongs,
            playFav,
            authStatus === 'authenticated' ? '还没有收藏的歌曲' : '连接服务器后开始使用'
          )}
        </section>

        <section data-sec="recent" className="flex min-w-0 flex-none flex-col">
          {headWith('最近播放', { label: '查看全部', onClick: () => onNavigate?.('recent') })}
          {songCards(
            recent,
            playRecent,
            authStatus === 'authenticated' ? '还没有播放记录' : '连接服务器后开始播放'
          )}
        </section>

        <section data-sec="added" className="flex min-w-0 flex-none flex-col">
          {headWith('最近加入', { label: '本地曲库', onClick: () => onNavigate?.('library') })}
          {albumCards()}
        </section>
      </div>
    </div>
  )
}
