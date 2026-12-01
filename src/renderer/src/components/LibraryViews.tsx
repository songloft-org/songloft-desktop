import { useEffect, useRef, useState } from 'react'
import type { MouseEvent } from 'react'
import type { Song } from '@/lib/data'
import type { RadioRow } from '@/lib/dataset'
import { CARD, CV, GS_FLOW, LT_FLOW, RB, RMI, RMH, ROW } from '@/lib/wbui'
import { usePlayer } from '@/state/usePlayer'
import { usePlaylists } from '@/state/usePlaylists'
import { Icon } from './ui/Icon'
import { CoverImg } from './ui/CoverImg'
import { Tooltip } from './ui/Tooltip'
import { LibraryList, TrackRow, useExplorerRowClick } from './LibraryCore'
import { menuKeys, ptRect, useRmenu } from './rmenu'

const FOOT = 'lt-foot border-line border-t text-ink-3 flex-none text-micro mt-1 pb-0 pt-1.5 px-1.5'
const LIB_SCROLL =
  'lib-scroll [&.gs]:grid [&.gs]:gap-x-2 [&.gs]:gap-y-2.5 flex flex-1 flex-col gap-[1px] pr-0.5 '

const FNAV_UP =
  'fnav-up [&.is-root]:opacity-30 [&.is-root]:pointer-events-none [&_.icon]:h-[11px] [&_.icon]:w-[11px] bg-surface border-line border-solid border text-ink-3 grid duration-150 flex-none h-[19px] hover:border-accent hover:text-accent place-items-center rounded-ctl transition-all w-[19px]'
const CRUMBS =
  'crumbs [&::-webkit-scrollbar]:hidden [&_.crs]:text-ink-3 [&_.crs]:flex-none [&_.crs]:h-[9px] [&_.crs]:opacity-55 [&_.crs]:[transform:rotate(-90deg)] [&_.crs]:w-[9px] items-center flex flex-1 gap-[1px] min-w-0 [-ms-overflow-style:none] overflow-x-auto overflow-y-hidden [scrollbar-width:none]'
const CRUMB =
  'crumb [&.cur]:text-ink [&.cur]:font-semibold text-ink-3 flex-none text-label hover:bg-accent-soft hover:text-accent max-w-[170px] overflow-hidden px-1 py-[1px] rounded text-ellipsis whitespace-nowrap'

export function footHTML(text: string) {
  return <div className={FOOT}>{text}</div>
}

/* 客户端排序挪进了 @/lib/row-sort（收藏列表同用）；re-export 兼容原 import 点 */
import { sortSongs } from '@/lib/row-sort'
export { sortSongs }

export function durTxt(n: number) {
  const h = Math.floor(n / 3600)
  const m = Math.round((n % 3600) / 60)
  if (h && m) return h + ' 小时 ' + m + ' 分'
  if (h) return h + ' 小时'
  return m + ' 分钟'
}

/** 名字哈希到四张品牌渐变之一 —— 实现挪进了 @/lib/grad-of（song-row 映射层同用） */
import { gradOf } from '@/lib/grad-of'
import { countHidden, hiddenSongsTail } from '@/lib/row-visibility'
import { sec } from '@/lib/format'
export { gradOf }

function metaText(dirs: number, songs: number) {
  const p: string[] = []
  if (dirs) p.push(dirs + ' 个子目录')
  if (songs || !dirs) p.push(songs + ' 首')
  return p.join(' · ')
}

function hidTail(songs: Song[], showHidden: boolean) {
  // 文案与计数都走同一份实现（曲库 / 收藏 / 最近播放三处共用，见 lib/row-visibility）
  return hiddenSongsTail(countHidden(songs), showHidden)
}

type NavSeg = { t: string; k: string }

function NavBar({
  segs,
  root,
  rootKey,
  rootTitle,
  upTitle,
  crumbAttr,
  meta,
  onUp,
  onCrumb
}: {
  segs: NavSeg[]
  root: string
  rootKey: string
  rootTitle: string
  upTitle: string
  crumbAttr: string
  meta: string
  onUp: () => void
  onCrumb: (key: string) => void
}) {
  const atRoot = segs.length === 0
  return (
    <div className="fnav items-center flex flex-none gap-[7px] h-[23px] mb-[1px]">
      <Tooltip content={upTitle}>
        <button
          className={`${FNAV_UP}${atRoot ? ' is-root' : ''}`}
          onClick={onUp}
          aria-label={upTitle}
        >
          <Icon name="i-back" />
        </button>
      </Tooltip>
      <div className={CRUMBS}>
        <Tooltip content={rootTitle}>
          <button
            className={`${CRUMB}${atRoot ? ' cur' : ''}`}
            {...{ [crumbAttr]: rootKey }}
            onClick={() => onCrumb(rootKey)}
          >
            {root}
          </button>
        </Tooltip>
        {segs.map((s, i) => (
          <span key={s.k} className="contents">
            <Icon name="i-chev-down" className="crs" />
            {i === segs.length - 1 ? (
              <span className={`${CRUMB} cur`}>{s.t}</span>
            ) : (
              <button className={CRUMB} {...{ [crumbAttr]: s.k }} onClick={() => onCrumb(s.k)}>
                {s.t}
              </button>
            )}
          </span>
        ))}
      </div>
      <span className="fnav-meta text-ink-3 flex-none text-micro tabular-nums mr-3">{meta}</span>
    </div>
  )
}

type TreeNode = {
  name: string
  path: string
  dirs: Record<string, TreeNode>
  order: string[]
  songs: Song[]
}

function buildTree(rows: Song[]): TreeNode {
  const root: TreeNode = { name: '', path: '', dirs: {}, order: [], songs: [] }
  rows.forEach((s) => {
    /*
     * ★ 末段是文件名，不是目录：歌归属**它所在的文件夹**（原 renderer 按.dirname 分组）。
     *   不 pop 的话每首歌都套进一个以文件名命名的假目录里，进到专辑一层看到的全是
     *   「01 - track.flac」目录、一首歌都看不见。p 为空（网络源无文件路径）→ 根目录的歌。
     */
    const segs = String(s.p || '')
      .split('/')
      .filter(Boolean)
    segs.pop()
    let node = root
    let acc = ''
    segs.forEach((seg) => {
      acc += '/' + seg
      if (!node.dirs[seg]) {
        node.dirs[seg] = { name: seg, path: acc, dirs: {}, order: [], songs: [] }
        node.order.push(seg)
      }
      node = node.dirs[seg]
    })
    node.songs.push(s)
  })
  return root
}

function pathArr(p: string) {
  return String(p || '')
    .split('/')
    .filter(Boolean)
}

function nodeAt(root: TreeNode, segs: string[]) {
  let node: TreeNode | undefined = root
  segs.forEach((seg) => {
    node = node && node.dirs[seg]
  })
  return node || null
}

/**
 * 当前目录（path）下的歌 —— 只算这一层自己的歌，不含子目录（与目录树里可见的歌行同源，
 * 也与 NavBar meta 的计数口径一致）。目录不存在（path 悬空）时按根目录算，
 * 与 FolderTreeView 的 `const node = cur || root` 兜底同款。
 *
 * 消费方：曲库页 fold 视图的选择推导（allPicked 圈「当前文件夹范围」）与 Ctrl+A。
 */
export function folderSongsAt(
  songs: Song[],
  path: string[],
  showHidden: boolean,
  sortIdx: number
): Song[] {
  const root = buildTree(songs.filter((s) => showHidden || !s.hid))
  const node = nodeAt(root, path) || root
  return sortSongs(node.songs, sortIdx)
}

function treeStat(node: TreeNode): { songs: number; dirs: number } {
  let songs = node.songs.length
  let dirs = 0
  node.order.forEach((k) => {
    const st = treeStat(node.dirs[k])
    songs += st.songs
    dirs += st.dirs + 1
  })
  return { songs, dirs }
}

/** 骨架屏复用的目录树几何（只导出常量，不改组件逻辑） */
export const FS_SONGS =
  'lt fs-songs [&_.c-a]:flex-none [&_.c-a]:h-6 [&_.c-a]:rounded [&_.c-a]:w-6 [&_.c-act]:items-center [&_.c-act]:flex [&_.c-act]:flex-none [&_.c-act]:gap-0.5 [&_.c-act]:justify-end [&_.c-act]:w-11 [&_.c-b]:text-ink-3 [&_.c-b]:flex-[1.5] [&_.c-b]:text-label [&_.c-b]:min-w-0 [&_.c-b]:overflow-hidden [&_.c-b]:text-ellipsis [&_.c-b]:whitespace-nowrap [&_.c-bd]:items-center [&_.c-bd]:flex [&_.c-bd]:flex-none [&_.c-bd]:w-10 [&_.c-d]:text-ink-3 [&_.c-d]:flex-none [&_.c-d]:text-micro [&_.c-d]:tabular-nums [&_.c-d]:text-right [&_.c-d]:w-8.5 [&_.c-n]:text-ink-3 [&_.c-n]:flex-none [&_.c-n]:text-micro [&_.c-n]:tabular-nums [&_.c-n]:text-right [&_.c-n]:w-4 [&_.c-r]:text-ink-3 [&_.c-r]:flex-none [&_.c-r]:text-label [&_.c-r]:overflow-hidden [&_.c-r]:text-ellipsis [&_.c-r]:whitespace-nowrap [&_.c-r]:w-[118px] [&_.c-t]:items-center [&_.c-t]:text-ink [&_.c-t]:flex [&_.c-t]:flex-[1.3] [&_.c-t]:text-ui [&_.c-t]:gap-1.5 [&_.c-t]:min-w-0 [&_.c-t]:overflow-hidden [&_.c-t_.hid-tag]:flex-none [&_.c-t_.tt]:min-w-0 [&_.c-t_.tt]:overflow-hidden [&_.c-t_.tt]:text-ellipsis [&_.c-t_.tt]:whitespace-nowrap [&_.c-x]:text-ink-3 [&_.c-x]:flex-none [&_.c-x]:text-micro [&_.c-x]:overflow-hidden [&_.c-x]:text-ellipsis [&_.c-x]:whitespace-nowrap [&_.c-x]:w-23.5 flex flex-col gap-[1px] min-h-0 overflow-hidden [&_.lt-row]:h-6.5 mb-[5px] min-w-0 mt-[3px] mx-0'

function FolderSongs({
  songs,
  current,
  selection,
  onSelectionChange,
  onSelect
}: {
  songs: Song[]
  current: string | null
  /** 多选选中集：曲库页三种视图共用同一份（列表/缩略图同源），这里只做展示与行点击 */
  selection?: ReadonlySet<string> | null
  /** 选择集变化（fold 视图整树共用同一个回调：选中集在页层，目录范围由页层把关） */
  onSelectionChange?: (ids: string[], anchor: number | null) => void
  /** 未启用多选时的单击语义（老行为） */
  onSelect: (id: string) => void
}) {
  /* Ctrl/Shift 语义与列表/缩略图同一套（useExplorerRowClick）；锚点按每层目录的歌行记账 */
  const { click: rowClick } = useExplorerRowClick(songs, selection, onSelectionChange, onSelect)
  if (!songs.length) return null
  return (
    <div className={FS_SONGS}>
      {songs.map((s, i) => (
        <TrackRow
          key={s.id}
          song={s}
          index={i}
          on={current === s.id}
          selected={false}
          picked={selection?.has(s.id) ?? false}
          withSrc
          onSelect={rowClick}
        />
      ))}
    </div>
  )
}

/** 骨架屏复用的目录行几何（只导出常量，不改组件逻辑） */
export const FROW =
  'frow dir [&.dir:hover_.fgo]:opacity-85 [&.dir]:cursor-pointer [&_.fcvt:hover]:bg-surface [&_.fcvt:hover]:text-accent [&_.fcvt]:text-ink-2 [&_.fcvt]:grid [&_.fcvt]:flex-none [&_.fcvt]:h-[13px] [&_.fcvt]:place-items-center [&_.fcvt]:rounded-ctl [&_.fcvt]:w-[13px] [&_.fcvt_.icon]:duration-150 [&_.fcvt_.icon]:h-2.5 [&_.fcvt_.icon]:[transform:rotate(-90deg)] [&_.fcvt_.icon]:transition-[transform] [&_.fcvt_.icon]:w-2.5 [&_.fdot]:flex-1 [&_.fdot]:min-w-1.5 [&_.fgo]:items-center [&_.fgo]:text-accent [&_.fgo]:flex [&_.fgo]:duration-150 [&_.fgo]:flex-none [&_.fgo]:text-micro [&_.fgo]:gap-[1px] [&_.fgo]:justify-end [&_.fgo]:opacity-0 [&_.fgo]:transition-all [&_.fgo]:whitespace-nowrap [&_.fgo]:w-8 [&_.fgo_.icon]:h-[9px] [&_.fgo_.icon]:[transform:rotate(-90deg)] [&_.fgo_.icon]:w-[9px] [&_.fico]:text-accent [&_.fico]:flex-none [&_.fico]:h-[13px] [&_.fico]:opacity-80 [&_.fico]:w-[13px] [&_.fmeta]:text-ink-3 [&_.fmeta]:flex-none [&_.fmeta]:text-micro [&_.fmeta]:tabular-nums [&_.fnm]:text-ink-2 [&_.fnm]:flex-[0_1_auto] [&_.fnm]:text-label [&_.fnm]:min-w-0 [&_.fnm]:overflow-hidden [&_.fnm]:text-ellipsis [&_.fnm]:whitespace-nowrap items-center flex duration-150 gap-1.5 h-[23px] hover:bg-surface-2 px-1.5 py-0 rounded-ctl transition-all'

function FolderNode({
  node,
  sortIdx,
  openMap,
  onToggle,
  onEnter,
  current,
  selection,
  onSelectionChange,
  onSelect
}: {
  node: TreeNode
  sortIdx: number
  openMap: Record<string, boolean>
  onToggle: (path: string) => void
  onEnter: (path: string) => void
  current: string | null
  selection?: ReadonlySet<string> | null
  onSelectionChange?: (ids: string[], anchor: number | null) => void
  onSelect: (id: string) => void
}) {
  const st = treeStat(node)
  const open = !!openMap[node.path]
  return (
    <div
      className={`fnode [&.open_.frow_.fcvt_.icon]:[transform:rotate(0)] [&:not(.open)_.fkids]:hidden${open ? ' open' : ''}`}
    >
      <Tooltip content={'进入 ' + node.path}>
        <div className={FROW} data-fdir={node.path} onClick={() => onEnter(node.path)}>
          <Tooltip content={open ? '收起' : '逐层展开'}>
            <button
              className="fcvt"
              data-ftgl={node.path}
              aria-expanded={open ? 'true' : 'false'}
              onClick={(e) => {
                e.stopPropagation()
                onToggle(node.path)
              }}
            >
              <Icon name="i-chev-down" />
            </button>
          </Tooltip>
          <Icon name="i-folder" className="fico" />
          <span className="fnm">{node.name}</span>
          <span className="fdot"></span>
          <span className="fmeta">{metaText(st.dirs, st.songs)}</span>
          <span className="fgo">
            进入
            <Icon name="i-chev-down" />
          </span>
        </div>
      </Tooltip>
      <div className="fkids border-line border-l flex flex-col gap-[1px] ml-3 pl-3">
        {open ? (
          <>
            {node.order
              .slice()
              .sort((a, b) => a.localeCompare(b, 'zh'))
              .map((k) => (
                <FolderNode
                  key={k}
                  node={node.dirs[k]}
                  sortIdx={sortIdx}
                  openMap={openMap}
                  onToggle={onToggle}
                  onEnter={onEnter}
                  current={current}
                  selection={selection}
                  onSelectionChange={onSelectionChange}
                  onSelect={onSelect}
                />
              ))}
            <FolderSongs
              songs={sortSongs(node.songs, sortIdx)}
              current={current}
              selection={selection}
              onSelectionChange={onSelectionChange}
              onSelect={onSelect}
            />
          </>
        ) : null}
      </div>
    </div>
  )
}

export function FolderTreeView({
  songs,
  sortIdx,
  path,
  openMap,
  showHidden,
  current,
  selection,
  onSelectionChange,
  onPath,
  onToggle,
  onSelect
}: {
  songs: Song[]
  sortIdx: number
  path: string[]
  openMap: Record<string, boolean>
  showHidden: boolean
  current: string | null
  /** 多选选中集（与列表/缩略图共用同一份，见曲库页） */
  selection?: ReadonlySet<string> | null
  onSelectionChange?: (ids: string[], anchor: number | null) => void
  onPath: (path: string[]) => void
  onToggle: (path: string) => void
  onSelect: (id: string) => void
}) {
  const root = buildTree(songs.filter((s) => showHidden || !s.hid))
  const cur = nodeAt(root, path)
  useEffect(() => {
    if (path.length && !cur) onPath([])
  }, [path, cur, onPath])
  const node = cur || root
  const all = treeStat(root)
  return (
    <>
      <NavBar
        segs={path.map((seg, i) => ({ t: seg, k: '/' + path.slice(0, i + 1).join('/') }))}
        root="服务器"
        rootKey="/"
        rootTitle="服务器的全部目录"
        upTitle="返回上级目录"
        crumbAttr="data-fpath"
        meta={metaText(node.order.length, node.songs.length)}
        onUp={() => onPath(path.slice(0, -1))}
        onCrumb={(k) => onPath(pathArr(k))}
      />
      <div className={LIB_SCROLL}>
        <div className="ftree [&_.fs-songs_.c-bd]:w-8.5 [&_.fs-songs_.c-r]:w-26 [&_.fs-songs_.c-x]:w-20.5 flex flex-col gap-[1px]">
          {node.order
            .slice()
            .sort((a, b) => a.localeCompare(b, 'zh'))
            .map((k) => (
              <FolderNode
                key={k}
                node={node.dirs[k]}
                sortIdx={sortIdx}
                openMap={openMap}
                onToggle={onToggle}
                onEnter={(p) => onPath(pathArr(p))}
                current={current}
                selection={selection}
                onSelectionChange={onSelectionChange}
                onSelect={onSelect}
              />
            ))}
          <FolderSongs
            songs={sortSongs(node.songs, sortIdx)}
            current={current}
            selection={selection}
            onSelectionChange={onSelectionChange}
            onSelect={onSelect}
          />
        </div>
      </div>
      {footHTML(
        '整库 ' +
          all.dirs +
          ' 个目录 / ' +
          all.songs +
          ' 首 · 点箭头逐层展开，点名称进入 · 面包屑可回任意层级' +
          hidTail(songs, showHidden)
      )}
    </>
  )
}

// ---------- 电台：一条流地址就是一个台（原稿 radioHTML）----------
const RAD =
  'rad [&.off:hover]:border-line [&.off:hover]:shadow-[none] [&.off]:bg-surface-2 [&.off]:border-dashed [&.off_.rad-logo]:grayscale-[.6] [&.off_.rad-logo]:opacity-62 [&.off_.rad-meta_b]:text-ink-3 [&.off_.rad-play]:bg-line [&.off_.rad-play]:text-ink-3 [&.off_.rad-play]:shadow-[none] [&.on]:border-accent [&.on]:shadow-[0_3px_10px_rgba(127,119,221,.14)] [&.on_.rad-meta_b]:text-accent [&:hover_.rowbtn]:opacity-100 bg-surface border-line border-solid border duration-150 flex-none hover:border-accent hover:shadow-[0_3px_10px_rgba(40,35,80,.07)] rounded-lg transition-all'
const RAD_LOGO =
  'rad-logo [&_.icon]:h-[15px] [&_.icon]:relative [&_.icon]:w-[15px] text-[rgba(255,255,255,.92)] grid flex-none h-7.5 overflow-hidden place-items-center relative rounded-ctl w-7.5 '
const RAD_META =
  'rad-meta [&_b]:text-ink [&_b]:block [&_b]:text-ui [&_b]:font-semibold [&_b]:overflow-hidden [&_b]:text-ellipsis [&_b]:whitespace-nowrap flex-1 min-w-0'
const RAD_URL =
  'rad-url [&.done_.cp]:[display:inline] [&.done_code]:text-ink-3 [&.done_code]:no-underline [&:hover_code]:text-accent [&:hover_code]:underline [&:hover_code]:underline-offset-0.5 [&_.cp]:text-accent [&_.cp]:hidden [&_.cp]:flex-none [&_.cp]:text-micro [&_.cp]:font-semibold [&_.cp]:whitespace-nowrap [&_.icon]:text-ink-3 [&_.icon]:flex-none [&_.icon]:h-[9px] [&_.icon]:opacity-70 [&_.icon]:w-[9px] [&_code]:text-ink-3 [&_code]:font-sans [&_code]:text-micro [&_code]:-tracking-[.1px] [&_code]:min-w-0 [&_code]:overflow-hidden [&_code]:text-ellipsis [&_code]:whitespace-nowrap items-center cursor-copy inline-flex gap-1 mt-[3px] max-w-full min-w-0 rounded'
const RAD_TAG =
  "rad-tag [&.live::before]:bg-current [&.live::before]:content-[''] [&.live::before]:h-1 [&.live::before]:rounded-full [&.live::before]:w-1 [&.live]:bg-[rgba(217,112,107,.13)] [&.live]:text-[#C8625C] [&.live]:font-semibold [&.off]:bg-transparent [&.off]:border-line [&.off]:border-dashed [&.off]:border [&.off]:text-ink-3 [&.vid]:bg-[rgba(127,119,221,.13)] [&.vid]:text-accent [&.vid]:font-semibold items-center bg-surface-2 text-ink-3 inline-flex flex-none text-micro tabular-nums gap-1 px-1.5 py-0.5 rounded whitespace-nowrap"
const RAD_PLAY =
  'rad-play [&_.icon]:fill-current [&_.icon]:h-[9px] [&_.icon]:stroke-none [&_.icon]:w-[9px] bg-accent text-white grid flex-none h-5.5 place-items-center rounded-full shadow-[0_2px_6px_rgba(127,119,221,.32)] w-5.5'

/** 电台行菜单与歌曲行菜单共用的分隔线（MusicPanes 的 RM_SEP 同款字符串，避免新增类名计数） */
const RM_SEP_RADIO = <i className="rm-sep bg-line block h-[1px] mx-0.5 my-1"></i>

type RadioStationRow = RadioRow & { vid?: boolean }

export function RadioList({
  stations,
  favAll = false,
  onPlay,
  onQueue,
  onDelete
}: {
  stations: RadioStationRow[]
  favAll?: boolean
  /** 点播放/暂停钮：true = 要播这个台；false = 要暂停（调用方转给播放器，这里只上报意图） */
  onPlay?: (station: RadioStationRow, play: boolean) => void
  /** 菜单「下一首播放 / 加入播放队列」：父级持有原始 Song（按流地址对回），这里只上报意图 */
  onQueue?: (station: RadioStationRow, pos: 'next' | 'end') => void
  /** 菜单「删除电台」（危险项）：父级负责确认与真删；不传就不渲染这一条（收藏口径） */
  onDelete?: (station: RadioStationRow) => void
}) {
  const [copied, setCopied] = useState('')
  // mock 行（无 songId）仍走本地记账；真数据行读真实收藏集合（内置歌单 2，loadFavorites 同步）
  const [localFavs, setLocalFavs] = useState<Record<string, boolean>>({})
  const favoriteIds = usePlaylists((s) => s.favoriteIds)
  const setFavorite = usePlaylists((s) => s.setFavorite)

  /*
   * 行上的「正在播」读**真实播放器**（usePlayer）：当前曲就是这个台（流地址对上）且
   * 在播放才算 on。不再本地记账 —— 暂停走播放条、切歌走队列时，这里的亮灭自动跟随。
   */
  const playing = usePlayer((s) => s.playing)
  const currentUrl = usePlayer((s) => {
    const song = s.currentSong()
    return song ? song.source_url || song.url || '' : ''
  })

  /*
   * 行级「⋯ / 右键」菜单（曲库 · 电台 与 收藏 · 电台 两个调用点共用这一份）：
   * • ⋯ 点击开合（右对齐 anchor）+ 行右键（鼠标点点锚），与歌曲行 openMenu 同一规则；
   * • closeSel 豁免 [data-rad-more]（⋯ 自己 toggle / 开着时点另一行 ⋯ = 挪菜单，
   *   对齐 ExtensionsManage 的 data-ext-more 先例 —— 否则 document click 监听会把
   *   React 处理器刚开的菜单在同一次派发里关掉，表现为「点了没反应」）；
   * • ctxSel 豁免 [data-rad]：开着时右键另一行 = 挪菜单，而不是被监听「先关再开」抵消。
   */
  const [menu, setMenu] = useState<{ id: string; rect: DOMRect } | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  useRmenu(menu, setMenu, menuRef, {
    closeSel: '[data-rmenu],[data-rad-more]',
    ctxSel: '[data-rmenu],[data-rad]'
  })

  // 菜单 id = 行流地址（父级对回原始 Song 的同一把钥匙；AddRadioModal 已挡重名重址）
  const openMenu = (r: RadioStationRow, e: MouseEvent<HTMLElement>) => {
    const id = r.url || r.n
    if (e.type === 'contextmenu') {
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

  const copy = (r: RadioRow) => {
    try {
      navigator.clipboard?.writeText(r.url)
    } catch {
      /* 无头环境忽略 */
    }
    setCopied(r.n)
    window.setTimeout(() => setCopied((v) => (v === r.n ? '' : v)), 1300)
  }

  // 收藏切换的真源：行内红心与菜单「收藏/取消收藏」都走这里（favAll 页签恒为已收藏）
  const isFav = (r: RadioStationRow) =>
    favAll || (r.songId != null ? favoriteIds.has(r.songId) : !!localFavs[r.n])
  const toggleFav = (r: RadioStationRow) => {
    // 真数据行 → 内置歌单 2（电台收藏）；mock 行退回本地记账
    if (r.songId != null) void setFavorite(r.songId, !isFav(r), { radio: true })
    else setLocalFavs((m) => ({ ...m, [r.n]: !m[r.n] }))
  }

  const menuRow = menu ? (stations.find((r) => (r.url || r.n) === menu.id) ?? null) : null
  const menuOn = !!(menuRow && playing && currentUrl === menuRow.url)
  const menuAct = (k: string) => {
    if (!menuRow) {
      setMenu(null)
      return
    }
    setMenu(null)
    if (k === 'play') {
      // 与行内播放钮同口径：地址失效的台不起播
      if (menuRow.live) onPlay?.(menuRow, !menuOn)
      return
    }
    if (k === 'next' || k === 'queue') {
      onQueue?.(menuRow, k === 'next' ? 'next' : 'end')
      return
    }
    if (k === 'copy') {
      copy(menuRow)
      return
    }
    if (k === 'fav') {
      toggleFav(menuRow)
      return
    }
    if (k === 'del') {
      onDelete?.(menuRow)
    }
  }

  return (
    <>
      <div
        className={
          LIB_SCROLL +
          ' rad-list [&_.lib-empty]:flex-none [&_.lib-empty]:pb-8.5 [&_.lib-empty]:pt-10.5 [&_.lib-empty]:px-0 pb-0.5'
        }
      >
        {stations.map((r) => {
          const on = playing && currentUrl === r.url
          const fav = isFav(r)
          const title = on
            ? '暂停'
            : r.live
              ? r.vid
                ? '播放页渲染视频画面'
                : '收听这个电台'
              : '地址失效，先刷新'
          return (
            <div
              key={r.songId ?? r.n}
              data-rad={r.n}
              className={`${RAD}${r.live ? '' : ' off'}${on ? ' on' : ''}`}
              onContextMenu={(e) => openMenu(r, e)}
            >
              <div className="rad-row items-center flex gap-[9px] px-[9px] py-[7px]">
                <span className={`${RAD_LOGO}${r.cv}`}>
                  <Icon name="i-radio" />
                </span>
                <div className={RAD_META}>
                  <b>{r.n}</b>
                  <Tooltip content="点击复制流地址">
                    <span
                      className={`${RAD_URL}${copied === r.n ? ' done' : ''}`}
                      onClick={() => copy(r)}
                    >
                      <Icon name="i-link" />
                      <code>{r.url}</code>
                      <span className="cp">已复制</span>
                    </span>
                  </Tooltip>
                </div>
                {r.now ? (
                  <span className="rad-now [&_b]:text-ink-2 [&_b]:font-semibold text-ink-3 flex-none text-micro tabular-nums max-w-[30%] overflow-hidden text-ellipsis whitespace-nowrap">
                    正在播 <b>{r.now}</b>
                  </span>
                ) : null}
                <span className={`${RAD_TAG} ${r.live ? 'live' : 'off'}`}>
                  {r.live ? '直播' : '地址失效'}
                </span>
                {r.vid ? <span className={`${RAD_TAG} vid`}>视频</span> : null}
                <span className={RAD_TAG}>{r.fmt}</span>
                <span className={RAD_TAG}>{r.br ? r.br + ' kbps' : '码率未知'}</span>
                <Tooltip content={title}>
                  <button
                    className={RAD_PLAY}
                    onClick={() => {
                      if (r.live) onPlay?.(r, !on)
                    }}
                  >
                    <Icon name={on ? 'i-pause' : 'i-play'} />
                  </button>
                </Tooltip>
                <Tooltip content={fav ? '取消收藏' : '收藏'}>
                  <button
                    className={`rowbtn fav ${RB}${fav ? ' on' : ''}`}
                    aria-pressed={fav ? 'true' : 'false'}
                    onClick={() => toggleFav(r)}
                  >
                    <Icon name="i-heart" />
                  </button>
                </Tooltip>
                <Tooltip content="更多操作">
                  <button
                    className={`rowbtn ${RB}`}
                    aria-haspopup="menu"
                    aria-expanded={menu && menu.id === (r.url || r.n) ? 'true' : undefined}
                    data-rad-more=""
                    onClick={(e) => {
                      // 歌曲行 ⋯ 同款：别让 click 冒泡进 document 收起监听，把刚开的菜单抵消掉
                      e.stopPropagation()
                      openMenu(r, e)
                    }}
                  >
                    <Icon name="i-more" />
                  </button>
                </Tooltip>
              </div>
            </div>
          )
        })}
      </div>
      {footHTML(stations.length + ' 个电台 · 顺序巡台 · 点地址可复制 · 地址失效的台会标灰')}
      {menu && menuRow ? (
        <div
          ref={menuRef}
          className="rmenu outline-none"
          role="menu"
          tabIndex={-1}
          onKeyDown={menuKeys}
          onContextMenu={(e) => e.preventDefault()}
          data-rmenu={menuRow.n}
        >
          <div className={RMH}>{menuRow.n}</div>
          <button className={RMI} role="menuitem" data-rm="play" onClick={() => menuAct('play')}>
            <Icon name={menuOn ? 'i-pause' : 'i-play'} />
            <span>{menuOn ? '暂停' : '播放'}</span>
          </button>
          <button className={RMI} role="menuitem" data-rm="next" onClick={() => menuAct('next')}>
            <Icon name="i-next" />
            <span>下一首播放</span>
          </button>
          <button className={RMI} role="menuitem" data-rm="queue" onClick={() => menuAct('queue')}>
            <Icon name="i-queue" />
            <span>加入播放队列</span>
          </button>
          {RM_SEP_RADIO}
          <button className={RMI} role="menuitem" data-rm="copy" onClick={() => menuAct('copy')}>
            <Icon name="i-link" />
            <span>复制流地址</span>
          </button>
          <button
            className={`${RMI}${isFav(menuRow) ? ' on' : ''}`}
            role="menuitem"
            data-rm="fav"
            onClick={() => menuAct('fav')}
          >
            <Icon name="i-heart" />
            <span>{isFav(menuRow) ? '取消收藏' : '收藏'}</span>
          </button>
          {onDelete ? (
            <>
              {RM_SEP_RADIO}
              <button
                className={`${RMI} danger`}
                role="menuitem"
                data-rm="del"
                onClick={() => menuAct('del')}
              >
                <Icon name="i-trash" />
                <span>删除电台</span>
              </button>
            </>
          ) : null}
        </div>
      ) : null}
    </>
  )
}

// ---------- 按分类浏览 ----------
// ST.dim = 当前聚合维度，ST.entry = 进入的条目名。一级是条目，二级才是歌曲。
export const DIM_NAMES: Record<string, string> = {
  artist: '歌手',
  album: '专辑',
  genre: '流派',
  lang: '语种',
  style: '风格'
}

export function dimKey(s: Song, dim: string) {
  if (dim === 'artist') return s.r
  if (dim === 'album') return s.b
  if (dim === 'genre') return s.gen || ''
  if (dim === 'lang') return s.lang || ''
  return s.st || ''
}

export function dimCount(songs: Song[], dim: string) {
  if (!dim) return songs.length
  return new Set(songs.map((s) => dimKey(s, dim))).size
}

type DimEntry = {
  k: string
  vis: Song[]
  loc: number
  sec: number
  cv: string
  /** 成员歌里第一份非空的后端真实封面（cover_url / source_cover_url 原始路径，
   *  经 CoverImg 解析成带 token 的地址）。后端没给 / 加载失败回退 cv 渐变 ——
   *  歌手/专辑/流派/语种/风格五个维度同一规则（原 renderer facet.coverUrl 同口径） */
  cvUrl?: string
}

function dimEntries(songs: Song[], dim: string): DimEntry[] {
  const map = new Map<string, DimEntry>()
  songs.forEach((s) => {
    const k = dimKey(s, dim)
    let e = map.get(k)
    if (!e) {
      e = { k, vis: [], loc: 0, sec: 0, cv: gradOf(k) }
      map.set(k, e)
    }
    e.vis.push(s)
    // 封面用后端真实数据：收成员歌的第一份非空 cvUrl（不伪造、不按名字散列硬造）
    if (!e.cvUrl && s.cvUrl) e.cvUrl = s.cvUrl
    if (s.src === 'loc') e.loc++
    e.sec += sec(s.d)
  })
  return Array.from(map.values()).sort((a, b) => a.k.localeCompare(b.k, 'zh'))
}

function albCount(e: DimEntry) {
  return new Set(e.vis.map((s) => s.b)).size
}

function subLabel(dim: string) {
  return dim === 'artist' ? '专辑' : dim === 'album' ? '歌手' : '来源'
}

function entrySub(e: DimEntry, dim: string) {
  if (dim === 'artist') return albCount(e) + ' 张专辑'
  if (dim === 'album') return e.vis[0] ? e.vis[0].r : ''
  const net = e.vis.length - e.loc
  if (e.loc && net) return '本地 ' + e.loc + ' · 网络 ' + net
  return e.loc ? '全部本地' : '全部网络'
}

function cardSub(e: DimEntry, dim: string) {
  if (dim === 'artist') return albCount(e) + ' 张专辑 · ' + e.vis.length + ' 首'
  if (dim === 'album') return (e.vis[0] ? e.vis[0].r + ' · ' : '') + e.vis.length + ' 首'
  const net = e.vis.length - e.loc
  if (!e.loc && !net) return '0 首'
  if (!net) return '本地 ' + e.loc
  if (!e.loc) return '网络 ' + net
  return '本地 ' + e.loc + ' · 网络 ' + net
}

const DCOLS =
  ' [&_.d-a]:flex-none [&_.d-a]:grid [&_.d-a]:h-6.5 [&_.d-a]:place-items-center [&_.d-a]:rounded [&_.d-a]:w-6.5 [&_.d-a]:font-semibold [&_.d-a]:text-label [&_.d-a]:text-[rgba(255,255,255,.96)] [&_.d-a]:[text-shadow:0_1px_2px_rgba(4,2,12,.28)]' +
  ' [&_.d-t]:flex-1 [&_.d-t]:text-ink [&_.d-t]:text-ui [&_.d-t]:min-w-0 [&_.d-t]:overflow-hidden [&_.d-t]:text-ellipsis [&_.d-t]:whitespace-nowrap' +
  ' [&_.d-m]:flex-none [&_.d-m]:w-28 [&_.d-m]:text-label [&_.d-m]:text-ink-3 [&_.d-m]:min-w-0 [&_.d-m]:overflow-hidden [&_.d-m]:text-ellipsis [&_.d-m]:whitespace-nowrap' +
  ' [&_.d-n]:flex-none [&_.d-n]:w-12 [&_.d-n]:text-label [&_.d-n]:text-ink-3 [&_.d-n]:tabular-nums [&_.d-n]:text-right' +
  ' [&_.d-u]:flex-none [&_.d-u]:w-15 [&_.d-u]:text-micro [&_.d-u]:text-ink-3 [&_.d-u]:tabular-nums [&_.d-u]:text-right [&_.d-u]:overflow-hidden [&_.d-u]:text-ellipsis [&_.d-u]:whitespace-nowrap' +
  ' [&_.d-go]:flex [&_.d-go]:flex-none [&_.d-go]:items-center [&_.d-go]:justify-end [&_.d-go]:w-11 [&_.d-go]:text-ink-3 [&_.d-go]:opacity-60 [&_.d-go_.icon]:h-3 [&_.d-go_.icon]:w-3'
const DROW = ROW + ' [&:hover_.d-go]:opacity-100 [&:hover_.d-go]:text-accent'

function DimHead({ dim }: { dim: string }) {
  return (
    <div className="lt-head [&_.d-a]:h-0 [&_.d-go]:h-0 [&_span]:text-ink-3 [&_span]:text-micro [&_span]:tracking-[.4px] [&_span]:whitespace-nowrap items-center flex flex-none gap-2.5 h-4 mb-0.5 px-1.5 py-0">
      <span className="d-a"></span>
      <span className="d-t">{DIM_NAMES[dim] || '歌手'}</span>
      <span className="d-m">{subLabel(dim)}</span>
      <span className="d-n">曲目</span>
      <span className="d-u">总时长</span>
      <span className="d-go"></span>
    </div>
  )
}

function DimEntryRow({
  e,
  dim,
  onEnter
}: {
  e: DimEntry
  dim: string
  onEnter: (k: string) => void
}) {
  return (
    <Tooltip content={'进入 ' + e.k}>
      <div className={DROW} data-dentry={e.k} onClick={() => onEnter(e.k)}>
        <span className={'d-a ' + e.cv + (e.cvUrl ? ' relative overflow-hidden' : '')}>
          {/* 后端真实封面优先；没给或加载失败（CoverImg 自隐）露出渐变 + 首字母缺省 */}
          {e.cvUrl ? <CoverImg raw={e.cvUrl} width={96} /> : e.k.charAt(0)}
        </span>
        <span className="d-t">{e.k}</span>
        <span className="d-m">{entrySub(e, dim)}</span>
        <span className="d-n">{e.vis.length} 首</span>
        <span className="d-u">{durTxt(e.sec)}</span>
        <span className="d-go">
          <Icon name="i-chev-down" className="[transform:rotate(-90deg)]" />
        </span>
      </div>
    </Tooltip>
  )
}

const DIM_INI =
  'dim-ini absolute grid inset-0 place-items-center text-display font-semibold text-[rgba(255,255,255,.92)] [text-shadow:0_1px_4px_rgba(4,2,12,.34)]'

function DimEntryCard({
  e,
  dim,
  onEnter
}: {
  e: DimEntry
  dim: string
  onEnter: (k: string) => void
}) {
  return (
    <Tooltip content={'进入 ' + e.k}>
      <div className={CARD} data-dentry={e.k} onClick={() => onEnter(e.k)}>
        <div className={`${CV} ${e.cv}`}>
          {/* 与 TrackCard 同款：真实封面盖在渐变上，压暗层保留；没图回退首字母 */}
          {e.cvUrl ? <CoverImg raw={e.cvUrl} width={256} /> : null}
          <span className="gs-dim"></span>
          {e.cvUrl ? null : <span className={DIM_INI}>{e.k.charAt(0)}</span>}
        </div>
        <div className="gs-foot min-w-0 mt-0 pt-[5px]">
          <b className="gs-t text-ink block text-label overflow-hidden text-ellipsis whitespace-nowrap">
            {e.k}
          </b>
          <span className="gs-a text-ink-3 block text-micro leading-[1.35] mt-0 overflow-hidden text-ellipsis whitespace-nowrap">
            {cardSub(e, dim)}
          </span>
        </div>
      </div>
    </Tooltip>
  )
}

export function DimBrowseView({
  songs,
  dim,
  entry,
  view,
  sortLabel,
  showHidden,
  current,
  onEntry,
  onSelect,
  onPlay
}: {
  songs: Song[]
  dim: string
  entry: string
  view: 'list' | 'grid'
  sortLabel: string
  showHidden: boolean
  current: string | null
  onEntry: (entry: string) => void
  onSelect: (id: string) => void
  /** 双击条目起播（透传给二级列表） */
  onPlay?: (id: string) => void
}) {
  const dimName = DIM_NAMES[dim] || '歌手'
  const es = dimEntries(songs, dim)
  const rows = songs.filter((s) => dimKey(s, dim) === entry)

  // 二级条目可能在切来源 / 切维度 / 藏歌后整条消失；调用方会清空 entry，这里也防御一次
  if (entry && !rows.length) {
    return <DimIndex es={es} dim={dim} dimName={dimName} view={view} onEntry={onEntry} />
  }

  if (!entry) {
    return <DimIndex es={es} dim={dim} dimName={dimName} view={view} onEntry={onEntry} />
  }

  const tail =
    '「' +
    entry +
    '」' +
    rows.length +
    ' 首 · 按「' +
    sortLabel +
    '」排序' +
    (view === 'grid' ? ' · 缩略图视图' : '') +
    hidTail(songs, showHidden)
  return (
    <>
      <NavBar
        segs={[{ t: entry, k: entry }]}
        root={dimName}
        rootKey="root"
        rootTitle={'返回「' + dimName + '」条目列表'}
        upTitle="返回上一级"
        crumbAttr="data-dnav"
        meta={rows.length + ' 首'}
        onUp={() => onEntry('')}
        onCrumb={() => onEntry('')}
      />
      <LibraryList
        flow
        songs={rows}
        view={view}
        current={current}
        selected={null}
        withSrc
        withAct
        onSelect={onSelect}
        onPlay={onPlay}
      />
      {footHTML(tail)}
    </>
  )
}

function DimIndex({
  es,
  dim,
  dimName,
  view,
  onEntry
}: {
  es: DimEntry[]
  dim: string
  dimName: string
  view: 'list' | 'grid'
  onEntry: (k: string) => void
}) {
  return (
    <>
      <NavBar
        segs={[]}
        root={dimName}
        rootKey="root"
        rootTitle={'返回「' + dimName + '」条目列表'}
        upTitle="返回上一级"
        crumbAttr="data-dnav"
        meta={es.length + ' 个' + dimName}
        onUp={() => onEntry('')}
        onCrumb={() => onEntry('')}
      />
      {view === 'list' ? (
        <div className={LT_FLOW + DCOLS}>
          <DimHead dim={dim} />
          {es.map((e) => (
            <DimEntryRow key={e.k} e={e} dim={dim} onEnter={onEntry} />
          ))}
        </div>
      ) : (
        <div className={GS_FLOW}>
          {es.map((e) => (
            <DimEntryCard key={e.k} e={e} dim={dim} onEnter={onEntry} />
          ))}
        </div>
      )}
      {footHTML(
        '共 ' +
          es.length +
          ' 个' +
          dimName +
          ' · ' +
          (view === 'grid'
            ? '缩略图视图 · 点封面进入'
            : '点条目进入 · 面包屑与左侧返回键都能退回这一级')
      )}
    </>
  )
}
