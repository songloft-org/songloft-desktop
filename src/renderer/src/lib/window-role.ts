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

/** 当前渲染进程的窗口角色（主窗口 / 迷你跟随者 / 迷你宿主） */
export function windowRole(): WindowRole {
  if (cached === null) cached = roleFromHash(window.location.hash)
  return cached
}

/** 是不是迷你窗的某一档身份 */
export function isMiniWindow(): boolean {
  return windowRole() !== 'main'
}
