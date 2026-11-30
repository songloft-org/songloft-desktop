/**
 * 标题栏搜索的跨层状态。
 *
 * draft 是输入框里的实时文本（标题栏持有），query 是**已提交**的关键词（结果页持有）。
 * 两者刻意分开：输入过程中的每个字符都不该让结果页重新发请求；只有回车 / 点搜索
 * 调 submit() 才会把关键词推进 query，结果页随 query 变化拉一次数据。
 */
import { create } from 'zustand'

interface SearchState {
  draft: string
  query: string
  /**
   * 「把焦点送进搜索框」的请求序号（Ctrl+F 与标题栏那颗图标共用）。
   *
   * 输入框的展开 / 聚焦是 WinTopBar 自己的事（窄窗还要先展开），跨组件只能递一个信号；
   * 用递增序号而不是布尔，连按两次也能各触发一次。
   */
  focusRequest: number
  setDraft: (value: string) => void
  submit: () => boolean
  clear: () => void
  requestFocus: () => void
}

export const useSearch = create<SearchState>((set, get) => ({
  draft: '',
  query: '',
  focusRequest: 0,
  setDraft: (value) => set({ draft: value }),
  submit: () => {
    const keyword = get().draft.trim()
    if (!keyword) return false
    set({ draft: keyword, query: keyword })
    return true
  },
  clear: () => set({ draft: '', query: '' }),
  requestFocus: () => set((state) => ({ focusRequest: state.focusRequest + 1 }))
}))
