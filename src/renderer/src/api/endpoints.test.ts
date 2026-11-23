/**
 * songQuery 的序列化契约单测。
 *
 * 重点钉住 **type 的多值组合**：后端 `/songs` 的 type 参数支持
 * `local、remote、radio 的逗号分隔组合`（swagger 明文），曲库「服务器 · 全部」
 * 档靠 `local,remote` 排掉电台 —— 序列化错了这一档就会混进电台或漏掉一半曲库。
 */

import { describe, expect, it } from 'vitest'

import { songQuery } from './endpoints'

describe('songQuery', () => {
  it('type 数组 → 逗号组合透传', () => {
    expect(songQuery({ type: ['local', 'remote'] }).type).toBe('local,remote')
  })

  it('type 单值原样透传', () => {
    expect(songQuery({ type: 'radio' }).type).toBe('radio')
  })

  it("type 为 'all' 或缺省时不带 type 参数（后端视为全部类型）", () => {
    expect(songQuery({ type: 'all' }).type).toBeUndefined()
    expect(songQuery({}).type).toBeUndefined()
  })

  it('type 为空数组时同样不带 type 参数', () => {
    expect(songQuery({ type: [] }).type).toBeUndefined()
  })

  it('其余查询字段照常透传', () => {
    const q = songQuery({
      keyword: '夜航',
      sort: 'title',
      order: 'asc',
      limit: 30,
      offset: 60,
      exclude_playlist_labels: 'none'
    })
    expect(q).toMatchObject({
      keyword: '夜航',
      sort: 'title',
      order: 'asc',
      limit: 30,
      offset: 60,
      exclude_playlist_labels: 'none'
    })
  })

  it("'none' 的 exclude_playlist_labels 有语义，不能被 truthy 判断吞掉", () => {
    expect(songQuery({ exclude_playlist_labels: 'none' }).exclude_playlist_labels).toBe('none')
  })
})
