import { describe, expect, it } from 'vitest'

import type { Song } from '@shared/types'

import {
  HOME_FAVORITE_LIMIT,
  HOME_RECENT_ADDED_CANDIDATES,
  HOME_RECENT_ALBUM_LIMIT,
  favoritesQuery,
  pickRecentAlbums,
  recentAddedQuery
} from './home-feeds'

function song(id: number, album: string, title = `song-${id}`): Song {
  return { id, title, album } as Song
}

describe('首页取数口径', () => {
  it('收藏请求条数与展示条数一致', () => {
    expect(favoritesQuery()).toEqual({ limit: 10 })
    expect(HOME_FAVORITE_LIMIT).toBe(10)
  })

  it('最近加入使用有界候选，仍按加入时间倒序', () => {
    expect(recentAddedQuery()).toEqual({ sort: 'added_at', order: 'desc', limit: 30 })
    expect(HOME_RECENT_ADDED_CANDIDATES).toBe(30)
    expect(HOME_RECENT_ADDED_CANDIDATES).toBeLessThan(50)
  })
})

describe('最近加入的专辑去重', () => {
  it('同一专辑只留第一首，顺序沿用候选顺序', () => {
    const picked = pickRecentAlbums([song(1, 'A'), song(2, 'A'), song(3, 'B'), song(4, 'C')])
    expect(picked.map((s) => s.id)).toEqual([1, 3, 4])
  })

  it('最多 6 张，超出候选直接截断', () => {
    const songs = Array.from({ length: 30 }, (_, i) => song(i + 1, `A${i}`))
    const picked = pickRecentAlbums(songs)
    expect(picked).toHaveLength(HOME_RECENT_ALBUM_LIMIT)
    expect(picked.map((s) => s.id)).toEqual([1, 2, 3, 4, 5, 6])
  })

  it('无专辑信息的歌用歌名自己占一张卡', () => {
    const picked = pickRecentAlbums([
      song(1, '', '夜航星'),
      song(2, '', '夜航星'),
      song(3, '', '山海')
    ])
    expect(picked.map((s) => s.id)).toEqual([1, 3])
  })

  it('候选不足 6 张时如实返回已有结果，不制造空卡', () => {
    expect(pickRecentAlbums([song(1, 'A'), song(2, 'A')]).map((s) => s.id)).toEqual([1])
    expect(pickRecentAlbums([])).toEqual([])
  })

  it('30 首候选在常见专辑长度下足以凑满 6 张', () => {
    // 每张专辑 5 首 → 30 首候选正好 6 张
    const songs = Array.from({ length: 30 }, (_, i) => song(i + 1, `A${Math.floor(i / 5)}`))
    expect(pickRecentAlbums(songs)).toHaveLength(6)
  })
})
