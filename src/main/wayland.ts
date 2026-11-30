/**
 * 「这次跑的是不是原生 Wayland」—— 主进程里唯一一份平台事实。
 *
 * 为什么单独一个模块：这个判据现在有**三处**要用（启动时决定要不要关掉 Wayland 色彩管理、
 * 收起窗口时决定用 minimize 还是 hide、歌词窗决定菜单能不能上翻），而它原先写在
 * `index.ts` 里。`index.ts` 已经 import 了 `subtitle-window.ts`，反向 import 会成环，
 * 所以要独立成一个不依赖任何本应用模块的文件。
 *
 * ★ 它只读 `app.commandLine` 与环境变量，没有任何副作用 —— 在模块求值期调用也安全
 *   （`index.ts` 就是在顶层、`app ready` 之前用的）。
 */
import { app } from 'electron'

/**
 * 当前这份会话是**原生 Wayland** 吗。
 *
 * ★ Wayland **禁止客户端自己定位** —— `win.setPosition()` 是空操作（Electron 官方口径），
 *   实测那一路上 `getPosition()` 从头到尾只是最后一次 SetBounds 的缓存值，跟真位置无关。
 *   这一条决定了两件事：收起窗口只能用 minimize（hide→show 会被合成器当新窗口重摆），
 *   以及歌词窗的设置菜单**不能**靠「窗口向上长」上翻（见 shared/subtitle-menu-placement）。
 * ★ 判据以**命令行上的 ozone 开关优先**：`--ozone-platform=x11` 意味着「这次跑的是 XWayland」，
 *   窗口语义按 X11 算（能定位、能 hide→show 原位回来）。本应用自己的 SONGLOFT_OZONE=x11
 *   走的正是 `ozone-platform` 那条开关；e2e 是直接在命令行上给的这个开关。
 * ★ 其余靠会话变量：XDG_SESSION_TYPE 是桌面给的，WAYLAND_DISPLAY 兜底。
 */
export function usesNativeWayland(): boolean {
  if (process.platform !== 'linux') return false
  const forced = app.commandLine.getSwitchValue('ozone-platform')
  if (forced) return forced === 'wayland'
  return process.env.XDG_SESSION_TYPE === 'wayland' || Boolean(process.env.WAYLAND_DISPLAY)
}
