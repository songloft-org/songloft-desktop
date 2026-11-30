/**
 * 全局快捷键的判定（纯函数，能脱离浏览器单测）。
 *
 * 这里只回答「这一下该不该管、对应哪个动作」，真正执行在 `use-global-shortcuts`。
 * 判定顺序本身就是规则，几条容易写错的：
 *
 * ★ `Ctrl+F` / `Ctrl+L` / `Alt+←` **在输入框里也算**：它们是应用级导航，不是文本编辑；
 *   而 `Ctrl+←/→` 与空格在输入框里要让开（前者是「按词移动光标」，后者是打空格）。
 * ★ 焦点在按钮 / 菜单项 / 滑条上时空格让开：那是原生「激活」与滑条自己的键位，
 *   抢过来会让键盘用户按不动按钮。
 * ★ `event.defaultPrevented` 已在别处处理（菜单的 ↑/↓、滑条的 ←/→）时一律让开 ——
 *   否则一次方向键既换菜单焦点又改音量。
 */

export type ShortcutAction =
  | 'play-pause'
  | 'next'
  | 'prev'
  | 'back'
  | 'focus-search'
  | 'volume-up'
  | 'volume-down'
  | 'favorite'
  | 'toggle-lyrics'

/** 只取判定需要的那几个字段（真实 KeyboardEvent 天然满足） */
export interface ShortcutKeyEvent {
  key: string
  code?: string
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
  shiftKey?: boolean
  defaultPrevented?: boolean
}

export interface ShortcutContext {
  /** 焦点在输入框 / 文本域 / 下拉框 / 可编辑区 */
  typing: boolean
  /** 焦点在可激活控件上（按钮 / 菜单项 / 滑条…） */
  interactive: boolean
  /** 已登录：未登录时搜索页不存在，Ctrl+F 不该把人带到一片错误里 */
  authenticated: boolean
  /** 主形态才做「回上一页」与「聚焦搜索」（迷你条里主界面是藏着的） */
  windowForm: 'main' | 'mini'
}

const isSpace = (event: ShortcutKeyEvent): boolean =>
  event.key === ' ' || event.key === 'Spacebar' || event.code === 'Space'

export function resolveShortcut(
  event: ShortcutKeyEvent,
  context: ShortcutContext
): ShortcutAction | null {
  if (event.defaultPrevented) return null

  const mod = event.ctrlKey || event.metaKey
  const key = event.key.toLowerCase()

  // 应用级导航：输入框里也接管（迷你形态没有顶栏可聚焦）
  if (mod && key === 'f') {
    return context.authenticated && context.windowForm === 'main' ? 'focus-search' : null
  }
  if (mod && key === 'l') return 'toggle-lyrics'
  if (event.altKey && !mod && event.key === 'ArrowLeft') {
    return context.windowForm === 'main' ? 'back' : null
  }

  // 切歌：输入框里的 Ctrl+←/→ 是「按词移动光标」，不抢
  if (mod && event.key === 'ArrowRight') return context.typing ? null : 'next'
  if (mod && event.key === 'ArrowLeft') return context.typing ? null : 'prev'

  if (context.typing) return null

  // Esc 归满窗播放自己处理（先收队列 / DLNA 再退出），这里不重复
  if (event.key === 'Escape') return null

  if (isSpace(event)) return context.interactive ? null : 'play-pause'
  if (event.key === 'ArrowUp') return context.interactive ? null : 'volume-up'
  if (event.key === 'ArrowDown') return context.interactive ? null : 'volume-down'
  if (key === 'f' && !mod && !event.altKey) return 'favorite'

  return null
}
