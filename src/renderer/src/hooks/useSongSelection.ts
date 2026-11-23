import { useCallback, useState } from 'react'

import type { Song } from '@shared/types'

/**
 * 行选中（多选）状态：null = 没有在选，空集合也收敛成 null。
 *
 * ★ 只在页面内部用（不放进 useUi）：两页各自选中一批歌是合理的，
 *   而「取消选中」必须跟着页面走 —— 切页时全局清一次会让切回来的人丢掉选择。
 * ★ `serverWide` 记住「这一次全选是整份筛选（含还没加载的分页）」，而不是手头这些行。
 *   播放 / 入队那一刻要据此先去后台把余下的拉完（见 LibraryPage 的 SelectionBar 用法）。
 */
export function useSongSelection() {
  const [ids, setIds] = useState<Set<number> | null>(null)
  const [serverWide, setServerWide] = useState(false)

  const toggle = useCallback((songId: number) => {
    setServerWide(false)
    setIds((previous) => {
      const next = new Set(previous ?? [])
      if (next.has(songId)) next.delete(songId)
      else next.add(songId)
      return next.size === 0 ? null : next
    })
  }, [])

  /** 全选「已经在手」的那些行 */
  const selectLoaded = useCallback((songs: readonly Song[]) => {
    setServerWide(false)
    setIds(songs.length === 0 ? null : new Set(songs.map((song) => song.id)))
  }, [])

  /** 全选「整份筛选」：id 从后端来，手上只有一部分对象 */
  const selectIds = useCallback((next: readonly number[]) => {
    setServerWide(true)
    setIds(next.length === 0 ? null : new Set(next))
  }, [])

  const clear = useCallback(() => {
    setIds(null)
    setServerWide(false)
  }, [])

  return { ids, serverWide, toggle, selectLoaded, selectIds, clear }
}
