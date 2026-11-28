/**
 * 「新建歌单」弹窗的全局开关：侧栏「我的歌单」加号与首页的新建入口都在各自
 * 的组件树里，弹窗本体挂在 App 根部（蒙版 fixed 盖整个窗口），用这份极小
 * store 做跨层触发 —— 谁都能 open，不必层层传回调。
 */
import { create } from 'zustand'

interface PlaylistCreateState {
  open: boolean
  openCreate: () => void
  closeCreate: () => void
}

export const usePlaylistCreate = create<PlaylistCreateState>((set) => ({
  open: false,
  openCreate: () => set({ open: true }),
  closeCreate: () => set({ open: false })
}))
