import { useRef, type MouseEvent, type ReactNode } from 'react'
import type { Song } from '@/lib/data'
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
  /** Shift 连选的锚点：上一次**不带 Shift** 的点击落点（语义同旧 renderer SongTable） */
  const anchorRef = useRef<number | null>(null)

  /*
   * 行点击的选中语义，照 Windows 资源管理器（旧 renderer SongTable.handleRowClick 同口径）：
   *   · 单击                → 只留这一行
   *   · Ctrl / Cmd 单击     → 单独增减这一行，其余不动
   *   · Shift 单击          → 从锚点到这一行整段替换选择
   *   · Ctrl + Shift 单击   → 把这一段叠到已有选择上，不丢掉原来选的那些
   *
   * ★ 锚点必须是「上一次不带 Shift 的点击」，不能拿选中集的末项顶替：按住 Shift 先点远处、
   *   再点近处时，末项口径会把区间越收越小，而 Windows 里区间始终绕同一个锚点伸缩。
   * ★ 锚点会过期，唯一的情形是列表变短到锚点那一行不再存在（删歌 / 换筛选）。这时当作
   *   没有锚点、退回单击语义，否则会拿一个越界下标铺出一条几千项的空区间。
   * ★ 结果一律按行号顺序整理：连点的先后不该决定「播放选中」放出来的顺序。
   * ★ 未启用多选（不传 onSelectionChange）的调用方走原单击语义，行为不变。
   */
  const rowClick = (index: number, event: MouseEvent<HTMLElement>): void => {
    const song = songs[index]
    if (!song) return
    if (!onSelectionChange) {
      onSelect(song.id, event)
      return
    }

    const additive = event.ctrlKey || event.metaKey
    const raw = anchorRef.current
    const anchor = raw != null && raw >= 0 && raw < songs.length ? raw : null
    const current = selection ? Array.from(selection) : []

    if (event.shiftKey && anchor !== null) {
      const [from, to] = anchor < index ? [anchor, index] : [index, anchor]
      const range: string[] = []
      for (let i = from; i <= to; i += 1) {
        const s = songs[i]
        if (s) range.push(s.id)
      }
      const next = additive ? Array.from(new Set([...current, ...range])) : range
      // 锚点不动：接着按 Shift 点，区间还是在同一个锚点上伸缩
      onSelectionChange(next, anchor)
      return
    }

    if (additive) {
      const has = selection?.has(song.id) ?? false
      const next = has ? current.filter((id) => id !== song.id) : [...current, song.id]
      anchorRef.current = index
      onSelectionChange(next, index)
      return
    }

    anchorRef.current = index
    onSelectionChange([song.id], index)
  }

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
