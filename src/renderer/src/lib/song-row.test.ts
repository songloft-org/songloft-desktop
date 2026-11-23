/**
 * song-row 映射层的单测：后端 Song → 曲库 UI 行。
 *
 * 后端字段是可空的（artist/album/format 都可能是 null），映射必须兜底成
 * 界面说得过去的样子 —— 曲库 UI 是原型的 1:1 移植，行字段一律是短名。
 */

import { describe, expect, it } from 'vitest'

import type { Song } from '@shared/types'

import { radioToRow, rowAddedAt, rowDuration, rowFormat, songToRow } from './song-row'

/** 只填被测字段；没填的字段按后端可空口径留 null/0 */
function song(patch: Partial<Song>): Song {
  return {
    id: 42,
    type: 'local',
    title: '夜航星',
    artist: '不才',
    album: '夜航星',
    year: 2020,
    genre: null,
    language: null,
    style: null,
    duration: 272,
    file_path: 'music/夜航星.flac',
    url: null,
    cover_url: null,
    lyric_url: null,
    lyric_remote_url: null,
    file_size: 0,
    format: 'FLAC',
    bit_rate: 961,
    sample_rate: 48000,
    source_url: null,
    source_cover_url: null,
    is_live: false,
    is_video: false,
    added_at: '2026-11-21T08:12:00+08:00',
    updated_at: '2026-11-21T08:12:00+08:00',
    ...patch
  }
}

describe('rowDuration', () => {
  it('分钟补零对齐设计稿（04:32）', () => {
    expect(rowDuration(272)).toBe('04:32')
  })
  it('超过一小时保留时位', () => {
    expect(rowDuration(3872)).toBe('1:04:32')
  })
  it('未知时长回退 --:--', () => {
    expect(rowDuration(0)).toBe('--:--')
  })
})

describe('rowFormat', () => {
  it('format + bit_rate → MP3 320k', () => {
    expect(rowFormat({ format: 'MP3', bit_rate: 320, is_live: false })).toBe('MP3 320k')
  })
  it('误发 bps 时兜底换算成 kbps', () => {
    expect(rowFormat({ format: 'MP3', bit_rate: 320_000, is_live: false })).toBe('MP3 320k')
  })
  it('无码率只留容器格式', () => {
    expect(rowFormat({ format: 'APE', bit_rate: 0, is_live: false })).toBe('APE')
  })
  it('无格式返回空串', () => {
    expect(rowFormat({ format: null, bit_rate: 320, is_live: false })).toBe('')
  })
  it('直播流直接用流格式', () => {
    expect(rowFormat({ format: 'AAC', bit_rate: 0, is_live: true })).toBe('AAC')
  })
})

describe('rowAddedAt', () => {
  it('ISO → 本地时区 YYYY-MM-DD HH:mm', () => {
    expect(rowAddedAt('2026-11-21T08:12:00+08:00')).toBe('2026-11-21 08:12')
  })
  it('解析失败返回 undefined', () => {
    expect(rowAddedAt('不是时间')).toBeUndefined()
  })
})

describe('songToRow', () => {
  it('常规字段映射', () => {
    const row = songToRow(song({}))
    expect(row).toMatchObject({
      id: '42',
      t: '夜航星',
      r: '不才',
      b: '夜航星',
      f: 'FLAC 961k',
      d: '04:32',
      src: 'loc',
      p: 'music/夜航星.flac',
      pt: '2026-11-21 08:12'
    })
  })

  it('可空字段兜底成空串，不给界面留 null', () => {
    const row = songToRow(song({ artist: null, album: null, genre: null }))
    expect(row.r).toBe('')
    expect(row.b).toBe('')
    expect(row.gen).toBeUndefined()
  })

  it('remote 类型 → 网络来源', () => {
    expect(songToRow(song({ type: 'remote' })).src).toBe('net')
  })

  it('cv 散列稳定：同一条目两次映射同色', () => {
    expect(songToRow(song({})).cv).toBe(songToRow(song({})).cv)
  })

  it('cover_url 存原始值；没有就用源站封面，两者皆无则不带上', () => {
    expect(songToRow(song({ cover_url: '/api/v1/songs/42/cover' })).cvUrl).toBe(
      '/api/v1/songs/42/cover'
    )
    expect(
      songToRow(song({ cover_url: null, source_cover_url: 'https://cdn.example/c.jpg' })).cvUrl
    ).toBe('https://cdn.example/c.jpg')
    expect(songToRow(song({})).cvUrl).toBeUndefined()
  })

  it('后端没有隐藏标记，行上不造假徽章', () => {
    expect(songToRow(song({})).hid).toBeUndefined()
  })
})

describe('radioToRow', () => {
  it('电台字段映射（n/url/fmt/br/live）', () => {
    const row = radioToRow(
      song({
        type: 'radio',
        title: '城市之声',
        format: 'AAC',
        bit_rate: 128,
        is_live: true,
        source_url: 'https://example.com/stream',
        url: 'songloft-media://42'
      })
    )
    expect(row).toMatchObject({
      n: '城市之声',
      url: 'https://example.com/stream',
      fmt: 'AAC',
      br: 128,
      live: true
    })
  })
})
