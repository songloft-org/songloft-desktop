/**
 * 「这个渲染进程是哪种窗口」——主进程与渲染层之间的一份极小契约。
 *
 * 三个窗口加载的是**同一个入口文件**，只有 URL 的 hash 不同（见 main/mini-window.ts），
 * 所以「我是谁」只能靠 hash 认：
 *
 *   · `main`      —— 主窗口：完整界面，播放的宿主（缩小后的迷你形态仍是它，不是另一个窗口）；
 *   · `mini-host` —— 独立迷你窗：**本地文件会话**（双击音频文件起的那一趟，没有主窗口）。
 *                    它自己就是播放器，见 AGENTS.md「本地文件会话」那一节；
 *   · `subtitle`  —— 桌面歌词窗：连播放状态都不持有（比迷你窗还轻），只收主窗口算好的
 *                    三行歌词快照画出来；没有宿主形态，因为歌词窗没有「自己放歌」的场景。
 *
 * ★ 曾经还有一档 `mini`（跟随者：镜像主窗口的播放状态）：2026-11-30 删除 ——
 *   那个窗口从任何入口都打不开，普通会话里的「迷你播放器」是主窗口的一个形态
 *   （`useUi.windowForm`），不是独立窗口。别再把它加回来：加一档 = 多一份假播放器。
 *
 * ★ 为什么要把这份口径抽到 shared：hash 是**两侧共同**的东西 —— 主进程写它、渲染层读它，
 *   各写一遍字符串就是将来某次改名里那个「一半新一半旧」的静默错配。
 *
 * ★ 不要靠「主进程有没有主窗口」来判：渲染层问不到这件事，而且它答的是**此刻**，
 *   窗口角色从加载那一刻就定了。
 */

export type WindowRole =
  /** 主窗口：完整界面与迷你形态，播放的宿主（有会话时也是它） */
  | 'main'
  /** 独立迷你窗：本地文件会话里它自己就是播放器 */
  | 'mini-host'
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
  'mini-host': 'mini-host',
  subtitle: 'subtitle'
} as const satisfies Record<WindowRole, string>

/** hash（**不带前导 #**；空串也算主窗口）→ 角色 */
export function roleFromHash(hash: string): WindowRole {
  const clean = hash.replace(/^#/, '')
  if (clean === WINDOW_HASHES['mini-host']) return 'mini-host'
  if (clean === WINDOW_HASHES.subtitle) return 'subtitle'
  return 'main'
}

/** 角色 → loadFile / loadURL 用的那一段 hash（主窗口是空串） */
export function hashForRole(role: WindowRole): string {
  return WINDOW_HASHES[role]
}
