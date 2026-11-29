import { useMemo, useRef, type MouseEvent, type ReactNode } from 'react'
import type { Song } from '@/lib/data'
import { explorerSelect } from '@/lib/row-select'
import { CARD, CV, GF, GM, GS, GS_FLOW, LT, LT_FLOW, RB, ROW } from '@/lib/wbui'
import { CoverImg } from './ui/CoverImg'
import { Icon } from './ui/Icon'
import { Tooltip } from './ui/Tooltip'

const HID_TAG =
  'hid-tag items-center bg-surface-2 border-line border-solid border text-ink-3 inline-flex text-[8.5px] not-italic font-medium h-3 leading-[1] ml-[5px] px-1 py-0 rounded-[3px] align-[1px]'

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
    <div className="lt-head [&_.c-a]:h-0 [&_.c-act]:h-0 [&_.c-bd]:h-0 [&_span]:text-ink-3 [&_span]:text-[9px] [&_span]:tracking-[.4px] [&_span]:whitespace-nowrap items-center flex flex-none gap-[var(--row-gap)] h-4 mb-0.5 px-1.5 py-0">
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

export function TrackRow({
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
  /** 单击行。多选模型下库层只透传事件，语义由上层（LibraryList 的 rowClick）裁决 */
  onSelect: (id: string, e: MouseEvent<HTMLElement>) => void
  /** 双击行起播（旧 renderer 同交互：单击只选中） */
  onPlay?: () => void
  onFav?: (id: string) => void
  onMore?: (id: string, e: MouseEvent<HTMLElement>) => void
  onRemove?: (id: string) => void
}) {
  return (
    <div
      className={`${ROW}${song.hid ? ' hid' : ''}${on ? ' on' : ''}${picked ? ' sel' : ''}`}
      data-sid={song.id}
      onClick={(e) => onSelect(song.id, e)}
      onDoubleClick={onPlay}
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
            className={`badge [&.loc]:bg-[rgba(127,119,221,.13)] [&.loc]:text-accent [&.net]:bg-[rgba(63,158,128,.15)] [&.net]:text-[#3F9E80] items-center inline-flex flex-none text-[8.5px] font-semibold h-[13px] justify-center tracking-[.2px] px-[5px] py-0 rounded-[3px] ${song.src}`}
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

export function TrackCard({
  song,
  on,
  picked = false,
  favOn = false,
  moreId,
  onSelect,
  onPlay,
  onFav,
  onMore
}: {
  song: Song
  on: boolean
  /** 多选选中态：封面描 accent 环（列表行同款 .sel 语义） */
  picked?: boolean
  favOn?: boolean
  moreId?: string
  onSelect: (id: string, e: MouseEvent<HTMLElement>) => void
  /** 双击卡片起播（与列表行的交互一致） */
  onPlay?: () => void
  onFav?: (id: string) => void
  onMore?: (id: string, e: MouseEvent<HTMLElement>) => void
}) {
  return (
    <Tooltip content={`${song.t} — ${song.r}${song.hid ? '（服务器已隐藏）' : ''}`}>
      <div
        className={`${CARD}${song.hid ? ' hid' : ''}${on ? ' on' : ''}${picked ? ' sel' : ''}`}
        data-sid={song.id}
        onClick={(e) => onSelect(song.id, e)}
        onDoubleClick={onPlay}
        onContextMenu={(e) => {
          onMore?.(song.id, e)
        }}
      >
        {song.hid ? (
          <Tooltip content="服务器把这个文件标记为隐藏，默认不显示">
            <i className="hid-tag items-center bg-[rgba(12,10,24,.55)] border-transparent border-solid border inline-flex h-3 not-italic font-medium left-1 leading-[1] m-0 px-1 py-0 rounded-[3px] absolute text-[8.5px] text-white top-[26px] z-3">
              已隐藏
            </i>
          </Tooltip>
        ) : null}
        <div className={`${CV} ${song.cv}`}>
          {song.cvUrl ? <CoverImg raw={song.cvUrl} width={256} /> : null}
          <span className="gs-dim"></span>
          <Icon name="i-play" className="pl-ic" />
          <span className="bottom-[4px] font-medium leading-[1.5] right-[5px] absolute tabular-nums text-[8.5px] text-[rgba(255,255,255,.97)] z-2 [text-shadow:0_1px_3px_rgba(4,2,12,.72)]">
            {song.d}
          </span>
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
          <b className="gs-t text-ink block text-[10.5px] overflow-hidden text-ellipsis whitespace-nowrap">
            {song.t}
          </b>
          <span className="gs-a text-ink-3 block text-[9.5px] leading-[1.35] mt-0 overflow-hidden text-ellipsis whitespace-nowrap">
            {song.r}
          </span>
        </div>
      </div>
    </Tooltip>
  )
}

/**
 * 行点击选中语义的 React 包装（explorerSelect，见 lib/row-select.ts）：
 * 锚点在 hook 内部记账，回调身份稳定（每次渲染只刷新入参镜像，不重挂监听）。
 *
 * 列表/缩略图行（LibraryList）与文件夹视图歌行（FolderSongs）共用，保证三种视图
 * 的 Ctrl/Shift 语义一致。未传 onSelectionChange 时退回 onSelect 单击语义。
 */
export function useExplorerRowClick(
  songs: Song[],
  selection: ReadonlySet<string> | null | undefined,
  onSelectionChange: ((ids: string[], anchor: number | null) => void) | undefined,
  onSelect?: (id: string, e: MouseEvent<HTMLElement>) => void
): (index: number, event: MouseEvent<HTMLElement>) => void {
  const anchorRef = useRef<number | null>(null)
  const latest = useRef({ songs, selection, onSelectionChange, onSelect })
  latest.current = { songs, selection, onSelectionChange, onSelect }
  return useMemo(
    () =>
      (index: number, event: MouseEvent<HTMLElement>): void => {
        const cur = latest.current
        explorerSelect({
          songs: cur.songs,
          selection: cur.selection,
          anchor: anchorRef.current,
          index,
          event,
          onSelect: cur.onSelect,
          onChange: cur.onSelectionChange ?? (() => undefined),
          setAnchor: (i) => {
            anchorRef.current = i
          }
        })
      },
    []
  )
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
  const rowClick = useExplorerRowClick(songs, selection, onSelectionChange, onSelect)

  return view === 'list' ? (
    <div className={flow ? LT_FLOW : LT}>
      <ListHead withSrc={withSrc} withTime={withTime} withAct={withAct} />
      {songs.map((s, i) => (
        <TrackRow
          key={s.id}
          song={s}
          index={i}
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
          onSelect={(_, e) => rowClick(i, e)}
          onPlay={onPlay ? () => onPlay(s.id) : undefined}
          onFav={onFav}
          onMore={onMore}
          onRemove={onRemove}
        />
      ))}
      {footer}
    </div>
  ) : (
    <div className={flow ? GS_FLOW : GS}>
      {songs.map((s, i) => (
        <TrackCard
          key={s.id}
          song={s}
          on={current === s.id}
          picked={selection?.has(s.id) ?? false}
          favOn={favs ? favs.has(s.id) : favAll}
          moreId={moreId}
          onSelect={(_, e) => rowClick(i, e)}
          onPlay={onPlay ? () => onPlay(s.id) : undefined}
          onFav={onFav}
          onMore={onMore}
        />
      ))}
      {footer}
    </div>
  )
}
