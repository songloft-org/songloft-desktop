import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { getPlaylists, getSongs } from '@/api/endpoints'
import { displayArtist } from '@/lib/format'
import type { Playlist, Song } from '@shared/types'
import { requireClient, useAuth } from '@/state/useAuth'
import { usePlayer } from '@/state/usePlayer'
import { useUi } from '@/state/useUi'
import { useAsync } from '@/hooks/useAsync'
import { Icon } from './ui/Icon'

type Item =
  | { kind: 'song'; song: Song }
  | { kind: 'playlist'; playlist: Playlist }
  | { kind: 'action'; id: string; label: string; icon: string; run: () => void }

/**
 * 命令面板（Ctrl+K）：输入即筛。
 *
 * 结果分三段：动作（去某页 / 换形态）、歌曲、歌单。动作永远排在前面 ——
 * 它是键盘流最常用的那一类，而且要保证「一个词都不用输也能按回车走人」。
 */
export function CommandPalette() {
  const open = useUi((state) => state.paletteOpen)
  const setOpen = useUi((state) => state.setPaletteOpen)
  const navigate = useUi((state) => state.navigate)
  const setFullPlayer = useUi((state) => state.setFullPlayer)
  const player = usePlayer()
  const status = useAuth((state) => state.status)
  const [keyword, setKeyword] = useState('')
  const [cursor, setCursor] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)
  const authenticated = status === 'authenticated'

  const search = keyword.trim()

  const songs = useAsync(
    useCallback(async () => {
      if (!authenticated || !search) return [] as Song[]
      const result = await getSongs(requireClient(), { keyword: search, limit: 8 })
      return result.songs
    }, [authenticated, search]),
    [authenticated, search]
  )

  const playlists = useAsync(
    useCallback(async () => {
      if (!authenticated || !search) return [] as Playlist[]
      const result = await getPlaylists(requireClient(), { keyword: search, limit: 5 })
      return result.playlists
    }, [authenticated, search]),
    [authenticated, search]
  )

  const actions = useMemo<Item[]>(() => {
    const items: Item[] = [
      {
        kind: 'action',
        id: 'home',
        label: '去首页',
        icon: 'i-home',
        run: () => navigate({ name: 'home' })
      },
      {
        kind: 'action',
        id: 'library',
        label: '去曲库',
        icon: 'i-library',
        run: () => navigate({ name: 'library' })
      },
      {
        kind: 'action',
        id: 'settings',
        label: '打开设置',
        icon: 'i-gear',
        run: () => navigate({ name: 'settings', section: 'appearance' })
      },
      {
        kind: 'action',
        id: 'fullplayer',
        label: '满窗播放',
        icon: 'i-expand',
        run: () => setFullPlayer(true)
      },
      {
        kind: 'action',
        id: 'mini',
        label: '打开迷你播放器',
        icon: 'i-pip',
        run: () => void window.songloft.mini.setOpen(true)
      }
    ]
    if (!search) return items
    return items.filter((item) => item.kind === 'action' && item.label.includes(search))
  }, [search, navigate, setFullPlayer])

  const items = useMemo<Item[]>(
    () => [
      ...actions,
      ...(songs.data ?? []).map((song): Item => ({ kind: 'song', song })),
      ...(playlists.data ?? []).map((playlist): Item => ({ kind: 'playlist', playlist }))
    ],
    [actions, songs.data, playlists.data]
  )

  useEffect(() => {
    setCursor(0)
  }, [search, open])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, setOpen])

  // 光标跟着键盘走：滚到看得见的位置（列表可能比弹层长）
  useEffect(() => {
    const node = listRef.current?.querySelector<HTMLElement>(`[data-index="${cursor}"]`)
    node?.scrollIntoView({ block: 'nearest' })
  }, [cursor])

  if (!open) return null

  const run = (item: Item) => {
    setOpen(false)
    setKeyword('')
    if (item.kind === 'song') {
      void player.playSongs([item.song], 0)
    } else if (item.kind === 'playlist') {
      navigate({ name: 'playlist', id: item.playlist.id })
    } else {
      item.run()
    }
  }

  return (
    <div className="fixed inset-0 z-[300] flex items-start justify-center pt-[12vh]">
      <div
        className="absolute inset-0 bg-[var(--mask)]"
        onClick={() => setOpen(false)}
        aria-hidden="true"
      />
      <div
        className="relative flex max-h-[60vh] w-[520px] max-w-[92vw] flex-col overflow-hidden rounded-[11px] border border-solid border-line bg-surface shadow-[0_20px_48px_rgba(20,18,40,.26)]"
        role="dialog"
        aria-label="命令面板"
      >
        <div className="flex items-center gap-2 border-b border-solid border-line px-3 py-2.5">
          <Icon name="i-search" className="h-4 w-4 text-ink-3" />
          <input
            autoFocus
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault()
                setCursor((value) => Math.min(items.length - 1, value + 1))
              } else if (event.key === 'ArrowUp') {
                event.preventDefault()
                setCursor((value) => Math.max(0, value - 1))
              } else if (event.key === 'Enter') {
                event.preventDefault()
                const item = items[cursor]
                if (item) run(item)
              }
            }}
            placeholder="搜索歌曲、歌单，或者输入动作名"
            className="palette-input h-7 min-w-0 flex-1 border-0 bg-transparent text-[12px] text-ink outline-none placeholder:text-ink-3"
          />
          <span className="text-[9px] text-ink-3">Esc 关闭</span>
        </div>

        <div ref={listRef} className="scroll flex-1 overflow-y-auto py-1">
          <div className="palette-group px-3 py-1 text-[9px] uppercase tracking-[.5px] text-ink-3">
            动作
          </div>
          {items.map((item, index) => {
            if (item.kind !== 'action') return null
            return (
              <button
                key={`action-${item.id}`}
                data-index={index}
                className={`palette-item flex w-full items-center gap-2 px-3 py-1.5 text-left text-[11px] ${
                  cursor === index ? 'bg-accent-soft text-accent' : 'text-ink-2 hover:bg-surface-2'
                }`}
                onMouseEnter={() => setCursor(index)}
                onClick={() => run(item)}
              >
                <Icon name={item.icon} className="h-3.5 w-3.5" />
                {item.label}
              </button>
            )
          })}

          {(songs.data ?? []).length > 0 ? (
            <>
              <div className="palette-group px-3 py-1 pt-2 text-[9px] uppercase tracking-[.5px] text-ink-3">
                歌曲
              </div>
              {items.map((item, index) => {
                if (item.kind !== 'song') return null
                return (
                  <button
                    key={`song-${item.song.id}`}
                    data-index={index}
                    className={`palette-item flex w-full items-center gap-2 px-3 py-1.5 text-left ${
                      cursor === index ? 'bg-accent-soft' : 'hover:bg-surface-2'
                    }`}
                    onMouseEnter={() => setCursor(index)}
                    onClick={() => run(item)}
                  >
                    <Icon name="i-disc" className="h-3.5 w-3.5 flex-none text-ink-3" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[11px] text-ink">{item.song.title}</span>
                      <span className="block truncate text-[9px] text-ink-3">
                        {displayArtist(item.song.artist)}
                      </span>
                    </span>
                  </button>
                )
              })}
            </>
          ) : null}

          {(playlists.data ?? []).length > 0 ? (
            <>
              <div className="palette-group px-3 py-1 pt-2 text-[9px] uppercase tracking-[.5px] text-ink-3">
                歌单
              </div>
              {items.map((item, index) => {
                if (item.kind !== 'playlist') return null
                return (
                  <button
                    key={`playlist-${item.playlist.id}`}
                    data-index={index}
                    className={`palette-item flex w-full items-center gap-2 px-3 py-1.5 text-left ${
                      cursor === index ? 'bg-accent-soft' : 'hover:bg-surface-2'
                    }`}
                    onMouseEnter={() => setCursor(index)}
                    onClick={() => run(item)}
                  >
                    <Icon name="i-list-music" className="h-3.5 w-3.5 flex-none text-ink-3" />
                    <span className="min-w-0 flex-1 truncate text-[11px] text-ink">
                      {item.playlist.name}
                    </span>
                    <span className="text-[9px] text-ink-3">{item.playlist.song_count} 首</span>
                  </button>
                )
              })}
            </>
          ) : null}

          {search && items.length === 0 && !songs.loading ? (
            <div className="px-3 py-6 text-center text-[10px] text-ink-3">
              没有匹配的歌曲、歌单或动作
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}
