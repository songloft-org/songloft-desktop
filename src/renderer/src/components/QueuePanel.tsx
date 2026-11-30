import { useLayoutEffect, useRef } from 'react'

import { CoverArt } from './ui/Icon'
import { CoverImg } from './ui/CoverImg'
import { Icon } from './ui/Icon'
import { Tooltip } from './ui/Tooltip'

/** 队列浮层行数据：idx 缺省由调用方决定（迷你队列原稿当前曲 idx 为空）；
 *  cv 是封面的原始路径（CoverImg 统一拼 access_token），缺了就露品牌占位 */
export type QueueRow = {
  idx?: string
  tt: string
  dur: string
  cur?: boolean
  cv?: string | null
  artist?: string
}

/* ---- 队列浮层视觉（与迷你播放器方案 A 同一套）----
   类串从 MiniPlayer.tsx 上移到此共享：主播放器队列浮层与迷你队列共用，
   改一处两处生效。面板 300 宽 / max-h 300 / 内部滚动。 */
export const MQ_PANEL =
  'mq-panel bg-surface border-line border-solid border flex flex-col max-h-[300px] overflow-hidden rounded-menu shadow-[0_14px_36px_rgba(40,35,80,.18)] w-[300px]'
export const MQ_PANEL_SM =
  'mq-panel mq-panel-sm bg-surface border-line border-solid border flex flex-col max-h-[none] overflow-hidden rounded-menu shadow-[0_14px_36px_rgba(40,35,80,.18)] w-[300px]'
export const MQ_HEAD =
  'mq-head [&_.icon]:h-[11px] [&_.icon]:w-[11px] [&_b]:text-ink [&_b]:flex-1 [&_b]:text-ui [&_b]:font-semibold [&_button:hover]:text-ink [&_button]:text-ink-3 [&_button]:grid [&_button]:h-4 [&_button]:place-items-center [&_button]:w-4 [&_span]:text-ink-3 [&_span]:text-label items-center border-line border-t flex flex-none gap-1.5 order-2 px-[9px] py-[7px]'
export const MQ_LIST =
  'mq-list [&::-webkit-scrollbar-button]:hidden [&::-webkit-scrollbar-button]:h-0 [&::-webkit-scrollbar-button]:w-0 [&::-webkit-scrollbar-corner]:bg-transparent [&::-webkit-scrollbar-thumb]:bg-clip-padding-box [&::-webkit-scrollbar-thumb]:bg-ink-3 [&::-webkit-scrollbar-thumb]:border-transparent [&::-webkit-scrollbar-thumb]:border-solid [&::-webkit-scrollbar-thumb]:border-[2.5px] [&::-webkit-scrollbar-thumb]:duration-200 [&::-webkit-scrollbar-thumb]:opacity-14 [&::-webkit-scrollbar-thumb]:rounded [&::-webkit-scrollbar-thumb]:transition-[opacity] [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-track]:duration-200 [&::-webkit-scrollbar-track]:rounded [&::-webkit-scrollbar-track]:transition-[background] [&::-webkit-scrollbar]:w-2 flex-1 hover:[&::-webkit-scrollbar-thumb]:opacity-100 hover:[&::-webkit-scrollbar-track]:bg-[rgba(120,115,140,.12)] hover:[scrollbar-color:rgba(120,115,140,.75)_rgba(120,115,140,.12)] min-h-0 order-1 overflow-x-hidden overflow-y-auto px-0 py-1 [scrollbar-color:rgba(120,115,140,.16)_transparent] [scrollbar-width:thin]'
export const MQ_ROW =
  "mq-row [&.cur::before]:bg-accent [&.cur::before]:bottom-0 [&.cur::before]:content-[''] [&.cur::before]:left-0 [&.cur::before]:absolute [&.cur::before]:top-0 [&.cur::before]:w-0.5 [&.cur]:bg-[rgba(127,119,221,.12)] [&.cur_.idx_.icon]:fill-accent [&.cur_.idx_.icon]:h-[11px] [&.cur_.idx_.icon]:stroke-none [&.cur_.idx_.icon]:w-[11px] [&.cur_.idx]:items-center [&.cur_.idx]:flex [&.cur_.idx]:h-full [&.cur_.idx]:justify-center [&.cur_.tt]:text-accent [&.cur_.tt]:font-semibold [&_.ar]:text-ink-3 [&_.ar]:block [&_.ar]:text-label [&_.ar]:truncate [&_.ar]:leading-[1.25] [&_.cv_svg]:h-full [&_.cv_svg]:w-full [&_.cv]:flex-none [&_.cv]:h-7 [&_.cv]:overflow-hidden [&_.cv]:relative [&_.cv]:rounded-ctl [&_.cv]:w-7 [&_.dur]:text-ink-3 [&_.dur]:flex-none [&_.dur]:text-[length:var(--row-fs-micro)] [&_.idx]:text-ink-3 [&_.idx]:flex-none [&_.idx]:text-[length:var(--row-fs-micro)] [&_.idx]:text-right [&_.idx]:w-3.5 [&_.tt-col]:min-w-0 [&_.tt-col]:flex-1 [&_.tt]:text-ink-2 [&_.tt]:block [&_.tt]:text-[length:var(--row-fs-sub)] [&_.tt]:truncate [&_.tt]:leading-[1.25] items-center flex text-[length:var(--row-fs-sub)] gap-[var(--row-gap)] h-10 hover:bg-surface-2 relative px-[9px] py-0"

/**
 * 播放队列浮层：迷你队列与主播放器共用。
 * headTop：迷你方案 A 的标题栏在浮层底部（order-2 + 上边线）；主播放器浮层习惯标题在上，
 * 传 headTop 后由面板级任意变体以更高特异性改写顺序与边线。
 * 传 onRowClick 后整行可点（点行切歌）；传 onRemove 后行 hover 出「移除」钮
 * （hover 态样式在 theme.css 的 .mq-row .rm）。
 */
export function QueuePanel({
  rows,
  small,
  headTop,
  height,
  onClose,
  onRowClick,
  onRemove
}: {
  rows: QueueRow[]
  small?: boolean
  headTop?: boolean
  /**
   * 面板高度 px。独立迷你窗专用：那里的窗口高度由主进程按 `mini.resize` 摆死，
   * 面板必须**正好**这么高 —— 让内容自己撑的话，面板比窗口长，列表反而不滚。
   */
  height?: number
  onClose?: () => void
  onRowClick?: (i: number) => void
  onRemove?: (i: number) => void
}) {
  const listRef = useRef<HTMLDivElement | null>(null)

  /*
   * 打开面板时把**当前播放的那一行**滚到列表垂直居中（找得到才滚，没有在放的就不动）。
   * 所有消费方都是「打开时才挂载」本组件（条件渲染），所以挂载即打开 —— mount 跑一次
   * useLayoutEffect（绘制前算好，不会闪一下「从头开始」）就够了；打开期间切歌不重新
   * 定位，那是用户正在看列表的时候，替他滚动反而打断。
   *
   * 用 getBoundingClientRect 差值算：行是 position:relative，offsetTop 的参考系不可靠；
   * 直接改 scrollTop 也不用 scrollIntoView —— 那个会连页面级祖先一起滚。
   */
  useLayoutEffect(() => {
    const list = listRef.current
    const cur = list?.querySelector<HTMLElement>('.mq-row.cur')
    if (!list || !cur) return
    const listRect = list.getBoundingClientRect()
    const rowRect = cur.getBoundingClientRect()
    list.scrollTop += rowRect.top - listRect.top - (list.clientHeight - rowRect.height) / 2
  }, [])

  return (
    <div
      className={`${small ? MQ_PANEL_SM : MQ_PANEL}${
        headTop
          ? ' [&_.mq-head]:order-1 [&_.mq-head]:border-b [&_.mq-head]:border-t-0 [&_.mq-list]:order-2'
          : ''
      }`}
      style={height !== undefined ? { height } : undefined}
    >
      <div className={MQ_HEAD}>
        <b>播放队列</b>
        <span>{rows.length} 首</span>
        {onClose ? (
          <Tooltip content="收起队列">
            <button onClick={onClose}>
              <Icon name="i-close" />
            </button>
          </Tooltip>
        ) : null}
      </div>
      <div ref={listRef} className={MQ_LIST}>
        {rows.map((row, i) => (
          <div
            key={`${row.tt}-${i}`}
            className={`mq-row${row.cur ? ' cur' : ''}${onRowClick ? ' clickable' : ''} ${MQ_ROW}`}
            onClick={onRowClick ? () => onRowClick(i) : undefined}
          >
            {/*
              当前行序号换成播放三角（accent 实心，见 MQ_ROW 的 .cur_.idx_.icon）；
              沿用旧的「当前行 idx 列另画」结构，非当前行仍是两位序号。
            */}
            {row.cur ? (
              <span className="idx">
                <Icon name="i-play" />
              </span>
            ) : (
              <span className="idx">{row.idx ?? ''}</span>
            )}
            {/* 封面：有真图用 CoverImg（拼 token），失败/缺图露品牌占位 */}
            <span className="cv">
              <CoverArt />
              <CoverImg raw={row.cv} width={64} />
            </span>
            <span className="tt-col">
              <span className="tt">{row.tt}</span>
              {row.artist ? <span className="ar">{row.artist}</span> : null}
            </span>
            <span className="dur">{row.dur}</span>
            {onRemove ? (
              <Tooltip content="从队列移除">
                <button
                  className="rm"
                  onClick={(e) => {
                    e.stopPropagation()
                    onRemove(i)
                  }}
                >
                  <Icon name="i-close" />
                </button>
              </Tooltip>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  )
}
