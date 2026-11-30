/**
 * 「这个渲染进程是哪种窗口」——主进程与渲染层之间的一份极小契约。
 *
 * 两个窗口加载的是**同一个入口文件**，只有 URL 的 hash 不同（见 main/subtitle-window.ts），
 * 所以「我是谁」只能靠 hash 认：
 *
 *   · `main`      —— 主窗口：完整界面与迷你条两种形态，播放的宿主。双击文件起的那一趟
 *                    带 `?form=mini`，但窗口角色仍然是它；
 *   · `subtitle`  —— 桌面歌词窗：连播放状态都不持有（比迷你形态还轻），只收主窗口算好的
 *                    三行歌词快照画出来，没有宿主形态。
 *
 * ★ 曾经还有 `mini-host`（本地文件会话的独立迷你窗）与 `mini`（跟随者）：都已删除 ——
 *   迷你播放器是主窗口的一种形态，不是另一个窗口。别再把它加回来：那会重新引入两份
 *   播放状态和一条跨窗口镜像桥。
 *
 * ★ 为什么要把这份口径抽到 shared：hash 是**两侧共同**的东西 —— 主进程写它、渲染层读它，
 *   各写一遍字符串就是将来某次改名里那个「一半新一半旧」的静默错配。
 */

export type WindowRole =
  /** 主窗口：完整界面与迷你形态，播放的宿主（有会话时也是它） */
  | 'main'
  /** 桌面歌词窗：独立悬浮小窗，只画主窗口推来的歌词快照 */
  | 'subtitle'

/**
 * 各角色对应的 hash（**不带前导 #**）。
 *
 * 两种用法都由它们拼出来：
 *   · 打包态 `loadFile(…, { hash })` —— Electron 自己补 `#`；
 *   · 开发态 `loadURL(ELECTRON_RENDERER_URL + '#' + hash)`。
 */
export const WINDOW_HASHES = {
  main: '',
  subtitle: 'subtitle'
} as const satisfies Record<WindowRole, string>

/** hash（**不带前导 #**；空串也算主窗口）→ 角色 */
export function roleFromHash(hash: string): WindowRole {
  return hash.replace(/^#/, '') === WINDOW_HASHES.subtitle ? 'subtitle' : 'main'
}

/** 角色 → loadFile / loadURL 用的那一段 hash（主窗口是空串） */
export function hashForRole(role: WindowRole): string {
  return WINDOW_HASHES[role]
}
