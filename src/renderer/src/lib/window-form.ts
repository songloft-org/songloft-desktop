import type { WindowForm } from '@shared/ipc'

/**
 * 从页面 URL 读出主窗口的**初始形态**。
 *
 * ★ 用查询参数而不是 hash：hash 是窗口角色契约（主窗口 / 歌词窗，见 shared/window-role），
 *   `?form=mini` 只表达「这一个主窗口首帧该渲染哪一套界面」，不改变它是什么窗口。
 * ★ 只认精确的 `mini`，其它值（没写、写错、写别的）一律回主形态 —— 启动路径上宁可
 *   多显示一帧完整界面，也不要把用户丢进一个打不开的迷你条。
 */
export function initialWindowFormFromSearch(search: string): WindowForm {
  return new URLSearchParams(search).get('form') === 'mini' ? 'mini' : 'main'
}
