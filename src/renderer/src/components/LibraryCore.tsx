import { memo, useMemo, useRef, type MouseEvent, type ReactNode } from 'react'
import type { Song } from '@/lib/data'
import { explorerSelect } from '@/lib/row-select'
import { useRowWindow } from '@/lib/use-row-window'
import { useGridWindow } from '@/lib/use-grid-window'
import { useStableCallback } from '@/lib/use-stable-callback'
import { CARD, CV, GF, GM, GS, GS_FLOW, LT, LT_FLOW, RB, ROW } from '@/lib/wbui'
import { CoverImg } from './ui/CoverImg'
import { Icon } from './ui/Icon'
import { Tooltip } from './ui/Tooltip'

/** 稳定化包装的空实现：调用方没传回调时用它占位（行组件内部本来也是可选调用） */
const NOOP = (): void => undefined

const HID_TAG =
  'hid-tag items-center bg-surface-2 border-line border-solid border text-ink-3 inline-flex text-micro not-italic font-medium h-3 leading-[1] ml-[5px] px-1 py-0 rounded-ctl align-[1px]'

export function ListHead({
  withSrc = false,
  withAct = false,
  withTime = false
}: {
  withSrc?: boolean
  withAct?: boolean
  withTime?: boolean
}) {
  return (
    <div className="lt-head [&_.c-a]:h-0 [&_.c-act]:h-0 [&_.c-bd]:h-0 [&_span]:text-ink-3 [&_span]:text-micro [&_span]:tracking-[.4px] [&_span]:whitespace-nowrap items-center flex flex-none gap-[var(--row-gap)] h-4 mb-0.5 px-1.5 py-0">
      <span className="c-n">#</span>
      <span className="c-a"></span>
      <span className="c-t">歌曲</span>
      <span className="c-r">歌手</span>
      <span className="c-b">专辑</span>
      {withTime ? <span className="c-y">播放时间</span> : null}
      {withSrc ? <span className="c-bd">来源</span> : null}
      <span className="c-x">格式</span>
      <span className="c-d">时长</span>
      {withAct ? <span className="c-act"></span> : null}
    </div>
  )
}

function TrackRowBase({
  song,
  index,
  on,
  selected,
  picked = false,
  withSrc,
  withTime,
  withAct,
  actKind = 'fav',
  favOn = false,
  moreId,
  locLabel,
  onSelect,
  onPlay,
  onFav,
  onMore,
  onRemove
}: {
  song: Song
  index: number
  on: boolean
  selected: boolean
  /** 多选选中态（Ctrl/Shift+点击 选择模型启用时）：只染底色，与 .on 播放态分层 */
  picked?: boolean
  withSrc?: boolean
  withTime?: boolean
  withAct?: boolean
  actKind?: 'fav' | 'del'
  favOn?: boolean
  moreId?: string
  locLabel?: string
  /**
   * 单击行。多选模型下库层只透传事件，语义由上层（LibraryList 的 rowClick）裁决。
   * ★ 收的是**行号**而不是 id：父级因此可以传一个稳定的回调，每行不必再新建闭包
   *   （否则 memo 一行都命中不了）。
   */
  onSelect: (index: number, e: MouseEvent<HTMLElement>) => void
  /** 双击行起播（旧 renderer 同交互：单击只选中） */
  onPlay?: (id: string) => void
  onFav?: (id: string) => void
  onMore?: (id: string, e: MouseEvent<HTMLElement>) => void
  onRemove?: (id: string) => void
}) {
  return (
    <div
      className={`${ROW}${song.hid ? ' hid' : ''}${on ? ' on' : ''}${picked ? ' sel' : ''}`}
      data-sid={song.id}
      onClick={(e) => onSelect(index, e)}
      onDoubleClick={onPlay ? () => onPlay(song.id) : undefined}
      onContextMenu={(e) => {
        onMore?.(song.id, e)
      }}
    >
      <span className="c-n">{selected ? '♫' : index + 1}</span>
      <span className={`c-a ${song.cv}${song.cvUrl ? ' relative overflow-hidden' : ''}`}>
        {song.cvUrl ? <CoverImg raw={song.cvUrl} width={96} /> : null}
      </span>
      <span className="c-t">
        <span className="tt">{song.t}</span>
        {song.hid ? <i className={HID_TAG}>已隐藏</i> : null}
      </span>
      <span className="c-r">{song.r}</span>
      <span className="c-b">{song.b}</span>
      {withTime ? <span className="c-y">{song.pt}</span> : null}
      {withSrc ? (
        <span className="c-bd">
          <span
            className={`badge [&.loc]:bg-[rgba(127,119,221,.13)] [&.loc]:text-accent [&.net]:bg-[rgba(63,158,128,.15)] [&.net]:text-[#3F9E80] items-center inline-flex flex-none text-micro font-semibold h-[13px] justify-center tracking-[.2px] px-[5px] py-0 rounded-ctl ${song.src}`}
          >
            {song.src === 'loc' ? locLabel || '本地' : '网络'}
          </span>
        </span>
      ) : null}
      <span className="c-x">{song.f}</span>
      <span className="c-d">{song.d}</span>
      {withAct ? (
        <span className="c-act">
          {actKind === 'del' ? (
            <Tooltip content="从列表移除（不动磁盘文件）">
              <button
                className={`rowbtn txt del ${RB}`}
                data-unlink={song.id}
                aria-label="从列表移除"
                onClick={(e) => {
                  e.stopPropagation()
                  onRemove?.(song.id)
                }}
              >
                移除
              </button>
            </Tooltip>
          ) : (
            <>
              <Tooltip content={favOn ? '取消收藏' : '收藏'}>
                <button
                  className={`rowbtn fav ${RB}${favOn ? ' on' : ''}`}
                  aria-pressed={favOn ? 'true' : 'false'}
                  onClick={(e) => {
                    e.stopPropagation()
                    onFav?.(song.id)
                  }}
                >
                  <Icon name="i-heart" />
                </button>
              </Tooltip>
              <Tooltip content="更多操作">
                <button
                  className={`rowbtn ${RB}`}
                  aria-haspopup="menu"
                  aria-expanded={moreId === song.id ? 'true' : undefined}
                  onClick={(e) => {
                    e.stopPropagation()
                    onMore?.(song.id, e)
                  }}
                >
                  <Icon name="i-more" />
                </button>
              </Tooltip>
            </>
          )}
        </span>
      ) : null}
    </div>
  )
}

/**
 * 行组件加 memo：窗口化之后一次渲染只有几十行，而每次滚动 / 选中 / 补齐都会让父级
 * 重渲染 —— 没有 memo 的话这几十行全部重跑一遍。props 全是标量或稳定引用
 * （song / 回调 / 布尔），默认浅比较就够，**不要**写自定义 areEqual（容易漏字段）。
 */
export const TrackRow = memo(TrackRowBase)

function TrackCardBase({
  song,
  index,
  on,
  picked = false,
  favOn = false,
  moreId,
  onSelect,
  onPlay,
  onFav,
  onMore,
  onPick
}: {
  song: Song
  index: number
  on: boolean
  /** 多选选中态：封面描 accent 环（列表行同款 .sel 语义） */
  picked?: boolean
  favOn?: boolean
  moreId?: string
  /** 收行号而不是 id（理由同 TrackRow.onSelect） */
  onSelect: (index: number, e: MouseEvent<HTMLElement>) => void
  /** 双击卡片起播 / hover 播放钮单击起播（与列表行的交互一致） */
  onPlay?: (id: string) => void
  onFav?: (id: string) => void
  onMore?: (id: string, e: MouseEvent<HTMLElement>) => void
  /** 左上角选择框：传了才渲染（未启用多选的调用方不出现一颗死按钮）。收行号 */
  onPick?: (index: number) => void
}) {
  return (
    <Tooltip content={`${song.t} — ${song.r}${song.hid ? '（服务器已隐藏）' : ''}`}>
      <div
        className={`${CARD}${song.hid ? ' hid' : ''}${on ? ' on' : ''}${picked ? ' sel' : ''}`}
        data-sid={song.id}
        onClick={(e) => onSelect(index, e)}
        onDoubleClick={onPlay ? () => onPlay(song.id) : undefined}
        onContextMenu={(e) => {
          onMore?.(song.id, e)
        }}
      >
        {song.hid ? (
          <Tooltip content="服务器把这个文件标记为隐藏，默认不显示">
            <i className="hid-tag items-center bg-[rgba(12,10,24,.55)] border-transparent border-solid border inline-flex h-3 not-italic font-medium left-1 leading-[1] m-0 px-1 py-0 rounded-ctl absolute text-micro text-white top-[26px] z-3">
              已隐藏
            </i>
          </Tooltip>
        ) : null}
        <div className={`${CV} ${song.cv}`}>
          {song.cvUrl ? <CoverImg raw={song.cvUrl} width={256} /> : null}
          <span className="gs-dim"></span>
          {/*
           * hover 中央的播放钮：卡片单击已经被多选取代（单击=选中），双击对触控板又不友好，
           * 这里就是「不改变选中集的快速起播」入口。必须是真按钮 —— 之前是一颗 <Icon>，
           * 点它会冒泡成「选中这张卡」，是个谎。
           * tabIndex=-1：一页 30+ 张卡，每张都进 Tab 序列会把键盘导航彻底淹掉（卡片本身
           * 也不可聚焦），键盘用户走右键菜单 / Ctrl+A 那几条路。
           */}
          <button
            type="button"
            className="pl-ic"
            aria-label={`播放 ${song.t}`}
            data-card-play={song.id}
            tabIndex={-1}
            onClick={(e) => {
              e.stopPropagation()
              onPlay?.(song.id)
            }}
          >
            <Icon name="i-play" />
          </button>
          <span className="bottom-[4px] font-medium leading-[1.5] right-[5px] absolute tabular-nums text-micro text-[rgba(255,255,255,.97)] z-2 [text-shadow:0_1px_3px_rgba(4,2,12,.72)]">
            {song.d}
          </span>
          {onPick ? (
            <Tooltip content={picked ? '取消选择' : '选择'}>
              <button
                type="button"
                className={`gs-ck${picked ? ' on' : ''}`}
                data-pick={song.id}
                aria-pressed={picked ? 'true' : 'false'}
                onClick={(e) => {
                  e.stopPropagation()
                  onPick(index)
                }}
              >
                <Icon name="i-check" />
              </button>
            </Tooltip>
          ) : null}
          <Tooltip content={favOn ? '取消收藏' : '收藏'}>
            <button
              className={`gs-fav ${GF}${favOn ? ' on' : ''}`}
              aria-pressed={favOn ? 'true' : 'false'}
              onClick={(e) => {
                e.stopPropagation()
                onFav?.(song.id)
              }}
            >
              <Icon name="i-heart" className="h-[10px] w-[10px]" />
            </button>
          </Tooltip>
          <Tooltip content="更多操作">
            <button
              className={`gs-m ${GM}`}
              onClick={(e) => {
                e.stopPropagation()
                onMore?.(song.id, e)
              }}
              aria-haspopup="menu"
              aria-expanded={moreId === song.id ? 'true' : 'false'}
            >
              <Icon name="i-more" />
            </button>
          </Tooltip>
        </div>
        <div className="gs-foot min-w-0 mt-0 pt-[5px]">
          <b className="gs-t text-ink block text-label overflow-hidden text-ellipsis whitespace-nowrap">
            {song.t}
          </b>
          <span className="gs-a text-ink-3 block text-micro leading-[1.35] mt-0 overflow-hidden text-ellipsis whitespace-nowrap">
            {song.r}
          </span>
        </div>
      </div>
    </Tooltip>
  )
}

/** 缩略图卡片的 memo 包装（理由同 TrackRow） */
export const TrackCard = memo(TrackCardBase)

/**
 * 行点击选中语义的 React 包装（explorerSelect，见 lib/row-select.ts）：
 * 锚点在 hook 内部记账，回调身份稳定（每次渲染只刷新入参镜像，不重挂监听）。
 *
 * 列表/缩略图行（LibraryList）与文件夹视图歌行（FolderSongs）共用，保证三种视图
 * 的 Ctrl/Shift 语义一致。未传 onSelectionChange 时退回 onSelect 单击语义。
 *
 * ★ `onSelectionChange` 必须**原样透传**（可以是 undefined）：`explorerSelect` 靠
 *   「onChange 不存在」判断这一页没启用多选、退回单击 onSelect。以前这里写成
 *   `?? (() => undefined)`，兜底的假函数让那条分支永远进不去 —— 未启用多选的页面
 *   （搜索页等）单击毫无反应。
 */
export function useExplorerRowClick(
  songs: Song[],
  selection: ReadonlySet<string> | null | undefined,
  onSelectionChange: ((ids: string[], anchor: number | null) => void) | undefined,
  onSelect?: (id: string, e: MouseEvent<HTMLElement>) => void
): {
  /** 行/卡片单击：Ctrl / Shift 语义由 explorerSelect 裁决 */
  click: (index: number, event: MouseEvent<HTMLElement>) => void
  /** 选择框点击：等价于「Ctrl + 点击这一行」（additive 分支，锚点一并更新） */
  toggleAt: (index: number) => void
} {
  const anchorRef = useRef<number | null>(null)
  const latest = useRef({ songs, selection, onSelectionChange, onSelect })
  latest.current = { songs, selection, onSelectionChange, onSelect }
  return useMemo(() => {
    const setAnchor = (i: number): void => {
      anchorRef.current = i
    }
    return {
      click: (index: number, event: MouseEvent<HTMLElement>): void => {
        const cur = latest.current
        explorerSelect({
          songs: cur.songs,
          selection: cur.selection,
          anchor: anchorRef.current,
          index,
          event,
          onSelect: cur.onSelect,
          onChange: cur.onSelectionChange,
          setAnchor
        })
      },
      /* 选择框没有鼠标事件可借：合成一个「带 Ctrl」的修饰键对象喂给同一份纯函数。
         不复制 toggle / byRow 逻辑，锚点仍由上面这一个 ref 记账。 */
      toggleAt: (index: number): void => {
        const cur = latest.current
        explorerSelect({
          songs: cur.songs,
          selection: cur.selection,
          anchor: anchorRef.current,
          index,
          event: { ctrlKey: true },
          onChange: cur.onSelectionChange,
          setAnchor
        })
      }
    }
  }, [])
}

export function LibraryList({
  /** 外滚形态：列表根不自带滚动（滚动交给页面外层容器），见 wbui LT_FLOW */
  flow = false,
  songs,
  view,
  current,
  selected,
  /** 多选选中集（id）：启用后行点击走资源管理器式语义（见 rowClick），行/卡显示 .sel */
  selection,
  /** 选中集变化（ids 已按行号顺序整理；anchor = 本次的锚点行号，供页面记账） */
  onSelectionChange,
  withSrc,
  withTime,
  withAct,
  actKind = 'fav',
  favAll = false,
  favs,
  moreId,
  locLabel,
  footer,
  onSelect,
  onPlay,
  onFav,
  onMore,
  onRemove
}: {
  /** 外滚形态：列表根不自带滚动（滚动交给页面外层容器），见 wbui LT_FLOW */
  flow?: boolean
  songs: Song[]
  view: 'list' | 'grid'
  current: string | null
  selected: string | null
  selection?: ReadonlySet<string> | null
  onSelectionChange?: (ids: string[], anchor: number | null) => void
  withSrc?: boolean
  withTime?: boolean
  withAct?: boolean
  actKind?: 'fav' | 'del'
  favAll?: boolean
  favs?: Set<string>
  moreId?: string
  locLabel?: string
  /** 列表底部状态条（无限滚动的加载/到底提示）。渲染在列表根内部：内滚形态（LT/GS）
   *  的滚动容器就是列表根自己，哨兵必须在根内才能被观察；grid 下自动 col-span-full。 */
  footer?: ReactNode
  onSelect: (id: string, e: MouseEvent<HTMLElement>) => void
  /** 双击行/卡片起播（传 id；调用方自己换算队列与起点） */
  onPlay?: (id: string) => void
  onFav?: (id: string) => void
  onMore?: (id: string, e: MouseEvent<HTMLElement>) => void
  onRemove?: (id: string) => void
}) {
  /*
   * 行点击的选中语义，照 Windows 资源管理器（旧 renderer SongTable.handleRowClick 同口径）：
   *   · 单击                → 只留这一行
   *   · Ctrl / Cmd 单击     → 单独增减这一行，其余不动
   *   · Shift 单击          → 从锚点到这一行整段替换选择
   *   · Ctrl + Shift 单击   → 把这一段叠到已有选择上，不丢掉原来选的那些
   *
   * 纯逻辑在 lib/row-select.ts（explorerSelect，带单测）；这里只做 React 侧的锚点记账。
   * 未启用多选（不传 onSelectionChange）的调用方走原单击语义，行为不变。
   */
  const { click: rowClick, toggleAt } = useExplorerRowClick(
    songs,
    selection,
    onSelectionChange,
    onSelect
  )

  /*
   * ★ 回调稳定化：行组件是 memo 的，而调用方传进来的 onPlay / onFav / onMore 多半是
   *   每次渲染新建的箭头函数（MusicPanes 与 PlaylistDetail 都是）。在**这里**统一包一层，
   *   比要求每个调用方去补 useCallback 可靠 —— 调用方一行都不用改，也不会漏掉某一页。
   *   见 lib/use-stable-callback：调用时永远拿到最新闭包，引用身份却恒定。
   */
  const stablePlay = useStableCallback(onPlay ?? NOOP)
  const stableFav = useStableCallback(onFav ?? NOOP)
  const stableMore = useStableCallback(onMore ?? NOOP)
  const stableRemove = useStableCallback(onRemove ?? NOOP)
  const stablePick = useStableCallback(toggleAt)

  /*
   * 长列表只挂视口附近那一段（见 lib/use-row-window）。
   *
   * ★ 只有 list 形态参与这一套；grid 走 `useGridWindow`（列数随窗口宽度变，按行折算），
   *   不把 flow 算进来等于这套机制永不生效 —— 曲库 / 歌单 / 收藏 / 最近四页全是 flow，
   *   滚动容器由 hook 自己向上找（`.shell-body`）。
   * ★ 窗口化之后 **行号必须还原成原下标**：序号显示、Shift 区间选择、选中集换算全都
   *   按「第几行」算，拿切片下标喂进去会让选中区间整体偏移。
   */
  const listRef = useRef<HTMLDivElement>(null)
  const win = useRowWindow({ total: songs.length, listRef, enabled: view === 'list' })
  const windowed = win.start > 0 || win.end < songs.length
  const shown = windowed ? songs.slice(win.start, win.end) : songs
  const padTop = windowed && win.rowHeight > 0 ? win.start * win.rowHeight : 0
  const padBottom = windowed && win.rowHeight > 0 ? (songs.length - win.end) * win.rowHeight : 0

  /*
   * 缩略图网格同样窗口化，但按「行」算（列数随窗口宽度变，见 lib/use-grid-window）。
   *
   * ★ 缩略图模式的 DOM 数是另一个量级：曲库实测 3244 张卡、约 65,800 个节点，全量挂时
   *   每次滚动 / 选中都要重排整片。窗口化后卡片数只跟视口高度有关。
   * ★ 卡片下标同样必须还原成原下标（选择集 / 双击 / 右键菜单都按「第几张」记账）。
   */
  const gridRef = useRef<HTMLDivElement>(null)
  const winGrid = useGridWindow({ total: songs.length, listRef: gridRef })
  const shownCards =
    winGrid.start > 0 || winGrid.end < songs.length
      ? songs.slice(winGrid.start, winGrid.end)
      : songs

  return view === 'list' ? (
    <div
      ref={listRef}
      className={flow ? LT_FLOW : LT}
      data-row-total={songs.length}
      /* 窗口区间（诊断用：e2e / 性能脚本不数 DOM 行时靠它看窗口有没有跟着滚） */
      data-row-window={`${win.start}-${win.end}`}
    >
      <ListHead withSrc={withSrc} withTime={withTime} withAct={withAct} />
      {/* 上占位：撑出滚到窗口之前的高度（flex 容器里必须自己声明不伸缩） */}
      {padTop > 0 ? (
        <div aria-hidden="true" className="flex-none" style={{ height: padTop }} />
      ) : null}
      {shown.map((s, i) => {
        // ★ 原下标 = 窗口起点 + 切片下标（见上面那条注释）
        const index = win.start + i
        return (
          <TrackRow
            key={s.id}
            song={s}
            index={index}
            on={current === s.id}
            selected={selected === s.id}
            picked={selection?.has(s.id) ?? false}
            withSrc={withSrc}
            withTime={withTime}
            withAct={withAct}
            actKind={actKind}
            favOn={favs ? favs.has(s.id) : favAll}
            moreId={moreId}
            locLabel={locLabel}
            onSelect={rowClick}
            onPlay={onPlay ? stablePlay : undefined}
            onFav={stableFav}
            onMore={stableMore}
            onRemove={stableRemove}
          />
        )
      })}
      {/* 下占位：撑出窗口之后的高度 */}
      {padBottom > 0 ? (
        <div aria-hidden="true" className="flex-none" style={{ height: padBottom }} />
      ) : null}
      {footer}
    </div>
  ) : (
    <div
      ref={gridRef}
      className={flow ? GS_FLOW : GS}
      /* 窗口上下留白：用**容器 padding** 而不是占位行 —— 占位行会额外吃一行 gap，
         滚动位置在窗口切换时会跳一格 */
      style={
        winGrid.start > 0 || winGrid.end < songs.length
          ? { paddingTop: winGrid.padTop, paddingBottom: winGrid.padBottom }
          : undefined
      }
      /* 窗口区间（诊断用：与列表分支同一口径，性能脚本据此看窗口有没有跟着滚） */
      data-grid-window={`${winGrid.start}-${winGrid.end}`}
    >
      {shownCards.map((s, i) => {
        // ★ 原下标 = 窗口起点 + 切片下标（与列表分支同一套，选择/双击/右键都靠它）
        const index = winGrid.start + i
        return (
          <TrackCard
            key={s.id}
            song={s}
            index={index}
            on={current === s.id}
            picked={selection?.has(s.id) ?? false}
            favOn={favs ? favs.has(s.id) : favAll}
            moreId={moreId}
            onSelect={rowClick}
            onPlay={onPlay ? stablePlay : undefined}
            onFav={stableFav}
            onMore={stableMore}
            /* 选择框只在启用多选时给：点它 = Ctrl+点击这张卡（锚点一并更新） */
            onPick={onSelectionChange ? stablePick : undefined}
          />
        )
      })}
      {footer}
    </div>
  )
}
