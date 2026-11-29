/**
 * 多选操作条（旧 renderer SelectionBar 的同款形态；当前唯一消费方是歌单详情）。
 *
 * 与旧版的两点差异，都是架构使然：
 * · 歌单详情一次拉全（≤500 首，无限滚动只是渐进渲染），不存在「全选了还有 id 没拉到」
 *   ——旧版「先播手上这批、其余后台补齐」的分支整个不需要；
 * · 「加入歌单」对话框还没搬回新 renderer（见 AGENTS.md 待迁清单），先不摆这颗按钮。
 *
 * ★ 选中 ≥ 2 才出现（由调用方把关）：只选一项时行上 hover 出来的按钮 / 右键菜单都拿得到，
 *   这条一出现就盖住列表最后几行，纯噪声。
 * ★ 位置是滚动层里的 sticky bottom：歌单详情的滚动层是 page-keep（滚动条贴视口右缘），
 *   滚动时这条钉在窗底，滚到哪都够得着。
 */

import { Icon } from './ui/Icon'

const ACT =
  'btn-soft [&_.icon]:h-3 [&_.icon]:w-3 flex-none items-center bg-surface-2 border-line border-solid border flex h-6 gap-1.5 px-2.5 py-0 text-[10.5px] text-ink-2 transition-all hover:border-accent hover:text-accent rounded-[13px]'
const ACT_DANGER =
  'btn-soft [&_.icon]:h-3 [&_.icon]:w-3 flex-none items-center bg-surface-2 border-line border-solid border flex h-6 gap-1.5 px-2.5 py-0 text-[10.5px] text-ink-2 transition-all hover:border-[#C8625C] hover:bg-[rgba(217,112,107,.11)] hover:text-[#C8625C] rounded-[13px]'
const ACT_SOLID =
  'btn-solid [&_.icon]:h-3 [&_.icon]:w-3 flex-none items-center bg-accent border-transparent border-solid border flex h-6 gap-1.5 px-2.5 py-0 text-[10.5px] text-white transition-all hover:brightness-[1.07] rounded-[13px] shadow-[0_2px_6px_rgba(127,119,221,.3)]'
const GHOST =
  'flex-none cursor-pointer bg-transparent border-0 flex h-6 gap-1 items-center justify-center p-0 px-1.5 text-[10.5px] text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink rounded-[5px]'

export function SelectionBar({
  count,
  selectAll = false,
  favAll = false,
  onPlay,
  onQueue,
  onFav,
  onRemove,
  onClear
}: {
  /** 选中数量口径（全选模式给筛选总数，不是 ids 长度） */
  count: number
  /** 是否「全选当前筛选」模式（文案区分） */
  selectAll?: boolean
  /** 选中集是否已全部收藏（决定收藏按钮的动作方向与文案） */
  favAll?: boolean
  onPlay: () => void
  onQueue: () => void
  /** 收藏动作：不传就不摆这颗按钮（本地收件箱的歌没有服务器收藏态） */
  onFav?: () => void
  /** 移除/删除动作：不传就不摆这颗按钮（曲库页的批量删除另走确认框，暂未接） */
  onRemove?: () => void
  onClear: () => void
}) {
  return (
    <div className="sticky bottom-1.5 z-20 flex items-center justify-between gap-2 border-line border-solid bg-surface border rounded-[11px] px-2.5 py-1.5 shadow-[0_10px_28px_rgba(20,16,40,.2)]">
      <div className="flex min-w-0 items-center gap-1.5">
        <span className="flex-none items-center bg-accent-soft text-accent font-semibold inline-flex h-[19px] gap-1 px-2 rounded-[9px] text-[10px]">
          <Icon name="i-check" className="h-3 w-3" />
          {selectAll ? `已选中全部 ${count} 首` : `已选 ${count} 首`}
        </span>
        <button type="button" className={GHOST} onClick={onClear}>
          <Icon name="i-close" className="h-3 w-3" />
          取消选择
        </button>
      </div>
      <div className="flex flex-none items-center gap-1.5">
        <button type="button" className={ACT_SOLID} onClick={onPlay}>
          <Icon name="i-play" />
          播放
        </button>
        <button type="button" className={ACT} onClick={onQueue}>
          <Icon name="i-queue" />
          加入队列
        </button>
        {onFav ? (
          <button type="button" className={ACT} onClick={onFav}>
            <Icon name="i-heart" />
            {favAll ? '取消收藏' : '收藏'}
          </button>
        ) : null}
        {onRemove ? (
          <button type="button" className={ACT_DANGER} onClick={onRemove}>
            <Icon name="i-trash" />
            从歌单移除
          </button>
        ) : null}
      </div>
    </div>
  )
}
