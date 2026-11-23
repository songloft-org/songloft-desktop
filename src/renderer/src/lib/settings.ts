/**
 * 设置页的数据类型。
 *
 * ★ 真正的值由主进程 config.json 持有（见 shared/ipc.ts 的 ClientUiSettings）。
 *   这里只做一次转出，让原型组件 continue 用 `Settings` / `DEFAULT_SETTINGS` 这两个名字，
 *   避免 UI 与持久化层各存一份类型、改一处漏一处。
 */
export { DEFAULT_UI_SETTINGS as DEFAULT_SETTINGS } from '@shared/ipc'
export type { ClientUiSettings as Settings } from '@shared/ipc'
