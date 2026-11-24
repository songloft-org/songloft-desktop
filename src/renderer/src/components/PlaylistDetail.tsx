import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import type { PlaybackContext, Song as ServerSong } from '@shared/types'
import { getPlaylistSongs } from '@/api/endpoints'
import { sec as secOf } from '@/lib/format'
import { songToRow, type LibraryRow } from '@/lib/song-row'
import { useAuth } from '@/state/useAuth'
import { usePlayer } from '@/state/usePlayer'
import { usePlaylists } from '@/state/usePlaylists'
import { LibraryList } from './LibraryCore'
import { CoverImg } from './ui/CoverImg'
import { RMI, RMH } from '@/lib/wbui'
import { Icon } from './ui/Icon'
import { Tooltip } from './ui/Tooltip'
import { menuKeys, ptRect, useRmenu } from './rmenu'
import { InfiniteFoot, useInfinite } from '@/lib/infinite'
import { markFresh, useStaleReload } from '@/lib/stale'
import { useSelectAllShortcut } from '@/lib/use-select-all-shortcut'
import { toast as pushToast } from '@/state/useToasts'
import { useDismissOnOutside } from '@/lib/use-dismiss-on-outside'
import { SelectionBar } from './SelectionBar'

export type Playlist = {
  key: string
  name: string
  meta: string
  cv: number
  hid?: boolean
  /** 服务端封面原始路径（cover_url）：有值时大图叠真图，渐变只作兜底 */
  coverUrl?: string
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
  'dd-item [&.on]:bg-accent-soft [&.on]:font-semibold [&.on]:text-accent [&.on_.ck]:opacity-100 [&.on_.hint]:opacity-72 [&.on_.hint]:text-accent [&_.ck]:flex-none [&_.ck]:h-[11px] [&_.ck]:opacity-0 [&_.ck]:text-accent [&_.ck]:w-[11px] [&_.hint]:flex-none [&_.hint]:tabular-nums [&_.hint]:text-[9px] [&_.hint]:text-ink-3 [&_.nm]:flex-1 [&_.nm]:min-w-0 [&_.nm]:overflow-hidden [&_.nm]:text-ellipsis [&_.nm]:whitespace-nowrap duration-[100ms] flex gap-1.5 hover:bg-surface-2 hover:text-ink items-center pb-[5px] pl-1.5 pr-2 pt-[5px] rounded-md text-[10.5px] text-ink-2 text-left transition-all w-full'

const BTN_SOLID =
  'btn-solid [&_.icon]:h-3 [&_.icon]:w-3 items-center bg-accent border-transparent border-solid border flex duration-[150ms] flex-none gap-1.5 hover:brightness-[1.07] px-3 py-[5px] rounded-[14px] shadow-[0_2px_6px_rgba(127,119,221,.3)] text-[10.5px] text-white transition-all'
const BTN_SOFT =
  'btn-soft [&_.icon]:h-3 [&_.icon]:w-3 items-center bg-surface-2 border-line border-solid border flex duration-[150ms] flex-none gap-1.5 hover:border-accent hover:text-accent px-3 py-[5px] rounded-[14px] text-[10.5px] text-ink-2 transition-all'
const LNK =
  'lnk [&.icobtn.on]:bg-accent-soft [&.icobtn.on]:text-accent [&.icobtn.on_.icon]:text-accent [&.icobtn]:px-1.5 [&.icobtn]:py-[3px] [&.icobtn_.icon]:h-[13px] [&.icobtn_.icon]:w-[13px] [&:hover_.icon]:text-accent [&_.icon]:duration-[120ms] [&_.icon]:h-3 [&_.icon]:text-ink-3 [&_.icon]:transition-all [&_.icon]:w-3 items-center flex duration-[120ms] gap-[5px] hover:bg-surface-2 hover:text-ink px-[7px] py-[3px] rounded-[5px] text-[10px] text-ink-2 transition-all whitespace-nowrap'
const VSW =
  'vsw [&_button.on]:bg-surface [&_button.on]:shadow-[0_1px_2px_rgba(0,0,0,.07)] [&_button.on]:text-accent [&_button:not(.on):hover]:text-accent [&_button]:duration-[120ms] [&_button]:grid [&_button]:h-4.5 [&_button]:place-items-center [&_button]:rounded [&_button]:text-ink-3 [&_button]:transition-all [&_button]:w-5.5 [&_button_.icon]:h-[11px] [&_button_.icon]:w-[11px] items-center bg-surface-2 border-line border-solid border flex flex-none gap-[1px] ml-1 p-[1px] rounded-md'
const CHIP =
  'chip [&.on]:bg-accent-soft [&.on]:border-transparent [&.on]:font-semibold [&.on]:text-accent [&:hover:not(.on)]:border-accent [&:hover:not(.on)]:text-accent bg-surface border-line border-solid border duration-[120ms] px-2.5 py-1 rounded-xl text-[10px] text-ink-2 transition-all'
const DD_MENU =
  'dd-menu bg-surface border-line border-solid border invisible min-w-[170px] opacity-0 origin-top-right p-1 pointer-events-none absolute right-0 rounded-[9px] scale-.98 shadow-[var(--shadow)] top-[calc(100%_+_6px)] transition-[opacity_.12s,transform_.12s,visibility_.12s] z-[60]'
// 歌单描述与名字一一对应，存在模块级（原稿 PDESC 同款做法，进详情/重开弹窗都还在）
const PDESC: Record<string, string> = {}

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
  onRename: (name: string) => void
  onToggleHide: () => void
  onTogglePin: () => void
  onDelete: () => void
  /** 点大图换封面：走父级的文件选择 + 上传（真封面） */
  onCover?: () => void
  active?: boolean
}) {
  const [name, setName] = useState(playlist.name)
  const [q, setQ] = useState('')
  const [view, setView] = useState<'list' | 'grid'>('list')
  const [sortIdx, setSortIdx] = useState(0)
  const [sortOpen, setSortOpen] = useState(false)
  const sortRef = useRef<HTMLDivElement>(null)
  const closeSort = useCallback(() => setSortOpen(false), [])
  useDismissOnOutside(sortRef, sortOpen, closeSort)
  const [dim, setDim] = useState('')
  const [showHidden, setShowHidden] = useState(false)
  const [playId, setPlayId] = useState('')
  const [menu, setMenu] = useState<{ id: string; rect: DOMRect } | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [toast, setToast] = useState('')
  const [editing, setEditing] = useState(false)
  const [delOpen, setDelOpen] = useState(false)
  const delCancelRef = useRef<HTMLButtonElement>(null)
  const [desc, setDesc] = useState('')
  const [edErrOn, setEdErrOn] = useState(false)
  const [edHint, setEdHint] = useState('列表和详情标题都用这个名字，最多 24 个字')
  const edNameRef = useRef<HTMLInputElement>(null)
  const edFromRef = useRef('')
  const paneRef = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const timer = useRef<number | undefined>(undefined)
  /*
   * 真数据：GET /playlists/{id}/songs（歌单 id 就在 playlist.key —— 父级用 String(id) 当 key）。
   * 行走 songToRow（曲库同口径：真封面 / 加入时间 / 隐藏语义都在），raw 按行序对回播放队列。
   */
  const plId = Number(playlist.key)
  const client = useAuth((s) => (s.status === 'authenticated' ? s.client : null))
  const [rawSongs, setRawSongs] = useState<ServerSong[]>([])
  const [loadFailed, setLoadFailed] = useState(false)
  const loadSongs = useCallback(() => {
    if (!client) {
      setRawSongs([])
      return
    }
    getPlaylistSongs(client, plId, { limit: 500 })
      .then((res) => {
        markFresh(`playlist:${plId}`)
        setRawSongs(res.songs)
        setLoadFailed(false)
      })
      .catch(() => setLoadFailed(true))
  }, [client, plId])
  useEffect(() => {
    loadSongs()
  }, [loadSongs])
  // 页面保活后的切回：歌单内容过期才静默重拉（上传封面等写操作已同步更新，TTL 内零请求）
  useStaleReload(Boolean(active), [{ key: `playlist:${plId}`, reload: () => loadSongs() }])
  const songs = useMemo(() => rawSongs.map(songToRow), [rawSongs])
  const favoriteIds = usePlaylists((s) => s.favoriteIds)
  const favs = useMemo(() => new Set(Array.from(favoriteIds, String)), [favoriteIds])

  useEffect(() => () => window.clearTimeout(timer.current), [])
  // 删除确认框打开时焦点默认落「取消」，回车不会误删
  useEffect(() => {
    if (delOpen) delCancelRef.current?.focus()
  }, [delOpen])

  const notify = (msg: string) => {
    setToast(msg)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setToast(''), 1800)
  }

  // 「刷新」= 数据按歌单名重算 + 临时状态归零 + 滚回顶部；720ms 防连点（原稿 pdReload + #pd-refresh）
  const reload = () => {
    if (refreshing) return
    setRefreshing(true)
    setQ('')
    setSortIdx(0)
    setSortOpen(false)
    setDim('')
    setShowHidden(false)
    setPlayId('')
    // 滚动层=详情根（paneRef）：列表根已切 flow 外滚形态，不再自身可滚
    paneRef.current?.scrollTo(0, 0)
    clearSel() // 重新读取后行集可能整个换掉，选中集一并作废
    loadSongs() // 真数据源：重新拉一遍歌单歌曲
    notify('已重新读取「' + playlist.name + '」')
    window.setTimeout(() => setRefreshing(false), 720)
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
    if (playId === id) setPlayId('')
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
    setPlayId(id)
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
    if (k === 'artist') {
      notify('查看歌手：' + o.r)
      return
    }
    if (k === 'album') {
      notify('查看专辑：' + o.b.replace(/[《》]/g, ''))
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
  // 都在手（≤500 一次拉全），但无限滚动只渲染了前几页 ——「第一下选已渲染的，再按一次
  // 扩到整份」的分层照旧成立。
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
    setPlayId(pickedSongs[0].id)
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
    if (playId && ids.has(playId)) setPlayId('')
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
  // 正在播时主按钮变「停止播放」+ 暂停图标；播放态落在 playId 上（原稿 pdSyncBtns）
  const playing = !!playId
  const playAll = () => {
    if (playId) {
      // 再点一次主按钮 = 暂停 / 继续（播放态归播放器，本页只标记「从这份歌单起播过」）
      void usePlayer.getState().toggle()
      return
    }
    if (!visible.length) {
      notify('这个歌单里没有可播放的歌')
      return
    }
    setPlayId(visible[0].id)
    void usePlayer.getState().playSongs(rawSorted, 0, playCtx)
    paneRef.current?.scrollTo(0, 0)
    notify(
      '播放「' + playlist.name + '」全部 ' + visible.length + ' 首 · 从「' + visible[0].t + '」开始'
    )
  }
  // 大图换封面走父级的文件上传（POST /playlists/{id}/cover），上传成功后
  // store 更新 playlists → coverUrl 变化 → 封面自动换新，这里不落本地态
  // ---- 编辑信息：改名 / 改描述（原稿 edOpen/edSave 口径）----
  useEffect(() => {
    if (!editing) return
    edFromRef.current = playlist.name
    setName(playlist.name)
    setDesc(PDESC[playlist.name] || '')
    setEdErrOn(false)
    setEdHint('列表和详情标题都用这个名字，最多 24 个字')
    edNameRef.current?.focus()
    edNameRef.current?.select()
  }, [editing, playlist.name])
  const edErr = (msg: string) => {
    setEdErrOn(true)
    setEdHint(msg)
    edNameRef.current?.focus()
  }
  const edSave = () => {
    const now = name.trim()
    const d = desc.trim()
    const old = edFromRef.current
    if (!now) return edErr('歌单名不能为空')
    if (now !== old && (allNames || []).includes(now)) return edErr('已经有同名歌单了，换一个')
    if (now !== old) onRename(now)
    if (d) PDESC[now] = d
    else delete PDESC[now]
    setEditing(false)
    notify(now === old ? '已更新「' + now + '」的信息' : '已改名为「' + now + '」')
  }

  return (
    /* 滚动层=详情根（与曲库同款外滚形态）：根撑满 page-keep，右缘即窗缘，
         挂 .lib-outer 复用窗缘滚动条样式组；内容（头部/工具栏/列表/页脚）自然长高，
         由本层统一滚——列表根用 flow 形态不再自带滚动（见 LibraryList 的 flow 注释）。 */
    <div
      ref={paneRef}
      className="content on lib-outer flex-1 overflow-x-hidden overflow-y-auto relative px-7.5 py-6.5"
      data-pane="pl-detail"
    >
      <div className="pd-head items-start flex flex-none gap-3.5">
        <Tooltip content="点击更换封面">
          <button
            className="pd-cv group [&:hover_.pd-cvov]:opacity-100 [&:focus-visible_.pd-cvov]:opacity-100 border-0 cursor-pointer flex-none h-[92px] m-0 overflow-hidden p-0 relative rounded-[10px] shadow-[0_4px_14px_rgba(40,35,80,.16)] w-[92px]"
            aria-label="更换封面"
            onClick={() => onCover?.()}
          >
            <span
              className={`pd-cvbg after:bg-[radial-gradient(circle_at_68%_18%,rgba(255,255,255,.28),transparent_62%)] after:content-[''] after:inset-0 after:absolute block h-full relative w-full g${(playlist.cv % 4) + 1}`}
            >
              <CoverImg raw={playlist.coverUrl} width={256} />
            </span>
            <span className="pd-cvov [&_.icon]:h-[15px] [&_.icon]:w-[15px] absolute bg-[rgba(12,10,24,.56)] duration-[160ms] flex flex-col font-normal gap-[3px] inset-0 items-center justify-center opacity-0 text-[9px] text-white tracking-[.2px] transition-opacity">
              <Icon name="i-camera" />
              更换封面
            </span>
          </button>
        </Tooltip>
        <div className="flex flex-1 flex-col min-w-0">
          <Tooltip content="返回歌单列表">
            <button
              className="-ml-1 [&:hover_.icon]:text-accent [&_.icon]:h-[13px] [&_.icon]:text-ink-3 [&_.icon]:w-[13px] [&_.icon]:duration-[120ms] [&_.icon]:transition-all items-center text-ink-3 flex duration-[120ms] gap-1 hover:text-accent px-1 py-[1px] rounded-[4px] self-start text-[10.5px] transition-all"
              onClick={onBack}
            >
              <Icon name="i-back" />
              全部歌单
            </button>
          </Tooltip>
          <div className="pd-title font-bold leading-[1.25] mt-[1px] text-[17px] text-ink tracking-[.2px] truncate">
            {name}
          </div>
          <div className="pd-sub mt-[3px] text-[10.5px] text-ink-3">{sub}</div>
          <div className="items-center flex flex-none gap-1.5 mt-[9px]">
            <Tooltip content={playing ? '停止播放这个歌单' : '从第一首开始播这个歌单'}>
              <button className={BTN_SOLID} onClick={playAll}>
                <Icon name={playing ? 'i-pause' : 'i-play'} />
                {playing ? '停止播放' : '播放全部'}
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
                className="lnk [&_.icon]:h-3 [&_.icon]:w-3 [&_.icon]:text-ink-3 [&:hover_.icon]:text-[#C8625C] items-center flex duration-[120ms] gap-[5px] hover:bg-[rgba(217,112,107,.11)] hover:text-[#C8625C] px-[7px] py-[3px] rounded-[5px] text-[10px] text-ink-2 transition-all whitespace-nowrap"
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
        <label className="[&:focus-within]:bg-surface [&:focus-within]:border-accent items-center bg-surface-2 border-line border-solid border flex flex-none gap-1.5 h-6 px-2 rounded-[7px] transition-all w-[172px]">
          <Icon name="i-search" className="h-[13px] w-[13px] text-ink-3" />
          <input
            className="bg-transparent border-0 flex-1 min-w-0 outline-none p-0 text-[10.5px] text-ink"
            placeholder="搜索歌名 / 歌手"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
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
              <button className={view === 'list' ? 'on' : ''} onClick={() => setView('list')}>
                <Icon name="i-list-music" />
              </button>
            </Tooltip>
            <Tooltip content="缩略图视图">
              <button className={view === 'grid' ? 'on' : ''} onClick={() => setView('grid')}>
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
              <em className="not-italic tabular-nums text-[9px] text-ink-3">{d.count}</em>
            </button>
          ))}
        </div>
      ) : null}

      <div ref={bodyRef} className="flex flex-1 flex-col" id="pd-body">
        {visible.length ? (
          <LibraryList
            flow
            songs={inf.items}
            view={view}
            current={currentId ?? playId}
            selected={null}
            selection={pickedIds}
            /* 单击 / Ctrl / Shift 的选中语义在库层裁决（见 LibraryList.rowClick）；
               手动点选即退出「全选整份筛选」，选中集以最后一次操作为准 */
            onSelectionChange={(ids) => {
              setAllPicked(false)
              setSelIds(new Set(ids))
            }}
            /* 多选模型接管了单击（不再点亮 playId 高亮）；起播由双击 / 菜单承担 */
            onSelect={() => undefined}
            withSrc
            withAct
            favs={favs}
            moreId={menu?.id}
            footer={<InfiniteFoot inf={inf} />}
            onPlay={(id) => {
              setPlayId(id)
              playRow(id)
            }}
            onFav={toggleFav}
            onMore={openMenu}
          />
        ) : (
          <div className="[&_.icon]:h-7 [&_.icon]:opacity-42 [&_.icon]:w-7 [&_b]:font-semibold [&_b]:text-[12px] [&_b]:text-ink-2 [&_span]:text-[10px] [&_span]:text-ink-3 flex flex-1 flex-col gap-[7px] items-center justify-center text-ink-3">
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
          sticky 在滚动层（详情根）底部，滚到哪都钉在窗底 */}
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

      {editing ? (
        <div
          className="rc-mask open [&.open]:flex items-center bg-[rgba(30,27,48,.26)] hidden inset-0 justify-center p-3.5 absolute z-30"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditing(false)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              edSave()
            } else if (e.key === 'Escape') {
              e.preventDefault()
              setEditing(false)
            }
          }}
        >
          <div
            className="rc-dialog bg-surface border-line border-solid border flex flex-col gap-[9px] max-w-full pb-[13px] pt-[15px] px-[17px] rounded-xl shadow-[0_20px_48px_rgba(20,18,40,.26)] w-[358px]"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ed-title"
          >
            <div className="rc-h [&_b]:text-ink [&_b]:text-[13px] [&_b]:font-bold [&_b]:tracking-[.2px] items-center flex justify-between mb-[1px]">
              <b id="ed-title">编辑歌单信息</b>
              <Tooltip content="关闭">
                <button
                  className="rc-x [&_.icon]:h-[13px] [&_.icon]:w-[13px] text-ink-3 grid duration-[120ms] h-5.5 hover:bg-surface-2 hover:text-ink place-items-center rounded-[5px] transition-all w-5.5"
                  aria-label="关闭"
                  onClick={() => setEditing(false)}
                >
                  <Icon name="i-close" />
                </button>
              </Tooltip>
            </div>

            <div className="rc-field flex flex-col gap-1">
              <label className="rc-l text-ink-2 text-[10.5px] font-semibold" htmlFor="ed-name">
                歌单名
              </label>
              <input
                ref={edNameRef}
                className={`rc-in [&.err]:border-[#D9706B] [&.err]:shadow-[0_0_0_2px_rgba(217,112,107,.13)] bg-surface-2 border-line border-solid border text-ink duration-[120ms] focus:bg-surface focus:border-accent focus:outline-none focus:shadow-[0_0_0_2px_rgba(127,119,221,.13)] text-[10.5px] h-7 placeholder:text-ink-3 px-[9px] py-0 rounded-[7px] transition-all${edErrOn ? ' err' : ''}`}
                id="ed-name"
                type="text"
                maxLength={24}
                autoComplete="off"
                spellCheck={false}
                placeholder="给这个歌单起个名字"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <div
                className={`rc-hint [&.err]:text-[#C8625C] text-ink-3 text-[9.5px] leading-[1.45]${edErrOn ? ' err' : ''}`}
                id="ed-name-hint"
              >
                {edHint}
              </div>
            </div>

            <div className="rc-field flex flex-col gap-1">
              <label className="rc-l text-ink-2 text-[10.5px] font-semibold" htmlFor="ed-desc">
                描述
              </label>
              <input
                className="rc-in [&.err]:border-[#D9706B] [&.err]:shadow-[0_0_0_2px_rgba(217,112,107,.13)] bg-surface-2 border-line border-solid border text-ink duration-[120ms] focus:bg-surface focus:border-accent focus:outline-none focus:shadow-[0_0_0_2px_rgba(127,119,221,.13)] text-[10.5px] h-7 placeholder:text-ink-3 px-[9px] py-0 rounded-[7px] transition-all"
                id="ed-desc"
                type="text"
                maxLength={40}
                autoComplete="off"
                spellCheck={false}
                placeholder="一句话说说这个歌单（可以留空）"
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
              />
            </div>

            <div className="rc-f [&_.btn-soft]:px-[13px] [&_.btn-soft]:py-[5px] [&_.btn-solid]:px-[13px] [&_.btn-solid]:py-[5px] items-center flex gap-1.5 justify-end mt-[3px]">
              <button
                className="btn-soft [&_.icon]:h-3 [&_.icon]:w-3 items-center bg-surface border-line border-solid border text-ink-2 flex duration-[150ms] flex-none text-[10.5px] gap-1.5 hover:bg-accent-soft hover:border-accent hover:text-accent px-3 py-[5px] rounded-[14px] transition-all"
                onClick={() => setEditing(false)}
              >
                取消
              </button>
              <button
                className="btn-solid [&.is-off]:opacity-42 [&.is-off]:pointer-events-none [&.is-off]:shadow-[none] [&_.icon]:h-3 [&_.icon]:w-3 items-center bg-accent border-transparent border-solid border text-white flex duration-[150ms] flex-none text-[10.5px] gap-1.5 hover:brightness-[1.07] px-3 py-[5px] rounded-[14px] shadow-[0_2px_6px_rgba(127,119,221,.3)] transition-all"
                onClick={edSave}
              >
                保存
              </button>
            </div>
          </div>
        </div>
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
            className="rc-dialog cf-dialog bg-surface border-line border-solid border flex flex-col gap-2.5 max-w-full pb-[13px] pt-[15px] px-[17px] rounded-xl shadow-[0_20px_48px_rgba(20,18,40,.26)] w-[344px]"
            role="dialog"
            aria-modal="true"
          >
            <div className="rc-h [&_b]:text-ink [&_b]:text-[13px] [&_b]:font-bold [&_b]:tracking-[.2px] items-center flex justify-between mb-[1px]">
              <b>删除歌单？</b>
              <Tooltip content="关闭">
                <button
                  className="rc-x [&_.icon]:h-[13px] [&_.icon]:w-[13px] text-ink-3 grid duration-[120ms] h-5.5 hover:bg-surface-2 hover:text-ink place-items-center rounded-[5px] transition-all w-5.5"
                  onClick={() => setDelOpen(false)}
                >
                  <Icon name="i-close" />
                </button>
              </Tooltip>
            </div>

            <div className="cf-song items-center bg-surface-2 flex gap-[9px] min-w-0 px-2 py-[7px] rounded-[9px]">
              <span
                className={`cf-cv g${(playlist.cv % 4) + 1} bg-[linear-gradient(135deg,#F6D365,#F9A03F)] flex-none h-8.5 rounded-[7px] shadow-[inset_0_0_0_1px_rgba(255,255,255,.16)] w-8.5`}
              ></span>
              <span className="cf-info [&_b]:text-ink [&_b]:text-[11.5px] [&_b]:font-semibold [&_b]:overflow-hidden [&_b]:text-ellipsis [&_b]:whitespace-nowrap [&_span]:text-ink-2 [&_span]:text-[9.5px] [&_span]:overflow-hidden [&_span]:text-ellipsis [&_span]:whitespace-nowrap flex flex-1 flex-col gap-[1px] min-w-0">
                <b>{playlist.name}</b>
                <span>{sub}</span>
              </span>
            </div>

            <div className="cf-note text-ink-2 text-[9.8px] leading-[1.5]">
              只删除歌单本身，歌单里的歌曲和本地文件不受影响。
            </div>

            <div className="rc-f [&_.btn-soft]:px-[13px] [&_.btn-soft]:py-[5px] [&_.btn-solid]:px-[13px] [&_.btn-solid]:py-[5px] items-center flex gap-1.5 justify-end mt-[3px]">
              <button
                ref={delCancelRef}
                className="btn-soft [&_.icon]:h-3 [&_.icon]:w-3 items-center bg-surface border-line border-solid border text-ink-2 flex duration-[150ms] flex-none text-[10.5px] gap-1.5 hover:bg-accent-soft hover:border-accent hover:text-accent px-3 py-[5px] rounded-[14px] transition-all"
                onClick={() => setDelOpen(false)}
              >
                取消
              </button>
              <button
                className="btn-solid cf-ok [&_.icon]:h-3 [&_.icon]:w-3 items-center bg-[#C8625C] border-transparent border-solid border text-white flex duration-[150ms] flex-none text-[10.5px] gap-1.5 hover:brightness-[1.07] px-3 py-[5px] rounded-[14px] shadow-[0_2px_6px_rgba(200,98,92,.3)] transition-all"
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

      <div className={`toast${toast ? ' on' : ''}`} role="status">
        {toast}
      </div>
    </div>
  )
}
