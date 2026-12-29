/**
 * songQuery 的序列化契约单测。
 *
 * 重点钉住 **type 的多值组合**：后端 `/songs` 的 type 参数支持
 * `local、remote、radio 的逗号分隔组合`（swagger 明文），曲库「服务器 · 全部」
 * 档靠 `local,remote` 排掉电台 —— 序列化错了这一档就会混进电台或漏掉一半曲库。
 */

import { describe, expect, it } from 'vitest'

import type { ApiClient } from './client'
import { getAllPlaylistSongs, songQuery } from './endpoints'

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

  it('游标分页：空 after（第一页）与 include_total 都不能被 truthy 判断吞掉', () => {
    expect(songQuery({ after: '', include_total: true })).toMatchObject({
      after: '',
      include_total: 'true'
    })
    expect(songQuery({ after: '2026-12-01T10:00:00Z,17' }).after).toBe('2026-12-01T10:00:00Z,17')
    expect(songQuery({ include_total: false }).include_total).toBe('false')
    expect(songQuery({}).after).toBeUndefined()
    expect(songQuery({}).include_total).toBeUndefined()
  })
})

describe('getAllPlaylistSongs', () => {
  it('按 offset 续页，直到取够 total（946 首 = 500 + 446）', async () => {
    const calls: Array<Record<string, unknown>> = []
    const all = Array.from({ length: 946 }, (_, i) => ({ id: i + 1 }))
    const client = {
      request: async (_path: string, options?: { query?: Record<string, unknown> }) => {
        const q = options?.query ?? {}
        calls.push(q)
        const offset = Number(q.offset ?? 0)
        const limit = Number(q.limit ?? 200)
        return { songs: all.slice(offset, offset + limit), total: all.length }
      }
    } as unknown as ApiClient

    const songs = await getAllPlaylistSongs(client, 7)

    expect(songs.map((s) => s.id)).toEqual(all.map((s) => s.id))
    expect(calls).toHaveLength(2)
    expect(calls[0]).toMatchObject({ limit: 500, offset: 0 })
    expect(calls[1]).toMatchObject({ limit: 500, offset: 500 })
  })

  it('后端 total 报 0 但首页有歌时只取一页，不死循环', async () => {
    let count = 0
    const client = {
      request: async () => {
        count += 1
        return { songs: [{ id: 1 }], total: 0 }
      }
    } as unknown as ApiClient

    const songs = await getAllPlaylistSongs(client, 7)

    expect(songs.map((s) => s.id)).toEqual([1])
    expect(count).toBe(1)
  })
})
