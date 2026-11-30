import { describe, expect, it } from 'vitest'

import { getLocalLyric, setLocalLyric } from './local-lyrics'

describe('本地歌词中转站', () => {
  it('没存过的 id 返回 null', () => {
    expect(getLocalLyric(-90001)).toBeNull()
  })

  it('存进去的 LRC 文本按 id 读回来', () => {
    setLocalLyric(-90002, '[00:01.00]第一句')
    expect(getLocalLyric(-90002)).toBe('[00:01.00]第一句')
  })

  it('空白文本不算歌词，不会覆盖已有内容', () => {
    setLocalLyric(-90003, '[00:01.00]原词')
    setLocalLyric(-90003, '   \n  ')
    setLocalLyric(-90003, null)
    setLocalLyric(-90003, undefined)
    expect(getLocalLyric(-90003)).toBe('[00:01.00]原词')
  })

  it('空文本也不会凭空造出一条记录', () => {
    setLocalLyric(-90004, '')
    expect(getLocalLyric(-90004)).toBeNull()
  })
})
