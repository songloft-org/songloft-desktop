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
  setDraft: (value: string) => void
  submit: () => boolean
  clear: () => void
}

export const useSearch = create<SearchState>((set, get) => ({
  draft: '',
  query: '',
  setDraft: (value) => set({ draft: value }),
  submit: () => {
    const keyword = get().draft.trim()
    if (!keyword) return false
    set({ draft: keyword, query: keyword })
    return true
  },
  clear: () => set({ draft: '', query: '' })
}))
