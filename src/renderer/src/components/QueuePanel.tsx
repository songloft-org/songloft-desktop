import { formatDuration } from '@/lib/format'
import { Icon } from './ui/Icon'
import { Tooltip } from './ui/Tooltip'

export interface QueueRow {
  key: string
  index: number
  title: string
  artist: string
  duration: number
  current: boolean
}

const PANEL =
  'bg-surface border-line border-solid border flex flex-col max-h-[320px] overflow-hidden rounded-[10px] shadow-[0_14px_36px_rgba(40,35,80,.18)] w-[320px]'

const LIST = 'scroll flex-1 min-h-0 overflow-x-hidden overflow-y-auto py-1'

const ROW =
  'mq-row group items-center flex h-8 gap-[7px] px-[9px] text-[10.5px] relative hover:bg-surface-2 cursor-pointer'

/**
 * 播放队列浮层：底栏与迷你窗共用。
 *
 * 当前曲的数字位置换成三根跳动的竖条（animate-eq），并给整行一层 accent 淡底 ——
 * 这样「现在放到哪」在一列数字里一眼能找到，不必去读行号。
 */
export function QueuePanel({
  rows,
  small = false,
  headTop,
  onClose,
  onRowClick,
  onRemove
}: {
  rows: readonly QueueRow[]
  /** 迷你窗那一块：宽高都交给外面（窗口本身只有 300px 宽） */
  small?: boolean
  /** 标题栏在上（底栏浮层）还是在下（迷你窗方案 A） */
  headTop?: boolean
  onClose?: () => void
  onRowClick?: (index: number) => void
  onRemove?: (index: number) => void
}) {
  const shell = small ? 'bg-surface flex flex-col h-full w-full overflow-hidden' : PANEL
  return (
    <div className={`${shell}${headTop ? ' [&_.mq-head]:order-1 [&_.mq-list]:order-2' : ''}`}>
      <div className="mq-head items-center flex flex-none gap-1.5 border-line border-t px-[9px] py-[7px] order-2 [&.order-1]:border-b [&.order-1]:border-t-0">
        <b className="flex-1 text-[11px] font-semibold text-ink">播放队列</b>
        <span className="text-[10px] text-ink-3">{rows.length} 首</span>
        {onClose ? (
          <Tooltip content="收起队列">
            <button
              className="grid h-4 w-4 place-items-center text-ink-3 hover:text-ink"
              onClick={onClose}
            >
              <Icon name="i-close" className="h-[11px] w-[11px]" />
            </button>
          </Tooltip>
        ) : null}
      </div>

      <div className={`mq-list ${LIST}`}>
        {rows.map((row, position) => (
          <div
            key={row.key}
            className={`${ROW}${row.current ? ' cur bg-[rgba(127,119,221,.12)]' : ''}`}
            onClick={onRowClick ? () => onRowClick(row.index) : undefined}
          >
            {row.current ? (
              <span className="idx flex h-[11px] w-3.5 flex-none items-end justify-end gap-[1.5px]">
                <i className="animate-eq h-[5px] w-0.5 origin-bottom rounded-[1px] bg-accent" />
                <i className="animate-eq h-[11px] w-0.5 origin-bottom rounded-[1px] bg-accent [animation-delay:.2s]" />
                <i className="animate-eq h-[7px] w-0.5 origin-bottom rounded-[1px] bg-accent [animation-delay:.45s]" />
              </span>
            ) : (
              <span className="idx w-3.5 flex-none text-right text-[9.5px] text-ink-3">
                {String(position + 1).padStart(2, '0')}
              </span>
            )}
            <span
              className={`tt min-w-0 flex-1 truncate text-[10.5px] ${row.current ? 'font-semibold text-accent' : 'text-ink-2'}`}
            >
              {row.title}
            </span>
            <span className="dim shrink-0 text-[9px] text-ink-3">{row.artist}</span>
            <span className="dur flex-none text-[9.5px] text-ink-3 group-hover:hidden">
              {formatDuration(row.duration)}
            </span>
            {onRemove ? (
              <button
                className="rm hidden h-4 w-6 flex-none place-items-center rounded text-ink-3 hover:text-ink group-hover:grid"
                onClick={(event) => {
                  event.stopPropagation()
                  onRemove(row.index)
                }}
                aria-label="从队列移除"
              >
                <Icon name="i-close" className="h-[10px] w-[10px]" />
              </button>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  )
}
