import type { Song } from '@shared/types'

import { Icon } from './ui/Icon'

/**
 * 多选操作条：选中两首以上时从底部浮出。
 *
 * ★ 它只管「显示了没有」与「点了什么」，播放 / 入队由页面自己做 —— 因为「全选整份筛选」
 *   那一路要先经 loadAll / fetchAll 把余下的歌补齐（见 LibraryPage 的 resolveAll），
 *   把那段编排塞进这个纯展示件会让它反过来依赖某一页的列表状态。
 */
export function SelectionBar({
  songs,
  onClear,
  onPlay,
  onEnqueue
}: {
  songs: Song[]
  onClear: () => void
  onPlay: () => void
  onEnqueue: () => void
}) {
  if (songs.length < 2) return null

  return (
    <div className="selection-bar pointer-events-auto absolute bottom-[calc(var(--playerbar-h)+10px)] left-1/2 z-[60] flex -translate-x-1/2 items-center gap-2 rounded-full border border-solid border-line bg-surface px-3 py-1.5 shadow-[var(--shadow)]">
      <span className="text-[10.5px] text-ink-2">
        已选中 <b className="font-semibold text-accent">{songs.length}</b> 首
      </span>
      <span className="h-3.5 w-px bg-line" />
      <button className="btn-soft sm" onClick={onPlay}>
        <Icon name="i-play" className="h-3 w-3" />
        播放
      </button>
      <button className="btn-soft sm" onClick={onEnqueue}>
        <Icon name="i-list-add" className="h-3 w-3" />
        加入队列
      </button>
      <button className="btn-soft sm" onClick={onClear}>
        取消
      </button>
    </div>
  )
}
