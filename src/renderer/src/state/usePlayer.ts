/**
 * 播放器 store 的**唯一出口**：宿主窗口读到的就是同一个真播放器（`state/player-core.ts`）。
 *
 * 谁在用它、凭什么成立：
 *   · **主窗口**：完整界面与迷你形态是同一个 BrowserWindow 的两种样子，双击文件起的那一趟
 *     也只是首帧停在迷你形态；
 *   · 歌词窗（`#subtitle`）**不** import 它 —— 那一窗连播放状态都不持有，只画主窗口推来的三行。
 *
 * ★ 这里曾经是一个**分流器**：独立迷你窗拿到的是 `state/remotePlayer` 那份镜像（主窗口推快照、
 *   它发遥控命令回来）。独立窗与镜像都已删除。**别再按「窗口角色」分出一份假播放器** ——
 *   两份状态迟早不一致，而「条上显示的与在放的不是同一首歌」是最难查的那种不一致。
 */

import {
  audioElement,
  flushSessionState,
  installMediaSessionHandlers,
  installNowPlayingSync,
  playerCore,
  primeAudio,
  type PlayerState
} from './player-core'

export type { PlayerState }

/** 当前窗口的那一份（现在只有一个：真播放器） */
export const usePlayer = playerCore

/* 启动编排要的那几件也从这里转出，好让「进口唯一」在各窗口都成立 */
export {
  audioElement,
  flushSessionState,
  installMediaSessionHandlers,
  installNowPlayingSync,
  primeAudio
}
