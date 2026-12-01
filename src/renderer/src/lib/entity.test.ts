import { describe, expect, it } from 'vitest'

import type { Song } from '@shared/types'

import type { LibraryRow } from './song-row'
import {
  albumGroups,
  albumTracks,
  artistTracks,
  compareTracks,
  durationText,
  ENTITY_SORTS,
  leadingTrackNo,
  orderSongsByRows,
  sortEntityRows,
  totalDuration,
  trackNo,
  truncatedNote,
  UNKNOWN_ALBUM
} from './entity'

let seq = 0
/** 只填测试关心的字段，其余给一份能跑通的默认值（后端 Song 的完整形状不影响纯逻辑） */
const song = (over: Partial<Song> = {}): Song => ({
  id: ++seq,
  type: 'local',
  title: `歌 ${seq}`,
  artist: '某歌手',
  album: '某专辑',
  year: 0,
  genre: null,
  language: null,
  style: null,
  duration: 180,
  file_path: null,
  url: null,
  cover_url: null,
  lyric_url: null,
  lyric_remote_url: null,
  file_size: 0,
  format: null,
  bit_rate: 0,
  sample_rate: 0,
  source_url: null,
  source_cover_url: null,
  is_live: false,
  is_video: false,
  added_at: '',
  updated_at: '',
  ...over
})

describe('leadingTrackNo · 只认前导数字 + 分隔符', () => {
  it('常见写法都认', () => {
    expect(leadingTrackNo('01 - 开场')).toBe(1)
    expect(leadingTrackNo('2.雨')).toBe(2)
    expect(leadingTrackNo('3) 独白')).toBe(3)
    expect(leadingTrackNo('04_尾声')).toBe(4)
    expect(leadingTrackNo('  12 深海')).toBe(12)
  })

  it('没有号 / 号不在开头 / 0 号都给 null', () => {
    expect(leadingTrackNo('开场')).toBeNull()
    expect(leadingTrackNo('Live 01')).toBeNull()
    expect(leadingTrackNo('0 - 前奏')).toBeNull()
    expect(leadingTrackNo('')).toBeNull()
    expect(leadingTrackNo('2024 年度')).toBeNull()
  })
})

describe('trackNo · 标题优先，文件名兜底', () => {
  it('标题没有号时看文件名（去目录去扩展名）', () => {
    expect(trackNo(song({ title: '开场', file_path: '/music/专辑/05 - 开场.flac' }))).toBe(5)
  })

  it('标题有号就以标题为准', () => {
    expect(trackNo(song({ title: '02 - 开场', file_path: '/music/01 - 开场.flac' }))).toBe(2)
  })

  it('两处都没有号给 null', () => {
    expect(trackNo(song({ title: '开场', file_path: '/music/开场.flac' }))).toBeNull()
  })
})

describe('compareTracks · 有号在前，同号/无号按标题', () => {
  it('按号升序', () => {
    const list = [song({ title: '10 - c' }), song({ title: '2 - a' }), song({ title: '1 - b' })]
    expect(albumTracks(list).map((s) => s.title)).toEqual(['1 - b', '2 - a', '10 - c'])
  })

  it('只有一边有号时有号的在前', () => {
    expect(compareTracks(song({ title: '3 - x' }), song({ title: '无号' }))).toBeLessThan(0)
    expect(compareTracks(song({ title: '无号' }), song({ title: '3 - x' }))).toBeGreaterThan(0)
  })

  it('都没号按标题（稳定兜底）', () => {
    expect(compareTracks(song({ title: 'B' }), song({ title: 'A' }))).toBeGreaterThan(0)
  })
})

describe('albumGroups · 归组与摘要', () => {
  it('同专辑名归并，组内排好序，封面取首个可用的', () => {
    const groups = albumGroups([
      song({ album: '甲', title: '2 - 后', cover_url: null }),
      song({ album: '甲', title: '1 - 前', cover_url: '/c.jpg' }),
      song({ album: '乙', title: '只有一首', year: 2024 })
    ])
    expect(groups.map((g) => g.label)).toEqual(['乙', '甲'])
    const first = groups.find((g) => g.label === '甲')!
    expect(first.count).toBe(2)
    expect(first.songs.map((s) => s.title)).toEqual(['1 - 前', '2 - 后'])
    expect(first.coverUrl).toBe('/c.jpg')
    expect(first.duration).toBe(360)
  })

  it('空专辑名落到「未知专辑」，导航仍用空串', () => {
    const groups = albumGroups([song({ album: null, title: '散曲' })])
    expect(groups).toHaveLength(1)
    expect(groups[0].name).toBe('')
    expect(groups[0].label).toBe(UNKNOWN_ALBUM)
    expect(groups[0].grad).toMatch(/^g[1-4]$/)
  })

  it('有年份的排前面（年份倒序）', () => {
    const groups = albumGroups([
      song({ album: '旧', year: 2001 }),
      song({ album: '新', year: 2020 }),
      song({ album: '没年份', year: 0 })
    ])
    expect(groups.map((g) => g.label)).toEqual(['新', '旧', '没年份'])
  })
})

describe('artistTracks · 先按专辑（新在前），同专辑按音轨', () => {
  it('跨专辑顺序与专辑横带一致', () => {
    const list = [
      song({ album: '旧', year: 2001, title: '2 - b' }),
      song({ album: '新', year: 2020, title: '2 - b' }),
      song({ album: '新', year: 2020, title: '1 - a' })
    ]
    expect(artistTracks(list).map((s) => `${s.album}/${s.title}`)).toEqual([
      '新/1 - a',
      '新/2 - b',
      '旧/2 - b'
    ])
  })
})

describe('时长与截断文案', () => {
  it('totalDuration 只认秒数，缺失按 0', () => {
    expect(totalDuration([song({ duration: 100 }), song({ duration: 0 })])).toBe(100)
  })

  it('durationText 三档', () => {
    expect(durationText(0)).toBe('0 分钟')
    expect(durationText(20)).toBe('1 分钟')
    expect(durationText(12 * 60)).toBe('12 分钟')
    expect(durationText(3600 + 12 * 60)).toBe('1 小时 12 分')
    expect(durationText(2 * 3600)).toBe('2 小时')
  })

  it('truncatedNote 只在真的截断时给文案', () => {
    expect(truncatedNote(10, 2000)).toBe('')
    expect(truncatedNote(2000, 2000)).toBe('')
    expect(truncatedNote(2345, 2000)).toBe('仅显示前 2000 首（共 2345 首）')
    expect(truncatedNote(10, 0)).toBe('')
  })
})

describe('sortEntityRows · 六档（0 = 音轨顺序）', () => {
  let rid = 0
  const row = (over: Partial<LibraryRow> = {}): LibraryRow => ({
    id: `r${++rid}`,
    t: '',
    r: '',
    b: '',
    cv: 'g1',
    f: '',
    d: '03:00',
    ...over
  })
  const rows = [
    row({ id: 'a', t: 'Gamma', r: '乙歌手', b: '乙专辑', d: '05:00', yr: 2019 }),
    row({ id: 'b', t: 'Alpha', r: '丙歌手', b: '甲专辑', d: '02:00', yr: 2024 }),
    row({ id: 'c', t: 'Beta', r: '甲歌手', b: '丙专辑', d: '04:00', yr: 2021 })
  ]
  const titles = (list: LibraryRow[]) => list.map((item) => item.t)

  it('默认档（0）原样返回，不改变入参顺序', () => {
    const before = titles(rows)
    expect(sortEntityRows(rows, 0)).toBe(rows)
    expect(titles(rows)).toEqual(before)
  })

  it('名称档真的重排，且不动入参数组', () => {
    expect(titles(sortEntityRows(rows, 1))).toEqual(['Alpha', 'Beta', 'Gamma'])
    expect(titles(rows)).toEqual(['Gamma', 'Alpha', 'Beta'])
  })

  it('越界档不崩：负数按默认、超大值夹到最后一档（年份 新 → 旧）', () => {
    expect(sortEntityRows(rows, -3)).toBe(rows)
    expect(titles(sortEntityRows(rows, 99))).toEqual(['Alpha', 'Beta', 'Gamma'])
  })

  it('档位文案覆盖六档（0 是音轨顺序）', () => {
    expect(ENTITY_SORTS).toHaveLength(6)
    expect(ENTITY_SORTS[0][0]).toBe('音轨顺序')
  })
})

describe('orderSongsByRows · 播放顺序跟随列表', () => {
  it('按展示行顺序回排；查不到的行跳过', () => {
    const songs = [song({ id: 1, title: '一' }), song({ id: 2, title: '二' })]
    const ordered = orderSongsByRows(songs, [{ id: '2' }, { id: '404' }, { id: '1' }])
    expect(ordered.map((item) => item.title)).toEqual(['二', '一'])
  })
})
