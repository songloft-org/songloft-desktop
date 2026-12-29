import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { MouseEvent } from 'react'
import type { PlaybackContext, SongSortField, Song as ServerSong } from '@shared/types'
import type { Song } from '@/lib/data'
import type { RadioRow } from '@/lib/dataset'
import { radioToRow } from '@/lib/song-row'
import { useSongRows } from '@/lib/use-song-rows'
import { hiddenSongsTail, splitHidden } from '@/lib/row-visibility'
import { formatBytes } from '@/lib/format'
import { resolveRecentSongs } from '@/lib/recent'
import { pickLocalFiles, useLocalFiles, LOCAL_CONTEXT } from '@/state/useLocalFiles'
import { PLC, PLART, RMI, RMH } from '@/lib/wbui'
import { gradOf } from '@/lib/grad-of'
import {
  addRadios,
  addSongsToPlaylist,
  deleteSong,
  getFacets,
  getAllPlaylistSongs,
  getSongs,
  songsTotal
} from '@/api/endpoints'
import { useAuth } from '@/state/useAuth'
import { useLibrary } from '@/state/useLibrary'
import {
  FAVORITE_PLAYLIST_ID,
  RADIO_FAVORITE_PLAYLIST_ID,
  isDeletablePlaylist,
  usePlaylists
} from '@/state/usePlaylists'
import { isUserPlaylist } from '@shared/playlist'
import { useSongInfo } from '@/state/song-info'
import { useSettings } from '@/state/useSettings'
import { confirmDialog } from '@/state/useConfirm'
import { usePaneView } from '@/state/usePaneView'
import { usePlayer } from '@/state/usePlayer'
import { toast as pushToast } from '@/state/useToasts'
import { useUi, type LibraryRoute } from '@/state/useUi'
import { CoverImg } from './ui/CoverImg'
import { Icon } from './ui/Icon'
import { Tooltip } from './ui/Tooltip'
import { PlaylistMetaModal } from './ui/PlaylistMetaModal'
import { isFirstLoad } from '@/lib/first-load'
import { SongListSkeleton } from './ui/SongListSkeleton'
import { LibraryList } from './LibraryCore'
import { PlaylistDetail } from './PlaylistDetail'
import {
  DimBrowseView,
  FolderTreeView,
  RadioList,
  dimCount,
  folderSongsAt,
  sortSongs
} from './LibraryViews'
import { InfiniteFoot, useInfinite, useInfiniteRemote } from '@/lib/infinite'
import { playAllSongs } from '@/lib/play-all'
import { useSelectAllShortcut } from '@/lib/use-select-all-shortcut'
import { useDismissOnOutside } from '@/lib/use-dismiss-on-outside'
import { markFresh, useStaleReload } from '@/lib/stale'
import { menuKeys, ptRect, useRmenu } from './rmenu'
import { SelectionBar } from './SelectionBar'

/* 内容页壳：padding 统一由 .normal-body 的父规则给（pt 0 / pb 6px 圆角半高 / px 6.5），
   这里不再重复声明，避免两层规则互相牵制 */
const CONTENT = 'content on gap-3.5 flex-1 overflow-hidden relative'

/** 列表页（曲库/我的收藏/最近播放）的内容壳：滚动层已上移到 App.tsx 的 page-keep，
 *  这里不再锁高度/裁剪 —— min-h-full 保证数据少时撑满一屏（页脚贴底），
 *  数据多时随内容自然长高，滚动交给外层 page-keep。 */
const LIST_CONTENT = 'content on gap-3.5 min-h-full relative'

/** 列表页内容容器：App.tsx 的 page-keep（挂 .lib-outer）是唯一滚动层，全宽顶到
 *  视口右缘（滚动条贴窗缘；1280px 护栏已下放到 .content 自身）；
 *  这里 flex-1 撑满内容壳，数据多于视口时随内容一起长高。
 *  列表模式表头吸顶由 .lt 的 lt-head sticky top-0 对 page-keep 生效。 */
const PAGE_SCROLL = 'flex-1 flex flex-col gap-3.5 relative'
const VHEAD = 'vhead items-end flex flex-none gap-4 justify-between'
const V_TITLE = 'vh-title text-ink text-head font-bold tracking-[.2px]'
const V_SUB = 'vh-sub text-ink-3 text-label mt-[3px]'
const LNK =
  'lnk [&.icobtn.on]:bg-accent-soft [&.icobtn.on]:text-accent [&.icobtn.on_.icon]:text-accent [&.icobtn]:px-1.5 [&.icobtn]:py-[3px] [&.icobtn_.icon]:h-[13px] [&.icobtn_.icon]:w-[13px] [&:hover_.icon]:text-accent [&_.icon]:text-ink-3 [&_.icon]:duration-150 [&_.icon]:h-3 [&_.icon]:transition-all [&_.icon]:w-3 items-center text-ink-2 flex duration-150 text-label gap-[5px] hover:bg-surface-2 hover:text-ink px-[7px] py-[3px] rounded-ctl transition-all whitespace-nowrap'
const SEG =
  'segment [&_button.active]:bg-surface [&_button.active]:text-accent [&_button.active]:font-semibold [&_button.active]:shadow-[0_1px_3px_rgba(0,0,0,.08)] [&_button:not(.active):hover]:text-accent [&_button]:text-ink-3 [&_button]:text-ui [&_button]:px-[13px] [&_button]:py-[3px] [&_button]:rounded-ctl [&_button]:whitespace-nowrap items-center bg-surface-2 border-line border-solid border flex gap-0.5 p-0.5 rounded-ctl'

function useSelection() {
  const [current, setCurrent] = useState<string | null>(null)
  return { current, select: setCurrent }
}

/**
 * 播放动作的两条口子（三个窗格共用；旧 renderer 同口径）：
 * 行双击 / 菜单「播放」= 以这一批为队列从 index 起播；菜单「下一首播放 / 加入播放队列」
 * = addToQueue 入队。真源是 usePlayer（播放核心），窗格自己不留播放状态。
 */
function playAt(songs: ServerSong[], index: number, context: PlaybackContext): void {
  void usePlayer.getState().playSongs(songs, Math.max(0, index), context)
}
function queueSong(song: ServerSong, position: 'next' | 'end'): void {
  usePlayer.getState().addToQueue([song], position)
}

const LIB_LNK =
  'lnk [&.icobtn.on]:bg-accent-soft [&.icobtn.on]:text-accent [&.icobtn.on_.icon]:text-accent [&.icobtn]:px-1.5 [&.icobtn]:py-[3px] [&.icobtn_.icon]:h-[13px] [&.icobtn_.icon]:w-[13px] [&:hover_.icon]:text-accent [&_.icon]:text-ink-3 [&_.icon]:duration-150 [&_.icon]:h-3 [&_.icon]:transition-all [&_.icon]:w-3 items-center text-ink-2 flex duration-150 text-label gap-[5px] hover:bg-surface-2 hover:text-ink px-[7px] py-[3px] rounded-ctl transition-all whitespace-nowrap'
const LIB_VSW =
  'vsw [&_button.on]:bg-surface [&_button.on]:text-accent [&_button.on]:shadow-[0_1px_2px_rgba(0,0,0,.07)] [&_button:not(.on):hover]:text-accent [&_button]:text-ink-3 [&_button]:grid [&_button]:duration-150 [&_button]:h-4.5 [&_button]:place-items-center [&_button]:rounded [&_button]:transition-all [&_button]:w-5.5 [&_button_.icon]:h-[11px] [&_button_.icon]:w-[11px] items-center bg-surface-2 border-line border-solid border flex flex-none gap-[1px] ml-1 p-[1px] rounded-md'
const LIB_SUB =
  'lib-sub [&_button.on]:bg-surface [&_button.on]:text-accent [&_button.on]:shadow-[0_1px_2px_rgba(0,0,0,.08)] [&_button.on_b]:opacity-75 [&_button:not(.on):hover]:text-accent [&_button]:text-ink-3 [&_button]:duration-150 [&_button]:text-label [&_button]:px-[9px] [&_button]:py-0.5 [&_button]:rounded-ctl [&_button]:transition-all [&_button]:whitespace-nowrap [&_button_b]:font-semibold [&_button_b]:tabular-nums [&_button_b]:ml-[3px] [&_button_b]:opacity-50 items-center bg-surface-2 border-line border-solid border flex flex-none gap-0.5 p-0.5 rounded-ctl'
const SRC_LABEL: Record<'local' | 'radio' | 'server', string> = {
  local: '本地',
  radio: '电台',
  server: '服务器'
}
const DD_MENU =
  'dd-menu bg-surface border-line border-solid border min-w-[170px] opacity-0 origin-top-right p-1 pointer-events-none absolute rounded-card right-0 shadow-[var(--shadow)] scale-.98 top-[calc(100%_+_6px)] transition-[opacity_.12s,transform_.12s,visibility_.12s] invisible z-[60]'
const CHIP =
  'chip [&.on]:bg-accent-soft [&.on]:border-transparent [&.on]:text-accent [&.on]:font-semibold [&:hover:not(.on)]:border-accent [&:hover:not(.on)]:text-accent bg-surface border-line border-solid border text-ink-2 duration-150 text-label px-2.5 py-1 rounded-xl transition-all'

// 歌单卡 ⋯ 菜单头部的「名字 | 一句话描述」（原稿 PDESC）

const RM_SEP = <i className="rm-sep bg-line block h-[1px] mx-0.5 my-1"></i>

// ---------- 共享弹窗：添加电台（一条流地址 + 标题，可选视频流；原稿 rad-modal） ----------
type RadioStation = RadioRow & { vid?: boolean }

function radFmt(u: string) {
  if (/\.m3u8(\?|#|$)/i.test(u)) return 'HLS'
  if (/\.aac(\?|#|$)/i.test(u)) return 'AAC'
  if (/\.(mp3|ogg|opus)(\?|#|$)/i.test(u)) return 'MP3'
  return 'HLS'
}

const RC_L = 'rc-l text-ink-2 text-label font-semibold'
const RC_IN =
  'rc-in [&.err]:border-[#D9706B] [&.err]:shadow-[0_0_0_2px_rgba(217,112,107,.13)] bg-surface-2 border-line border-solid border text-ink duration-150 focus:bg-surface focus:border-accent focus:outline-none focus:shadow-[0_0_0_2px_rgba(127,119,221,.13)] text-label h-7 placeholder:text-ink-3 px-[9px] py-0 rounded-ctl transition-all'
const RC_HINT = 'rc-hint [&.err]:text-[#C8625C] text-ink-3 text-micro leading-[1.45]'

function AddRadioModal({
  stations,
  onAdd,
  onClose
}: {
  stations: RadioStation[]
  onAdd: (r: RadioStation) => Promise<void>
  onClose: () => void
}) {
  const [url, setUrl] = useState('')
  const [name, setName] = useState('')
  const [vid, setVid] = useState(false)
  const [err, setErr] = useState('')
  const urlRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    urlRef.current?.focus()
  }, []) // 打开就聚焦地址输入
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [onClose])

  const fail = (msg: string) => {
    setErr(msg)
    urlRef.current?.focus()
  }
  const submit = () => {
    const u = url.trim()
    if (!u) return fail('先填播放地址，一条流地址就能听')
    if (!/^https?:\/\//i.test(u)) return fail('地址要以 http:// 或 https:// 开头')
    const dup = stations.find((r) => r.url === u)
    if (dup) return fail('这个地址已经在列表里了：' + dup.n)
    // 格式从地址后缀推断，码率未知就不假装知道（原稿 radSubmit）。
    // 添加是异步真请求：失败把错误就地显示（表单保留，不用重填），成功由外面关弹窗
    void Promise.resolve(
      onAdd({
        n: name.trim() || '未命名电台',
        url: u,
        fmt: radFmt(u),
        br: 0,
        live: true,
        vid,
        cv: ('g' + ((stations.length % 4) + 1)) as RadioStation['cv']
      })
    ).catch((error: unknown) => {
      fail(error instanceof Error ? error.message : '添加失败，请稍后再试')
    })
  }

  return (
    <div
      className="rc-mask items-center bg-[rgba(30,27,48,.26)] flex inset-0 justify-center p-3.5 absolute z-30"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className="rc-dialog bg-surface border-line border-solid border flex flex-col gap-[9px] max-w-full pb-[13px] pt-[15px] px-[17px] rounded-xl shadow-pop w-[358px]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="rc-title"
      >
        <div className="rc-h [&_b]:text-ink [&_b]:text-title [&_b]:font-bold [&_b]:tracking-[.2px] items-center flex justify-between mb-[1px]">
          <b id="rc-title">添加电台</b>
          <Tooltip content="关闭">
            <button
              className="rc-x [&_.icon]:h-[13px] [&_.icon]:w-[13px] text-ink-3 grid duration-150 h-5.5 hover:bg-surface-2 hover:text-ink place-items-center rounded-ctl transition-all w-5.5"
              onClick={onClose}
            >
              <Icon name="i-close" />
            </button>
          </Tooltip>
        </div>

        <div className="rc-field flex flex-col gap-1">
          <label className={RC_L} htmlFor="rc-url">
            URL 地址
          </label>
          <input
            ref={urlRef}
            className={`${RC_IN}${err ? ' err' : ''}`}
            id="rc-url"
            type="text"
            spellCheck={false}
            autoComplete="off"
            placeholder="http://.../playlist.m3u8"
            value={url}
            onChange={(e) => {
              setUrl(e.target.value)
              if (err) setErr('')
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submit()
            }}
          />
          <div className={`${RC_HINT}${err ? ' err' : ''}`}>
            {err || '电台的播放地址，HLS（.m3u8）与普通音频流都行'}
          </div>
        </div>

        <div className="rc-field flex flex-col gap-1">
          <label className={RC_L} htmlFor="rc-name">
            标题
          </label>
          <input
            className={RC_IN}
            id="rc-name"
            type="text"
            autoComplete="off"
            placeholder="例如：中国之声"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submit()
            }}
          />
        </div>

        <div className="rc-field flex flex-col gap-1">
          <div className="rc-rowline [&_.switch]:border-0 [&_.switch]:cursor-pointer [&_.switch]:flex-none [&_.switch]:p-0 items-center flex gap-2.5 justify-between">
            <span className={RC_L}>视频内容</span>
            <Tooltip content="开启后按视频流渲染">
              <button
                className={`switch [&.on::after]:left-[13px] [&.on]:bg-accent after:bg-white after:content-[''] after:duration-150 after:h-[11px] after:left-0.5 after:absolute after:rounded-full after:top-0.5 after:transition-all after:w-[11px] bg-line duration-150 flex-none h-[15px] relative rounded-card transition-all w-6.5${vid ? ' on' : ''}`}
                role="switch"
                aria-checked={vid ? 'true' : 'false'}
                onClick={() => setVid((v) => !v)}
              ></button>
            </Tooltip>
          </div>
          <div className={RC_HINT}>此链接含视频画面（如电视直播），开启后播放页渲染画面</div>
        </div>

        <div className="rc-f [&_.btn-soft]:px-[13px] [&_.btn-soft]:py-[5px] [&_.btn-solid.is-off]:pointer-events-auto [&_.btn-solid]:px-[13px] [&_.btn-solid]:py-[5px] items-center flex gap-1.5 justify-end mt-[3px]">
          <button className="btn-soft" onClick={onClose}>
            取消
          </button>
          <button
            className={`btn-solid transition-all${url.trim() ? '' : ' is-off'}`}
            onClick={submit}
          >
            <Icon name="i-plus" />
            添加
          </button>
        </div>
      </div>
    </div>
  )
}
const SORT_SETS: Record<'radio' | 'server', [string, string][]> = {
  radio: [
    ['名称', 'A → Z'],
    ['码率', '高 → 低']
  ],
  // 全部歌曲列表页（曲库 server / 本地收件箱 / 收藏）统一这套七档；默认档 = 加入时间 早 → 晚
  server: [
    ['加入时间', '早 → 晚'],
    ['加入时间', '晚 → 早'],
    ['名称', 'A → Z'],
    ['歌手', 'A → Z'],
    ['专辑', 'A → Z'],
    ['时长', '长 → 短'],
    ['年份', '新 → 旧']
  ]
}

/**
 * 服务端排序档位 → 服务端排序字段（真数据源走后端 sort/order 参数，客户端不再重排）。
 * 档位顺序与 SORT_SETS.server 一一对应；默认档（0）= 加入时间 早 → 晚。
 * 字段全部在后端 songOrderWhitelist（filters.go）内。
 */
const SERVER_SORTS: { field: SongSortField; order: 'asc' | 'desc' }[] = [
  { field: 'added_at', order: 'asc' },
  { field: 'added_at', order: 'desc' },
  { field: 'title', order: 'asc' },
  { field: 'artist', order: 'asc' },
  { field: 'album', order: 'asc' },
  { field: 'duration', order: 'desc' },
  { field: 'year', order: 'desc' }
]

/** 空态块（本地列表为空 / 未连接服务器 / 服务器曲库为空共用同一套版式） */
const LIB_EMPTY =
  'lib-empty [&_.btn-solid]:mt-[5px] [&_.icon]:h-7 [&_.icon]:opacity-42 [&_.icon]:w-7 [&_b]:text-ink-2 [&_b]:text-body [&_b]:font-semibold [&_span]:text-ink-3 [&_span]:text-label items-center text-ink-3 flex flex-1 flex-col gap-[7px] justify-center'
const DD_ITEM =
  'dd-item [&.on]:bg-accent-soft [&.on]:font-semibold [&.on]:text-accent [&.on_.ck]:opacity-100 [&.on_.hint]:opacity-72 [&.on_.hint]:text-accent [&_.ck]:flex-none [&_.ck]:h-[11px] [&_.ck]:opacity-0 [&_.ck]:text-accent [&_.ck]:w-[11px] [&_.hint]:flex-none [&_.hint]:tabular-nums [&_.hint]:text-micro [&_.hint]:text-ink-3 [&_.nm]:flex-1 [&_.nm]:min-w-0 [&_.nm]:overflow-hidden [&_.nm]:text-ellipsis [&_.nm]:whitespace-nowrap duration-100 flex gap-1.5 hover:bg-surface-2 hover:text-ink items-center pb-[5px] pl-1.5 pr-2 pt-[5px] rounded-md text-label text-ink-2 text-left transition-all w-full'
const DIMS = [
  { id: 'artist', label: '歌手' },
  { id: 'album', label: '专辑' },
  { id: 'genre', label: '流派' },
  { id: 'lang', label: '语种' },
  { id: 'style', label: '风格' }
] as const

/** 分面维度 → facets API 的 field（lang 在 UI 里叫 lang，API 叫 language） */
const DIM_FIELD = {
  artist: 'artist',
  album: 'album',
  genre: 'genre',
  lang: 'language',
  style: 'style'
} as const

export function LibraryPane({ route, active = true }: { route: LibraryRoute; active?: boolean }) {
  const navigate = useUi((s) => s.navigate)
  /*
   * 来源与目录都由路由决定（library/folders/radio/local 四条）：
   * · 选择器高亮、数据分派、Ctrl+A 口径读 `src`；
   * · 文件夹路径读 `route.path`，进下一级 = navigate 一条新路由（Alt+← 因此能逐级退回）。
   * 页面自己不存这两个事实，只有筛选 / 排序 / 已加载这些「同一来源下的临时状态」还留在本地。
   */
  const src: 'local' | 'radio' | 'server' =
    route.name === 'radio' ? 'radio' : route.name === 'local' ? 'local' : 'server'
  const isFolders = route.name === 'folders'
  const routePath = route.name === 'folders' ? route.path : ''
  const path = useMemo(() => routePath.split('/').filter(Boolean), [routePath])
  const [sub, setSub] = useState(0)
  /*
   * 页内搜索：曲库自己的关键词，与标题栏的 useSearch 完全独立（顶栏搜索仍进独立结果页）。
   * kwInput 是输入框原文，keyword 是 300ms 防抖后才参与查询的那一份 —— 服务器列表、
   * 子标签计数、分面计数都以它为准；回车立即落定，清空 / Esc 立即清掉。
   * ★ 换来源时不清关键词：三种来源共用这一条搜索框，词跟着人走。
   */
  const [kwInput, setKwInput] = useState('')
  const [keyword, setKeyword] = useState('')
  useEffect(() => {
    const timer = window.setTimeout(() => setKeyword(kwInput.trim()), 300)
    return () => window.clearTimeout(timer)
  }, [kwInput])
  const clearKeyword = useCallback(() => {
    setKwInput('')
    setKeyword('')
  }, [])
  const searching = keyword !== ''
  // 视图档记忆在本机设置（viewModes.library）：fold 现在是独立路由，这里只剩列表 / 缩略图
  const { view: storedView, choose: chooseView, show: showView } = usePaneView('library')
  const view: 'list' | 'grid' | 'fold' = isFolders
    ? 'fold'
    : storedView === 'grid'
      ? 'grid'
      : 'list'
  const [showHidden, setShowHidden] = useState(false)
  const [sortOpen, setSortOpen] = useState(false)
  const [sortIdx, setSortIdx] = useState(0)
  const sortRef = useRef<HTMLDivElement>(null)
  const closeSort = useCallback(() => setSortOpen(false), [])
  useDismissOnOutside(sortRef, sortOpen, closeSort)
  // 行宽不够（容器查询收窄）时来源分段收成下拉：与排序同一套 sortdd / dd-menu 结构
  const [srcOpen, setSrcOpen] = useState(false)
  const srcRef = useRef<HTMLDivElement>(null)
  const closeSrc = useCallback(() => setSrcOpen(false), [])
  useDismissOnOutside(srcRef, srcOpen, closeSrc)
  const [dimBrowse, setDimBrowse] = useState(false)
  const [dim, setDim] = useState<string>('')
  const [dimLast, setDimLast] = useState<string>('artist')
  const [entry, setEntry] = useState('')
  const [openFolders, setOpenFolders] = useState<Record<string, boolean>>({})
  // 行内红心读真实收藏集合（usePlaylists.favoriteIds；loadFavorites 在会话就绪后同步）
  const favoriteIds = usePlaylists((s) => s.favoriteIds)
  const favs = useMemo(() => new Set(Array.from(favoriteIds, String)), [favoriteIds])
  const [menu, setMenu] = useState<{ id: string; rect: DOMRect } | null>(null)
  const [delCtx, setDelCtx] = useState<{ id: string } | null>(null)
  const [wipe, setWipe] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const delCancelRef = useRef<HTMLButtonElement>(null)
  const { current, select } = useSelection()
  // ── 会话与曲库数据版本（服务器/电台两个真数据源都依赖） ─────────────────
  const auth = useAuth()
  const libraryRevision = useLibrary((s) => s.revision)
  const authed = auth.status === 'authenticated'
  const client = authed ? auth.client : null
  /*
   * 换来源（路由变化）时把「同一来源里的临时状态」清掉：子标签 / 分面 / 排序 / 搜索入口。
   * ★ 这是旧实现的既有口径（e2e 20-sources 依赖：切走再切回服务器是「全部」）。
   * ★ 首帧跳过：挂载时这些状态本来就是初值，不必再 set 一轮。
   * ★ 登录态不在这里改来源 —— 免登录落点由 App 的路由守卫负责（lib/route 的 guestFallback）。
   */
  const prevSrc = useRef(src)
  useEffect(() => {
    if (prevSrc.current === src) return
    prevSrc.current = src
    setSub(0)
    setEntry('')
    setDim('')
    setDimBrowse(false)
    setSortIdx(0)
    if (src !== 'server' && storedView === 'fold') showView('list')
  }, [src, storedView, showView])
  // 收藏集合同步：进页 / 扫描结束后要一次（行内红心与「收藏」菜单都读它）
  useEffect(() => {
    if (client) void usePlaylists.getState().loadFavorites()
  }, [client, libraryRevision])
  // 电台列表：真数据源（type=radio 的歌曲一次拉全；数量级小，不分页）。
  // 原始 Song 留一份给播放（RadioList 的行没有 id，按 url 对回原始歌）
  const [stations, setStations] = useState<RadioStation[]>([])
  const [stationSongs, setStationSongs] = useState<ServerSong[]>([])
  // 请求序号闸：client 切换 / revision 连发时旧响应不得覆盖新响应（其它加载线都有闸，这里补上）
  const stationReqRef = useRef(0)
  const loadStations = useCallback((): Promise<void> => {
    const token = ++stationReqRef.current
    if (!client) {
      setStations([])
      setStationSongs([])
      return Promise.resolve()
    }
    const api = client
    return getSongs(api, { type: 'radio', limit: 500 })
      .then((res) => {
        if (token !== stationReqRef.current) return
        markFresh('library:stations')
        setStationSongs(res.songs)
        setStations(res.songs.map(radioToRow))
      })
      .catch(() => {
        if (token !== stationReqRef.current) return
        setStations([])
        setStationSongs([])
      })
  }, [client])
  useEffect(() => {
    loadStations()
  }, [loadStations, libraryRevision])
  const [radOpen, setRadOpen] = useState(false)
  const [radNew, setRadNew] = useState('')
  // 添加成功后滚到刚加的那条，别让它悄悄跑出视野（原稿 radSubmit）
  useEffect(() => {
    if (!radNew) return
    const el = Array.from(document.querySelectorAll<HTMLElement>('[data-rad]')).find(
      (n) => n.dataset.rad === radNew
    )
    el?.scrollIntoView({ block: 'nearest' })
    setRadNew('')
  }, [radNew])

  /*
   * 电台的「展示」与「数据」分开：stations 只用来渲染（搜索态下是过滤后的一份），
   * stationSongs 永远保留全量 —— 按 url 回查原始歌、添加电台查重都还得靠它。
   */
  const shownStations = useMemo(() => {
    if (!searching) return stations
    const k = keyword.toLowerCase()
    return stations.filter((r) => (r.n + ' ' + r.url).toLowerCase().includes(k))
  }, [stations, keyword, searching])

  // 提示统一走全局 ToastHost（顶部居中、随主题明暗、3 秒自动关）：原来各 pane 自己
  // 存一份 state + 1.5s 定时器 + 底部居中的黑色 .toast，四处重复。文案与调用时机不变。
  const notify = (msg: string) => pushToast(msg)

  // ── 服务器曲库：真数据源（getSongs 远端分页） ──────────────────────────────
  // 子标签 → type 组合：「全部」= 本地+网络（多值逗号排掉电台），本地/网络单值
  // ★ 包 useMemo：数组分支每次渲染都会新建，喂给 useEffect 依赖会让它每帧重跑
  const subType: 'local' | 'remote' | ('local' | 'remote')[] = useMemo(
    () => (sub === 1 ? 'local' : sub === 2 ? 'remote' : ['local', 'remote']),
    [sub]
  )
  const serverSort = SERVER_SORTS[Math.min(sortIdx, SERVER_SORTS.length - 1)]

  // 播放上下文：曲库按筛选条件区分（同一份筛选下播起来的算一趟，旧 renderer 同口径）
  const serverPlayCtx: PlaybackContext = useMemo(
    () => ({ type: 'library', key: `server:${sub}:${sortIdx}:${showHidden}:${keyword}` }),
    [sub, sortIdx, showHidden, keyword]
  )

  // ★ items 存**原始 Song**（播放 / 入队要的是歌本身），显示行在下面派生
  const {
    refresh: refreshServer,
    loadAll: loadAllServer,
    ...serverInf
  } = useInfiniteRemote<ServerSong>({
    keyOf: (s) => s.id,
    resetKey: `server:${sub}:${showHidden}:${sortIdx}:${keyword}:${auth.status}:${auth.baseUrl ?? ''}`,
    // 游标模式只支持按 added_at 排序；其他排序档位保留偏移分页（后端仍支持）
    cursorMode: serverSort.field === 'added_at',
    fetch: (page) => {
      if (!client) return Promise.resolve({ items: [], total: 0, hasMore: false })
      return getSongs(client, {
        type: subType,
        keyword: keyword || undefined,
        sort: serverSort.field,
        order: serverSort.order,
        // 显示隐藏 = 不排除 hidden 歌单里的歌；默认由后端排除
        exclude_playlist_labels: showHidden ? 'none' : undefined,
        limit: page.limit,
        // 游标模式：首屏 after='' + include_total=true 拿精确总数，后续透传 next_cursor；
        // 两种分页参数互斥，绝不同时发给后端
        ...(page.after !== null
          ? { after: page.after, include_total: page.includeTotal }
          : { offset: page.offset ?? 0 })
      }).then((res) => {
        markFresh('library:server')
        return {
          items: res.songs,
          // 游标后续页不带 total（后端默认不统计）：传 undefined 让 hook 沿用首屏的精确
          // 总数，千万别在缺 total 时用 songsTotal 猜（它会退成「这页条数」把总数改小）
          total: res.total,
          hasMore: res.has_more,
          nextCursor: res.next_cursor
        }
      })
    }
  })

  // 曲库拿到的 Song 写进集中状态：刷新后封面等信息变了，队列/播放器 overlay 后同步跟着变
  useEffect(() => {
    if (serverInf.items.length > 0) useSongInfo.getState().putAll(serverInf.items)
  }, [serverInf.items])

  /*
   * 手动刷新 = 列表 + 页头计数一起重取。列表本身就是按当前筛选（子标签 / 排序 / 显示隐藏）
   * 取的，但「全部 N 首（本地 x · 网络 y）」那三个 limit=1 轻请求与分面芯片计数各自挂在
   * 别的 effect 上 —— 只有 refreshTick 变了才会跟着重取，否则刷新后行变了、计数还停在旧值。
   */
  const [refreshTick, setRefreshTick] = useState(0)
  const refreshServerAll = useCallback(() => {
    refreshServer()
    setRefreshTick((n) => n + 1)
  }, [refreshServer])

  // 页面保活后的切回：列表过期才静默重拉（refreshServer 保持已加载数量整表重取，页面不闪空）。
  // 首跑跳过 —— 延迟挂载下挂载那一趟 hook 自己拉第一页。收藏集合走 store 的 TTL（loadFavorites）
  useStaleReload(active, [
    { key: 'library:server', reload: () => refreshServerAll() },
    { key: 'library:stations', reload: () => void loadStations() }
  ])

  // 子标签计数：三个 limit=1 轻请求只拿 total（与老实现同口径）
  const [counts, setCounts] = useState<[number, number, number] | null>(null)
  useEffect(() => {
    if (!client) {
      setCounts(null)
      return
    }
    let alive = true
    const exclude = showHidden ? 'none' : undefined
    // 计数必须跟着关键词走：否则搜出 12 首、页头还写着「全部 43 首」
    const kw = keyword || undefined
    Promise.all([
      getSongs(client, {
        type: ['local', 'remote'],
        keyword: kw,
        limit: 1,
        exclude_playlist_labels: exclude
      }),
      getSongs(client, { type: 'local', keyword: kw, limit: 1, exclude_playlist_labels: exclude }),
      getSongs(client, { type: 'remote', keyword: kw, limit: 1, exclude_playlist_labels: exclude })
    ])
      .then(([all, loc, net]) => {
        if (alive) setCounts([songsTotal(all), songsTotal(loc), songsTotal(net)])
      })
      .catch(() => {
        if (alive) setCounts(null)
      })
    return () => {
      alive = false
    }
  }, [client, showHidden, keyword, libraryRevision, refreshTick])

  // 扫描 / 元数据刷新结束（useLibrary.revision +1）→ 保位刷新服务器列表
  useEffect(() => {
    if (libraryRevision > 0) refreshServer()
  }, [libraryRevision, refreshServer])

  // 分面芯片计数：每个维度一个 limit=1 的 facets 轻请求拿 total（= 不同取值数）。
  // 只在分面浏览开着时拉；到货前芯片先用已加载页的 dimCount 顶着（渐进增强）
  const [dimTotals, setDimTotals] = useState<Partial<Record<string, number>>>({})
  useEffect(() => {
    if (!client || !dimBrowse) return
    let alive = true
    const exclude = showHidden ? 'none' : undefined
    // 分面条目也要按关键词收窄：搜索态下的芯片计数必须与命中结果一致
    const kw = keyword || undefined
    Promise.all(
      DIMS.map((d) =>
        getFacets(client, DIM_FIELD[d.id], {
          limit: 1,
          keyword: kw,
          type: subType,
          exclude_playlist_labels: exclude
        })
          .then((r) => [d.id, r.total] as const)
          .catch(() => [d.id, 0] as const)
      )
    ).then((pairs) => {
      if (alive) setDimTotals(Object.fromEntries(pairs))
    })
    return () => {
      alive = false
    }
  }, [client, dimBrowse, showHidden, keyword, subType, libraryRevision, refreshTick])

  // ── 各 tab 的行集 ────────────────────────────────────────────────────────
  // 本地：本机文件收件箱（双击关联 / 「打开文件」/ 收件线带来的路径都收在这）
  const localFiles = useLocalFiles((s) => s.songs)
  /*
   * 本地搜索在客户端做：收件箱整份都在内存（没有后端 keyword 可用），按歌名 / 歌手 /
   * 专辑 / 路径匹配。过滤必须发生在 useSongRows 之前 —— 页头大小、空态、播放全部
   * 都基于同一份结果，否则各处会各算一遍。电台同理（见 shownStations）。
   */
  const localMatched = useMemo(() => {
    if (!searching) return localFiles
    const k = keyword.toLowerCase()
    return localFiles.filter((s) =>
      [s.title, s.artist, s.album, s.file_path].some((v) => (v ?? '').toLowerCase().includes(k))
    )
  }, [localFiles, keyword, searching])
  const localRows = useSongRows(localMatched)
  /*
   * ★ 下面这几条派生必须包 useMemo：它们都是 O(n) 甚至 O(n log n)（1075 行排序实测
   *   有过一次几毫秒），而这个组件的 state 变化很密（hover、菜单开合、选中、排序下拉）。
   *   写在渲染体内等于「鼠标动一下就重排整份曲库」。
   */
  const localSize = useMemo(
    () => formatBytes(localMatched.reduce((sum, s) => sum + (s.file_size || 0), 0)),
    [localMatched]
  )
  // 服务器：显示行从原始 Song 派生（useSongRows 顺带 overlay 补齐结果 + 后台补齐）；
  // 播放/入队用 serverInf.items 里的原始歌
  const serverRows = useSongRows(serverInf.items)
  // 非本地源时给一个稳定空数组：字面量 `[]` 每次渲染都是新引用，会让下面全部缓存失效
  const localBase = useMemo(() => (src === 'local' ? localRows : []), [src, localRows])
  const localEmpty = src === 'local' && !localBase.length
  const subFiltered = useMemo(
    () => (src === 'server' ? serverRows : localBase),
    [src, serverRows, localBase]
  )
  // 「隐藏歌曲」的筛选与计数只有一份实现（见 lib/row-visibility），别再就地 filter 两遍
  const { visible, hidden: hiddenCount } = useMemo(
    () => splitHidden(subFiltered, showHidden),
    [subFiltered, showHidden]
  )
  const sortKind: 'radio' | 'server' = src === 'radio' ? 'radio' : 'server'
  const sortDefs = SORT_SETS[sortKind]
  // 非服务器源（本地收件箱）客户端排序；服务器源已经是服务端排序，不再重排
  const sortedMock = useMemo(
    () => (src === 'server' ? [] : sortSongs(visible, sortIdx)),
    [src, visible, sortIdx]
  )
  const songs = src === 'server' ? serverRows : sortedMock
  // 无限滚动分页：服务器走远端真分页，mock 数据源切片展示；数据源/子标签/隐藏切换重置
  const mockInf = useInfinite(sortedMock, {
    resetKey: `${src}:${sub}:${showHidden}:${keyword}`
  })
  const inf = src === 'server' ? serverInf : mockInf
  // LibraryList 吃显示行：服务器源 = 派生行（已加载即全部），mock 源 = 内存切片
  const listRows: Song[] = src === 'server' ? serverRows : mockInf.items

  // ── 多选（PlaylistDetail 同款模型：行选中集 + 「全选」一态；列表/缩略图/文件夹三视图共用）──
  // 生效中的选中集是**推导**而不是快照：allPicked 时 pickedIds 直接含全部已加载行，
  // 无限滚动往后加载的新行天然在选中范围里（「二次全选后，新加载的歌也保持选中」就是这么成立的）。
  const [selIds, setSelIds] = useState<Set<string>>(new Set())
  const [allPicked, setAllPicked] = useState(false)
  const clearSel = useCallback(() => {
    setSelIds(new Set())
    setAllPicked(false)
  }, [])
  // 手动点选即退出「全选」模式，选中集以最后一次操作为准（ids 已由库层按行号顺序整理）
  const handleSelectionChange = useCallback((ids: string[]) => {
    setAllPicked(false)
    setSelIds(new Set(ids))
  }, [])
  /*
   * 选中范围的「身份」：数据源 / 子标签 / 隐藏 / 视图口径 / 会话。任一变化，行与选中集
   * 的对应关系作废，整体清空。视图只分两种口径：flat（列表 ↔ 缩略图，同一份行，选中
   * 直接沿用——三种视图选中一致就靠这条）与 fold（范围是「当前文件夹」，目录路径进 key，
   * 进出 fold / 切目录都清）。服务器源的排序是服务端重查（行整个换掉）要清；
   * 本地排序是纯重排，id 语义仍成立，不清。
   */
  const selScopeKey = `${src}:${sub}:${showHidden}:${keyword}:${
    view === 'fold' ? 'fold:' + path.join('/') : 'flat'
  }:${src === 'server' ? sortIdx : ''}:${auth.status}:${auth.baseUrl ?? ''}`
  useEffect(clearSel, [selScopeKey, clearSel])

  // fold 视图的选择范围 = 当前目录自己的歌（不含子目录，与目录树里可见的歌行同源；
  // 目录不存在时按根目录算，与 FolderTreeView 的兜底同款）
  const foldScoped = isFolders
  const folderRows = useMemo(
    () => (foldScoped ? folderSongsAt(subFiltered, path, showHidden, sortIdx) : []),
    [foldScoped, subFiltered, path, showHidden, sortIdx]
  )
  const pickedIds = useMemo(
    () => (allPicked ? new Set((foldScoped ? folderRows : listRows).map((s) => s.id)) : selIds),
    [allPicked, foldScoped, folderRows, listRows, selIds]
  )
  /** 选中集的歌（按可见行序）——播放 / 入队的顺序就是列表顺序 */
  const pickedRows = useMemo(() => {
    const pool = foldScoped ? folderRows : listRows
    return pool.filter((s) => pickedIds.has(s.id))
  }, [foldScoped, folderRows, listRows, pickedIds])
  /** 选中集的原始歌（ServerSong 本体）：播放 / 入队要的是歌本身 */
  const pickedRaw = useMemo(() => {
    const byId = new Map<string, ServerSong>()
    if (src === 'server') {
      for (const s of serverInf.items) byId.set(String(s.id), s)
    } else {
      for (const s of localFiles) byId.set(String(s.id), s)
    }
    return pickedRows.map((r) => byId.get(r.id)).filter((s): s is ServerSong => s !== undefined)
  }, [pickedRows, src, serverInf.items, localFiles])
  const pickedFavAll =
    src === 'server' && pickedRows.length > 0 && pickedRows.every((s) => favs.has(s.id))

  /*
   * Ctrl/⌘+A 两段式全选（lib/use-select-all-shortcut，歌单详情同款）：第一击选已加载的
   * 行，第二击扩到整份筛选（含未加载）—— allPicked 一开，之后分页加载进来的新行自动
   * 处于选中态。fold 视图的「整份」= 当前文件夹（范围口径，含子树没加载出来的歌：
   * 先把余下分页拉完，推导再从完整数据里圈当前文件夹）。
   */
  useSelectAllShortcut({
    active: active && (src === 'local' || (src === 'server' && !!client && !(dimBrowse && dim))),
    loaded: foldScoped ? folderRows.length : inf.loaded,
    // fold 的 total 也给目录歌数：全加载完（serverInf.done）时 loaded >= total 成立，
    // 不会多问一次「再按一次」；还有页没拉完时靠 hasMore 走两段式
    total: foldScoped ? folderRows.length : src === 'server' ? serverInf.total : sortedMock.length,
    hasMore: foldScoped ? !serverInf.done : !inf.done,
    onSelectAllRows: () => {
      setAllPicked(false)
      setSelIds(new Set((foldScoped ? folderRows : listRows).map((s) => s.id)))
    },
    onSelectAllIds: () => {
      if (!foldScoped) {
        // 本地曲库整份在内存：mock 分页只是切片，一下就能圈到全部
        setAllPicked(true)
        return
      }
      // 列表身份已变（刷新 / 换筛选）时不要把全选打到新一代列表上
      return void loadAllServer().then((result) => {
        if (result !== 'cancelled') setAllPicked(true)
      })
    },
    moreTip: foldScoped ? '再按一次 Ctrl + A 选中当前文件夹的全部歌曲' : undefined,
    doneTip: foldScoped ? '已选中当前文件夹的全部歌曲' : undefined,
    tip: (message) => pushToast(message)
  })

  // ── 多选操作条的动作（播放 / 入队按可见行序；收藏复用本页既有口径）──
  const playPicked = () => {
    if (!pickedRaw.length) return
    // 全选（含未加载）时播放只到手已加载的部分：余下分页后台续拉接进队尾（播放全部同款）
    if (allPicked && src === 'server' && !serverInf.done) {
      void playAllSongs({
        initial: pickedRaw,
        loadAll: loadAllServer,
        play: (songs) => playAt(songs, 0, serverPlayCtx),
        append: (songs) => usePlayer.getState().addToQueue(songs)
      }).then((result) => {
        if (result === 'incomplete') notify('剩余歌曲没有加载完，队列可能不完整 —— 可再播一次')
      })
    } else if (src === 'server') {
      playAt(pickedRaw, 0, serverPlayCtx)
    } else {
      void usePlayer.getState().playSongs(pickedRaw, 0, LOCAL_CONTEXT)
    }
    notify('播放选中的 ' + pickedRows.length + ' 首 · 从「' + pickedRows[0].t + '」开始')
  }
  const queuePicked = () => {
    if (!pickedRaw.length) return
    usePlayer.getState().addToQueue(pickedRaw, 'end')
    notify('已把选中的 ' + pickedRows.length + ' 首加入播放队列')
  }
  const favPicked = () => {
    const target = !pickedFavAll
    for (const row of pickedRows) {
      void usePlaylists.getState().setFavorite(Number(row.id), target)
    }
    notify(target ? '已收藏选中的 ' + pickedRows.length + ' 首' : '已取消收藏选中的歌曲')
  }
  /*
   * 操作条计数口径（SelectionBar 的 props 约定）：全选模式给**筛选总数**（含未加载的），
   * 不是已加载行数 —— 不然「已选中全部 30 首」会跟 toast 里「选中全部 40 首」对不上。
   */
  const selCount = allPicked
    ? foldScoped
      ? folderRows.length
      : src === 'server'
        ? serverInf.total
        : sortedMock.length
    : pickedRows.length

  const acts =
    src === 'local'
      ? [
          { icon: 'i-folder', text: '打开文件…', solid: false },
          { icon: '', text: '清空列表', solid: false },
          { icon: 'i-play', text: '播放全部', solid: true }
        ]
      : src === 'radio'
        ? [
            { icon: 'i-plus', text: '添加电台', solid: false },
            { icon: 'i-refresh', text: '刷新', solid: false },
            { icon: 'i-play', text: '播放全部', solid: true }
          ]
        : [
            { icon: 'i-refresh', text: '刷新', solid: false },
            { icon: 'i-play', text: '播放全部', solid: true }
          ]

  // 无限滚动口径：计数来自服务端三个轻请求（页脚「共 xx 首」必须与副标题 / 徽标一致）
  const sLoc = counts ? counts[1] : 0
  const sNet = counts ? counts[2] : 0
  const totals = [counts ? counts[0] : 0, sLoc, sNet]
  const hiddenTail = hiddenSongsTail(hiddenCount, showHidden)

  // 搜索态页头：先交代「在看哪些结果」，后面的来源与计数照旧
  const srch = searching ? '搜索「' + keyword + '」· ' : ''
  const subTxt =
    src === 'local'
      ? srch +
        '本地 · 已加载 ' +
        inf.loaded +
        ' / ' +
        inf.total +
        ' 首' +
        (localSize ? ' · ' + localSize : '') +
        ' · 只读本机文件系统，不上传'
      : src === 'radio'
        ? srch +
          '电台 · ' +
          shownStations.length +
          ' 个电台' +
          (searching && shownStations.length !== stations.length
            ? '（共 ' + stations.length + '）'
            : '') +
          ' · 只保存流地址（HLS / AAC / MP3）· 不需要节目单'
        : !client
          ? '服务器 · 未连接'
          : sub === 0
            ? srch +
              '服务器 · 全部 ' +
              totals[0] +
              ' 首（本地 ' +
              sLoc +
              ' · 网络 ' +
              sNet +
              '）· 已加载 ' +
              inf.loaded +
              (inf.loading ? ' · 正在加载…' : '')
            : sub === 1
              ? srch +
                '服务器 · 本地 ' +
                sLoc +
                ' 首 · 已加载 ' +
                inf.loaded +
                ' · 服务器磁盘上的音频文件，离线可播'
              : srch +
                '服务器 · 网络 ' +
                sNet +
                ' 首 · 已加载 ' +
                inf.loaded +
                ' · 由插件抓取的音源，离线后不可播放'

  const songById = (id: string) =>
    localRows.find((s) => s.id === id) || serverRows.find((s) => s.id === id) || null
  const menuSong = menu ? songById(menu.id) : null
  const delSong = delCtx ? songById(delCtx.id) : null
  // 只有「服务器 · 本地」的文件才有「同时删除本地文件」（delete_files=true）；
  // 客户端本地文件（本地 tab）移除不动磁盘，不给这个开关
  const delWipeable = !!(delSong && delSong.src === 'loc' && src === 'server')
  // 服务器本机文件才有「同时删除本地文件」；确认框打开时焦点默认落在「取消」上，回车不会误删
  useEffect(() => {
    if (delCtx) delCancelRef.current?.focus()
  }, [delCtx])
  const toggleFav = (id: string) => {
    if (!client) {
      notify('未连接服务器')
      return
    }
    const fav = !favoriteIds.has(Number(id))
    void usePlaylists
      .getState()
      .setFavorite(Number(id), fav)
      .then(() => notify(fav ? '已收藏' : '已取消收藏'))
      .catch((error: unknown) => {
        notify('收藏失败：' + (error instanceof Error ? error.message : '未知错误'))
      })
  }
  // 列表行的「移除」（本地 tab 的 actKind='del'）：只从收件箱去掉，不动磁盘文件
  const removeRow = (id: string) => {
    const row = localRows.find((s) => s.id === id)
    if (row?.p) useLocalFiles.getState().remove([row.p])
    notify('已从列表移除')
  }
  // ⋯ 菜单里的移除走确认框；确认后才真删。服务器行走真删除（DELETE /songs/{id}），
  //   成功后 invalidate → revision +1 → 列表与计数自动刷新；本地行从收件箱移除（不动磁盘）
  const doRemove = (id: string, wiped: boolean) => {
    if (src === 'server' && client) {
      deleteSong(client, Number(id), wiped)
        .then(() => {
          notify(wiped ? '已移除，服务器上的文件也删了' : '已从曲库移除')
          useLibrary.getState().invalidate()
        })
        .catch((error: unknown) => {
          notify('移除失败：' + (error instanceof Error ? error.message : '未知错误'))
        })
      return
    }
    const row = localRows.find((s) => s.id === id)
    if (row?.p) useLocalFiles.getState().remove([row.p])
    notify('已从列表移除')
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
  // 菜单动作要的是歌本身：服务器行在 serverInf.items，本地行在收件箱（电台行没有菜单）
  const rawSongById = (id: string): ServerSong | null => {
    const local = localFiles.find((s) => String(s.id) === id)
    if (local) return local
    return serverInf.items.find((s) => String(s.id) === id) ?? null
  }
  // 行双击起播（服务器/本地两个 tab；列表视图、缩略图与分面二级共用）
  const playRow = (id: string) => {
    if (src === 'server') {
      const idx = serverInf.items.findIndex((s) => String(s.id) === id)
      if (idx < 0) return
      select(id)
      playAt(serverInf.items, idx, serverPlayCtx)
      return
    }
    // 队列就是**当前这一份结果**：搜索态双击不该把没命中的歌也塞进队列
    const idx = localMatched.findIndex((s) => String(s.id) === id)
    if (idx < 0) return
    select(id)
    void usePlayer.getState().playSongs(localMatched, idx, LOCAL_CONTEXT)
  }
  // 播放全部（服务器）：先以已加载页起播，余下分页 loadAll 后台续拉、按 id 去重接进队尾
  //（用户按的是「播放」，不该等整份列表就位；首屏未回时由续拉的第一页起播）
  const playAllServer = () => {
    void playAllSongs({
      initial: serverInf.items,
      loadAll: loadAllServer,
      play: (songs) => playAt(songs, 0, serverPlayCtx),
      append: (songs) => usePlayer.getState().addToQueue(songs)
    }).then((result) => {
      if (result === 'empty') notify('列表是空的')
      else if (result === 'incomplete')
        notify('剩余歌曲没有加载完，队列可能不完整 —— 可再点一次「播放全部」继续')
    })
  }
  const menuAct = (k: string) => {
    if (!menu) return
    const o = songById(menu.id)
    setMenu(null)
    if (!o) return
    if (k === 'fav') {
      toggleFav(o.id)
      return
    }
    if (k === 'play') {
      const raw = rawSongById(o.id)
      if (!raw) {
        select(o.id)
        return
      }
      if (src === 'server') {
        const idx = serverInf.items.findIndex((s) => String(s.id) === o.id)
        select(o.id)
        playAt(serverInf.items, idx, serverPlayCtx)
      } else {
        const idx = localMatched.findIndex((s) => String(s.id) === o.id)
        select(o.id)
        if (idx >= 0) void usePlayer.getState().playSongs(localMatched, idx, LOCAL_CONTEXT)
      }
      return
    }
    if (k === 'del') {
      setMenu(null)
      setWipe(false) // 每次打开都回到默认关
      setDelCtx({ id: o.id })
      return
    }
    if (k === 'next' || k === 'queue') {
      const raw = rawSongById(o.id)
      if (raw) queueSong(raw, k === 'next' ? 'next' : 'end')
      notify(k === 'next' ? '已加入下一首播放' : '已加入播放队列')
      return
    }
    if (k === 'playlist') {
      notify('选择要加入的歌单…')
      return
    }
    if (k === 'artist' || k === 'album') {
      /* 进独立的歌手页 / 专辑页（不再切到曲库的分面浏览）。
         · 「本地」一档读本机文件，带 local:true；
         · 专辑带上歌手名消歧（不同歌手可能各有一张《精选》），歌手名就取行上的原串。 */
      const name = k === 'artist' ? o.r : o.b
      if (!name) return
      if (k === 'album') {
        navigate({ name: 'album', album: name, artist: o.r || undefined, local: src === 'local' })
      } else {
        navigate({ name: 'artist', artist: name, local: src === 'local' })
      }
      return
    }
  }
  // 菜单开合与定位统一走 rmenu.ts（⋯ 右对齐 anchor / 右键鼠标点锚、视口 clamp、外点 / Esc / 滚动 / 缩放收起）
  useRmenu(menu, setMenu, menuRef)
  const actClick = (text: string) => {
    if (text === '播放全部') {
      if (src === 'server') {
        playAllServer()
      } else if (src === 'radio') {
        // 只播当前看得见的那几个台（搜索态下就是命中的那几个），顺序照列表
        const byUrl = new Map(stationSongs.map((s) => [s.source_url || s.url || '', s]))
        const list = shownStations
          .map((r) => byUrl.get(r.url))
          .filter((s): s is ServerSong => s !== undefined)
        if (list.length) playAt(list, 0, { type: 'radio', key: 'radio' })
        else notify('列表是空的')
      } else if (localMatched.length) {
        void usePlayer.getState().playSongs(localMatched, 0, LOCAL_CONTEXT)
      } else {
        notify('列表是空的')
      }
    } else if (text === '清空列表') {
      useLocalFiles.getState().clear()
    } else if (text === '打开文件…') {
      void pickLocalFiles()
    } else if (text === '添加电台') {
      setRadOpen(true)
    } else if (text === '刷新') {
      // 每个来源都必须真发请求：电台档原来只弹了一句 toast，列表一个字节都没重取
      if (src === 'server') refreshServerAll()
      else if (src === 'radio') void loadStations()
      notify('已刷新')
    }
  }
  // 添加成功：真 POST /songs/radio，重拉电台列表，关弹窗，滚到刚加的那条；
  // 失败把错误抛回去（弹窗里就地显示，表单不清空）
  const addRadio = (r: RadioStation) => {
    if (!client) return Promise.reject(new Error('未连接服务器'))
    return addRadios(client, [{ url: r.url, title: r.n, is_video: r.vid || undefined }]).then(
      () => {
        setRadOpen(false)
        notify('已添加电台「' + r.n + '」')
        setRadNew(r.n)
        loadStations()
      }
    )
  }

  return (
    <div className={LIST_CONTENT} data-pane="library">
      <div className={PAGE_SCROLL}>
        <div className={VHEAD}>
          <div>
            <div className={V_TITLE}>曲库</div>
            <div className={V_SUB}>{subTxt}</div>
          </div>
          <div className="vh-acts [&_.vsw]:ml-0 items-center flex flex-none gap-2">
            {acts.map((a) => (
              <button
                key={a.text}
                className={
                  (a.solid ? 'btn-solid' : 'btn-soft') + (a.solid && localEmpty ? ' is-off' : '')
                }
                onClick={() => actClick(a.text)}
              >
                {a.icon ? <Icon name={a.icon} /> : null}
                {a.text}
              </button>
            ))}
          </div>
        </div>

        {/* 工具条分两行：来源与筛选动作、看法同行，搜索与分类标签独占一行 */}
        <div className="lib-bars flex flex-none flex-col gap-2">
          {/* 第一行：来源 + 子标签在左，排序 / 分面 / 隐藏歌 / 视图钮整组贴右 */}
          <div className="lib-bar @container items-center flex flex-none gap-2 min-h-6">
            {authed ? (
              <div className={`lib-src @max-[660px]:hidden ${SEG}`}>
                {(['local', 'radio', 'server'] as const).map((v) => (
                  <button
                    key={v}
                    className={src === v ? 'active' : ''}
                    onClick={() =>
                      // 来源切换 = 换一条路由：筛选/排序的清空由上面的 src 变化 effect 统一做
                      navigate(v === 'server' ? { name: 'library' } : { name: v })
                    }
                  >
                    {SRC_LABEL[v]}
                  </button>
                ))}
              </div>
            ) : null}
            {authed ? (
              /* 行宽不够（@container ≤660px）时替代分段：显隐纯 CSS，开合与外点收起走 sortRef 同款 */
              <div
                ref={srcRef}
                className={`sortdd [&.open]:bg-surface-2 [&.open]:text-ink [&.open_.caret]:[transform:rotate(180deg)] [&.open_.icon]:text-accent [&.open_.dd-menu]:opacity-100 [&.open_.dd-menu]:pointer-events-auto [&.open_.dd-menu]:[transform:none] [&.open_.dd-menu]:visible hidden @max-[660px]:flex flex-none relative${srcOpen ? ' open' : ''}`}
              >
                <Tooltip content={'曲库来源：' + SRC_LABEL[src] + '（点击展开可选）'}>
                  <button
                    className={LIB_LNK}
                    aria-expanded={srcOpen ? 'true' : 'false'}
                    aria-haspopup="listbox"
                    onClick={() => setSrcOpen((v) => !v)}
                  >
                    <Icon name="i-disc" />
                    <span>{SRC_LABEL[src]}</span>
                    <Icon name="i-chev-down" className="caret ml-[-1px] h-2.5 w-2.5" />
                  </button>
                </Tooltip>
                <div className={DD_MENU} role="listbox" aria-label="曲库来源">
                  {(['local', 'radio', 'server'] as const).map((v) => (
                    <button
                      key={v}
                      className={`${DD_ITEM}${src === v ? ' on' : ''}`}
                      role="option"
                      aria-selected={src === v ? 'true' : 'false'}
                      onClick={() => {
                        // 与分段同一口径：换路由，筛选/排序的清空由 src 变化 effect 统一做
                        navigate(v === 'server' ? { name: 'library' } : { name: v })
                        setSrcOpen(false)
                      }}
                    >
                      <Icon name="i-check" className="ck" />
                      <span className="nm">{SRC_LABEL[v]}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            {src === 'server' ? (
              <div className={LIB_SUB}>
                {['全部', '本地', '网络'].map((label, i) => (
                  <button
                    key={label}
                    className={sub === i ? 'on' : ''}
                    onClick={() => {
                      setSub(i)
                      setEntry('')
                    }}
                  >
                    {label}
                    <b>{totals[i]}</b>
                  </button>
                ))}
              </div>
            ) : null}
            <div className="lib-tools items-center flex flex-none gap-0.5 ml-[auto]">
              {!localEmpty ? (
                <div
                  ref={sortRef}
                  className={`sortdd [&.open_#lib-sort]:bg-surface-2 [&.open_#lib-sort]:text-ink [&.open_#lib-sort_.caret]:[transform:rotate(180deg)] [&.open_#lib-sort_.icon]:text-accent [&.open_.dd-menu]:opacity-100 [&.open_.dd-menu]:pointer-events-auto [&.open_.dd-menu]:[transform:none] [&.open_.dd-menu]:visible flex-none relative${sortOpen ? ' open' : ''}`}
                >
                  <Tooltip content={'排序方式：' + sortDefs[sortIdx][0] + '（点击展开可选）'}>
                    <button
                      className={LIB_LNK}
                      aria-expanded={sortOpen ? 'true' : 'false'}
                      aria-haspopup="listbox"
                      onClick={() => setSortOpen((v) => !v)}
                    >
                      <Icon name="i-sort" />
                      <span>{sortDefs[sortIdx][0]}</span>
                      <Icon name="i-chev-down" className="caret ml-[-1px] h-2.5 w-2.5" />
                    </button>
                  </Tooltip>
                  <div className={DD_MENU} role="listbox" aria-label="排序方式">
                    {sortDefs.map(([label, hint], i) => (
                      <button
                        key={`${label}:${hint}`}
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
              ) : null}
              {src === 'server' && view !== 'fold' ? (
                <Tooltip content="按分类浏览">
                  <button
                    className={`${LIB_LNK} icobtn${dimBrowse ? ' on' : ''}`}
                    onClick={() => {
                      if (dimBrowse) {
                        setDimBrowse(false)
                        setDim('')
                      } else {
                        setDimBrowse(true)
                        setDim(dimLast || 'artist')
                      }
                      setEntry('')
                    }}
                  >
                    <Icon name="i-tag" />
                  </button>
                </Tooltip>
              ) : null}
              {src === 'server' ? (
                <Tooltip content={showHidden ? '已显示隐藏歌曲（点击恢复隐藏）' : '显示隐藏歌曲'}>
                  <button
                    className={`${LIB_LNK} icobtn${showHidden ? ' on' : ''}`}
                    aria-pressed={showHidden ? 'true' : 'false'}
                    onClick={() => setShowHidden((v) => !v)}
                  >
                    <Icon name={showHidden ? 'i-eye' : 'i-eye-off'} />
                  </button>
                </Tooltip>
              ) : null}
              {src === 'radio' ? null : (
                <div className={LIB_VSW}>
                  <Tooltip content="列表视图">
                    <button
                      className={view === 'list' ? 'on' : ''}
                      onClick={() => {
                        if (isFolders) navigate({ name: 'library' })
                        chooseView('list')
                      }}
                    >
                      <Icon name="i-list-music" />
                    </button>
                  </Tooltip>
                  <Tooltip content="缩略图视图">
                    <button
                      className={view === 'grid' ? 'on' : ''}
                      onClick={() => {
                        if (isFolders) navigate({ name: 'library' })
                        chooseView('grid')
                      }}
                    >
                      <Icon name="i-grid" />
                    </button>
                  </Tooltip>
                  {/* 文件夹只在服务器曲库有意义（本地 / 电台没有目录树） */}
                  {src === 'server' ? (
                    <Tooltip content="文件夹视图">
                      <button
                        className={view === 'fold' ? 'on' : ''}
                        onClick={() => {
                          setEntry('')
                          // 已经在文件夹里就不重复压历史（同一路由 navigate 会 no-op）
                          navigate({ name: 'folders', path: routePath })
                        }}
                      >
                        <Icon name="i-folder" />
                      </button>
                    </Tooltip>
                  ) : null}
                </div>
              )}
            </div>
          </div>

          {/* 第二行：搜索与分类标签 —— 关键词在左，分面标签在右，挤不下时标签带自己横向滚 */}
          <div className="lib-bar items-center flex flex-none gap-2 min-h-6">
            {/* 页内搜索：只筛本页三种来源，与标题栏搜索（独立结果页）互不影响 */}
            <label className="field-search min-w-[88px] flex-1 max-w-[200px]">
              <Icon name="i-search" />
              <input
                value={kwInput}
                aria-label="搜索曲库"
                placeholder="搜索歌名 / 歌手"
                onChange={(e) => setKwInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    // 不等防抖：回车就是要现在看结果
                    setKeyword(kwInput.trim())
                  } else if (e.key === 'Escape') {
                    // 只清本页关键词，别让 Esc 继续冒泡去收别的浮层
                    e.stopPropagation()
                    clearKeyword()
                  }
                }}
              />
              {kwInput ? (
                <Tooltip content="清空搜索">
                  <button
                    type="button"
                    aria-label="清空曲库搜索"
                    className="grid h-4 place-items-center rounded-full text-ink-3 hover:bg-surface hover:text-ink"
                    onClick={clearKeyword}
                  >
                    <Icon name="i-close" className="h-2.5 w-2.5" />
                  </button>
                </Tooltip>
              ) : null}
            </label>
            {dimBrowse && src === 'server' && view !== 'fold' ? (
              <div className="dims dims-has-on ml-auto shrink min-w-0">
                {DIMS.map((d) => (
                  <button
                    key={d.id}
                    data-dim={d.id}
                    className={`${CHIP}${dim === d.id ? ' on' : ''}`}
                    onClick={() => {
                      if (dim === d.id) {
                        setDimBrowse(false)
                        setDim('')
                        setDimLast(d.id)
                      } else {
                        setDim(d.id)
                        setDimBrowse(true)
                        setDimLast(d.id)
                      }
                      setEntry('')
                    }}
                  >
                    {d.label}
                    <em>{dimTotals[d.id] ?? dimCount(songs, d.id)}</em>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </div>

        <div className="lib-body flex grow shrink-0 flex-col">
          {isFolders ? (
            <FolderTreeView
              songs={subFiltered}
              sortIdx={sortIdx}
              path={path}
              openMap={openFolders}
              showHidden={showHidden}
              current={current}
              /* 多选与列表/缩略图共用同一份选中集；Ctrl+A 的范围口径是当前文件夹，
                 目录切换的清空由 selScopeKey 把关（path 在 key 里） */
              selection={pickedIds}
              onSelectionChange={handleSelectionChange}
              onPath={(segs) =>
                navigate({ name: 'folders', path: segs.length ? '/' + segs.join('/') : '' })
              }
              onToggle={(p) => setOpenFolders((m) => ({ ...m, [p]: !m[p] }))}
              onSelect={select}
            />
          ) : src === 'radio' && searching && !shownStations.length ? (
            <div className="search-state" aria-live="polite">
              <Icon name="i-search" />
              <b>没有匹配的电台</b>
              <span>「{keyword}」没有匹配到电台，换个关键词试试</span>
            </div>
          ) : src === 'radio' ? (
            <RadioList
              stations={shownStations}
              onPlay={(r, play) => {
                const raw = stationSongs.find((s) => (s.source_url || s.url || '') === r.url)
                if (!play) {
                  // 行内钮此刻显示的是暂停图标（这个台正在播）：点击意图 = 暂停它
                  if (raw && usePlayer.getState().playing) void usePlayer.getState().toggle()
                  return
                }
                // 播 = 从队列里单播这个台
                if (raw) playAt([raw], 0, { type: 'radio', key: r.url })
              }}
              onQueue={(r, pos) => {
                const raw = stationSongs.find((s) => (s.source_url || s.url || '') === r.url)
                if (!raw) return
                queueSong(raw, pos)
                notify(pos === 'next' ? '已加入下一首播放' : '已加入播放队列')
              }}
              onDelete={(r) => {
                if (!client) return
                const raw = stationSongs.find((s) => (s.source_url || s.url || '') === r.url)
                if (!raw) return
                void confirmDialog({
                  title: `删除电台「${r.n}」`,
                  message:
                    '电台只保存一条流地址，删除后要从服务器曲库里消失，重新添加得再填一次地址。',
                  confirmLabel: '删除',
                  danger: true
                }).then((ok) => {
                  if (!ok) return
                  deleteSong(client, raw.id)
                    .then(() => {
                      notify('已删除电台「' + r.n + '」')
                      // revision +1 → 电台列表与计数沿既有加载线自动重拉
                      useLibrary.getState().invalidate()
                    })
                    .catch((error: unknown) => {
                      notify('删除失败：' + (error instanceof Error ? error.message : '未知错误'))
                    })
                })
              }}
            />
          ) : src === 'local' && localEmpty ? (
            searching ? (
              /* 收件箱里有歌、只是这个词没命中：别落到「列表是空的」 */
              <div className="search-state" aria-live="polite">
                <Icon name="i-search" />
                <b>没有找到相关歌曲</b>
                <span>「{keyword}」在本机文件里没有匹配，换个关键词试试</span>
              </div>
            ) : (
              <div className={LIB_EMPTY}>
                <Icon name="i-folder" />
                <b>列表是空的</b>
                <span>打开文件，或把文件夹直接拖进窗口</span>
                <button className="btn-solid" onClick={() => actClick('打开文件…')}>
                  <Icon name="i-folder" />
                  打开文件…
                </button>
              </div>
            )
          ) : src === 'server' && !client ? (
            <div className={LIB_EMPTY}>
              <Icon name="i-disc" />
              <b>未连接服务器</b>
              <span>连接服务器后，这里显示服务器曲库</span>
            </div>
          ) : src === 'server' && isFirstLoad(serverInf.loading, serverInf.total) ? (
            <SongListSkeleton view={view} />
          ) : src === 'server' && serverInf.error && !serverInf.total ? (
            <div className={LIB_EMPTY}>
              <Icon name="i-disc" />
              <b>加载失败</b>
              <span>服务器没有按时响应（后端负载过高或网络不稳时会出现）</span>
              <button className="btn-solid" onClick={() => refreshServerAll()}>
                <Icon name="i-refresh" />
                重试
              </button>
            </div>
          ) : src === 'server' &&
            searching &&
            serverInf.done &&
            !serverInf.total &&
            !(dimBrowse && dim) ? (
            /* 搜索无结果与「曲库是空的」必须分开：前者是词没命中，后者是库里真没歌 */
            <div className="search-state" aria-live="polite">
              <Icon name="i-search" />
              <b>没有找到相关歌曲</b>
              <span>「{keyword}」在服务器曲库里没有匹配，换个关键词试试</span>
            </div>
          ) : src === 'server' && serverInf.done && !serverInf.total ? (
            <div className={LIB_EMPTY}>
              <Icon name="i-library" />
              <b>曲库是空的</b>
              <span>在服务器上扫描音乐后，这里就会出现歌曲</span>
            </div>
          ) : dimBrowse && src === 'server' && dim ? (
            <DimBrowseView
              songs={songs}
              dim={dim}
              entry={entry}
              view={view === 'grid' ? 'grid' : 'list'}
              sortLabel={sortDefs[sortIdx][0]}
              showHidden={showHidden}
              current={current}
              onEntry={setEntry}
              onSelect={select}
              onPlay={playRow}
            />
          ) : (
            <>
              <LibraryList
                flow
                songs={listRows}
                view={view === 'grid' ? 'grid' : 'list'}
                current={current}
                selected={null}
                selection={pickedIds}
                /* 单击 / Ctrl / Shift 的选中语义在库层裁决（LibraryList.rowClick）；
                   手动点选即退出「全选」模式，选中集以最后一次操作为准。
                   多选模型接管了单击（不再点亮 current 高亮）；起播由双击 / 菜单承担 */
                onSelectionChange={handleSelectionChange}
                onSelect={() => undefined}
                withSrc={src !== 'local'}
                withAct
                actKind={src === 'local' ? 'del' : 'fav'}
                favs={favs}
                moreId={menu?.id}
                footer={
                  <InfiniteFoot
                    inf={inf}
                    extra={src === 'local' ? '拖动文件到窗口可追加' : hiddenTail}
                  />
                }
                onPlay={playRow}
                onFav={toggleFav}
                onMore={openMenu}
                onRemove={removeRow}
              />
            </>
          )}
        </div>

        {/* 多选操作条：≥2 首才出现（单项时行上的按钮 / 右键菜单都够用）；
            sticky 在滚动层（page-keep）底部，滚到哪都钉在窗底（歌单详情同款） */}
        {pickedRows.length > 1 || (allPicked && selCount > 1) ? (
          <SelectionBar
            count={selCount}
            selectAll={allPicked}
            favAll={pickedFavAll}
            onPlay={playPicked}
            onQueue={queuePicked}
            onFav={src === 'server' ? favPicked : undefined}
            onClear={clearSel}
          />
        ) : null}
      </div>
      {menu && menuSong ? (
        <div
          ref={menuRef}
          className="rmenu outline-none"
          role="menu"
          tabIndex={-1}
          onKeyDown={menuKeys}
          onContextMenu={(e) => e.preventDefault()}
          data-rmenu={menuSong.id}
        >
          <div className={RMH}>
            {menuSong.t} — {menuSong.r}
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
          {authed ? (
            <>
              <i className="rm-sep bg-line block h-[1px] mx-0.5 my-1"></i>
              <button
                className={RMI}
                role="menuitem"
                data-rm="playlist"
                onClick={() => menuAct('playlist')}
              >
                <Icon name="i-list-add" />
                <span>加入歌单…</span>
              </button>
              <button
                className={`${RMI}${favs.has(menuSong.id) ? ' on' : ''}`}
                role="menuitem"
                data-rm="fav"
                onClick={() => menuAct('fav')}
              >
                <Icon name="i-heart" />
                <span>{favs.has(menuSong.id) ? '取消收藏' : '收藏'}</span>
              </button>
            </>
          ) : null}
          {/* 查看歌手 / 查看专辑：免登录也开放（走本机文件那一份），所以放在 authed 块外 */}
          {menuSong.r ? (
            <button
              className={RMI}
              role="menuitem"
              data-rm="artist"
              onClick={() => menuAct('artist')}
            >
              <Icon name="i-user" />
              <span>查看歌手：{menuSong.r}</span>
            </button>
          ) : null}
          {menuSong.b ? (
            <button
              className={RMI}
              role="menuitem"
              data-rm="album"
              onClick={() => menuAct('album')}
            >
              <Icon name="i-disc" />
              <span>查看专辑：{menuSong.b}</span>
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
            <span>{src === 'local' ? '从列表移除' : '从曲库移除'}</span>
          </button>
        </div>
      ) : null}
      {delCtx && delSong ? (
        <div
          className="rc-mask cf-mask items-center bg-[rgba(30,27,48,.26)] flex inset-0 justify-center p-3.5 fixed z-32"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDelCtx(null)
          }}
        >
          <div
            className={`rc-dialog cf-dialog bg-surface border-line border-solid border flex flex-col gap-2.5 max-w-full pb-[13px] pt-[15px] px-[17px] rounded-xl shadow-pop w-[344px] [&.is-wipe_.cf-opt]:bg-[rgba(217,112,107,.07)] [&.is-wipe_.cf-opt]:border-[#D9706B]${wipe ? ' is-wipe' : ''}`}
            role="dialog"
            aria-modal="true"
          >
            <div className="rc-h [&_b]:text-ink [&_b]:text-title [&_b]:font-bold [&_b]:tracking-[.2px] items-center flex justify-between mb-[1px]">
              <b>从曲库移除？</b>
              <Tooltip content="关闭">
                <button
                  className="rc-x [&_.icon]:h-[13px] [&_.icon]:w-[13px] text-ink-3 grid duration-150 h-5.5 hover:bg-surface-2 hover:text-ink place-items-center rounded-ctl transition-all w-5.5"
                  onClick={() => setDelCtx(null)}
                >
                  <Icon name="i-close" />
                </button>
              </Tooltip>
            </div>

            <div className="cf-song items-center bg-surface-2 flex gap-[9px] min-w-0 px-2 py-[7px] rounded-card">
              <span
                className={`cf-cv ${delSong.cv || 'g1'} bg-[linear-gradient(135deg,#F6D365,#F9A03F)] flex-none h-8.5 rounded-ctl shadow-[inset_0_0_0_1px_rgba(255,255,255,.16)] w-8.5`}
              ></span>
              <span className="cf-info [&_.cf-path]:text-ink-3 [&_.cf-path]:text-micro [&_b]:text-ink [&_b]:text-ui [&_b]:font-semibold [&_b]:overflow-hidden [&_b]:text-ellipsis [&_b]:whitespace-nowrap [&_span]:text-ink-2 [&_span]:text-micro [&_span]:overflow-hidden [&_span]:text-ellipsis [&_span]:whitespace-nowrap flex flex-1 flex-col gap-[1px] min-w-0">
                <b>{delSong.t}</b>
                <span>
                  {delSong.r}
                  {delSong.b ? ' · ' + delSong.b : ''}
                </span>
                {delSong.p ? <span className="cf-path">{delSong.p}</span> : null}
              </span>
            </div>

            <div className="cf-note text-ink-2 text-micro leading-[1.5]">
              {delWipeable
                ? '只把这首歌从曲库拿掉，硬盘上的文件默认保留。'
                : '只从曲库索引里移除，服务器上的文件不动。'}
            </div>

            {delWipeable ? (
              <div
                className="cf-opt [&_.rc-hint]:text-micro [&_.rc-l]:text-ink [&_.rc-l]:text-label [&_.rc-rowline]:gap-[9px] bg-surface-2 border-line border-solid border cursor-pointer flex flex-col gap-[5px] px-[9px] py-2 rounded-lg"
                onClick={() => setWipe((v) => !v)}
              >
                <div className="rc-rowline [&_.switch]:border-0 [&_.switch]:cursor-pointer [&_.switch]:flex-none [&_.switch]:p-0 items-center flex gap-2.5 justify-between">
                  <span className="rc-l text-ink-2 text-label font-semibold">同时删除本地文件</span>
                  <Tooltip content="连服务器硬盘上的文件一起删掉">
                    <button
                      className={`switch [&.on::after]:left-[13px] [&.on]:bg-accent after:bg-white after:content-[''] after:duration-150 after:h-[11px] after:left-0.5 after:absolute after:rounded-full after:top-0.5 after:transition-all after:w-[11px] bg-line duration-150 flex-none h-[15px] relative rounded-card transition-all w-6.5${wipe ? ' on' : ''}`}
                      role="switch"
                      aria-checked={wipe ? 'true' : 'false'}
                      onClick={(e) => {
                        e.stopPropagation()
                        setWipe((v) => !v)
                      }}
                    ></button>
                  </Tooltip>
                </div>
                <div className="rc-hint [&.err]:text-[#C8625C] text-ink-3 text-micro leading-[1.45]">
                  文件存放在服务器本机，开启后连文件一起删掉，无法恢复
                </div>
              </div>
            ) : null}

            <div className="rc-f [&_.btn-soft]:px-[13px] [&_.btn-soft]:py-[5px] [&_.btn-solid.is-off]:pointer-events-auto [&_.btn-solid]:px-[13px] [&_.btn-solid]:py-[5px] items-center flex gap-1.5 justify-end mt-[3px]">
              <button ref={delCancelRef} className="btn-soft" onClick={() => setDelCtx(null)}>
                取消
              </button>
              <button
                className="btn-solid cf-ok bg-[#C8625C] shadow-[0_2px_6px_rgba(200,98,92,.3)]"
                onClick={() => {
                  const id = delSong.id
                  const w = wipe && delWipeable
                  setDelCtx(null)
                  doRemove(id, w)
                }}
              >
                移除
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {radOpen ? (
        <AddRadioModal stations={stations} onAdd={addRadio} onClose={() => setRadOpen(false)} />
      ) : null}
    </div>
  )
}

export function PlaylistsPane({
  detailId = null,
  active = true,
  onOpen,
  onBack
}: {
  /** 当前打开的歌单 id（路由 {name:'playlist',id}）；null = 网格页 */
  detailId?: number | null
  active?: boolean
  /** 打开某个歌单的详情（写一条 {name:'playlist',id} 路由） */
  onOpen: (id: number) => void
  /** 详情里的「全部歌单」/ 删除后的回退 */
  onBack: () => void
}) {
  const authStatus = useAuth((s) => s.status)
  // 真数据：usePlaylists（/playlists CRUD）。store 动作自带 toast 与乐观更新，
  // 这里只管「调它 + 用 playlists 渲染」。
  const playlists = usePlaylists((s) => s.playlists)
  const loading = usePlaylists((s) => s.loading)
  const load = usePlaylists((s) => s.load)
  const [showHidden, setShowHidden] = useState(false)
  /*
   * 页内搜索：只筛这一页的卡片（纯本地数据，直接过滤不发请求）。
   * 与标题栏搜索、曲库页内搜索互不影响。
   */
  const [kw, setKw] = useState('')
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [plMenu, setPlMenu] = useState<{
    key: string
    name: string
    desc: string
    rect: DOMRect
  } | null>(null)
  const [delReq, setDelReq] = useState<number[] | null>(null) // 待删除的歌单 id 列表，二次确认后才真删
  const [creating, setCreating] = useState(false) // 新建歌单弹窗：与编辑信息共用 PlaylistMetaModal
  const [renaming, setRenaming] = useState<{ id: number; name: string; desc: string } | null>(null)
  const [renameDraft, setRenameDraft] = useState('')
  const [renameDesc, setRenameDesc] = useState('')
  const [coverFor, setCoverFor] = useState<number | null>(null) // 待换封面的歌单 id（file input 由它驱动）
  const coverInputRef = useRef<HTMLInputElement>(null)
  const paneRef = useRef<HTMLDivElement>(null)
  const plMenuRef = useRef<HTMLDivElement>(null)
  const plDelCancelRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (delReq) plDelCancelRef.current?.focus() // 默认焦点落在「取消」上，回车不会误删
  }, [delReq])
  useEffect(() => {
    if (renaming) renamingInputRef.current?.focus()
  }, [renaming])
  const renamingInputRef = useRef<HTMLInputElement>(null)

  const notify = (msg: string) => pushToast(msg)

  // ⋯ 菜单开合与定位统一走 rmenu.ts：⋯ 右对齐 anchor / 右键鼠标点锚，夹在面板内而不是只夹视口（原稿 pmOpen 规则）
  // 注意：必须在 if (detail) 提前返回之前调用，否则进详情后 hooks 数量变化会卸载整树
  useRmenu(plMenu, setPlMenu, plMenuRef, {
    paneRef,
    closeSel: '[data-plmenu]',
    ctxSel: '[data-plmenu],[data-plk]'
  })

  /** 真歌单 → 卡片视图模型。口径与侧栏同源（@shared/playlist 的 isUserPlaylist）：
   *  内置收藏 / built_in 不进这一页；hidden 收不收由下面的 showHidden 开关自己定。 */
  const cards = useMemo(() => {
    const items = playlists.filter(isUserPlaylist).map((p) => {
      const net = p.remote_count
      const loc = Math.max(p.song_count - net, 0)
      return {
        pl: p,
        key: String(p.id),
        name: p.name,
        desc: p.description ?? '',
        meta: net > 0 ? `${loc} 本地 · ${net} 网络` : `${loc} 本地`,
        coverUrl: p.cover_url ?? undefined,
        grad: gradOf(p.name),
        cv: Number(gradOf(p.name).slice(1)) || 1,
        hid: p.labels.includes('hidden'),
        pinned: Boolean(p.pinned_at)
      }
    })
    // 「显示隐藏」关着时不渲染隐藏卡（数据可能仍带着：store.load 的 includeHidden 口径由这里兜）
    return showHidden ? items : items.filter((c) => !c.hid)
  }, [playlists, showHidden])

  // 页内搜索只影响「看得见的卡」；详情查找、菜单、删除仍按全量 cards 走
  const shownCards = useMemo(() => {
    const k = kw.trim().toLowerCase()
    if (!k) return cards
    return cards.filter((c) => (c.name + ' ' + c.desc).toLowerCase().includes(k))
  }, [cards, kw])

  const detail = useMemo(
    () => (detailId == null ? null : (cards.find((c) => Number(c.key) === detailId) ?? null)),
    [cards, detailId]
  )
  const plMenuCard = plMenu ? (cards.find((c) => c.key === plMenu.key) ?? null) : null

  // 页头数字跟着搜索走：搜索态下「N 个歌单 · 共 X 首」必须是命中结果的口径
  const parsed = shownCards.map((c) => {
    const m = c.meta.match(/(\d+)\s*本地(?:\s*·\s*(\d+)\s*网络)?/)
    return { l: m ? Number(m[1]) : 0, w: m ? Number(m[2] || 0) : 0 }
  })
  const totalSongs = parsed.reduce((n, x) => n + x.l + x.w, 0)
  const totalLoc = parsed.reduce((n, x) => n + x.l, 0)
  const totalNet = parsed.reduce((n, x) => n + x.w, 0)
  const kwTrimmed = kw.trim()

  /** 换词时清掉卡片多选：选中的卡可能已经不在视野里，留着容易误删 */
  const changeKeyword = (value: string) => {
    setKw(value)
    if (selected.size) setSelected(new Set())
  }

  const toggleSel = (id: number) => {
    setSelected((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  }

  const refresh = () => {
    // 手动刷新必须真发请求（force 绕过 TTL），否则 5 分钟内点刷新是空操作
    void load({ includeHidden: showHidden, force: true }).then(() => notify('歌单已刷新'))
  }

  const handleCreate = ({ name, desc }: { name: string; desc: string }) => {
    void usePlaylists
      .getState()
      .create({ type: 'normal', name, description: desc || undefined })
      .then((pl) => {
        if (!pl) return // 创建失败：store 已出错误 toast，弹窗留着可重试
        setCreating(false)
        onOpen(pl.id)
      })
  }

  const handleRename = () => {
    if (!renaming) return
    const name = renameDraft.trim()
    if (!name) return
    void usePlaylists.getState().rename(renaming.id, {
      name,
      description: renameDesc.trim() || undefined
    })
    notify('已重命名为「' + name + '」')
    setRenaming(null)
  }

  const pickCover = (id: number) => {
    setCoverFor(id)
    coverInputRef.current?.click()
  }

  const onCoverChosen = (file: File | undefined) => {
    const id = coverFor
    setCoverFor(null)
    if (!file || id == null) return
    if (file.size > 8 * 1024 * 1024) {
      notify('封面不能超过 8MB')
      return
    }
    void usePlaylists.getState().uploadCover(id, file)
  }

  const plMenuAct = (k: string) => {
    if (!plMenu) return
    const { key, name } = plMenu
    const card = cards.find((c) => c.key === key)
    setPlMenu(null)
    if (!card) return
    if (k === 'open') {
      onOpen(card.pl.id)
      return
    }
    if (k === 'rename') {
      setRenameDraft(card.name)
      setRenameDesc(card.desc)
      setRenaming({ id: card.pl.id, name: card.name, desc: card.desc })
      return
    }
    if (k === 'cover') {
      pickCover(card.pl.id)
      return
    }
    if (k === 'pin') {
      void usePlaylists.getState().setPinned(card.pl.id, !card.pinned)
      notify(card.pinned ? '已取消置顶「' + name + '」' : '已置顶「' + name + '」')
      return
    }
    if (k === 'hide') {
      // 和工具栏那只眼睛是同一份状态：藏一张卡顺手点亮眼睛，让用户看到它变半透明 + 角标
      if (!card.hid && !showHidden) setShowHidden(true)
      void usePlaylists.getState().setHidden(card.pl.id, !card.hid)
      return
    }
    if (k === 'del') {
      setDelReq([card.pl.id])
      return
    }
  }

  // 二次确认后的真删：卡片、批量选择一次收尾（toast 由 store 统一弹，这里不再重复）
  const doDeletePl = (ids: number[]) => {
    setDelReq(null)
    void usePlaylists
      .getState()
      .removeMany(ids, false)
      .then((ok) => {
        if (!ok) return
        setSelected((s) => {
          const n = new Set(s)
          ids.forEach((id) => n.delete(id))
          return n
        })
        if (detailId != null && ids.includes(detailId)) onBack()
      })
  }

  const delCards = useMemo(
    () => (delReq ? cards.filter((c) => delReq.includes(c.pl.id)) : []),
    [delReq, cards]
  )

  if (detail) {
    return (
      <PlaylistDetail
        key={detail.key}
        playlist={detail}
        pinned={detail.pinned}
        allNames={cards.map((c) => c.name)}
        onBack={onBack}
        onRename={(name, desc) => {
          // 描述随 rename 一起落库（updatePlaylist 支持 description）；提示由 store 的
          // toast（已保存）与详情 edSave 的结果提示承担，这里不再重复发
          void usePlaylists.getState().rename(detail.pl.id, {
            name,
            description: desc || undefined
          })
        }}
        onToggleHide={() => void usePlaylists.getState().setHidden(detail.pl.id, !detail.hid)}
        onTogglePin={() => void usePlaylists.getState().setPinned(detail.pl.id, !detail.pinned)}
        /* 详情页有自己的确认弹窗，onDelete 直接执行删除（原走 setDelReq 会让确认框
           落到列表分支的 JSX 里 —— 详情态提前 return，框永远不渲染，删除假死）。
           成功才回列表；失败 store 已 toast，留在详情可重试。 */
        onDelete={() => {
          void usePlaylists
            .getState()
            .removeMany([detail.pl.id], false)
            .then((ok) => {
              if (ok) onBack()
            })
        }}
        onCover={() => pickCover(detail.pl.id)}
        active={active}
      />
    )
  }

  return (
    <div
      ref={paneRef}
      className={CONTENT}
      data-pane="playlists"
      data-phid={showHidden ? 'show' : 'hide'}
    >
      <div className="vhead flex-none flex flex-col gap-3.5">
        <div className="items-end flex gap-4 justify-between">
          <div>
            <div className={V_TITLE}>歌单</div>
            <div className={V_SUB}>
              {authStatus !== 'authenticated'
                ? '未连接服务器'
                : `${
                    kwTrimmed ? '搜索「' + kwTrimmed + '」· ' : ''
                  }${shownCards.length} 个歌单 · 共 ${totalSongs} 首 · 本地 ${totalLoc} / 网络 ${totalNet}`}
            </div>
          </div>
          <div className="vh-acts items-center flex flex-none gap-2">
            <button
              className="btn-soft bg-surface-2"
              onClick={refresh}
              disabled={authStatus !== 'authenticated'}
            >
              <Icon name="i-refresh" />
              {loading ? '刷新中…' : '刷新'}
            </button>
            <button
              className="btn-solid"
              onClick={() => setCreating(true)}
              disabled={authStatus !== 'authenticated'}
            >
              <Icon name="i-plus" />
              新建歌单
            </button>
          </div>
        </div>
        <div className="pl-bar h-6 items-center flex flex-none gap-1.5">
          {/* 页内搜索：只筛这一页的卡片，与标题栏搜索（独立结果页）互不影响 */}
          {authStatus === 'authenticated' ? (
            <label className="field-search w-[172px]">
              <Icon name="i-search" />
              <input
                value={kw}
                aria-label="搜索歌单"
                placeholder="搜索歌单名 / 描述"
                onChange={(e) => changeKeyword(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.stopPropagation()
                    changeKeyword('')
                  }
                }}
              />
              {kw ? (
                <Tooltip content="清空搜索">
                  <button
                    type="button"
                    aria-label="清空歌单搜索"
                    className="grid h-4 place-items-center rounded-full text-ink-3 hover:bg-surface hover:text-ink"
                    onClick={() => changeKeyword('')}
                  >
                    <Icon name="i-close" className="h-2.5 w-2.5" />
                  </button>
                </Tooltip>
              ) : null}
            </label>
          ) : null}
          {selected.size ? (
            <div className="pl-selbar items-center flex flex-none gap-2 mr-auto">
              <span className="text-ink-2 text-label whitespace-nowrap">
                已选 <b className="text-accent tabular-nums">{selected.size}</b> 项
              </span>
              <button
                className="lnk [&:hover_.icon]:text-ink items-center text-ink-3 flex duration-150 text-label hover:text-ink px-1.5 py-[3px] rounded-ctl transition-all"
                onClick={() => setSelected(new Set())}
              >
                取消选择
              </button>
              <button
                className="[&_.icon]:h-3 [&_.icon]:w-3 items-center bg-[#D9706B] border-transparent border-solid border text-white flex duration-150 flex-none leading-[1.3] text-label gap-1.5 hover:brightness-[1.07] px-3 py-[3px] rounded-pill shadow-[0_2px_6px_rgba(217,112,107,.3)] transition-all"
                onClick={() => setDelReq([...selected])}
              >
                <Icon name="i-trash" />
                删除
              </button>
            </div>
          ) : null}
          <div className="pl-tools items-center flex flex-none gap-0.5 ml-auto">
            <Tooltip content="显示隐藏歌单">
              <button
                className={`${LNK} icobtn${showHidden ? ' on' : ''}`}
                onClick={() => {
                  const next = !showHidden
                  setShowHidden(next)
                  // 开关带着条件去取：后端默认排除 hidden，显示隐藏时必须带 includeHidden
                  void load({ silent: true, includeHidden: next })
                }}
              >
                <Icon name={showHidden ? 'i-eye' : 'i-eye-off'} />
              </button>
            </Tooltip>
          </div>
        </div>
      </div>
      {authStatus !== 'authenticated' ? (
        <div className={LIB_EMPTY}>
          <Icon name="i-list-music" />
          <b>未连接服务器</b>
          <span>歌单保存在服务器上，先从侧栏「连接服务器」登录</span>
        </div>
      ) : cards.length === 0 ? (
        <div className={LIB_EMPTY}>
          <Icon name="i-list-music" />
          <b>还没有歌单</b>
          <span>点右上角「新建歌单」，或在曲库里把歌收进收藏</span>
        </div>
      ) : shownCards.length === 0 ? (
        /* 有歌单、只是这个词没命中：与「还没有歌单」分开说 */
        <div className="search-state" aria-live="polite">
          <Icon name="i-search" />
          <b>没有匹配的歌单</b>
          <span>「{kwTrimmed}」没有匹配到歌单名或描述，换个关键词试试</span>
        </div>
      ) : (
        <div className="pl-grid grid grid-cols-[repeat(auto-fill,160px)] gap-x-2.5 gap-y-2 min-h-0 overflow-hidden">
          {shownCards.map((p) => (
            <div
              key={p.key}
              className={`${PLC}${p.hid ? ' hid' : ''}${selected.has(p.pl.id) ? ' sel' : ''}${p.pinned ? ' pin' : ''}`}
              data-plk={p.key}
              onClick={() => onOpen(p.pl.id)}
              onContextMenu={(e) => {
                // 右键歌单卡 = 弹出与卡上 ⋯ 完全同一份菜单（锚点用鼠标点）；同卡再右键 = 挪到新位置
                e.preventDefault()
                setPlMenu({
                  key: p.key,
                  name: p.name,
                  desc: p.desc,
                  rect: ptRect(e.clientX, e.clientY)
                })
              }}
            >
              <div className={`${PLART} ${p.grad}`}>
                {p.pl.cover_url ? <CoverImg raw={p.pl.cover_url} width={256} /> : null}
                <Icon name="i-list-music" />
                <Tooltip content="更多操作">
                  <button
                    className="pl-m [&:active]:bg-[rgba(255,255,255,.94)] duration-150 absolute flex-none grid h-[21px] opacity-0 place-items-center right-[2px] rounded-full text-[rgba(255,255,255,.95)] top-[2px] transition-all w-[21px] z-3"
                    data-plmenu={p.key}
                    aria-haspopup="menu"
                    aria-expanded={plMenu?.key === p.key ? 'true' : 'false'}
                    onClick={(e) => {
                      e.stopPropagation()
                      if (plMenu && plMenu.key === p.key) {
                        setPlMenu(null)
                        return
                      } // 再点同一个 ⋯ = 收起
                      setPlMenu({
                        key: p.key,
                        name: p.name,
                        desc: p.desc,
                        rect: e.currentTarget.getBoundingClientRect()
                      })
                    }}
                  >
                    <svg className="block fill-none flex-none h-[13px] stroke-current [stroke-linecap:round] [stroke-linejoin:round] stroke-[1.75] w-[13px] [filter:drop-shadow(0_1px_3px_rgba(4,2,12,.7))]">
                      <use href="#i-more" />
                    </svg>
                  </button>
                </Tooltip>
                {isDeletablePlaylist(p.pl) ? (
                  <Tooltip content="选择">
                    <button
                      className={`pl-ck [&.on]:bg-accent [&.on]:border-accent [&.on]:text-white absolute bg-[rgba(12,10,24,.42)] border border-solid border-[rgba(255,255,255,.85)] duration-150 flex-none grid h-[15px] left-1 opacity-0 place-items-center rounded-ctl text-transparent top-1 transition-all w-[15px] z-3${selected.has(p.pl.id) ? ' on' : ''}`}
                      data-plck={p.key}
                      aria-pressed={selected.has(p.pl.id) ? 'true' : 'false'}
                      onClick={(e) => {
                        e.stopPropagation()
                        toggleSel(p.pl.id)
                      }}
                    >
                      <svg className="block fill-none h-[9px] w-[9px] stroke-current [stroke-linecap:round] [stroke-linejoin:round] stroke-[2.8]">
                        <use href="#i-check" />
                      </svg>
                    </button>
                  </Tooltip>
                ) : null}
                {p.hid ? (
                  <i className="pl-hidbadge absolute bg-[rgba(12,10,24,.55)] bottom-1 leading-[1.5] not-italic px-1 right-1 rounded-ctl text-[8px] text-[rgba(255,255,255,.95)] z-1">
                    已隐藏
                  </i>
                ) : null}
                {p.pinned ? (
                  <span className="absolute bg-[rgba(12,10,24,.55)] flex-none h-[15px] items-center justify-center left-1 flex rounded-ctl text-[rgba(255,255,255,.95)] text-white top-1 w-[15px] z-1">
                    <Icon name="i-pin" className="h-[9px] w-[9px]" />
                  </span>
                ) : null}
              </div>
              <b>{p.name}</b>
              <span>{p.meta}</span>
            </div>
          ))}
        </div>
      )}
      {plMenu && plMenuCard ? (
        <div
          ref={plMenuRef}
          className="rmenu outline-none"
          role="menu"
          tabIndex={-1}
          onKeyDown={menuKeys}
          onContextMenu={(e) => e.preventDefault()}
          data-plmenu={plMenu.key}
        >
          <div className={RMH}>
            {plMenuCard.desc ? plMenuCard.name + ' | ' + plMenuCard.desc : plMenuCard.name}
          </div>
          <button className={RMI} role="menuitem" data-plm="open" onClick={() => plMenuAct('open')}>
            <span>打开</span>
          </button>
          <button
            className={RMI}
            role="menuitem"
            data-plm="rename"
            onClick={() => plMenuAct('rename')}
          >
            <span>重命名 / 改描述</span>
          </button>
          <button
            className={RMI}
            role="menuitem"
            data-plm="cover"
            onClick={() => plMenuAct('cover')}
          >
            <span>更换封面…</span>
          </button>
          {RM_SEP}
          <button
            className={`${RMI}${plMenuCard.pinned ? ' on' : ''}`}
            role="menuitem"
            data-plm="pin"
            onClick={() => plMenuAct('pin')}
          >
            <Icon name="i-pin" />
            <span>{plMenuCard.pinned ? '取消置顶' : '置顶'}</span>
          </button>
          <button
            className={`${RMI}${plMenuCard.hid ? ' on' : ''}`}
            role="menuitem"
            data-plm="hide"
            onClick={() => plMenuAct('hide')}
          >
            <Icon name="i-eye-off" />
            <span>{plMenuCard.hid ? '取消隐藏' : '隐藏（不出现在列表里）'}</span>
          </button>
          {RM_SEP}
          <button
            className={`${RMI} danger`}
            role="menuitem"
            data-plm="del"
            onClick={() => plMenuAct('del')}
          >
            <Icon name="i-trash" />
            <span>删除歌单</span>
          </button>
        </div>
      ) : null}
      {/* 新建歌单：与详情页「编辑歌单信息」共用 PlaylistMetaModal（歌单名+描述、
          空名/重名校验、蒙版 fixed 盖整个窗口）；重名范围取 store 全量歌单名（含隐藏） */}
      {creating ? (
        <PlaylistMetaModal
          mode="create"
          initial={{ name: '', desc: '' }}
          allNames={playlists.map((p) => p.name)}
          onSave={handleCreate}
          onClose={() => setCreating(false)}
        />
      ) : null}
      {renaming ? (
        <div
          className="rc-mask cf-mask items-center bg-[rgba(30,27,48,.26)] flex inset-0 justify-center p-3.5 fixed z-32"
          onClick={(e) => {
            if (e.target === e.currentTarget) setRenaming(null)
          }}
        >
          <div
            className="rc-dialog cf-dialog bg-surface border-line border-solid border flex flex-col gap-2.5 max-w-full pb-[13px] pt-[15px] px-[17px] rounded-xl shadow-pop w-[344px]"
            role="dialog"
            aria-modal="true"
          >
            <div className="rc-h [&_b]:text-ink [&_b]:text-title [&_b]:font-bold [&_b]:tracking-[.2px] items-center flex justify-between mb-[1px]">
              <b>重命名歌单</b>
              <Tooltip content="关闭">
                <button
                  className="rc-x [&_.icon]:h-[13px] [&_.icon]:w-[13px] text-ink-3 grid duration-150 h-5.5 hover:bg-surface-2 hover:text-ink place-items-center rounded-ctl transition-all w-5.5"
                  onClick={() => setRenaming(null)}
                >
                  <Icon name="i-close" />
                </button>
              </Tooltip>
            </div>
            <input
              ref={renamingInputRef}
              className="bg-surface-2 border-line border-solid border text-ink h-8 placeholder:text-ink-3 px-2.5 rounded-card text-ui w-full"
              placeholder="歌单名称"
              value={renameDraft}
              onChange={(e) => setRenameDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleRename()
                if (e.key === 'Escape') setRenaming(null)
              }}
            />
            <input
              className="bg-surface-2 border-line border-solid border text-ink h-8 placeholder:text-ink-3 px-2.5 rounded-card text-ui w-full"
              placeholder="一句话描述（可选）"
              value={renameDesc}
              onChange={(e) => setRenameDesc(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleRename()
              }}
            />
            <div className="rc-f [&_.btn-soft]:px-[13px] [&_.btn-soft]:py-[5px] [&_.btn-solid]:px-[13px] [&_.btn-solid]:py-[5px] items-center flex gap-1.5 justify-end mt-[3px]">
              <button className="btn-soft" onClick={() => setRenaming(null)}>
                取消
              </button>
              <button
                className="btn-solid disabled:opacity-40"
                disabled={!renameDraft.trim()}
                onClick={handleRename}
              >
                保存
              </button>
            </div>
          </div>
        </div>
      ) : null}
      <input
        ref={coverInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => onCoverChosen(e.target.files?.[0])}
      />
      {delReq
        ? (() => {
            const many = delReq.length > 1
            const first = delCards[0]
            return (
              <div
                className="rc-mask cf-mask items-center bg-[rgba(30,27,48,.26)] flex inset-0 justify-center p-3.5 fixed z-32"
                onClick={(e) => {
                  if (e.target === e.currentTarget) setDelReq(null)
                }}
              >
                <div
                  className="rc-dialog cf-dialog bg-surface border-line border-solid border flex flex-col gap-2.5 max-w-full pb-[13px] pt-[15px] px-[17px] rounded-xl shadow-pop w-[344px]"
                  role="dialog"
                  aria-modal="true"
                >
                  <div className="rc-h [&_b]:text-ink [&_b]:text-title [&_b]:font-bold [&_b]:tracking-[.2px] items-center flex justify-between mb-[1px]">
                    <b>{many ? '删除 ' + delReq.length + ' 个歌单？' : '删除歌单？'}</b>
                    <Tooltip content="关闭">
                      <button
                        className="rc-x [&_.icon]:h-[13px] [&_.icon]:w-[13px] text-ink-3 grid duration-150 h-5.5 hover:bg-surface-2 hover:text-ink place-items-center rounded-ctl transition-all w-5.5"
                        onClick={() => setDelReq(null)}
                      >
                        <Icon name="i-close" />
                      </button>
                    </Tooltip>
                  </div>

                  <div className="cf-song items-center bg-surface-2 flex gap-[9px] min-w-0 px-2 py-[7px] rounded-card">
                    <span
                      className={`cf-cv ${first ? first.grad : 'g1'} bg-[linear-gradient(135deg,#F6D365,#F9A03F)] flex-none h-8.5 relative overflow-hidden rounded-ctl shadow-[inset_0_0_0_1px_rgba(255,255,255,.16)] w-8.5${many ? ' grid place-items-center text-title font-semibold text-white' : ''}`}
                    >
                      {many ? (
                        delReq.length
                      ) : first?.coverUrl ? (
                        <CoverImg raw={first.coverUrl} width={96} />
                      ) : null}
                    </span>
                    <span className="cf-info [&_b]:text-ink [&_b]:text-ui [&_b]:font-semibold [&_b]:overflow-hidden [&_b]:text-ellipsis [&_b]:whitespace-nowrap [&_span]:text-ink-2 [&_span]:text-micro [&_span]:overflow-hidden [&_span]:text-ellipsis [&_span]:whitespace-nowrap flex flex-1 flex-col gap-[1px] min-w-0">
                      <b>{many ? '已选 ' + delReq.length + ' 个歌单' : first ? first.name : ''}</b>
                      <span>{many ? '按勾选顺序一起删掉' : first ? first.meta : ''}</span>
                    </span>
                  </div>

                  <div className="cf-note text-ink-2 text-micro leading-[1.5]">
                    只删除歌单本身，歌单里的歌曲和本地文件不受影响。
                  </div>

                  <div className="rc-f [&_.btn-soft]:px-[13px] [&_.btn-soft]:py-[5px] [&_.btn-solid]:px-[13px] [&_.btn-solid]:py-[5px] items-center flex gap-1.5 justify-end mt-[3px]">
                    <button
                      ref={plDelCancelRef}
                      className="btn-soft"
                      onClick={() => setDelReq(null)}
                    >
                      取消
                    </button>
                    <button
                      className="btn-solid cf-ok bg-[#C8625C] shadow-[0_2px_6px_rgba(200,98,92,.3)]"
                      onClick={() => doDeletePl(delReq)}
                    >
                      删除
                    </button>
                  </div>
                </div>
              </div>
            )
          })()
        : null}
    </div>
  )
}
export function LikedPane({ active = true }: { active?: boolean }) {
  const navigate = useUi((s) => s.navigate)
  const [tab, setTab] = useState<'server' | 'radio'>('server')
  const [sub, setSub] = useState(0)
  const { view, choose: chooseView } = usePaneView('liked')
  const [showHidden, setShowHidden] = useState(false)
  const [sortIdx, setSortIdx] = useState(0)
  const [sortOpen, setSortOpen] = useState(false)
  const sortRef = useRef<HTMLDivElement>(null)
  const closeSort = useCallback(() => setSortOpen(false), [])
  useDismissOnOutside(sortRef, sortOpen, closeSort)
  const [dimBrowse, setDimBrowse] = useState(false)
  const [dim, setDim] = useState('artist')
  const [dimLast, setDimLast] = useState('artist')
  const [entry, setEntry] = useState('')
  const { current, select } = useSelection()
  // ── 会话与收藏真数据源（内置歌单 1 = 歌曲，内置歌单 2 = 电台） ─────────────
  const auth = useAuth()
  const libraryRevision = useLibrary((s) => s.revision)
  const client = auth.status === 'authenticated' ? auth.client : null
  const [radOpen, setRadOpen] = useState(false)
  const [radNew, setRadNew] = useState('')
  const [likedLoading, setLikedLoading] = useState(false)

  const notify = (msg: string) => pushToast(msg)
  // 添加成功后滚到刚加的那条（原稿 radSubmit）
  useEffect(() => {
    if (!radNew) return
    const el = Array.from(document.querySelectorAll<HTMLElement>('[data-rad]')).find(
      (n) => n.dataset.rad === radNew
    )
    el?.scrollIntoView({ block: 'nearest' })
    setRadNew('')
  }, [radNew])

  /*
   * 收藏是用户逐首攒出来的集合，量级有限：整表拉完再交给客户端逻辑
   * （子标签 / 排序 / 分面浏览都是客户端行为，远端分页接进来反而切不全）。
   * 分页兜底：每页 500，服务端报还有就接着拉。
   */
  const pullPlaylist = useCallback(
    <T,>(playlistId: number, map: (song: ServerSong) => T): Promise<T[]> => {
      if (!client) return Promise.resolve([])
      return getAllPlaylistSongs(client, playlistId).then((songs) => songs.map(map))
    },
    [client]
  )

  // 收藏歌曲（内置歌单 1）—— 存**原始 Song**（播放/入队要歌本身），显示行在下面派生
  const [likedSongs, setLikedSongs] = useState<ServerSong[]>([])
  const loadLiked = useCallback(() => {
    setLikedLoading(true)
    pullPlaylist(FAVORITE_PLAYLIST_ID, (song) => song)
      .then((songs) => {
        markFresh('liked:songs')
        setLikedSongs(songs)
      })
      .catch(() => setLikedSongs([]))
      .finally(() => setLikedLoading(false))
  }, [pullPlaylist])

  // 收藏电台（内置歌单 2）—— 原始 Song 留一份给播放（行没有 id，按 url 对回）
  const [favRadios, setFavRadios] = useState<RadioStation[]>([])
  const [favRadioSongs, setFavRadioSongs] = useState<ServerSong[]>([])
  const loadLikedRadios = useCallback(() => {
    pullPlaylist(RADIO_FAVORITE_PLAYLIST_ID, (song) => song)
      .then((songs) => {
        markFresh('liked:radios')
        setFavRadioSongs(songs)
        setFavRadios(songs.map(radioToRow))
      })
      .catch(() => {
        setFavRadios([])
        setFavRadioSongs([])
      })
  }, [pullPlaylist])

  useEffect(() => {
    loadLiked()
    loadLikedRadios()
  }, [loadLiked, loadLikedRadios, libraryRevision])

  // 页面保活后的切回：收藏集合过期才静默重拉（首跑跳过，挂载那一趟上面的 effect 已拉）
  useStaleReload(active, [
    { key: 'liked:songs', reload: () => loadLiked() },
    { key: 'liked:radios', reload: () => loadLikedRadios() }
  ])

  // 添加收藏电台：先 POST /songs/radio 建台，再绑进内置歌单 2；失败错误就地显示
  const addRadio = (r: RadioStation): Promise<void> => {
    if (!client) return Promise.reject(new Error('未连接服务器'))
    return addRadios(client, [{ url: r.url, title: r.n, is_video: r.vid || undefined }])
      .then((res) => {
        const added = res.songs[0]
        const bind = added
          ? addSongsToPlaylist(client, RADIO_FAVORITE_PLAYLIST_ID, [added.id]).catch(
              () => undefined
            )
          : Promise.resolve()
        return bind.then(() => {
          setRadOpen(false)
          notify('已添加电台「' + r.n + '」')
          setRadNew(r.n)
          loadLikedRadios()
        })
      })
      .catch((error: unknown) => {
        if (error instanceof Error) throw error
        throw new Error('添加失败，请稍后再试')
      })
  }
  // 收藏行级交互：列表本身就是收藏集合（favAll），取消收藏 = 从内置歌单 1 移除（真接口）
  const [menu, setMenu] = useState<{ id: string; rect: DOMRect } | null>(null)
  const [delCtx, setDelCtx] = useState<{ id: string } | null>(null)
  const [wipe, setWipe] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const delCancelRef = useRef<HTMLButtonElement>(null)
  useRmenu(menu, setMenu, menuRef)
  useEffect(() => {
    if (delCtx) delCancelRef.current?.focus() // 默认焦点落在「取消」上，回车不会误删
  }, [delCtx])

  const libSongs = useSongRows(likedSongs)
  const songById = (id: string) => libSongs.find((s) => s.id === id) || null
  // 菜单/双击要歌本身：原始 likedSongs 里按 id 对回
  const rawSongById = (id: string) => likedSongs.find((s) => String(s.id) === id) ?? null
  const menuSong = menu ? songById(menu.id) : null
  const delSong = delCtx ? songById(delCtx.id) : null
  // 从收藏移除只动收藏关系，永不删文件 —— wipe 开关在这里不出现
  const delWipeable = false
  const unFav = (id: string) => {
    if (!client) {
      notify('未连接服务器')
      return
    }
    void usePlaylists
      .getState()
      .setFavorite(Number(id), false)
      .then(() => {
        notify('已取消收藏')
        loadLiked()
      })
      .catch((error: unknown) => {
        notify('取消收藏失败：' + (error instanceof Error ? error.message : '未知错误'))
      })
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
  // ⋯ 菜单里的移除走确认框；确认后才真删。从收藏移除 = 取消收藏（不动任何文件）
  const doRemove = (id: string, _wiped: boolean) => {
    unFav(id)
  }
  const menuAct = (k: string) => {
    if (!menu) return
    const o = songById(menu.id)
    setMenu(null)
    if (!o) return
    if (k === 'play') {
      playLikedRow(o.id)
      return
    }
    if (k === 'fav') {
      unFav(o.id)
      return
    }
    if (k === 'del') {
      setWipe(false)
      setDelCtx({ id: o.id })
      return
    }
    if (k === 'next' || k === 'queue') {
      const raw = rawSongById(o.id)
      if (raw) queueSong(raw, k === 'next' ? 'next' : 'end')
      notify(k === 'next' ? '已加入下一首播放' : '已加入播放队列')
      return
    }
    if (k === 'playlist') {
      notify('选择要加入的歌单…')
      return
    }
    if (k === 'artist' || k === 'album') {
      // 进独立的歌手页 / 专辑页（与曲库页同一套落点，不再切分面浏览）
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

  // ★ 与曲库页同一口径：这三条是 O(n) / O(n log n)，必须包 useMemo（见那边注释）
  const subFiltered = useMemo(
    () =>
      sub === 1
        ? libSongs.filter((s) => s.src === 'loc')
        : sub === 2
          ? libSongs.filter((s) => s.src === 'net')
          : libSongs,
    [sub, libSongs]
  )
  // 「隐藏歌曲」的筛选与计数只有一份实现（见 lib/row-visibility），别再就地 filter 两遍
  const { visible, hidden: hiddenCount } = useMemo(
    () => splitHidden(subFiltered, showHidden),
    [subFiltered, showHidden]
  )
  const songs = useMemo(() => sortSongs(visible, sortIdx), [visible, sortIdx])
  // 无限滚动分页（收藏歌曲 tab）：数据源/子标签/隐藏切换重置，纯排序不重置
  const inf = useInfinite(songs, { resetKey: `liked:${sub}:${showHidden}` })

  // ── 播放接线：以展示顺序（筛选/排序后的整份收藏）为队列 ─────────────────────
  const likedPlayCtx: PlaybackContext = { type: 'liked', key: 'favorite' }
  const rawSorted = useMemo(() => {
    const byId = new Map(likedSongs.map((s) => [String(s.id), s]))
    return songs.map((r) => byId.get(r.id)).filter((s): s is ServerSong => s !== undefined)
  }, [songs, likedSongs])

  // ── 多选（与曲库 / 歌单详情同一套模型：选中集 + 「全选」一态；列表与缩略图共用）──
  // 收藏整表已在内存（useInfinite 只是渲染切片），全选不需要 loadAll：allPicked 一开即整份。
  const [selIds, setSelIds] = useState<Set<string>>(new Set())
  const [allPicked, setAllPicked] = useState(false)
  const clearSel = useCallback(() => {
    setSelIds(new Set())
    setAllPicked(false)
  }, [])
  const handleSelectionChange = useCallback((ids: string[]) => {
    setAllPicked(false)
    setSelIds(new Set(ids))
  }, [])
  // 身份变化即清空：页签 / 子标签 / 隐藏开关（排序是本地纯重排，id 语义仍成立，不清）
  const selScopeKey = `${tab}:${sub}:${showHidden}`
  useEffect(clearSel, [selScopeKey, clearSel])
  // 选中集是**推导**而不是快照：allPicked 时直接含整份行，之后渲染出来的分页天然在范围内
  const pickedIds = useMemo(
    () => (allPicked ? new Set(songs.map((s) => s.id)) : selIds),
    [allPicked, songs, selIds]
  )
  const pickedRows = useMemo(() => songs.filter((s) => pickedIds.has(s.id)), [songs, pickedIds])
  /** 选中集的原始歌（顺序同 rawSorted，播放 / 入队要歌本身） */
  const pickedRaw = useMemo(
    () => rawSorted.filter((s) => pickedIds.has(String(s.id))),
    [rawSorted, pickedIds]
  )
  /* 这一页的行本身就是收藏集合：选中了东西 = 全是已收藏，操作条的方向恒为「取消收藏」 */
  const pickedFavAll = pickedRows.length > 0

  /*
   * Ctrl/⌘+A 两段式（lib/use-select-all-shortcut，曲库同款）：第一击选已加载的行，
   * 3 秒内第二击扩到整份收藏 —— 整表在内存，第二击直接置 allPicked，不必 loadAll。
   */
  useSelectAllShortcut({
    active: active && tab === 'server' && !(dimBrowse && dim),
    loaded: inf.loaded,
    total: songs.length,
    hasMore: !inf.done,
    onSelectAllRows: () => {
      setAllPicked(false)
      setSelIds(new Set(inf.items.map((s) => s.id)))
    },
    onSelectAllIds: () => setAllPicked(true),
    tip: notify
  })
  const playLikedRow = (id: string) => {
    const idx = songs.findIndex((r) => r.id === id)
    if (idx < 0) return
    select(id)
    playAt(rawSorted, idx, likedPlayCtx)
  }
  const playAllLiked = () => {
    if (!rawSorted.length) {
      notify('列表是空的')
      return
    }
    playAt(rawSorted, 0, likedPlayCtx)
  }

  // ── 多选操作条的动作（顺序 = 可见行序；收藏页的「收藏」方向恒为取消收藏）──
  const playPicked = () => {
    if (!pickedRows.length) return
    const idx = songs.findIndex((s) => s.id === pickedRows[0].id)
    playAt(rawSorted, Math.max(0, idx), likedPlayCtx)
    notify('播放选中的 ' + pickedRows.length + ' 首 · 从「' + pickedRows[0].t + '」开始')
  }
  const queuePicked = () => {
    if (!pickedRaw.length) return
    usePlayer.getState().addToQueue(pickedRaw, 'end')
    notify('已把选中的 ' + pickedRows.length + ' 首加入播放队列')
  }
  const unfavPicked = () => {
    if (!pickedRows.length) return
    const ids = pickedRows.map((r) => Number(r.id))
    // 逐条打接口、**只**重拉一次列表：循环里调 unFav 会刷屏 30 条 toast、拉 30 次收藏
    void Promise.all(
      ids.map((id) =>
        usePlaylists
          .getState()
          .setFavorite(id, false)
          .catch(() => undefined)
      )
    ).then(() => {
      notify('已取消收藏选中的 ' + ids.length + ' 首')
      loadLiked()
    })
    clearSel()
  }
  const selCount = allPicked ? songs.length : pickedRows.length
  // 收藏电台：行没有 id，按流地址对回原始歌；单台起播；正在播的台点击 = 暂停
  const playLikedRadio = (r: RadioRow & { vid?: boolean }, play: boolean) => {
    const raw = favRadioSongs.find((s) => (s.source_url || s.url || '') === r.url)
    if (!play) {
      if (raw && usePlayer.getState().playing) void usePlayer.getState().toggle()
      return
    }
    if (raw) playAt([raw], 0, { type: 'radio', key: r.url })
  }
  // 无限滚动口径：数字取真实数据集（与页脚「共 xx 首」一致）
  const kLoc = libSongs.filter((s) => s.src === 'loc').length
  const kNet = libSongs.length - kLoc
  const totals = [libSongs.length, kLoc, kNet]

  const subTxt =
    tab === 'radio'
      ? '收藏 · ' + favRadios.length + ' 个电台 · 只保存流地址（HLS / AAC / MP3）· 换设备也跟着走'
      : sub === 0
        ? '收藏 · 全部 ' +
          totals[0] +
          ' 首（本地 ' +
          kLoc +
          ' · 网络 ' +
          kNet +
          '）· 已加载 ' +
          inf.loaded +
          ' · 只存在服务器，登录后随处可听'
        : sub === 1
          ? '收藏 · 本地 ' +
            kLoc +
            ' 首 · 已加载 ' +
            inf.loaded +
            ' · 收藏里存在本地磁盘上的歌，离线也能播'
          : '收藏 · 网络 ' +
            kNet +
            ' 首 · 已加载 ' +
            inf.loaded +
            ' · 由插件抓取的音源，离线后不可播放'

  const acts =
    tab === 'radio'
      ? [
          { icon: 'i-plus', text: '添加电台', solid: false },
          { icon: 'i-refresh', text: '刷新', solid: false }
        ]
      : [
          { icon: 'i-refresh', text: '刷新', solid: false },
          { icon: 'i-play', text: '播放全部', solid: true }
        ]

  const hiddenTail = hiddenSongsTail(hiddenCount, showHidden)

  const switchTab = (v: 'server' | 'radio') => {
    setTab(v)
    setEntry('')
    setDimBrowse(false)
    setDim('')
  }

  return (
    <div className={LIST_CONTENT} data-pane="liked">
      <div className={PAGE_SCROLL}>
        <div className={VHEAD}>
          <div>
            <div className={V_TITLE}>我的收藏</div>
            <div className={V_SUB}>{subTxt}</div>
          </div>
          <div className="vh-acts [&_.vsw]:ml-0 items-center flex flex-none gap-2">
            {acts.map((a) => (
              <button
                key={a.text}
                className={a.solid ? 'btn-solid' : 'btn-soft'}
                onClick={
                  a.text === '添加电台'
                    ? () => setRadOpen(true)
                    : a.text === '刷新'
                      ? () => {
                          loadLiked()
                          loadLikedRadios()
                          notify('已刷新')
                        }
                      : a.text === '播放全部'
                        ? playAllLiked
                        : undefined
                }
              >
                <Icon name={a.icon} />
                {a.text}
              </button>
            ))}
          </div>
        </div>

        <div className="lib-bar items-center flex flex-none gap-2 min-h-6">
          <div className={SEG}>
            <button className={tab === 'radio' ? 'active' : ''} onClick={() => switchTab('radio')}>
              电台
            </button>
            <button
              className={tab === 'server' ? 'active' : ''}
              onClick={() => switchTab('server')}
            >
              服务器
            </button>
          </div>
          {tab === 'server' ? (
            <div className={LIB_SUB}>
              {['全部', '本地', '网络'].map((label, i) => (
                <button
                  key={label}
                  className={sub === i ? 'on' : ''}
                  onClick={() => {
                    setSub(i)
                    setEntry('')
                  }}
                >
                  {label}
                  <b>{totals[i]}</b>
                </button>
              ))}
            </div>
          ) : null}
          <div className="lib-tools items-center flex flex-none gap-0.5 ml-[auto]">
            <div
              ref={sortRef}
              className={`sortdd [&.open_.dd-menu]:opacity-100 [&.open_.dd-menu]:pointer-events-auto [&.open_.dd-menu]:[transform:none] [&.open_.dd-menu]:visible flex-none relative${sortOpen ? ' open' : ''}`}
            >
              <Tooltip content={'排序方式：' + SORT_SETS.server[sortIdx][0] + '（点击展开可选）'}>
                <button
                  className={LIB_LNK}
                  aria-expanded={sortOpen ? 'true' : 'false'}
                  aria-haspopup="listbox"
                  onClick={() => setSortOpen((v) => !v)}
                >
                  <Icon name="i-sort" />
                  <span>{SORT_SETS.server[sortIdx][0]}</span>
                  <Icon name="i-chev-down" className="caret ml-[-1px] h-2.5 w-2.5" />
                </button>
              </Tooltip>
              <div className={DD_MENU} role="listbox" aria-label="排序方式">
                {SORT_SETS.server.map(([label, hint], i) => (
                  <button
                    key={`${label}:${hint}`}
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
            <Tooltip content="刷新收藏">
              <button
                className={`${LIB_LNK} icobtn`}
                aria-label="刷新收藏"
                onClick={() => {
                  loadLiked()
                  loadLikedRadios()
                  void usePlaylists.getState().loadFavorites({ force: true })
                }}
              >
                <Icon name="i-refresh" />
              </button>
            </Tooltip>
            {tab === 'server' ? (
              <>
                <Tooltip content="按分类浏览">
                  <button
                    className={`${LIB_LNK} icobtn${dimBrowse ? ' on' : ''}`}
                    onClick={() => {
                      if (dimBrowse) {
                        setDimBrowse(false)
                        setDim('')
                      } else {
                        setDimBrowse(true)
                        setDim(dimLast || 'artist')
                      }
                      setEntry('')
                    }}
                  >
                    <Icon name="i-tag" />
                  </button>
                </Tooltip>
                <Tooltip content={showHidden ? '已显示隐藏歌曲（点击恢复隐藏）' : '显示隐藏歌曲'}>
                  <button
                    className={`${LIB_LNK} icobtn${showHidden ? ' on' : ''}`}
                    onClick={() => setShowHidden((v) => !v)}
                  >
                    <Icon name={showHidden ? 'i-eye' : 'i-eye-off'} />
                  </button>
                </Tooltip>
              </>
            ) : null}
            {tab === 'server' ? (
              <div className={LIB_VSW}>
                <Tooltip content="列表视图">
                  <button
                    className={view === 'list' ? 'on' : ''}
                    onClick={() => chooseView('list')}
                  >
                    <Icon name="i-list-music" />
                  </button>
                </Tooltip>
                <Tooltip content="缩略图视图">
                  <button
                    className={view === 'grid' ? 'on' : ''}
                    onClick={() => chooseView('grid')}
                  >
                    <Icon name="i-grid" />
                  </button>
                </Tooltip>
              </div>
            ) : null}
          </div>
        </div>

        {tab === 'server' && dimBrowse ? (
          <div className="dims">
            {DIMS.map((d) => (
              <button
                key={d.id}
                data-dim={d.id}
                className={`${CHIP}${dim === d.id ? ' on' : ''}`}
                onClick={() => {
                  if (dim === d.id) {
                    setDimBrowse(false)
                    setDim('')
                    setDimLast(d.id)
                  } else {
                    setDim(d.id)
                    setDimBrowse(true)
                    setDimLast(d.id)
                  }
                  setEntry('')
                }}
              >
                {d.label}
                <em>{dimCount(songs, d.id)}</em>
              </button>
            ))}
          </div>
        ) : null}

        <div className="lib-body flex grow shrink-0 flex-col">
          {tab === 'radio' ? (
            <RadioList
              stations={favRadios}
              favAll
              onPlay={playLikedRadio}
              onQueue={(r, pos) => {
                // 收藏电台没有 songId 行 → 按 url 对回原始歌（playLikedRadio 同一口径）
                const raw = favRadioSongs.find((s) => (s.source_url || s.url || '') === r.url)
                if (!raw) return
                queueSong(raw, pos)
                notify(pos === 'next' ? '已加入下一首播放' : '已加入播放队列')
              }}
            />
          ) : !client ? (
            <div className={LIB_EMPTY}>
              <Icon name="i-heart" />
              <b>未连接服务器</b>
              <span>连接服务器后，收藏会同步显示在这里</span>
            </div>
          ) : isFirstLoad(likedLoading, libSongs.length) ? (
            <SongListSkeleton view={view} />
          ) : !likedLoading && !libSongs.length ? (
            <div className={LIB_EMPTY}>
              <Icon name="i-heart" />
              <b>还没有喜欢的歌</b>
              <span>在曲库或播放条点心形图标，就会收进这里</span>
            </div>
          ) : dimBrowse && dim ? (
            <DimBrowseView
              songs={songs}
              dim={dim}
              entry={entry}
              view={view}
              sortLabel={SORT_SETS.server[sortIdx][0]}
              showHidden={showHidden}
              current={current}
              onEntry={setEntry}
              onSelect={select}
              onPlay={playLikedRow}
            />
          ) : (
            <>
              <LibraryList
                flow
                songs={inf.items}
                view={view}
                current={current}
                selected={null}
                /* 多选与曲库/歌单详情同一套语义；选中集在本页，列表与缩略图共用 */
                selection={pickedIds}
                onSelectionChange={handleSelectionChange}
                withSrc
                withAct
                favAll
                locLabel="服务器"
                moreId={menu?.id}
                footer={<InfiniteFoot inf={inf} extra={hiddenTail} />}
                onSelect={select}
                onPlay={playLikedRow}
                onFav={unFav}
                onMore={openMenu}
              />
            </>
          )}
        </div>
        {/* 多选操作条：≥2 首才出现（单项时行上的红心 / 右键菜单都够用），
            sticky 在滚动层（page-keep）底部，滚到哪都钉在窗底 */}
        {pickedRows.length > 1 || (allPicked && selCount > 1) ? (
          <SelectionBar
            count={selCount}
            selectAll={allPicked}
            favAll={pickedFavAll}
            onPlay={playPicked}
            onQueue={queuePicked}
            onFav={unfavPicked}
            onClear={clearSel}
          />
        ) : null}
      </div>
      {menu && menuSong ? (
        <div
          ref={menuRef}
          className="rmenu outline-none"
          role="menu"
          tabIndex={-1}
          onKeyDown={menuKeys}
          onContextMenu={(e) => e.preventDefault()}
          data-rmenu={menuSong.id}
        >
          <div className={RMH}>
            {menuSong.t} — {menuSong.r}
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
          {RM_SEP}
          <button
            className={RMI}
            role="menuitem"
            data-rm="playlist"
            onClick={() => menuAct('playlist')}
          >
            <Icon name="i-list-add" />
            <span>加入歌单…</span>
          </button>
          <button
            className={`${RMI} on`}
            role="menuitem"
            data-rm="fav"
            onClick={() => menuAct('fav')}
          >
            <Icon name="i-heart" />
            <span>取消收藏</span>
          </button>
          {menuSong.r ? (
            <button
              className={RMI}
              role="menuitem"
              data-rm="artist"
              onClick={() => menuAct('artist')}
            >
              <Icon name="i-user" />
              <span>查看歌手：{menuSong.r}</span>
            </button>
          ) : null}
          {menuSong.b ? (
            <button
              className={RMI}
              role="menuitem"
              data-rm="album"
              onClick={() => menuAct('album')}
            >
              <Icon name="i-disc" />
              <span>查看专辑：{menuSong.b}</span>
            </button>
          ) : null}
          {RM_SEP}
          <button
            className={`${RMI} danger`}
            role="menuitem"
            data-rm="del"
            onClick={() => menuAct('del')}
          >
            <Icon name="i-trash" />
            <span>移除</span>
          </button>
        </div>
      ) : null}
      {delCtx && delSong ? (
        <div
          className="rc-mask cf-mask items-center bg-[rgba(30,27,48,.26)] flex inset-0 justify-center p-3.5 fixed z-32"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDelCtx(null)
          }}
        >
          <div
            className="rc-dialog cf-dialog bg-surface border-line border-solid border flex flex-col gap-2.5 max-w-full pb-[13px] pt-[15px] px-[17px] rounded-xl shadow-pop w-[344px]"
            role="dialog"
            aria-modal="true"
          >
            <div className="rc-h [&_b]:text-ink [&_b]:text-title [&_b]:font-bold [&_b]:tracking-[.2px] items-center flex justify-between mb-[1px]">
              <b>移除这首歌？</b>
              <Tooltip content="关闭">
                <button
                  className="rc-x [&_.icon]:h-[13px] [&_.icon]:w-[13px] text-ink-3 grid duration-150 h-5.5 hover:bg-surface-2 hover:text-ink place-items-center rounded-ctl transition-all w-5.5"
                  onClick={() => setDelCtx(null)}
                >
                  <Icon name="i-close" />
                </button>
              </Tooltip>
            </div>

            <div className="cf-song items-center bg-surface-2 flex gap-[9px] min-w-0 px-2 py-[7px] rounded-card">
              <span
                className={`cf-cv ${delSong.cv || 'g1'} bg-[linear-gradient(135deg,#F6D365,#F9A03F)] flex-none h-8.5 rounded-ctl shadow-[inset_0_0_0_1px_rgba(255,255,255,.16)] w-8.5`}
              ></span>
              <span className="cf-info [&_.cf-path]:text-ink-3 [&_.cf-path]:text-micro [&_b]:text-ink [&_b]:text-ui [&_b]:font-semibold [&_b]:overflow-hidden [&_b]:text-ellipsis [&_b]:whitespace-nowrap [&_span]:text-ink-2 [&_span]:text-micro [&_span]:overflow-hidden [&_span]:text-ellipsis [&_span]:whitespace-nowrap flex flex-1 flex-col gap-[1px] min-w-0">
                <b>{delSong.t}</b>
                <span>
                  {delSong.r}
                  {delSong.b ? ' · ' + delSong.b : ''}
                </span>
                {delSong.p ? <span className="cf-path">{delSong.p}</span> : null}
              </span>
            </div>

            <div className="cf-note text-ink-2 text-micro leading-[1.5]">
              {delWipeable
                ? '只把这首歌从收藏拿掉，硬盘上的文件默认保留。'
                : '只从收藏索引里移除，服务器上的文件不动。'}
            </div>

            {delWipeable ? (
              <div
                className="cf-opt [&_.rc-hint]:text-micro [&_.rc-l]:text-ink [&_.rc-l]:text-label [&_.rc-rowline]:gap-[9px] bg-surface-2 border-line border-solid border cursor-pointer flex flex-col gap-[5px] px-[9px] py-2 rounded-lg"
                onClick={() => setWipe((v) => !v)}
              >
                <div className="rc-rowline [&_.switch]:border-0 [&_.switch]:cursor-pointer [&_.switch]:flex-none [&_.switch]:p-0 items-center flex gap-2.5 justify-between">
                  <span className="rc-l text-ink-2 text-label font-semibold">同时删除本地文件</span>
                  <Tooltip content="连服务器硬盘上的文件一起删掉">
                    <button
                      className={`switch [&.on::after]:left-[13px] [&.on]:bg-accent after:bg-white after:content-[''] after:duration-150 after:h-[11px] after:left-0.5 after:absolute after:rounded-full after:top-0.5 after:transition-all after:w-[11px] bg-line duration-150 flex-none h-[15px] relative rounded-card transition-all w-6.5${wipe ? ' on' : ''}`}
                      role="switch"
                      aria-checked={wipe ? 'true' : 'false'}
                      onClick={(e) => {
                        e.stopPropagation()
                        setWipe((v) => !v)
                      }}
                    ></button>
                  </Tooltip>
                </div>
                <div className="rc-hint [&.err]:text-[#C8625C] text-ink-3 text-micro leading-[1.45]">
                  文件存放在服务器本机，开启后连文件一起删掉，无法恢复
                </div>
              </div>
            ) : null}

            <div className="rc-f [&_.btn-soft]:px-[13px] [&_.btn-soft]:py-[5px] [&_.btn-solid.is-off]:pointer-events-auto [&_.btn-solid]:px-[13px] [&_.btn-solid]:py-[5px] items-center flex gap-1.5 justify-end mt-[3px]">
              <button ref={delCancelRef} className="btn-soft" onClick={() => setDelCtx(null)}>
                取消
              </button>
              <button
                className="btn-solid cf-ok bg-[#C8625C] shadow-[0_2px_6px_rgba(200,98,92,.3)]"
                onClick={() => {
                  const id = delSong.id
                  const w = wipe && delWipeable
                  setDelCtx(null)
                  doRemove(id, w)
                }}
              >
                移除
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {radOpen ? (
        <AddRadioModal stations={favRadios} onAdd={addRadio} onClose={() => setRadOpen(false)} />
      ) : null}
    </div>
  )
}

export function RecentPane({ active = true }: { active?: boolean }) {
  const navigate = useUi((s) => s.navigate)
  const { view, choose: chooseView } = usePaneView('recent')
  // current 要传给 LibraryList（♫ 标记落在点过的那行）；"h0" 是 mock 时代的死值残留
  const { current, select } = useSelection()
  // ── 真数据源：登录后 recentSongIds 按 id 反查；免登录读 recentLocalPaths 重建本地 Song ──
  const auth = useAuth()
  const authed = auth.status === 'authenticated'
  const client = authed ? auth.client : null
  const recentIds = useSettings((s) => s.settings.recentSongIds)
  const localPaths = useSettings((s) => s.settings.recentLocalPaths)
  // 本地记录行跟着收件箱走：元数据补齐后同一份 Song 变新，这里随之重取
  const localSongs = useLocalFiles((s) => s.songs)
  const recordCount = authed ? recentIds.length : localPaths.length
  const favoriteIds = usePlaylists((s) => s.favoriteIds)
  // 存**原始 Song**（播放/入队要歌本身），显示行在下面派生
  const [recRaw, setRecRaw] = useState<ServerSong[]>([])
  const [loadingRec, setLoadingRec] = useState(false)
  const [menu, setMenu] = useState<{ id: string; rect: DOMRect } | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  useRmenu(menu, setMenu, menuRef)

  const notify = (msg: string) => pushToast(msg)

  // idsKey（逗号串）而不是记录数组：后者每次渲染都是新的，当依赖会无限重取
  const idsKey = authed ? recentIds.join(',') : localPaths.join(',')
  const recentReqRef = useRef(0)
  const loadRecent = useCallback(() => {
    if (!authed) {
      // 免登录：把记录路径交给收件箱（与曲库本地档同一份 Song），后台读缓存/元数据；
      // 不直接 songFromLocalFile —— 那样重启后既没元数据，行上的封面也永远不会更新。
      const paths = useSettings.getState().settings.recentLocalPaths
      useLocalFiles.getState().add(paths)
      const known = new Map(useLocalFiles.getState().songs.map((song) => [song.file_path, song]))
      setRecRaw(paths.map((path) => known.get(path)).filter((song): song is ServerSong => !!song))
      setLoadingRec(false)
      markFresh('recent:songs')
      return
    }
    if (!client || !recentIds.length) {
      setRecRaw([])
      setLoadingRec(false)
      return
    }
    const token = ++recentReqRef.current
    setLoadingRec(true)
    const api = client
    // 规模有界（≤200）：并发限 8 反查详情。404 的记录一并返回（missing），
    // 反查完顺手从本机偏好里清掉 —— 留着只会让页头计数与列表永远对不上
    resolveRecentSongs(recentIds, (id) => api.request<ServerSong>(`/songs/${id}`)).then(
      ({ songs, missing }) => {
        if (token !== recentReqRef.current) return
        markFresh('recent:songs')
        setRecRaw(songs)
        setLoadingRec(false)
        if (missing.length > 0) {
          // 读 getState 里的最新记录再过滤：反查期间可能有新播放写进来，不能用闭包里那份
          const current = useSettings.getState().settings.recentSongIds
          const dead = new Set(missing)
          void useSettings.getState().patch({ recentSongIds: current.filter((x) => !dead.has(x)) })
        }
      }
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 语义就是「可见 id 集合变了才重拉」；localSongs 变说明本地元数据到货
  }, [idsKey, client, authed, localSongs])
  useEffect(() => {
    loadRecent()
  }, [loadRecent])
  // 页面保活后的切回：播放记录过期才静默重拉（手动刷新按钮直接调 loadRecent）
  useStaleReload(Boolean(active), [{ key: 'recent:songs', reload: () => loadRecent() }])

  const recList = useSongRows(recRaw)
  const songs = recList
  // 无限滚动分页：recList 是可变列表（移除 / 清空），loaded 由 hook 按 length 收敛，无需 resetKey
  const inf = useInfinite(songs)
  const empty = !songs.length
  // 播放接线：recRaw 顺序 = recentIds 顺序（最近优先），整份为队列从双击那首起播
  const recentPlayCtx: PlaybackContext = { type: 'recent', key: 'local' }
  const playRecentRow = (id: string) => {
    const idx = recRaw.findIndex((s) => String(s.id) === id)
    if (idx < 0) return
    select(id)
    playAt(recRaw, idx, recentPlayCtx)
  }

  // ── 多选（曲库/歌单详情同款模型；列表与缩略图共用一份选中集）──
  const [selIds, setSelIds] = useState<Set<string>>(new Set())
  const [allPicked, setAllPicked] = useState(false)
  const clearSel = useCallback(() => {
    setSelIds(new Set())
    setAllPicked(false)
  }, [])
  const handleSelectionChange = useCallback((ids: string[]) => {
    setAllPicked(false)
    setSelIds(new Set(ids))
  }, [])
  // 身份变化即清空：登录态换了、播放记录本身变了（idsKey 是记录串），选中集都作废
  const selScopeKey = `${authed}:${idsKey}`
  useEffect(clearSel, [selScopeKey, clearSel])
  const pickedIds = useMemo(
    () => (allPicked ? new Set(songs.map((s) => s.id)) : selIds),
    [allPicked, songs, selIds]
  )
  const pickedRows = useMemo(() => songs.filter((s) => pickedIds.has(s.id)), [songs, pickedIds])
  /** 选中集的原始歌（顺序同 recRaw = 最近优先） */
  const pickedRaw = useMemo(
    () => recRaw.filter((s) => pickedIds.has(String(s.id))),
    [recRaw, pickedIds]
  )
  const songById = (id: string) => recList.find((s) => s.id === id) || null
  const menuSong = menu ? songById(menu.id) : null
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
  // 行内红心与真实收藏集合同步（favoriteIds 只在登录后有意义）
  const favs = useMemo(() => new Set(Array.from(favoriteIds, String)), [favoriteIds])
  const toggleFav = (id: string) => {
    if (!client) {
      notify('未连接服务器')
      return
    }
    const fav = !favoriteIds.has(Number(id))
    void usePlaylists
      .getState()
      .setFavorite(Number(id), fav)
      .then(() => notify(fav ? '已收藏' : '已取消收藏'))
      .catch((error: unknown) => {
        notify('收藏失败：' + (error instanceof Error ? error.message : '未知错误'))
      })
  }
  // 从最近播放移除 = 从本机偏好里去掉这条记录（真删，列表随后自动重取）
  const removeRecent = (id: string) => {
    if (!authed) {
      const path = recRaw.find((s) => String(s.id) === id)?.file_path
      if (!path) return
      const next = useSettings.getState().settings.recentLocalPaths.filter((p) => p !== path)
      void useSettings.getState().patch({ recentLocalPaths: next })
      notify('已从最近播放移除')
      return
    }
    const remove = new Set([Number(id)])
    void useSettings.getState().patch({
      recentSongIds: recentIds.filter((x) => !remove.has(x))
    })
    notify('已从最近播放移除')
  }

  /* 收藏状态（操作条方向）：免登录没有服务器收藏态，这颗按钮整个不摆 */
  const pickedFavAll = authed && pickedRows.length > 0 && pickedRows.every((s) => favs.has(s.id))
  const selCount = allPicked ? songs.length : pickedRows.length

  /*
   * Ctrl/⌘+A 两段式（曲库同款）：记录 ≤200、整份都在内存，第二击直接置 allPicked。
   * 免登录那份（recentLocalPaths 重建的本地歌）同样适用 —— 列表在手就能一次圈完。
   */
  useSelectAllShortcut({
    active: active && !empty,
    loaded: inf.loaded,
    total: songs.length,
    hasMore: !inf.done,
    onSelectAllRows: () => {
      setAllPicked(false)
      setSelIds(new Set(inf.items.map((s) => s.id)))
    },
    onSelectAllIds: () => setAllPicked(true),
    tip: notify
  })

  // ── 多选操作条的动作（顺序 = 可见行序）──
  const playPicked = () => {
    if (!pickedRows.length) return
    const idx = songs.findIndex((s) => s.id === pickedRows[0].id)
    playAt(recRaw, Math.max(0, idx), recentPlayCtx)
    notify('播放选中的 ' + pickedRows.length + ' 首 · 从「' + pickedRows[0].t + '」开始')
  }
  const queuePicked = () => {
    if (!pickedRaw.length) return
    usePlayer.getState().addToQueue(pickedRaw, 'end')
    notify('已把选中的 ' + pickedRows.length + ' 首加入播放队列')
  }
  const favPicked = () => {
    if (!client || !pickedRows.length) return
    const target = !pickedFavAll
    void Promise.all(
      pickedRows.map((r) =>
        usePlaylists
          .getState()
          .setFavorite(Number(r.id), target)
          .catch(() => undefined)
      )
    ).then(() => {
      notify(target ? '已收藏选中的 ' + pickedRows.length + ' 首' : '已取消收藏选中的歌曲')
    })
  }
  /* 批量移出记录：合并成**一次** patch —— 循环调 removeRecent 会写 N 次盘、拉 N 次列表 */
  const removePicked = () => {
    if (!pickedRaw.length) return
    if (!authed) {
      const paths = new Set(pickedRaw.map((s) => s.file_path).filter((p): p is string => !!p))
      const next = useSettings.getState().settings.recentLocalPaths.filter((p) => !paths.has(p))
      void useSettings.getState().patch({ recentLocalPaths: next })
    } else {
      const remove = new Set(pickedRaw.map((s) => Number(s.id)))
      void useSettings.getState().patch({
        recentSongIds: recentIds.filter((x) => !remove.has(x))
      })
    }
    notify('已从最近播放移除 ' + pickedRaw.length + ' 首')
    clearSel()
  }
  const menuAct = (k: string) => {
    if (!menu) return
    const o = songById(menu.id)
    setMenu(null)
    if (!o) return
    if (k === 'play') {
      playRecentRow(o.id)
      return
    }
    if (k === 'fav') {
      toggleFav(o.id)
      return
    }
    if (k === 'del') {
      removeRecent(o.id)
      return
    }
    if (k === 'next' || k === 'queue') {
      const raw = recRaw.find((s) => String(s.id) === o.id)
      if (raw) queueSong(raw, k === 'next' ? 'next' : 'end')
      notify(k === 'next' ? '已加入下一首播放' : '已加入播放队列')
      return
    }
    if (k === 'playlist') {
      notify('选择要加入的歌单…')
      return
    }
    if (k === 'artist' || k === 'album') {
      // 免登录的最近播放来自本机文件，页面也读本机那一份（带 local）
      const name = k === 'artist' ? o.r : o.b
      if (!name) return
      const local = !authed
      if (k === 'album') {
        navigate({ name: 'album', album: name, artist: o.r || undefined, local })
      } else {
        navigate({ name: 'artist', artist: name, local })
      }
      return
    }
  }
  const clearRecent = () => {
    if (!recordCount) {
      notify('最近播放已经是空的')
      return
    }
    void useSettings.getState().patch(authed ? { recentSongIds: [] } : { recentLocalPaths: [] })
    notify('已清空最近播放记录 · 只删本机记录，收藏还在')
  }
  return (
    <div className={LIST_CONTENT} data-pane="recent">
      <div className={PAGE_SCROLL}>
        <div className={VHEAD}>
          <div>
            <div className={V_TITLE}>最近播放</div>
            <div className={V_SUB}>
              {loadingRec
                ? '正在读取…'
                : empty
                  ? '还没有记录'
                  : '已加载 ' + inf.loaded + ' / ' + recordCount + ' 首'}{' '}
              · 记录只留在本机
            </div>
          </div>
          <div className="vh-acts [&_.vsw]:ml-0 items-center flex flex-none gap-2">
            <div className={LIB_VSW} id="rc-vsw">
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
            <Tooltip content="刷新播放记录">
              <button
                className={`${LIB_LNK} icobtn`}
                aria-label="刷新播放记录"
                onClick={() => loadRecent()}
              >
                <Icon name="i-refresh" />
              </button>
            </Tooltip>
            {!authed ? (
              <button
                className="btn-soft"
                aria-label="刷新元数据"
                onClick={() => {
                  useLocalFiles.getState().refreshMetadata(recRaw.map((song) => song.id))
                  notify('已重新读取本地元数据')
                }}
              >
                刷新元数据
              </button>
            ) : null}
            <button className="btn-soft" onClick={clearRecent}>
              清空记录
            </button>
          </div>
        </div>
        <div className="lib-body flex grow shrink-0 flex-col">
          {isFirstLoad(loadingRec, songs.length) ? (
            <SongListSkeleton view={view} />
          ) : empty ? (
            <div className="lib-empty [&_.icon]:h-7 [&_.icon]:opacity-42 [&_.icon]:w-7 [&_b]:text-ink-2 [&_b]:text-body [&_b]:font-semibold [&_span]:text-ink-3 [&_span]:text-label items-center text-ink-3 flex flex-1 flex-col gap-[7px] justify-center">
              <Icon name="i-clock" />
              <b>还没有播放记录</b>
              <span>听过的歌会自动出现在这里，最多保留 200 首</span>
            </div>
          ) : (
            <>
              <LibraryList
                flow
                songs={inf.items}
                view={view}
                current={current}
                selected={null}
                /* 多选与曲库/歌单详情同一套语义；选中集在本页，列表与缩略图共用 */
                selection={pickedIds}
                onSelectionChange={handleSelectionChange}
                withTime
                withSrc={authed}
                withAct
                favs={favs}
                moreId={menu?.id}
                footer={
                  <InfiniteFoot
                    inf={inf}
                    extra={view === 'grid' ? '缩略图视图' : '按播放时间倒序'}
                  />
                }
                onSelect={select}
                onPlay={playRecentRow}
                onFav={authed ? toggleFav : undefined}
                onMore={openMenu}
              />
            </>
          )}
        </div>
        {/* 多选操作条：≥2 首才出现；sticky 在滚动层（page-keep）底部 */}
        {pickedRows.length > 1 || (allPicked && selCount > 1) ? (
          <SelectionBar
            count={selCount}
            selectAll={allPicked}
            favAll={pickedFavAll}
            onPlay={playPicked}
            onQueue={queuePicked}
            onFav={authed ? favPicked : undefined}
            onRemove={removePicked}
            removeLabel="从最近播放移除"
            onClear={clearSel}
          />
        ) : null}
      </div>
      {menu && menuSong ? (
        <div
          ref={menuRef}
          className="rmenu outline-none"
          role="menu"
          tabIndex={-1}
          onKeyDown={menuKeys}
          onContextMenu={(e) => e.preventDefault()}
          data-rmenu={menuSong.id}
        >
          <div className={RMH}>
            {menuSong.t} — {menuSong.r}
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
          {authed ? (
            <>
              {RM_SEP}
              <button
                className={RMI}
                role="menuitem"
                data-rm="playlist"
                onClick={() => menuAct('playlist')}
              >
                <Icon name="i-list-add" />
                <span>加入歌单…</span>
              </button>
              <button
                className={`${RMI}${favs.has(menuSong.id) ? ' on' : ''}`}
                role="menuitem"
                data-rm="fav"
                onClick={() => menuAct('fav')}
              >
                <Icon name="i-heart" />
                <span>{favs.has(menuSong.id) ? '取消收藏' : '收藏'}</span>
              </button>
            </>
          ) : null}
          {/* 免登录的本机记录也能看歌手 / 专辑（页面按 local 读本机文件） */}
          {menuSong.r ? (
            <button
              className={RMI}
              role="menuitem"
              data-rm="artist"
              onClick={() => menuAct('artist')}
            >
              <Icon name="i-user" />
              <span>查看歌手：{menuSong.r}</span>
            </button>
          ) : null}
          {menuSong.b ? (
            <button
              className={RMI}
              role="menuitem"
              data-rm="album"
              onClick={() => menuAct('album')}
            >
              <Icon name="i-disc" />
              <span>查看专辑：{menuSong.b}</span>
            </button>
          ) : null}
          {RM_SEP}
          <button
            className={`${RMI} danger`}
            role="menuitem"
            data-rm="del"
            onClick={() => menuAct('del')}
          >
            <Icon name="i-trash" />
            <span>从最近播放移除</span>
          </button>
        </div>
      ) : null}
    </div>
  )
}
