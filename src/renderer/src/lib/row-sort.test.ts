import { describe, expect, it } from 'vitest'

import type { SongRow } from './dataset'
import { sec } from './format'
import type { LibraryRow } from './song-row'
import { sortSongs } from './row-sort'

type Row = Pick<SongRow, 't' | 'f' | 'd'> & Partial<SongRow>

let seq = 0
const row = (over: Partial<Row> = {}): LibraryRow => ({
  id: `r${++seq}`,
  t: '',
  r: '',
  b: '',
  cv: 'g1',
  f: '',
  d: '03:00',
  ...over
})

const titles = (rows: LibraryRow[]) => rows.map((r) => r.t)

describe('sortSongs · server 档位（与 SORT_SETS.server 一一对应）', () => {
  const rows = [
    row({ t: '旧歌', adAt: '2024-01-01T00:00:00Z', yr: 2024, d: '02:00' }),
    row({ t: '新歌', adAt: '2026-11-01T00:00:00Z', yr: 2026, d: '04:00' }),
    row({ t: '无时间', d: '05:00' }),
    row({ t: '去年', adAt: '2025-06-01T00:00:00Z', yr: 2025, d: '03:00' })
  ]

  it('档位 0（默认）：加入时间 早 → 晚，缺 added_at 的行沉底', () => {
    expect(titles(sortSongs(rows, 0))).toEqual(['旧歌', '去年', '新歌', '无时间'])
  })

  it('档位 1：加入时间 晚 → 早，缺 added_at 的行沉底', () => {
    expect(titles(sortSongs(rows, 1))).toEqual(['新歌', '去年', '旧歌', '无时间'])
  })

  it('档位 2：加入时间 新 → 旧（原「最新加入」档保留），缺 added_at 的行沉底', () => {
    expect(titles(sortSongs(rows, 2))).toEqual(['新歌', '去年', '旧歌', '无时间'])
  })

  it('档位 3：加入时间 旧 → 新（原「最早加入」档保留），缺 added_at 的行沉底', () => {
    expect(titles(sortSongs(rows, 3))).toEqual(['旧歌', '去年', '新歌', '无时间'])
  })

  it('档位 4：时长从长到短', () => {
    expect(titles(sortSongs(rows, 4))).toEqual(['无时间', '新歌', '去年', '旧歌'])
  })

  it('档位 5：年份从新到旧，无年份视为 0', () => {
    expect(titles(sortSongs(rows, 5))).toEqual(['新歌', '去年', '旧歌', '无时间'])
  })

  it('不改变入参数组（纯函数）', () => {
    const input = [
      row({ t: 'a', adAt: '2026-01-01T00:00:00Z' }),
      row({ t: 'b', adAt: '2025-01-01T00:00:00Z' })
    ]
    const copy = [...input]
    sortSongs(input, 0)
    expect(input).toEqual(copy)
  })

  it('sec：时长文案换算秒数', () => {
    expect(sec('03:00')).toBe(180)
    expect(sec('1:04:32')).toBe(3872)
    expect(sec('garbage')).toBeNaN()
  })
})
