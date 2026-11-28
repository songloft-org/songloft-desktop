import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { Song as ServerSong, LibraryStats, SongFacet } from '@shared/types'
import { getFacets, getLibraryStats, getSongs } from '@/api/endpoints'
import { gradOf } from '@/lib/grad-of'
import { mapLimit } from '@/lib/concurrency'
import { markFresh, useStaleReload } from '@/lib/stale'
import { formatRelative } from '@/lib/format'
import { useAuth } from '@/state/useAuth'
import { usePlayer } from '@/state/usePlayer'
import { usePlaylists, regularPlaylists } from '@/state/usePlaylists'
import { useSettings } from '@/state/useSettings'
import { Icon } from './ui/Icon'
import { CoverImg } from './ui/CoverImg'

const SECTION_HEAD =
  'sec-head [&_.link:hover]:text-accent [&_.link]:text-ink-3 [&_.link]:text-[10px] [&_b]:text-ink [&_b]:text-[11.5px] [&_b]:font-semibold items-baseline flex justify-between mb-2'
const MINIROW =
  'minirow [&.cur_.mt]:text-accent [&.cur_.mt]:font-semibold [&_.ma]:text-ink-3 [&_.ma]:min-w-0 [&_.ma]:flex-1 [&_.ma]:text-[9.5px] [&_.ma]:truncate [&_.mt]:text-ink-2 [&_.mt]:max-w-[62%] [&_.mt]:min-w-0 [&_.mt]:flex-none [&_.mt]:truncate [&_.mt]:text-[10.5px] [&_.mart]:flex-none [&_.mart]:h-5 [&_.mart]:rounded [&_.mart]:w-5 items-center flex gap-2 h-[27px] cursor-pointer rounded-[5px] px-1.5 hover:bg-surface-2'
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
  const client = useAuth((s) => (s.status === 'authenticated' ? s.client : null))
  const recentIds = useSettings((s) => s.settings.recentSongIds)
  const favoriteIds = usePlaylists((s) => s.favoriteIds)
  const playlists = usePlaylists((s) => s.playlists)
  const queueSong = usePlayer((s) => s.currentSong())

  // ── 最近播放（与 RecentPane 同源：本机偏好 recentSongIds → 反查详情，首页只取前 6）──
  const idsKey = useMemo(() => recentIds.slice(0, 6).join(','), [recentIds])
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

  // ── 最近加入（GET /songs?sort=added_at&order=desc，按专辑去重取 4 张卡）──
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
        if (albums.length >= 4) break
      }
      markFresh('home:added')
      setRecentAdded(albums)
    })
  }, [client])
  useEffect(() => {
    loadHomeAdded()
  }, [loadHomeAdded])
  // ── 曲库统计（页头小字；宽屏档还会用到瓦片，见下方 statsTile）──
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
    { key: 'home:artists', reload: () => loadHomeArtists() }
  ])

  const playRecent = (id: string) => {
    const idx = recent.findIndex((s) => String(s.id) === id)
    if (idx < 0) return
    void usePlayer.getState().playSongs(recent, idx, { type: 'recent', key: 'home' })
  }

  const plCount = regularPlaylists(playlists).length
  const favCount = authStatus === 'authenticated' ? favoriteIds.size : 0
  const statSub =
    stats === null
      ? authStatus === 'authenticated'
        ? '正在读取曲库统计…'
        : '连接服务器后，这里会显示你的曲库概览'
      : `本地歌曲 ${stats.total_songs} · 歌单 ${plCount} · 收藏 ${favCount} · 累计收听 ${listenDuration(stats.total_duration)}`

  return (
    <div
      className="content home on [&.home]:flex-col gap-3.5 [&[data-gview='grid']_.lt]:hidden [&[data-gview='grid']_.sgv]:flex [&_.sgv]:hidden flex-1 overflow-hidden relative"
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

      <div className="home-cols grid flex-1 grid-cols-[1fr_300px] items-start gap-5.5 min-h-0 overflow-hidden">
        {/* ── 核心 1：我的歌单（大封面卡网格，页面第一视觉块）── */}
        <section className="hsec flex min-w-0 flex-col overflow-hidden">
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
                onClick={() => onNavigate?.('playlists')}
              >
                ＋ 新建
              </button>
            </div>
            <button className="link cursor-pointer" onClick={() => onNavigate?.('playlists')}>
              全部
            </button>
          </div>
          <div className="pl-grid grid grid-cols-4 gap-x-3 gap-y-3.5 min-w-0">
            {sortedPls.slice(0, 7).map((p) => (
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
                </div>
                <b className="mt-1.5 block truncate text-[11px] font-semibold text-ink">{p.name}</b>
                <span className="block truncate text-[9.5px] text-ink-3">
                  {p.song_count} 首 · {formatRelative(p.updated_at)}
                </span>
              </div>
            ))}
            {/* 新建歌单：与卡片同形的虚线位 */}
            <div
              className="plcard min-w-0 cursor-pointer"
              onClick={() => onNavigate?.('playlists')}
            >
              <div className="grid aspect-square place-items-center rounded-[10px] border-[1.5px] border-dashed border-line text-[16px] text-ink-3 transition-all duration-150 hover:border-accent hover:text-accent">
                ＋
              </div>
              <b className="mt-1.5 block text-[11px] font-medium text-ink-3">新建歌单</b>
              <span className="block text-[9.5px] text-ink-3">去歌单页创建</span>
            </div>
            {sortedPls.length === 0 ? (
              <div className="col-span-3 self-center px-1 text-[10px] leading-[1.7] text-ink-3">
                {authStatus === 'authenticated'
                  ? '还没有歌单。点「＋ 新建」建第一个歌单，把常听的歌归到一起。'
                  : '连接服务器后可以创建歌单。'}
              </div>
            ) : null}
          </div>
        </section>

        {/* ── 核心 2 + 次级内容（右栏纵队）── */}
        <section className="hsec flex min-w-0 flex-col overflow-hidden">
          <div className={SECTION_HEAD}>
            <b>常听歌手</b>
            <button className="link cursor-pointer" onClick={() => onNavigate?.('library')}>
              全部歌手
            </button>
          </div>
          <div className="ar-grid grid grid-cols-3 gap-x-2 gap-y-3">
            {artists.slice(0, 5).map((f) => (
              <div
                key={f.value}
                className="arcell min-w-0 cursor-pointer text-center"
                title={`${f.value} · ${f.count} 首`}
                onClick={() => onNavigate?.('library')}
              >
                <div
                  className={`relative mx-auto grid h-[58px] w-[58px] place-items-center overflow-hidden rounded-full shadow-[0_2px_8px_rgba(40,35,80,.18)] ${
                    f.cover_url ? 'bg-surface-2' : gradOf(f.value)
                  }`}
                >
                  {f.cover_url ? (
                    <CoverImg raw={f.cover_url} width={128} />
                  ) : (
                    <span className="text-[17px] font-semibold text-white">
                      {f.value.charAt(0).toUpperCase()}
                    </span>
                  )}
                  <span className="absolute bottom-0 right-0 grid h-4 min-w-4 place-items-center rounded-full border border-line bg-surface px-1 text-[8.5px] font-semibold tabular-nums text-ink-2">
                    {f.count}
                  </span>
                </div>
                <span className="mt-1 block truncate text-[10px] text-ink-2">{f.value}</span>
              </div>
            ))}
            <div
              className="arcell min-w-0 cursor-pointer text-center"
              onClick={() => onNavigate?.('library')}
            >
              <div className="mx-auto grid h-[58px] w-[58px] place-items-center rounded-full border-[1.5px] border-dashed border-line bg-surface-2 text-[14px] text-ink-3">
                ⋯
              </div>
              <span className="mt-1 block truncate text-[10px] text-ink-2">全部歌手</span>
            </div>
            {artists.length === 0 ? (
              <div className="col-span-3 px-1 py-2 text-[10px] leading-[1.7] text-ink-3">
                {authStatus === 'authenticated'
                  ? '曲库里还没有歌手信息'
                  : '连接服务器后这里会显示常听歌手'}
              </div>
            ) : null}
          </div>

          <div className={`${SECTION_HEAD} mt-4`}>
            <b>最近播放</b>
            <button className="link cursor-pointer" onClick={() => onNavigate?.('recent')}>
              查看全部
            </button>
          </div>
          <div className="flex flex-col gap-px overflow-hidden">
            {recent.slice(0, 4).map((s) => {
              const cur = queueSong ? String(queueSong.id) === String(s.id) : false
              return (
                <div
                  key={s.id}
                  className={`${MINIROW}${cur ? ' cur' : ''}`}
                  onClick={() => playRecent(String(s.id))}
                >
                  <span className={`mart ${gradOf(s.title)}`}></span>
                  <span className="mt">{s.title}</span>
                  <span className="ma">{s.artist || ''}</span>
                </div>
              )
            })}
            {recent.length === 0 ? (
              <div className="px-1.5 py-2 text-[10px] text-ink-3">
                {authStatus === 'authenticated' ? '还没有播放记录' : '连接服务器后开始播放'}
              </div>
            ) : null}
          </div>

          <div className={`${SECTION_HEAD} mt-4`}>
            <b>最近加入</b>
            <button className="link cursor-pointer" onClick={() => onNavigate?.('library')}>
              本地曲库
            </button>
          </div>
          <div className="flex flex-col overflow-hidden">
            {recentAdded.slice(0, 2).map((s) => (
              <div
                key={s.id}
                className="albmini flex cursor-pointer items-center gap-2.5 py-[5px]"
                onClick={() => onNavigate?.('library')}
              >
                <div
                  className={`relative h-[42px] w-[42px] flex-none overflow-hidden rounded-[7px] shadow-[0_3px_10px_rgba(40,35,80,.1)] ${
                    s.cover_url || s.source_cover_url ? 'bg-surface-2' : gradOf(s.album || s.title)
                  }`}
                >
                  {s.cover_url || s.source_cover_url ? (
                    <CoverImg raw={s.cover_url || s.source_cover_url} width={128} />
                  ) : (
                    <span className="grid h-full place-items-center text-[rgba(255,255,255,.85)] [&_.icon]:h-3.5 [&_.icon]:w-3.5">
                      <Icon name="i-disc" />
                    </span>
                  )}
                </div>
                <div className="m min-w-0">
                  <b className="block truncate text-[10.5px] text-ink">{s.album || s.title}</b>
                  <span className="mt-px block truncate text-[9.5px] text-ink-3">
                    {s.artist || ''}
                  </span>
                </div>
              </div>
            ))}
            {recentAdded.length === 0 ? (
              <div className="px-1.5 py-2 text-[10px] text-ink-3">曲库还没有内容</div>
            ) : null}
          </div>
        </section>
      </div>
    </div>
  )
}
