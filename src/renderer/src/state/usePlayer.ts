/**
 * 播放器 store 的**唯一出口**：所有窗口读到的都是同一个真播放器（`state/player-core.ts`）。
 *
 * 谁在用它、凭什么成立：
 *   · **主窗口**（含缩小后的迷你形态 —— 那是同一个 BrowserWindow 的另一个形态，不是另一个窗口）；
 *   · **本地文件会话的迷你窗**（`#mini-host`）：那一趟里没有主窗口，它自己就是宿主；
 *   · 歌词窗（`#subtitle`）**不** import 它 —— 那一窗连播放状态都不持有，只画主窗口推来的三行。
 *
 * ★ 这里曾经是一个**分流器**：普通会话里还能再开一个独立迷你窗（`#mini`），那一边拿到的是
 *   `state/remotePlayer` 那份镜像（主窗口推快照、它发遥控命令回来）。2026-11-30 拆掉了：
 *   那个窗口从任何入口都打不开（底栏那颗按钮走的是 `useUi.windowForm` 切形态），
 *   镜像与推流两端一起删。**别再按「窗口角色」分出一份假播放器** —— 两份状态迟早不一致，
 *   而「条上显示的与在放的不是同一首歌」是最难查的那种不一致。
 */

import {
  audioElement,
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
export { audioElement, installMediaSessionHandlers, installNowPlayingSync, primeAudio }
