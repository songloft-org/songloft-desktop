import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import type { PlaybackContext, Song as ServerSong } from '@shared/types'
import { getAllPlaylistSongs } from '@/api/endpoints'
import { sec as secOf } from '@/lib/format'
import { useSongRows } from '@/lib/use-song-rows'
import type { LibraryRow } from '@/lib/song-row'
import { useAuth } from '@/state/useAuth'
import { usePlayer } from '@/state/usePlayer'
import { usePlaylists } from '@/state/usePlaylists'
import { usePaneView } from '@/state/usePaneView'
import { useUi } from '@/state/useUi'
import { LibraryList } from './LibraryCore'
import { CoverImg } from './ui/CoverImg'
import { RMI, RMH } from '@/lib/wbui'
import { Icon } from './ui/Icon'
import { Tooltip } from './ui/Tooltip'
import { menuKeys, ptRect, useRmenu } from './rmenu'
import { InfiniteFoot, useInfinite } from '@/lib/infinite'
import { isFirstLoad } from '@/lib/first-load'
import { SongListSkeleton } from './ui/SongListSkeleton'
import { markFresh, useStaleReload } from '@/lib/stale'
import { useSelectAllShortcut } from '@/lib/use-select-all-shortcut'
import { toast as pushToast } from '@/state/useToasts'
import { useDismissOnOutside } from '@/lib/use-dismiss-on-outside'
import { SelectionBar } from './SelectionBar'
import { PlaylistMetaModal } from './ui/PlaylistMetaModal'

export type Playlist = {
  key: string
  name: string
  meta: string
  cv: number
  hid?: boolean
  /** 服务端封面原始路径（cover_url）：有值时大图叠真图，渐变只作兜底 */
  coverUrl?: string
  /** 服务端描述（description）：编辑弹窗的初始值与落库都以它为准 */
  desc?: string
}

const SORTS: [string, string][] = [
  ['加入时间', '早 → 晚'],
  ['加入时间', '晚 → 早'],
  ['名称', 'A → Z'],
  ['歌手', 'A → Z'],
  ['专辑', 'A → Z'],
  ['时长', '长 → 短'],
  ['年份', '新 → 旧']
]
// 与 wbui / MusicPanes 的 DD_ITEM 同一份串（原稿 pdBuildSort 的 dd-item 结构）
const DD_ITEM =
  'dd-item [&.on]:bg-accent-soft [&.on]:font-semibold [&.on]:text-accent [&.on_.ck]:opacity-100 [&.on_.hint]:opacity-72 [&.on_.hint]:text-accent [&_.ck]:flex-none [&_.ck]:h-[11px] [&_.ck]:opacity-0 [&_.ck]:text-accent [&_.ck]:w-[11px] [&_.hint]:flex-none [&_.hint]:tabular-nums [&_.hint]:text-micro [&_.hint]:text-ink-3 [&_.nm]:flex-1 [&_.nm]:min-w-0 [&_.nm]:overflow-hidden [&_.nm]:text-ellipsis [&_.nm]:whitespace-nowrap duration-100 flex gap-1.5 hover:bg-surface-2 hover:text-ink items-center pb-[5px] pl-1.5 pr-2 pt-[5px] rounded-md text-label text-ink-2 text-left transition-all w-full'

const BTN_SOLID = 'btn-solid'
const BTN_SOFT = 'btn-soft bg-surface-2'
const LNK =
  'lnk [&.icobtn.on]:bg-accent-soft [&.icobtn.on]:text-accent [&.icobtn.on_.icon]:text-accent [&.icobtn]:px-1.5 [&.icobtn]:py-[3px] [&.icobtn_.icon]:h-[13px] [&.icobtn_.icon]:w-[13px] [&:hover_.icon]:text-accent [&_.icon]:duration-150 [&_.icon]:h-3 [&_.icon]:text-ink-3 [&_.icon]:transition-all [&_.icon]:w-3 items-center flex duration-150 gap-[5px] hover:bg-surface-2 hover:text-ink px-[7px] py-[3px] rounded-ctl text-label text-ink-2 transition-all whitespace-nowrap'
const VSW =
  'vsw [&_button.on]:bg-surface [&_button.on]:shadow-[0_1px_2px_rgba(0,0,0,.07)] [&_button.on]:text-accent [&_button:not(.on):hover]:text-accent [&_button]:duration-150 [&_button]:grid [&_button]:h-4.5 [&_button]:place-items-center [&_button]:rounded [&_button]:text-ink-3 [&_button]:transition-all [&_button]:w-5.5 [&_button_.icon]:h-[11px] [&_button_.icon]:w-[11px] items-center bg-surface-2 border-line border-solid border flex flex-none gap-[1px] ml-1 p-[1px] rounded-md'
const CHIP =
  'chip [&.on]:bg-accent-soft [&.on]:border-transparent [&.on]:font-semibold [&.on]:text-accent [&:hover:not(.on)]:border-accent [&:hover:not(.on)]:text-accent bg-surface border-line border-solid border duration-150 px-2.5 py-1 rounded-xl text-label text-ink-2 transition-all'
const DD_MENU =
  'dd-menu bg-surface border-line border-solid border invisible min-w-[170px] opacity-0 origin-top-right p-1 pointer-events-none absolute right-0 rounded-card scale-.98 shadow-[var(--shadow)] top-[calc(100%_+_6px)] transition-[opacity_.12s,transform_.12s,visibility_.12s] z-[60]'

export function PlaylistDetail({
  playlist,
  pinned,
  allNames,
  onBack,
  onRename,
  onToggleHide,
  onTogglePin,
  onDelete,
  onCover,
  /** 父页面（PlaylistsPane）是否活跃：保活后切回来时按 TTL 决定要不要静默重拉歌单内容 */
  active
}: {
  playlist: Playlist
  pinned: boolean
  /** 全部歌单名（重名校验用，原稿 byName 口径）；不传则跳过重名检查 */
  allNames?: string[]
  onBack: () => void
  /** 编辑弹窗保存：名字 / 描述只要有一项变化就回调，描述随 rename 落库 */
  onRename: (name: string, desc: string) => void
  onToggleHide: () => void
  onTogglePin: () => void
  onDelete: () => void
  /** 点大图换封面：走父级的文件选择 + 上传（真封面） */
  onCover?: () => void
  active?: boolean
}) {
  const [q, setQ] = useState('')
  // 视图档记忆在本机设置（viewModes.playlist）：所有歌单共用一页偏好
  const { view, choose: chooseView } = usePaneView('playlist')
  const [sortIdx, setSortIdx] = useState(0)
  const [sortOpen, setSortOpen] = useState(false)
  const sortRef = useRef<HTMLDivElement>(null)
  const closeSort = useCallback(() => setSortOpen(false), [])
  useDismissOnOutside(sortRef, sortOpen, closeSort)
  const navigate = useUi((s) => s.navigate)
  const [dim, setDim] = useState('')
  const [showHidden, setShowHidden] = useState(false)
  const [menu, setMenu] = useState<{ id: string; rect: DOMRect } | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [editing, setEditing] = useState(false)
  const [delOpen, setDelOpen] = useState(false)
  const delCancelRef = useRef<HTMLButtonElement>(null)
  const paneRef = useRef<HTMLDivElement>(null)
  // 滚动层已上移到 page-keep；paneRef 只当内容列锚点，回顶要滚外层
  const scrollTop = () => paneRef.current?.closest('.page-keep')?.scrollTo(0, 0)
  const bodyRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  /*
   * 真数据：GET /playlists/{id}/songs 分页续拉完整份歌单（歌单 id 就在 playlist.key ——
   * 父级用 String(id) 当 key）。行走 songToRow（曲库同口径：真封面 / 加入时间 / 隐藏语义都在），
   * raw 按行序对回播放队列。
   */
  const plId = Number(playlist.key)
  const client = useAuth((s) => (s.status === 'authenticated' ? s.client : null))
  const [rawSongs, setRawSongs] = useState<ServerSong[]>([])
  const [loadFailed, setLoadFailed] = useState(false)
  // 首屏在途：初值 true 让 effect 执行前的首帧就显示骨架；刷新 / 保活重拉不再点亮，
  // 否则手上已有旧歌时会先抹成灰块（判据见 isFirstLoad）。
  const [songsLoading, setSongsLoading] = useState(true)
  // 请求序号：手动刷新与切页重取可能同时在途，旧响应不许覆盖新响应（也不许冒充成功/失败）
  const loadReqRef = useRef(0)
  const loadSongs = useCallback((): Promise<'ok' | 'failed' | 'stale'> => {
    const token = ++loadReqRef.current
    if (!client) {
      setRawSongs([])
      setSongsLoading(false)
      return Promise.resolve('failed')
    }
    return getAllPlaylistSongs(client, plId)
      .then((allSongs) => {
        if (token !== loadReqRef.current) return 'stale' as const
        markFresh(`playlist:${plId}`)
        setRawSongs(allSongs)
        setLoadFailed(false)
        setSongsLoading(false)
        return 'ok' as const
      })
      .catch(() => {
        if (token !== loadReqRef.current) return 'stale' as const
        setLoadFailed(true)
        setSongsLoading(false)
        return 'failed' as const
      })
  }, [client, plId])
  useEffect(() => {
    loadSongs()
  }, [loadSongs])
  // 页面保活后的切回：歌单内容过期才静默重拉（上传封面等写操作已同步更新，TTL 内零请求）
  useStaleReload(Boolean(active), [{ key: `playlist:${plId}`, reload: () => loadSongs() }])
  const songs = useSongRows(rawSongs)
  const favoriteIds = usePlaylists((s) => s.favoriteIds)
  const favs = useMemo(() => new Set(Array.from(favoriteIds, String)), [favoriteIds])

  // 删除确认框打开时焦点默认落「取消」，回车不会误删
  useEffect(() => {
    if (delOpen) delCancelRef.current?.focus()
  }, [delOpen])

  // 提示统一走全局 ToastHost（顶部居中、随主题）：原来是自己一份 state + 1.8s 定时器
  // + 底部居中的黑色 .toast。文案与调用时机不变。
  const notify = (msg: string) => pushToast(msg)

  // 「刷新」= 按**当前筛选 / 排序**重取歌单歌曲（不动 q / 排序 / 分类 / 显示隐藏），
  // 选中集作废（行集可能整个换掉）、滚回顶部；提示按请求结果给，失败别说成成功
  const reload = () => {
    if (refreshing) return
    setRefreshing(true)
    // 滚动层=page-keep：列表根已切 flow 外滚形态，不再自身可滚
    scrollTop()
    clearSel()
    void loadSongs().then((result) => {
      setRefreshing(false)
      // stale = 这一趟被更新的请求顶掉了，结果由那一趟负责，这里既不报成功也不报失败
      if (result === 'ok') notify('已重新读取「' + playlist.name + '」')
      else if (result === 'failed') notify('读取失败，请稍后再试')
    })
  }

  const toggleFav = (id: string) => {
    const songId = Number(id)
    const favorited = usePlaylists.getState().favoriteIds.has(songId)
    void usePlaylists.getState().setFavorite(songId, !favorited)
    notify(favorited ? '已取消收藏' : '已收藏')
  }

  const openMenu = (id: string, e: MouseEvent<HTMLElement>) => {
    if (!songById(id)) return
    if (e.type === 'contextmenu') {
      // 右键：以鼠标点为锚打开；同一条目再右键 = 挪到新位置，不做 toggle 收起
      e.preventDefault()
      setMenu({ id, rect: ptRect(e.clientX, e.clientY) })
      return
    }
    if (menu && menu.id === id) {
      setMenu(null)
      return
    } // 再点同一个 ⋯ = 收起
    setMenu({ id, rect: e.currentTarget.getBoundingClientRect() })
  }

  // 从歌单移除是真删：列表里拿掉一首；卡片上的首数由父级维护，这里不动（原稿 pdDelSong 口径）
  const delSong = (id: string) => {
    const s = songById(id)
    if (!s) return
    // 本地先摘掉（界面即时反馈），后端成功与否 store 自带 toast
    setRawSongs((list) => list.filter((x) => String(x.id) !== id))
    setSelIds((prev) => {
      if (!prev.has(id)) return prev
      const next = new Set(prev)
      next.delete(id)
      return next
    })
    void usePlaylists.getState().removeSong(plId, Number(id))
    notify('已从歌单移除「' + s.t + '」')
  }

  const songById = (id: string) => songs.find((s) => s.id === id) || null
  const rawById = (id: string) => rawSongs.find((s) => String(s.id) === id) || null

  // ── 播放接线：以展示顺序为队列（usePlayer 真源；播放上下文标歌单，服务 play-history）──
  const playCtx: PlaybackContext = { type: 'playlist', key: String(plId) }
  const rawSorted = useMemo(() => {
    const byId = new Map(rawSongs.map((s) => [String(s.id), s]))
    return songs.map((r) => byId.get(r.id)).filter((s): s is ServerSong => s !== undefined)
  }, [songs, rawSongs])
  const playRow = (id: string) => {
    const idx = songs.findIndex((r) => r.id === id)
    if (idx < 0) return
    void usePlayer.getState().playSongs(rawSorted, idx, playCtx)
  }
  const queueSong = (song: ServerSong, position: 'next' | 'end') => {
    usePlayer.getState().addToQueue([song], position)
  }
  // 「正在播」高亮读真实播放器：当前曲在队列里就按 id 对亮
  const currentId = usePlayer((s) => {
    const cur = s.currentSong()
    return cur ? String(cur.id) : null
  })
  /*
   * 主按钮必须读真实播放器：当前队列的上下文就是这份歌单才算「当前歌单」，且确实在出声
   * 才算「正在播」。之前用本地 playId 记「从这页起播过」，切歌单 / 暂停 / 清空队列都不会
   * 把它复位，按钮于是永远停在「停止播放」。
   */
  const isCurrentPlaylist = usePlayer(
    (s) => s.cursor >= 0 && s.context?.type === 'playlist' && s.context.key === String(plId)
  )
  const playerPlaying = usePlayer((s) => s.playing)
  // 暂停时也算「当前歌单」（isCurrentPlaylist 不看 playing）：再点主按钮接回播放器，
  // 而不是从头重播整个歌单
  const playing = isCurrentPlaylist && playerPlaying

  const menuAct = (k: string) => {
    if (!menu) return
    const o = songById(menu.id)
    setMenu(null)
    if (!o) return
    if (k === 'fav') {
      toggleFav(o.id)
      return
    }
    if (k === 'del') {
      delSong(o.id)
      return
    }
    if (k === 'play') {
      playRow(o.id)
      return
    }
    if (k === 'next') {
      const raw = rawById(o.id)
      if (raw) queueSong(raw, 'next')
      notify('已加入下一首播放')
      return
    }
    if (k === 'queue') {
      const raw = rawById(o.id)
      if (raw) queueSong(raw, 'end')
      notify('已加入播放队列')
      return
    }
    if (k === 'plist') {
      notify('选择要加入的歌单…')
      return
    }
    if (k === 'artist' || k === 'album') {
      // 进独立的歌手页 / 专辑页（歌单里的歌都在服务器上，不带 local）
      // ★ 用专辑原串查询：曾经这里去掉《》只是为了 toast 好看，拿去当接口参数会查不到
      const name = k === 'artist' ? o.r : o.b
      if (!name) return
      if (k === 'album') {
        navigate({ name: 'album', album: name, artist: o.r || undefined })
      } else {
        navigate({ name: 'artist', artist: name })
      }
      return
    }
  }

  // 菜单开合与定位统一走 rmenu.ts：⋯ 右对齐 anchor / 右键鼠标点锚、夹在详情面板内、外点 / Esc / 滚动 / 缩放收起
  // （原稿 pdMenuOpen / pdMenuClose 规则）
  useRmenu(menu, setMenu, menuRef, { paneRef, ctxSel: '[data-rmenu],[data-sid]' })

  const live = songs
  const visible = live
    .filter((s) => {
      if (!showHidden && s.hid) return false
      if (!q) return true
      return (
        s.t.toLowerCase().includes(q.toLowerCase()) || s.r.toLowerCase().includes(q.toLowerCase())
      )
    })
    .sort((a, b) => {
      const ka = dim === 'artist' ? a.r : dim === 'album' ? a.b : a.gen || ''
      const kb = dim === 'artist' ? b.r : dim === 'album' ? b.b : b.gen || ''
      if (dim && ka !== kb) return ka.localeCompare(kb, 'zh')
      // 加入时间 早 → 晚（默认）/ 晚 → 早：缺 added_at 的行一律沉底
      if (sortIdx === 0 || sortIdx === 1) {
        const miss = sortIdx === 0 ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY
        const ts = (s: LibraryRow) => (s.adAt ? Date.parse(s.adAt) : miss)
        return sortIdx === 0 ? ts(a) - ts(b) : ts(b) - ts(a)
      }
      if (sortIdx === 3) return a.r.localeCompare(b.r, 'zh')
      if (sortIdx === 4) return a.b.localeCompare(b.b, 'zh')
      if (sortIdx === 5) return secOf(b.d) - secOf(a.d)
      if (sortIdx === 6) return (b.yr ?? 0) - (a.yr ?? 0)
      return a.t.localeCompare(b.t, 'zh')
    })

  // 无限滚动分页（详情列表为外滚形态：滚动层是详情根自身，列表根 flow 不自带滚动，
  // 哨兵由 footer 渲染在根内）。换歌单 / 改搜索 / 隐藏切换重置；纯排序与分类分组不重置。
  const inf = useInfinite(visible, { resetKey: `${playlist.key}:${q}:${String(showHidden)}` })

  // ── 多选（旧 renderer PlaylistDetailPage 同款模型：行选中集 + 「全选整份筛选」一态）──
  // 生效中的选中集是**推导**而不是快照：allPicked 时 pickedIds 直接含全部可见行，
  // 无限滚动往后渲染的新行天然在选中范围里（「二次全选后，滚动继续加载的歌曲
  // 也处于选中状态」就是这么成立的）。
  const [selIds, setSelIds] = useState<Set<string>>(new Set())
  const [allPicked, setAllPicked] = useState(false)
  const clearSel = useCallback(() => {
    setSelIds(new Set())
    setAllPicked(false)
  }, [])
  // 换歌单 / 改搜索 / 隐藏切换：resetKey 变了，行与选中集的对应关系作废，整体清空
  // （排序 / 分类只是重排同一批行，id 语义仍然成立，不清）
  useEffect(clearSel, [q, showHidden, playlist.key, clearSel])

  const pickedIds = useMemo(
    () => (allPicked ? new Set(visible.map((s) => s.id)) : selIds),
    [allPicked, visible, selIds]
  )
  /** 选中集的歌（按可见行序）——播放 / 入队的顺序就是列表顺序 */
  const pickedSongs = useMemo(
    () => visible.filter((s) => pickedIds.has(s.id)),
    [visible, pickedIds]
  )
  const pickedRaw = useMemo(() => {
    const byId = new Map(rawSongs.map((s) => [String(s.id), s]))
    return pickedSongs.map((r) => byId.get(r.id)).filter((s): s is ServerSong => s !== undefined)
  }, [pickedSongs, rawSongs])
  const pickedFavAll = pickedSongs.length > 0 && pickedSongs.every((s) => favs.has(s.id))

  // Ctrl/⌘+A 两段式全选（lib/use-select-all-shortcut，旧 renderer 同口径）：整份筛选虽然
  // 都在手（分页续拉完整份歌单），但无限滚动只渲染了前几页 ——「第一下选已渲染的，再按
  // 一次扩到整份」的分层照旧成立。
  useSelectAllShortcut({
    active: Boolean(active),
    loaded: inf.loaded,
    total: inf.total,
    hasMore: !inf.done,
    onSelectAllRows: () => {
      setAllPicked(false)
      setSelIds(new Set(inf.items.map((s) => s.id)))
    },
    onSelectAllIds: () => {
      setAllPicked(true)
      setSelIds(new Set(visible.map((s) => s.id)))
    },
    tip: (message) => pushToast(message)
  })

  // ── 多选操作条的动作（播放 / 入队按可见行序；收藏与移除复用本页既有口径）──
  const playPicked = () => {
    if (!pickedRaw.length) return
    void usePlayer.getState().playSongs(pickedRaw, 0, playCtx)
    notify('播放选中的 ' + pickedSongs.length + ' 首 · 从「' + pickedSongs[0].t + '」开始')
  }
  const queuePicked = () => {
    if (!pickedRaw.length) return
    usePlayer.getState().addToQueue(pickedRaw, 'end')
    notify('已把选中的 ' + pickedSongs.length + ' 首加入播放队列')
  }
  const favPicked = () => {
    const target = !pickedFavAll
    for (const row of pickedSongs) {
      void usePlaylists.getState().setFavorite(Number(row.id), target)
    }
    notify(target ? '已收藏选中的 ' + pickedSongs.length + ' 首' : '已取消收藏选中的歌曲')
  }
  const removePicked = () => {
    const ids = new Set(pickedSongs.map((s) => s.id))
    // 本地先摘掉（界面即时反馈），后端成功与否 store 自带 toast
    setRawSongs((list) => list.filter((x) => !ids.has(String(x.id))))
    for (const row of pickedSongs) {
      void usePlaylists.getState().removeSong(plId, Number(row.id))
    }
    clearSel()
    notify('已从歌单移除 ' + pickedSongs.length + ' 首')
  }

  const total = live.length
  const loc = live.filter((s) => s.src === 'loc').length
  const net = total - loc
  const sec = live.reduce((n, s) => {
    const x = s.d.split(':')
    return n + Number(x[0]) * 60 + Number(x[1])
  }, 0)
  const mins = Math.round(sec / 60)
  const dur = mins >= 60 ? Math.floor(mins / 60) + ' 小时 ' + (mins % 60) + ' 分' : mins + ' 分钟'
  const sub = total
    ? total +
      ' 首 · 本地 ' +
      loc +
      ' · 网络 ' +
      net +
      ' · ' +
      dur +
      (live.some((s) => s.hid) ? ' · ' + live.filter((s) => s.hid).length + ' 首已隐藏' : '') +
      (q && visible.length !== total ? ' · 匹配 ' + visible.length + ' 首' : '') +
      (inf.total ? ' · 已加载 ' + inf.loaded + ' / ' + inf.total : '')
    : '这个歌单还没有歌'

  const dims = [
    { id: 'artist', label: '歌手', count: new Set(live.map((s) => s.r)).size },
    { id: 'album', label: '专辑', count: new Set(live.map((s) => s.b)).size },
    { id: 'genre', label: '流派', count: new Set(live.map((s) => s.gen)).size }
  ]
  /*
   * 主按钮跟随真实播放状态：
   * · 当前歌单正在播 →「停止播放」+ 暂停图标（再点 = 暂停，与底栏同一个 toggle）；
   * · 当前歌单已暂停 →「继续播放」+ 播放图标（点了接着放，不从头开始）；
   * · 不是当前歌单（别的歌单 / 其他来源 / 队列已清空）→「播放全部」。
   */
  const mainLabel = playing ? '停止播放' : isCurrentPlaylist ? '继续播放' : '播放全部'
  const playAll = () => {
    if (isCurrentPlaylist) {
      // 当前队列就是这份歌单：播放 / 暂停都归播放器，不重头开始
      void usePlayer.getState().toggle()
      return
    }
    if (!visible.length) {
      notify('这个歌单里没有可播放的歌')
      return
    }
    void usePlayer.getState().playSongs(rawSorted, 0, playCtx)
    scrollTop()
    notify(
      '播放「' + playlist.name + '」全部 ' + visible.length + ' 首 · 从「' + visible[0].t + '」开始'
    )
  }
  // 大图换封面走父级的文件上传（POST /playlists/{id}/cover），上传成功后
  // store 更新 playlists → coverUrl 变化 → 封面自动换新，这里不落本地态
  // ---- 编辑信息：改名 / 改描述（弹窗本体在 ui/PlaylistMetaModal，字段校验在组件内）----
  // 描述以服务端 description 为准（playlist.desc），保存时随 rename 一起落库；
  // 原实现把描述存在模块级 PDESC 里（不进服务端，重载即丢），这里一并修正
  const edSave = ({ name, desc }: { name: string; desc: string }) => {
    const nameChanged = name !== playlist.name
    const descChanged = desc !== (playlist.desc ?? '')
    setEditing(false)
    if (!nameChanged && !descChanged) return
    onRename(name, desc)
    notify(nameChanged ? '已改名为「' + name + '」' : '已更新「' + name + '」的信息')
  }

  return (
    /* 滚动层=App.tsx 的 page-keep.lib-outer（全宽顶到视口右缘，滚动条贴窗缘）；
         本根只做 1280px 内容列 + min-h-full，内容（头部/工具栏/列表/页脚）自然长高，
         由外层统一滚——列表根用 flow 形态不再自带滚动（见 LibraryList 的 flow 注释）。 */
    <div
      ref={paneRef}
      className="content on min-h-full relative px-7.5 py-6.5"
      data-pane="pl-detail"
    >
      <div className="pd-head items-start flex flex-none gap-3.5">
        <Tooltip content="点击更换封面">
          <button
            className="pd-cv group [&:hover_.pd-cvov]:opacity-100 [&:focus-visible_.pd-cvov]:opacity-100 border-0 cursor-pointer flex-none h-[92px] m-0 overflow-hidden p-0 relative rounded-menu shadow-[0_4px_14px_rgba(40,35,80,.16)] w-[92px]"
            aria-label="更换封面"
            onClick={() => onCover?.()}
          >
            <span className={`pd-cvbg block h-full relative w-full g${(playlist.cv % 4) + 1}`}>
              <CoverImg raw={playlist.coverUrl} width={256} />
            </span>
            <span className="pd-cvov [&_.icon]:h-[15px] [&_.icon]:w-[15px] absolute bg-[rgba(12,10,24,.56)] duration-150 flex flex-col font-normal gap-[3px] inset-0 items-center justify-center opacity-0 text-micro text-white tracking-[.2px] transition-opacity">
              <Icon name="i-camera" />
              更换封面
            </span>
          </button>
        </Tooltip>
        <div className="flex flex-1 flex-col min-w-0">
          <Tooltip content="返回歌单列表">
            <button
              className="-ml-1 [&:hover_.icon]:text-accent [&_.icon]:h-[13px] [&_.icon]:text-ink-3 [&_.icon]:w-[13px] [&_.icon]:duration-150 [&_.icon]:transition-all items-center text-ink-3 flex duration-150 gap-1 hover:text-accent px-1 py-[1px] rounded-ctl self-start text-label transition-all"
              onClick={onBack}
            >
              <Icon name="i-back" />
              全部歌单
            </button>
          </Tooltip>
          <div className="pd-title font-bold leading-[1.25] mt-[1px] text-head text-ink tracking-[.2px] truncate">
            {playlist.name}
          </div>
          <div className="pd-sub mt-[3px] text-label text-ink-3">{sub}</div>
          <div className="items-center flex flex-none gap-1.5 mt-[9px]">
            <Tooltip
              content={
                playing
                  ? '停止播放这个歌单'
                  : isCurrentPlaylist
                    ? '继续播放这个歌单'
                    : '从第一首开始播这个歌单'
              }
            >
              <button className={BTN_SOLID} onClick={playAll}>
                <Icon name={playing ? 'i-pause' : 'i-play'} />
                {mainLabel}
              </button>
            </Tooltip>
            <Tooltip content="重新读取这个歌单的歌曲文件">
              <button
                className={`${BTN_SOFT}${refreshing ? ' pl-refreshing' : ''}`}
                disabled={refreshing}
                onClick={reload}
              >
                刷新
              </button>
            </Tooltip>
            <Tooltip content="改名 / 改描述 / 换封面">
              <button className={BTN_SOFT} onClick={() => setEditing(true)}>
                编辑信息
              </button>
            </Tooltip>
            <i className="bg-line flex-none h-3.5 mx-0.5 w-[1px]"></i>
            <Tooltip content={pinned ? '取消置顶' : '置顶这个歌单'}>
              <button className={`${LNK} icobtn${pinned ? ' on' : ''}`} onClick={onTogglePin}>
                <Icon name="i-pin" />
                {pinned ? '取消置顶' : '置顶'}
              </button>
            </Tooltip>
            <Tooltip content={playlist.hid ? '恢复显示这个歌单' : '从列表里隐藏这个歌单'}>
              <button
                className={`${LNK} icobtn${playlist.hid ? ' on' : ''}`}
                onClick={onToggleHide}
              >
                <Icon name={playlist.hid ? 'i-eye' : 'i-eye-off'} />
                {playlist.hid ? '取消隐藏' : '隐藏'}
              </button>
            </Tooltip>
            <Tooltip content="删除这个歌单（不动歌曲文件）">
              <button
                className="lnk [&_.icon]:h-3 [&_.icon]:w-3 [&_.icon]:text-ink-3 [&:hover_.icon]:text-[#C8625C] items-center flex duration-150 gap-[5px] hover:bg-[rgba(217,112,107,.11)] hover:text-[#C8625C] px-[7px] py-[3px] rounded-ctl text-label text-ink-2 transition-all whitespace-nowrap"
                onClick={() => setDelOpen(true)}
              >
                <Icon name="i-trash" />
                删除
              </button>
            </Tooltip>
          </div>
        </div>
      </div>

      <div className="pd-bar h-6 items-center flex flex-none gap-2">
        <label className="field-search w-[172px]">
          <Icon name="i-search" />
          <input placeholder="搜索歌名 / 歌手" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <div className="pd-tools items-center flex flex-none gap-0.5 ml-[auto]">
          <div ref={sortRef} className={`sortdd flex-none relative${sortOpen ? ' open' : ''}`}>
            <Tooltip content="排序方式">
              <button
                className={LNK}
                aria-haspopup="listbox"
                aria-expanded={sortOpen ? 'true' : 'false'}
                onClick={() => setSortOpen((v) => !v)}
              >
                <Icon name="i-sort" />
                <span>{SORTS[sortIdx][0]}</span>
                <Icon name="i-chev-down" className="caret ml-[-1px] h-2.5 w-2.5" />
              </button>
            </Tooltip>
            <div
              className={`${DD_MENU}${sortOpen ? ' !opacity-100 !visible !pointer-events-auto !scale-100' : ''}`}
              role="listbox"
              aria-label="排序方式"
            >
              {SORTS.map(([label, hint], i) => (
                <button
                  key={label}
                  className={`${DD_ITEM}${i === sortIdx ? ' on' : ''}`}
                  role="option"
                  aria-selected={i === sortIdx ? 'true' : 'false'}
                  onClick={() => {
                    setSortIdx(i)
                    setSortOpen(false)
                  }}
                >
                  <Icon name="i-check" className="ck" />
                  <span className="nm">{label}</span>
                  <span className="hint">{hint}</span>
                </button>
              ))}
            </div>
          </div>
          <Tooltip content="按分类浏览">
            <button
              className={`${LNK} icobtn${dim ? ' on' : ''}`}
              onClick={() => setDim((v) => (v ? '' : 'artist'))}
            >
              <Icon name="i-tag" />
            </button>
          </Tooltip>
          <Tooltip content="显示隐藏歌曲">
            <button
              className={`${LNK} icobtn${showHidden ? ' on' : ''}`}
              onClick={() => setShowHidden((v) => !v)}
            >
              <Icon name={showHidden ? 'i-eye' : 'i-eye-off'} />
            </button>
          </Tooltip>
          <div className={VSW}>
            <Tooltip content="列表视图">
              <button className={view === 'list' ? 'on' : ''} onClick={() => chooseView('list')}>
                <Icon name="i-list-music" />
              </button>
            </Tooltip>
            <Tooltip content="缩略图视图">
              <button className={view === 'grid' ? 'on' : ''} onClick={() => chooseView('grid')}>
                <Icon name="i-grid" />
              </button>
            </Tooltip>
          </div>
        </div>
      </div>

      {dim ? (
        <div className="flex flex-none gap-1.5 items-center overflow-x-auto overflow-y-hidden [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {dims.map((d) => (
            <button
              key={d.id}
              className={`${CHIP}${dim === d.id ? ' on' : ''}`}
              onClick={() => setDim(d.id)}
            >
              {d.label}
              <em className="not-italic tabular-nums text-micro text-ink-3">{d.count}</em>
            </button>
          ))}
        </div>
      ) : null}

      <div ref={bodyRef} className="flex flex-1 flex-col" id="pd-body">
        {isFirstLoad(songsLoading, rawSongs.length) ? (
          <SongListSkeleton view={view} />
        ) : visible.length ? (
          <LibraryList
            flow
            songs={inf.items}
            view={view}
            current={currentId}
            selected={null}
            selection={pickedIds}
            /* 单击 / Ctrl / Shift 的选中语义在库层裁决（见 LibraryList.rowClick）；
               手动点选即退出「全选整份筛选」，选中集以最后一次操作为准 */
            onSelectionChange={(ids) => {
              setAllPicked(false)
              setSelIds(new Set(ids))
            }}
            /* 多选模型接管了单击；起播由双击 / 菜单承担 */
            onSelect={() => undefined}
            withSrc
            withAct
            favs={favs}
            moreId={menu?.id}
            footer={<InfiniteFoot inf={inf} />}
            onPlay={(id) => {
              playRow(id)
            }}
            onFav={toggleFav}
            onMore={openMenu}
          />
        ) : (
          <div className="[&_.icon]:h-7 [&_.icon]:opacity-42 [&_.icon]:w-7 [&_b]:font-semibold [&_b]:text-body [&_b]:text-ink-2 [&_span]:text-label [&_span]:text-ink-3 flex flex-1 flex-col gap-[7px] items-center justify-center text-ink-3">
            <Icon name={q ? 'i-search' : 'i-list-add'} />
            <b>
              {loadFailed ? '读取失败，点「刷新」重试' : q ? '没有匹配的歌曲' : '这个歌单还没有歌'}
            </b>
            <span>
              {q ? '换个关键词试试，或点亮眼睛看隐藏歌曲' : '从曲库搜索歌名，拖进来就能加进歌单'}
            </span>
          </div>
        )}
      </div>

      {/* 多选操作条：≥2 首才出现（单项时行上的按钮 / 右键菜单都够用）；
          sticky 在滚动层（page-keep）底部，滚到哪都钉在窗底 */}
      {pickedSongs.length > 1 ? (
        <SelectionBar
          count={pickedSongs.length}
          selectAll={allPicked}
          favAll={pickedFavAll}
          onPlay={playPicked}
          onQueue={queuePicked}
          onFav={favPicked}
          onRemove={removePicked}
          onClear={clearSel}
        />
      ) : null}

      {/* 编辑歌单信息：与「新建歌单」共用 PlaylistMetaModal（蒙版 fixed 盖整个窗口） */}
      {editing ? (
        <PlaylistMetaModal
          mode="edit"
          initial={{ name: playlist.name, desc: playlist.desc ?? '' }}
          allNames={allNames}
          onSave={edSave}
          onClose={() => setEditing(false)}
        />
      ) : null}

      {menu && songById(menu.id) ? (
        <div
          ref={menuRef}
          className="rmenu outline-none"
          role="menu"
          tabIndex={-1}
          onKeyDown={menuKeys}
          onContextMenu={(e) => e.preventDefault()}
          data-rmenu={menu.id}
        >
          <div className={RMH}>
            {songById(menu.id)!.t} — {songById(menu.id)!.r}
          </div>
          <button className={RMI} role="menuitem" data-rm="play" onClick={() => menuAct('play')}>
            <Icon name="i-play" />
            <span>播放</span>
          </button>
          <button className={RMI} role="menuitem" data-rm="next" onClick={() => menuAct('next')}>
            <Icon name="i-next" />
            <span>下一首播放</span>
          </button>
          <button className={RMI} role="menuitem" data-rm="queue" onClick={() => menuAct('queue')}>
            <Icon name="i-queue" />
            <span>加入播放队列</span>
          </button>
          <i className="rm-sep bg-line block h-[1px] mx-0.5 my-1"></i>
          <button className={RMI} role="menuitem" data-rm="plist" onClick={() => menuAct('plist')}>
            <Icon name="i-list-add" />
            <span>加入歌单…</span>
          </button>
          <button
            className={`${RMI}${favs.has(menu.id) ? ' on' : ''}`}
            role="menuitem"
            data-rm="fav"
            onClick={() => menuAct('fav')}
          >
            <Icon name="i-heart" />
            <span>{favs.has(menu.id) ? '取消收藏' : '收藏'}</span>
          </button>
          {songById(menu.id)!.r ? (
            <button
              className={RMI}
              role="menuitem"
              data-rm="artist"
              onClick={() => menuAct('artist')}
            >
              <Icon name="i-user" />
              <span>查看歌手：{songById(menu.id)!.r}</span>
            </button>
          ) : null}
          {songById(menu.id)!.b ? (
            <button
              className={RMI}
              role="menuitem"
              data-rm="album"
              onClick={() => menuAct('album')}
            >
              <Icon name="i-disc" />
              <span>查看专辑：{songById(menu.id)!.b}</span>
            </button>
          ) : null}
          <i className="rm-sep bg-line block h-[1px] mx-0.5 my-1"></i>
          <button
            className={`${RMI} danger`}
            role="menuitem"
            data-rm="del"
            onClick={() => menuAct('del')}
          >
            <Icon name="i-trash" />
            <span>从歌单移除</span>
          </button>
        </div>
      ) : null}

      {delOpen ? (
        <div
          className="rc-mask cf-mask items-center bg-[rgba(30,27,48,.26)] flex inset-0 justify-center p-3.5 fixed z-32"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDelOpen(false)
          }}
        >
          <div
            className="rc-dialog cf-dialog bg-surface border-line border-solid border flex flex-col gap-2.5 max-w-full pb-[13px] pt-[15px] px-[17px] rounded-xl shadow-pop w-[344px]"
            role="dialog"
            aria-modal="true"
          >
            <div className="rc-h [&_b]:text-ink [&_b]:text-title [&_b]:font-bold [&_b]:tracking-[.2px] items-center flex justify-between mb-[1px]">
              <b>删除歌单？</b>
              <Tooltip content="关闭">
                <button
                  className="rc-x [&_.icon]:h-[13px] [&_.icon]:w-[13px] text-ink-3 grid duration-150 h-5.5 hover:bg-surface-2 hover:text-ink place-items-center rounded-ctl transition-all w-5.5"
                  onClick={() => setDelOpen(false)}
                >
                  <Icon name="i-close" />
                </button>
              </Tooltip>
            </div>

            <div className="cf-song items-center bg-surface-2 flex gap-[9px] min-w-0 px-2 py-[7px] rounded-card">
              <span
                className={`cf-cv g${(playlist.cv % 4) + 1} bg-[linear-gradient(135deg,#F6D365,#F9A03F)] flex-none h-8.5 relative overflow-hidden rounded-ctl shadow-[inset_0_0_0_1px_rgba(255,255,255,.16)] w-8.5`}
              >
                <CoverImg raw={playlist.coverUrl} width={96} />
              </span>
              <span className="cf-info [&_b]:text-ink [&_b]:text-ui [&_b]:font-semibold [&_b]:overflow-hidden [&_b]:text-ellipsis [&_b]:whitespace-nowrap [&_span]:text-ink-2 [&_span]:text-micro [&_span]:overflow-hidden [&_span]:text-ellipsis [&_span]:whitespace-nowrap flex flex-1 flex-col gap-[1px] min-w-0">
                <b>{playlist.name}</b>
                <span>{sub}</span>
              </span>
            </div>

            <div className="cf-note text-ink-2 text-micro leading-[1.5]">
              只删除歌单本身，歌单里的歌曲和本地文件不受影响。
            </div>

            <div className="rc-f [&_.btn-soft]:px-[13px] [&_.btn-soft]:py-[5px] [&_.btn-solid]:px-[13px] [&_.btn-solid]:py-[5px] items-center flex gap-1.5 justify-end mt-[3px]">
              <button ref={delCancelRef} className="btn-soft" onClick={() => setDelOpen(false)}>
                取消
              </button>
              <button
                className="btn-solid cf-ok bg-[#C8625C] shadow-[0_2px_6px_rgba(200,98,92,.3)]"
                onClick={() => {
                  setDelOpen(false)
                  onDelete()
                }}
              >
                删除
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
