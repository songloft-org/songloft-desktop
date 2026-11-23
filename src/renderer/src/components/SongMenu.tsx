import { useEffect, useState } from 'react'

import type { Song } from '@shared/types'
import { usePlayer } from '@/state/usePlayer'
import { usePlaylists } from '@/state/usePlaylists'
import { Icon } from './ui/Icon'

interface MenuState {
  song: Song
  x: number
  y: number
}

/**
 * 歌曲右键菜单（自绘）。
 *
 * 只有一个宿主（挂在 App 上），任何地方 `openSongMenu(song, event)` 就能叫出来 ——
 * 每张表各带一个菜单组件的话，滚动与重渲染会让它们的关闭时机各错各的。
 */
let open: ((song: Song, x: number, y: number) => void) | null = null

export function openSongMenu(song: Song, event: { clientX: number; clientY: number }): void {
  open?.(song, event.clientX, event.clientY)
}

export function SongMenuHost() {
  const [menu, setMenu] = useState<MenuState | null>(null)
  const player = usePlayer()
  const favoriteIds = usePlaylists((state) => state.favoriteIds)
  const toggleFavorite = usePlaylists((state) => state.toggleFavorite)

  useEffect(() => {
    open = (song, x, y) => setMenu({ song, x, y })
    return () => {
      open = null
    }
  }, [])

  useEffect(() => {
    if (!menu) return
    const close = () => setMenu(null)
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
    }
    window.addEventListener('mousedown', close)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', close)
      window.removeEventListener('keydown', onKey)
    }
  }, [menu])

  if (!menu) return null
  const { song } = menu
  const favorited = favoriteIds.has(song.id)
  const isLocal = song.id <= 0 || song.type === 'local'

  const item = (
    icon: string,
    label: string,
    action: () => void,
    options: { disabled?: boolean; danger?: boolean } = {}
  ) => (
    <button
      key={label}
      className={`context-item flex w-full items-center gap-2 rounded-[6px] px-2 py-[5px] text-left text-[10.5px] transition-colors hover:bg-surface-2 ${
        options.danger ? 'text-danger' : 'text-ink-2'
      } ${options.disabled ? 'cursor-not-allowed opacity-40' : ''}`}
      disabled={options.disabled}
      onClick={(event) => {
        event.stopPropagation()
        setMenu(null)
        action()
      }}
    >
      <Icon name={icon} className="h-3.5 w-3.5" />
      {label}
    </button>
  )

  return (
    <>
      <div className="fixed inset-0 z-[180]" onMouseDown={() => setMenu(null)} />
      <div
        className="context-menu fixed z-[190] flex w-[196px] flex-col gap-px rounded-[10px] border border-solid border-line bg-surface p-[5px] shadow-[var(--shadow)]"
        style={{
          left: Math.min(menu.x, window.innerWidth - 210),
          top: Math.min(menu.y, window.innerHeight - 220)
        }}
        onMouseDown={(event) => event.stopPropagation()}
        role="menu"
      >
        {item('i-play', '立即播放', () => void player.playSongs([song], 0))}
        {item('i-next', '下一首播放', () => player.addToQueue([song], 'next'))}
        {item('i-queue', '加入队列', () => player.addToQueue([song], 'end'))}
        <i className="my-1 block h-px bg-line" />
        {item(
          favorited ? 'i-heart' : 'i-heart',
          favorited ? '取消收藏' : '收藏',
          () => void toggleFavorite(song),
          {
            disabled: isLocal
          }
        )}
      </div>
    </>
  )
}
