import { useEffect, useMemo, useState } from 'react'
import type { MouseEvent, ReactNode } from 'react'
import type { Song } from '@/lib/data'
import { CARD, CV, GF, GM, GS, GS_FLOW, LT, LT_FLOW, RB, ROW } from '@/lib/wbui'
import { buildCoverUrl } from '@/lib/url'
import { useAuth } from '@/state/useAuth'
import { Icon } from './ui/Icon'
import { Tooltip } from './ui/Tooltip'

const HID_TAG =
  'hid-tag items-center bg-surface-2 border-line border-solid border text-ink-3 inline-flex text-[8.5px] not-italic font-medium h-3 leading-[1] ml-[5px] px-1 py-0 rounded-[3px] align-[1px]'

/**
 * 远程封面图（song.cvUrl 原始路径）：经 buildCoverUrl 解析成带 access_token 的可用地址
 * ——封面是 `<img>` 直接请求的，走不了 fetch 封装（拿不到 Authorization 头），后端的媒体
 * 端点专门接受 `?access_token=` 查询参数（与旧 renderer / Flutter 端同一口径）。
 * width 走后端 `?w=` 缩略档，按显示尺寸要图，别一律拉原图。解析地址随 baseUrl/token
 * 变化重算（token 刷新后旧地址失效，这里跟着换新）。加载失败就隐藏自己——底下的品牌
 * 渐变（cv）自然露出来。
 */
function CoverImg({ raw, width }: { raw: string; width?: number }) {
  const baseUrl = useAuth((s) => s.client?.getMediaBaseUrl() ?? s.baseUrl ?? '')
  const accessToken = useAuth((s) => s.accessToken)
  const [failed, setFailed] = useState(false)
  const src = useMemo(
    () => (raw && baseUrl ? buildCoverUrl(raw, { baseUrl, accessToken }, width) : ''),
    [raw, baseUrl, accessToken, width]
  )
  useEffect(() => setFailed(false), [src])
  if (!src || failed) return null
  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      draggable={false}
      className="absolute inset-0 h-full w-full object-cover"
      onError={() => setFailed(true)}
    />
  )
}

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
    <div className="lt-head [&_.c-a]:h-0 [&_.c-act]:h-0 [&_.c-bd]:h-0 [&_span]:text-ink-3 [&_span]:text-[9px] [&_span]:tracking-[.4px] [&_span]:whitespace-nowrap items-center flex flex-none gap-2.5 h-4 mb-0.5 px-1.5 py-0">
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
  withSrc?: boolean
  withTime?: boolean
  withAct?: boolean
  actKind?: 'fav' | 'del'
  favOn?: boolean
  moreId?: string
  locLabel?: string
  onSelect: (id: string) => void
  /** 双击行起播（旧 renderer 同交互：单击只选中） */
  onPlay?: () => void
  onFav?: (id: string) => void
  onMore?: (id: string, e: MouseEvent<HTMLElement>) => void
  onRemove?: (id: string) => void
}) {
  return (
    <div
      className={`${ROW}${song.hid ? ' hid' : ''}${on ? ' on' : ''}`}
      data-sid={song.id}
      onClick={() => onSelect(song.id)}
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
  favOn = false,
  moreId,
  onSelect,
  onPlay,
  onFav,
  onMore
}: {
  song: Song
  on: boolean
  favOn?: boolean
  moreId?: string
  onSelect: (id: string) => void
  /** 双击卡片起播（与列表行的交互一致） */
  onPlay?: () => void
  onFav?: (id: string) => void
  onMore?: (id: string, e: MouseEvent<HTMLElement>) => void
}) {
  return (
    <Tooltip content={`${song.t} — ${song.r}${song.hid ? '（服务器已隐藏）' : ''}`}>
      <div
        className={`${CARD}${song.hid ? ' hid' : ''}${on ? ' on' : ''}`}
        data-sid={song.id}
        onClick={() => onSelect(song.id)}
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
  onSelect: (id: string) => void
  /** 双击行/卡片起播（传 id；调用方自己换算队列与起点） */
  onPlay?: (id: string) => void
  onFav?: (id: string) => void
  onMore?: (id: string, e: MouseEvent<HTMLElement>) => void
  onRemove?: (id: string) => void
}) {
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
          withSrc={withSrc}
          withTime={withTime}
          withAct={withAct}
          actKind={actKind}
          favOn={favs ? favs.has(s.id) : favAll}
          moreId={moreId}
          locLabel={locLabel}
          onSelect={onSelect}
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
      {songs.map((s) => (
        <TrackCard
          key={s.id}
          song={s}
          on={current === s.id}
          favOn={favs ? favs.has(s.id) : favAll}
          moreId={moreId}
          onSelect={onSelect}
          onPlay={onPlay ? () => onPlay(s.id) : undefined}
          onFav={onFav}
          onMore={onMore}
        />
      ))}
      {footer}
    </div>
  )
}
