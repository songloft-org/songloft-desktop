/**
 * 「我在哪个窗口里」——渲染层对 shared/window-role.ts 的一层薄封装。
 *
 * 主进程按 URL 的 hash 决定这个 BrowserWindow 的身份（见 main/mini-window.ts），
 * hash 的拼法与解析都只有 shared 那一份事实源，这里不重复写字符串。
 *
 * ★ 角色在**加载那一刻**就定了，运行中不会变，所以这里只在模块加载时读一次。
 *   组件不该自己去读 hash（那就成了第二份口径）。
 */
import { roleFromHash, type WindowRole } from '@shared/window-role'

let cached: WindowRole | null = null

/** 当前渲染进程的窗口角色（主窗口 / 本地会话的迷你宿主窗 / 歌词窗） */
export function windowRole(): WindowRole {
  if (cached === null) cached = roleFromHash(window.location.hash)
  return cached
}

/**
 * 是不是**独立迷你窗**（本地文件会话那个 `#mini-host`）。
 *
 * ★ 必须点名，不能写「!== 'main'」：歌词窗（subtitle）也不是迷你窗 —— 写成非主窗判断的话，
 *   入口分流里 MiniApp 会抢在 SubtitleApp 前面渲染，歌词窗就变成一条迷你播放器（2026-11-25 踩过）。
 * ★ 主窗口缩小后的迷你形态**不在**这里：那是同一个 BrowserWindow 的另一个形态
 *   （`useUi.windowForm`），`isMiniWindow()` 对它恒为 false。
 */
export function isMiniWindow(): boolean {
  return windowRole() === 'mini-host'
}

/**
 * 这一窗是不是**播放器宿主**（主窗口，或本地文件会话里的迷你宿主窗）。
 *
 * ★ 必须点名两个宿主角色，不能写「!== 'mini-host'」：歌词窗（subtitle）也不是宿主 ——
 *   它是纯显示窗，连播放状态都不持有（见 state/usePlayer 的同一条判据）。
 */
export function isMiniHost(): boolean {
  return windowRole() === 'main' || windowRole() === 'mini-host'
}
