import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { Song as ServerSong } from '@shared/types'
import { getSongs } from '@/api/endpoints'
import { gradOf } from '@/lib/grad-of'
import { mapLimit } from '@/lib/concurrency'
import { markFresh, useStaleReload } from '@/lib/stale'
import { rowDuration } from '@/lib/song-row'
import { useAuth } from '@/state/useAuth'
import { usePlayer } from '@/state/usePlayer'
import { usePlaylists, regularPlaylists } from '@/state/usePlaylists'
import { useSettings } from '@/state/useSettings'
import { CoverArt, Icon } from './ui/Icon'
import { CoverImg } from './ui/CoverImg'

const QUICK =
  'quick [&:hover_.q-ic]:text-accent items-center bg-surface-2 border-line border-solid border flex duration-[150ms] gap-[9px] h-15 hover:bg-accent-soft hover:border-accent min-w-0 overflow-hidden pr-2.5 rounded-lg transition-all'
const QUICK_ART_ICON =
  'q-art q-ic [&_svg]:h-full [&_svg]:w-full flex-none h-15 overflow-hidden relative w-15 [&_.icon]:h-[17px] [&_.icon]:w-[17px] bg-surface text-ink-2 grid duration-[150ms] place-items-center transition-all'
const QUICK_META =
  'q-meta [&_b]:text-ink [&_b]:block [&_b]:text-[11px] [&_b]:font-semibold [&_b]:overflow-hidden [&_b]:text-ellipsis [&_b]:whitespace-nowrap [&_span]:text-ink-3 [&_span]:block [&_span]:text-[9.5px] [&_span]:mt-0.5 [&_span]:overflow-hidden [&_span]:text-ellipsis [&_span]:whitespace-nowrap min-w-0'
const SECTION_HEAD =
  'sec-head [&_.link:hover]:text-accent [&_.link]:text-ink-3 [&_.link]:text-[10px] [&_b]:text-ink [&_b]:text-[11.5px] [&_b]:font-semibold items-baseline flex justify-between mb-2'
const ROW =
  '[&.cur]:bg-accent-soft [&.cur_.ra]:text-accent [&.cur_.rb]:text-accent [&.cur_.rt]:text-accent [&.cur_.rt]:font-semibold [&_.ra]:text-ink-3 [&_.ra]:flex-none [&_.ra]:text-[10px] [&_.ra]:overflow-hidden [&_.ra]:text-ellipsis [&_.ra]:whitespace-nowrap [&_.ra]:w-24 [&_.rb]:text-ink-3 [&_.rb]:flex-1 [&_.rb]:text-[10px] [&_.rb]:text-ellipsis [&_.rb]:min-w-0 [&_.rb]:overflow-hidden [&_.rb]:whitespace-nowrap [&_.rd]:text-ink-3 [&_.rd]:flex-none [&_.rd]:text-[9.5px] [&_.rd]:tabular-nums [&_.rd]:text-right [&_.rd]:w-6.5 [&_.rt]:text-ink-2 [&_.rt]:flex-[1.5] [&_.rt]:text-[11px] [&_.rt]:min-w-0 [&_.rt]:overflow-hidden [&_.rt]:text-ellipsis [&_.rt]:whitespace-nowrap items-center flex gap-[9px] h-7 hover:bg-surface-2 px-1.5 py-0 rounded-[5px] cursor-pointer'

/** 按当前时间问好（原稿 hh-title 是写死的「晚上好」；问候语随钟点走，名字留给标题栏） */
function greeting(): string {
  const h = new Date().getHours()
  if (h < 5) return '夜深了'
  if (h < 12) return '早上好'
  if (h < 18) return '下午好'
  return '晚上好'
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
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 语义就是「可见 id 集合变了才重拉」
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
  // 页面保活后的切回：首页两块数据过期才静默重拉（首页没有刷新钮，切回即兜底）
  useStaleReload(active, [
    { key: 'home:recent', reload: () => loadHomeRecent() },
    { key: 'home:added', reload: () => loadHomeAdded() }
  ])

  const playRecent = (id: string) => {
    const idx = recent.findIndex((s) => String(s.id) === id)
    if (idx < 0) return
    void usePlayer.getState().playSongs(recent, idx, { type: 'recent', key: 'home' })
  }

  // 最近常听歌手：取最近播放里去重的前三位（没有就一句通用话）
  const artists = useMemo(() => {
    const names: string[] = []
    for (const s of recent) {
      const a = s.artist || ''
      if (a && !names.includes(a)) names.push(a)
      if (names.length >= 3) break
    }
    return names
  }, [recent])
  const greetingSub = artists.length
    ? `今天想听点什么？你最近常听 ${artists.join('、')}`
    : '今天想听点什么？'

  const quickCards = [
    {
      icon: 'i-heart',
      title: '我的收藏',
      sub: authStatus === 'authenticated' ? `${favoriteIds.size} 首` : '未连接服务器',
      pane: 'liked' as const
    },
    {
      icon: 'i-clock',
      title: '最近播放',
      sub: `${recentIds.length} 首`,
      pane: 'recent' as const
    },
    {
      icon: 'i-list-music',
      title: '我的歌单',
      sub: `${regularPlaylists(playlists).length} 个歌单`,
      pane: 'playlists' as const
    }
  ]

  return (
    <div
      className="content home on [&.home]:flex-col gap-3.5 [&[data-gview='grid']_.lt]:hidden [&[data-gview='grid']_.sgv]:flex [&_.sgv]:hidden flex-1 overflow-hidden relative"
      data-pane="home"
    >
      <div className="home-head items-end flex flex-none gap-4 justify-between">
        <div>
          <div className="hh-title text-ink text-[16px] font-bold tracking-[.2px]">
            {greeting()}，Edwin
          </div>
          <div className="hh-sub text-ink-3 text-[10.5px] mt-[3px]">{greetingSub}</div>
        </div>
        <button
          className="btn-soft [&_.icon]:h-3 [&_.icon]:w-3 items-center bg-surface border-line border-solid border text-ink-2 flex duration-[150ms] flex-none text-[10.5px] gap-1.5 hover:bg-accent-soft hover:border-accent hover:text-accent px-3 py-[5px] rounded-[14px] transition-all"
          onClick={onRandom}
        >
          <Icon name="i-shuffle" />
          随机播放
        </button>
      </div>

      <div className="quick-row grid flex-none gap-2.5 grid-cols-4">
        <div className={QUICK}>
          <div className="q-art [&_svg]:h-full [&_svg]:w-full flex-none h-15 overflow-hidden relative w-15">
            <CoverArt />
            <span className="q-play [&_.icon]:fill-current [&_.icon]:h-2 [&_.icon]:stroke-none [&_.icon]:w-2 bg-[rgba(0,0,0,.58)] bottom-1 text-white grid h-4 place-items-center absolute rounded-full right-1 w-4">
              <Icon name="i-play" />
            </span>
          </div>
          <div className={QUICK_META}>
            <b>{queueSong ? queueSong.title : '还没有在播的歌'}</b>
            <span>
              {queueSong
                ? `继续播放 · ${queueSong.artist || '未知歌手'}`
                : '从曲库或歌单里挑一首开始'}
            </span>
          </div>
        </div>
        {quickCards.map((q) => (
          <div
            key={q.title}
            className={`${QUICK} cursor-pointer`}
            onClick={() => onNavigate?.(q.pane)}
          >
            <div className={QUICK_ART_ICON}>
              <Icon name={q.icon} />
            </div>
            <div className={QUICK_META}>
              <b>{q.title}</b>
              <span>{q.sub}</span>
            </div>
          </div>
        ))}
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
                  className={`alb-cover ${gradOf(s.album || s.title)} [&_.icon]:bottom-[5px] [&_.icon]:text-[rgba(255,255,255,.85)] [&_.icon]:h-3 [&_.icon]:absolute [&_.icon]:right-[5px] [&_.icon]:w-3 after:bg-[radial-gradient(circle_at_68%_18%,rgba(255,255,255,.3),transparent_62%)] after:content-[''] after:inset-0 after:absolute aspect-square overflow-hidden relative rounded-[7px] shadow-[0_3px_10px_rgba(40,35,80,.1)] transition-all`}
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
