/**
 * 托盘菜单 / 全局媒体键发来的播放命令。
 *
 * ★ 播放器只有一个宿主（主窗口），这些命令由主进程经 IPC.onMediaCommand 直接送过去，
 *   这里统一落到 usePlayer。双击文件起的那一趟挂的是同一个 App，不需要分流。
 *
 * ★ 「显示 / 收起歌词」开的是共享的桌面歌词窗（`#subtitle`）。这一条由调用方给钩子，
 *   而不是在这里 import 某一份界面状态 —— 播放器的接线不该反过来依赖窗口界面。
 *
 * ★ 收藏的判断在 usePlaylists 里（本地文件 id 为负，那里直接让开，见 setFavorite），
 *   所以两种播放来源共用同一句调用是安全的。
 */

import type { MediaCommand } from '@shared/ipc'
import { usePlayer } from './usePlayer'
import { usePlaylists } from './usePlaylists'

export interface MediaCommandHooks {
  /** 「显示 / 收起歌词」：开 / 关共享的桌面歌词窗 */
  toggleLyrics: () => void
}

/** 把一条命令落到当前窗口的播放器上。装订阅与直接调用都是它 */
export function applyMediaCommand(command: MediaCommand, hooks: MediaCommandHooks): void {
  const player = usePlayer.getState()

  switch (command.kind) {
    case 'play-pause':
      void player.toggle()
      break
    case 'next':
      void player.next(false)
      break
    case 'previous':
      void player.previous()
      break
    case 'seek':
      player.seekBy(command.delta)
      break
    case 'volume':
      player.setVolume(Math.max(0, Math.min(1, player.volume + command.delta)))
      break
    case 'toggle-mute':
      player.toggleMute()
      break
    case 'toggle-favorite': {
      const song = player.currentSong()
      if (song) void usePlaylists.getState().toggleFavorite(song)
      break
    }
    case 'toggle-lyrics':
      hooks.toggleLyrics()
      break
  }
}

/** 装上订阅。宿主窗口在启动编排里调一次，返回值是取消订阅 */
export function installMediaCommands(hooks: MediaCommandHooks): () => void {
  return window.songloft.on.mediaCommand((command) => applyMediaCommand(command, hooks))
}
