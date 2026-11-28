import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { Song as ServerSong, LibraryStats } from '@shared/types'
import { getLibraryStats, getSongs } from '@/api/endpoints'
import { gradOf } from '@/lib/grad-of'
import { mapLimit } from '@/lib/concurrency'
import { markFresh, useStaleReload } from '@/lib/stale'
import { rowDuration } from '@/lib/song-row'
import { useAuth } from '@/state/useAuth'
import { usePlayer } from '@/state/usePlayer'
import { usePlaylists, regularPlaylists } from '@/state/usePlaylists'
import { useSettings } from '@/state/useSettings'
import { Icon } from './ui/Icon'
import { CoverImg } from './ui/CoverImg'

const SECTION_HEAD =
  'sec-head [&_.link:hover]:text-accent [&_.link]:text-ink-3 [&_.link]:text-[10px] [&_b]:text-ink [&_b]:text-[11.5px] [&_b]:font-semibold items-baseline flex justify-between mb-2'
const ROW =
  '[&.cur]:bg-accent-soft [&.cur_.ra]:text-accent [&.cur_.rb]:text-accent [&.cur_.rt]:text-accent [&.cur_.rt]:font-semibold [&_.ra]:text-ink-3 [&_.ra]:flex-none [&_.ra]:text-[10px] [&_.ra]:overflow-hidden [&_.ra]:text-ellipsis [&_.ra]:whitespace-nowrap [&_.ra]:w-24 [&_.rb]:text-ink-3 [&_.rb]:flex-1 [&_.rb]:text-[10px] [&_.rb]:text-ellipsis [&_.rb]:min-w-0 [&_.rb]:overflow-hidden [&_.rb]:whitespace-nowrap [&_.rd]:text-ink-3 [&_.rd]:flex-none [&_.rd]:text-[9.5px] [&_.rd]:tabular-nums [&_.rd]:text-right [&_.rd]:w-6.5 [&_.rt]:text-ink-2 [&_.rt]:flex-[1.5] [&_.rt]:text-[11px] [&_.rt]:min-w-0 [&_.rt]:overflow-hidden [&_.rt]:text-ellipsis [&_.rt]:whitespace-nowrap items-center flex gap-[9px] h-7 hover:bg-surface-2 px-1.5 py-0 rounded-[5px] cursor-pointer'

/** 累计收听时长：一小时以上给小时（一位小数），否则给分钟 */
function listenDuration(seconds: number): string {
  if (seconds >= 3600) return `${(seconds / 3600).toFixed(1)}h`
  if (seconds >= 60) return `${Math.round(seconds / 60)} 分钟`
  return '0 分钟'
}

export function HomePane({
  active = true,
  onRandom,
  onNavigate
}: {
  active?: boolean
  onRandom: () => void
  /** 快捷卡 / 「查看全部」跳转（App 的 setPane；不传就只是摆设） */
  onNavigate?: (pane: 'liked' | 'recent' | 'playlists' | 'library') => void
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

  // 页面保活后的切回：首页数据过期才静默重拉（首页没有刷新钮，切回即兜底）
  useStaleReload(active, [
    { key: 'home:recent', reload: () => loadHomeRecent() },
    { key: 'home:added', reload: () => loadHomeAdded() },
    { key: 'home:stats', reload: () => loadHomeStats() }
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

      <div className="home-cols [align-items:start] grid flex-1 gap-5.5 grid-cols-[1fr_168px] min-h-0">
        <section className="hsec flex flex-col min-w-0">
          <div className={SECTION_HEAD}>
            <b>最近播放</b>
            <button className="link cursor-pointer" onClick={() => onNavigate?.('recent')}>
              查看全部
            </button>
          </div>
          <div className="rhead [&_.c-a]:flex-none [&_.c-a]:w-24 [&_.c-art]:flex-none [&_.c-art]:w-6 [&_.c-b]:flex-1 [&_.c-b]:min-w-0 [&_.c-d]:flex-none [&_.c-d]:text-right [&_.c-d]:w-6.5 [&_.c-t]:flex-[1.5] [&_.c-t]:min-w-0 [&_span]:text-ink-3 [&_span]:text-[9px] [&_span]:tracking-[.4px] [&_span]:whitespace-nowrap items-center flex gap-[9px] h-[15px] mb-[3px] px-1.5 py-0">
            <span className="c-art"></span>
            <span className="c-t">歌曲</span>
            <span className="c-a">歌手</span>
            <span className="c-b">专辑</span>
            <span className="c-d">时长</span>
          </div>
          <div className="rlist flex flex-col gap-[1px] overflow-hidden">
            {recent.map((s) => {
              const cur = queueSong ? String(queueSong.id) === String(s.id) : false
              return (
                <div
                  key={s.id}
                  className={`rrow ${ROW}${cur ? ' cur' : ''}`}
                  onClick={() => playRecent(String(s.id))}
                >
                  <span className={`r-art ${gradOf(s.title)} flex-none h-6 rounded w-6`}></span>
                  <span className="rt">{s.title}</span>
                  <span className="ra">{s.artist || ''}</span>
                  <span className="rb">{s.album || ''}</span>
                  <span className="rd">{rowDuration(s.duration)}</span>
                </div>
              )
            })}
            {recent.length === 0 ? (
              <div className="text-ink-3 px-1.5 py-2 text-[10px]">
                {authStatus === 'authenticated'
                  ? '还没有播放记录'
                  : '连接服务器后开始播放，这里会记住你最近听过的歌'}
              </div>
            ) : null}
          </div>
        </section>
        <section className="hsec flex flex-col min-w-0">
          <div className={SECTION_HEAD}>
            <b>最近加入</b>
            <button className="link cursor-pointer" onClick={() => onNavigate?.('library')}>
              本地曲库
            </button>
          </div>
          <div className="alb-grid grid gap-x-2 gap-y-[9px] grid-cols-2">
            {recentAdded.map((s) => (
              <div
                key={s.id}
                className="alb [&:hover_.alb-cover]:shadow-[0_6px_16px_rgba(40,35,80,.2)] [&_b]:text-ink [&_b]:block [&_b]:text-[10.5px] [&_b]:font-semibold [&_b]:mt-1 [&_b]:overflow-hidden [&_b]:text-ellipsis [&_b]:whitespace-nowrap [&_span]:text-ink-3 [&_span]:block [&_span]:text-[9.5px] [&_span]:leading-[1.35] [&_span]:mt-0 [&_span]:overflow-hidden [&_span]:text-ellipsis [&_span]:whitespace-nowrap min-w-0"
              >
                <div
                  className={`alb-cover ${gradOf(s.album || s.title)} [&_.icon]:bottom-[5px] [&_.icon]:text-[rgba(255,255,255,.85)] [&_.icon]:h-3 [&_.icon]:absolute [&_.icon]:right-[5px] [&_.icon]:w-3 aspect-square overflow-hidden relative rounded-[7px] shadow-[0_3px_10px_rgba(40,35,80,.1)] transition-all`}
                >
                  {s.cover_url || s.source_cover_url ? (
                    <CoverImg raw={s.cover_url || s.source_cover_url} width={256} />
                  ) : null}
                  <Icon name="i-disc" />
                </div>
                <b>{s.album || s.title}</b>
                <span>{s.artist || ''}</span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  )
}
