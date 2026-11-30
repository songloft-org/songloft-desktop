/**
 * 元数据缺口判定 / 补齐的单测。
 *
 * 这里钉的是三件在真机上很难「看一眼就发现」的事：
 *   1. 「有值」与「空值」的判据必须一致 —— 判错了就会一边显示「未知歌手」、
 *      一边认为信息齐全而不去补齐（或反过来，每次都白问一遍服务端）；
 *   2. 补齐**只填空缺、不覆盖**已有字段；
 *   3. 封面 / 标题的降级顺序（后端封面 → 原始音源封面 → 占位；标题 → 文件名 → 人话）。
 */

import { describe, expect, it } from 'vitest'

import type { Song } from './types'
import {
  fallbackTitle,
  findMetadataGaps,
  mergeMetadata,
  mergeRemoteSongMeta,
  mergeSongKeepFilled,
  metaQueryFromSong,
  songCoverUrl
} from './metadata'

/** 造一个「信息齐全」的远程歌曲；用例只改自己关心的那几项 */
function song(overrides: Partial<Song> = {}): Song {
  return {
    id: 1,
    type: 'remote',
    title: '标题',
    artist: '歌手',
    album: '专辑',
    year: 2020,
    genre: '流行',
    language: 'zh',
    style: null,
    duration: 200,
    file_path: '/music/a.flac',
    url: '/api/v1/songs/1/play',
    cover_url: '/api/v1/songs/1/cover',
    lyric_url: '/api/v1/songs/1/lyric-file',
    lyric_remote_url: null,
    file_size: 1024,
    format: 'flac',
    bit_rate: 900,
    sample_rate: 44100,
    source_url: null,
    source_cover_url: null,
    is_live: false,
    is_video: false,
    added_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides
  }
}

describe('findMetadataGaps', () => {
  it('信息齐全时不报缺口（不该为此发网络查询）', () => {
    expect(findMetadataGaps(song()).any).toBe(false)
  })

  it('空白串与 null 一视同仁', () => {
    const gaps = findMetadataGaps(song({ title: '   ', artist: null, album: '' }))
    expect(gaps).toMatchObject({ title: true, artist: true, album: true, any: true })
  })

  it('两个封面字段都空才算缺封面', () => {
    // 只有后端封面时不算缺
    expect(findMetadataGaps(song({ source_cover_url: null })).cover).toBe(false)
    // 只有原始音源封面时也不算缺（渲染会退到它，见 songCoverUrl）
    expect(
      findMetadataGaps(song({ cover_url: null, source_cover_url: 'http://x/c.jpg' })).cover
    ).toBe(false)
    expect(findMetadataGaps(song({ cover_url: null, source_cover_url: null })).cover).toBe(true)
  })

  it('客户端本地文件不判歌词缺口（歌词就在音频文件里，由本地补全管线负责）', () => {
    const local = song({ id: -7, type: 'local', lyric_url: null, lyric_remote_url: null })
    expect(findMetadataGaps(local).lyric).toBe(false)
    expect(findMetadataGaps(local).any).toBe(false)
  })

  it('服务器的本地档缺歌词来源也算缺（客户端远程补全要顶上）', () => {
    const serverLocal = song({ type: 'local', lyric_url: null, lyric_remote_url: null })
    expect(findMetadataGaps(serverLocal).lyric).toBe(true)
    expect(findMetadataGaps(serverLocal).any).toBe(true)
  })

  it('网络歌曲没有歌词来源才算缺', () => {
    expect(findMetadataGaps(song({ lyric_url: null })).lyric).toBe(true)
    // 只有 lyric_remote_url 也算有来源
    expect(
      findMetadataGaps(song({ lyric_url: null, lyric_remote_url: 'http://x/l.lrc' })).lyric
    ).toBe(false)
  })

  it('技术元数据只对网络歌曲判缺（本地歌曲是扫描时探测出来的）', () => {
    expect(findMetadataGaps(song({ duration: 0, bit_rate: 0 })).technical).toBe(true)
    expect(
      findMetadataGaps(
        song({ type: 'local', duration: 0, bit_rate: 0, sample_rate: 0, format: null })
      ).technical
    ).toBe(false)
  })
})

describe('mergeMetadata', () => {
  it('只补空缺，不覆盖已有字段', () => {
    const current = song({ id: 7, title: '手动改过的标题', artist: null, duration: 0 })
    const fresh = song({ id: 7, title: '服务端标题', artist: '服务端歌手', duration: 240 })

    const merged = mergeMetadata(current, fresh)
    expect(merged.title).toBe('手动改过的标题')
    expect(merged.artist).toBe('服务端歌手')
    expect(merged.duration).toBe(240)
  })

  it('什么都没补到时返回原对象（引用不变）', () => {
    const current = song({ id: 7 })
    const merged = mergeMetadata(current, song({ id: 7, title: '另一个标题' }))
    expect(merged).toBe(current)
  })

  it('服务端给的空值不会把有值的那份擦掉', () => {
    const current = song({ id: 7, cover_url: '/api/v1/songs/7/cover' })
    const merged = mergeMetadata(
      current,
      song({ id: 7, cover_url: null, updated_at: '2026-02-02' })
    )
    expect(merged).toBe(current)
  })

  it('真的补到了字段才采用新的 updated_at（它是各处缓存的键）', () => {
    const current = song({ id: 7, artist: null, updated_at: '2026-01-01T00:00:00Z' })
    const merged = mergeMetadata(
      current,
      song({ id: 7, artist: '甲', updated_at: '2026-02-02T00:00:00Z' })
    )
    expect(merged.updated_at).toBe('2026-02-02T00:00:00Z')

    // 没补到 → 连 updated_at 都不动
    const untouched = mergeMetadata(
      current,
      song({ id: 7, artist: null, updated_at: '2026-03-03' })
    )
    expect(untouched.updated_at).toBe('2026-01-01T00:00:00Z')
  })

  it('id 不一致时原样返回（防串歌）', () => {
    const current = song({ id: 7 })
    expect(mergeMetadata(current, song({ id: 8 }))).toBe(current)
  })
})

describe('mergeSongKeepFilled', () => {
  it('没有旧记录时原样返回（引用不变）', () => {
    const incoming = song({ id: 7, cover_url: null })
    expect(mergeSongKeepFilled(incoming, undefined)).toBe(incoming)
  })

  it('id 不一致时原样返回（防串歌）', () => {
    const incoming = song({ id: 7 })
    expect(mergeSongKeepFilled(incoming, song({ id: 8, cover_url: 'http://x/a.jpg' }))).toBe(
      incoming
    )
  })

  it('incoming 留空的字段保留旧记录里的值（客户端补齐的封面不被服务器副本擦掉）', () => {
    const stored = song({ id: 7, cover_url: 'http://itunes/a.jpg', artist: '远程歌手' })
    const incoming = song({ id: 7, cover_url: null, artist: null })
    const merged = mergeSongKeepFilled(incoming, stored)
    expect(merged.cover_url).toBe('http://itunes/a.jpg')
    expect(merged.artist).toBe('远程歌手')
  })

  it('incoming 有值的字段照常以它为准（服务器的更新要能传播）', () => {
    const stored = song({ id: 7, cover_url: 'http://itunes/a.jpg' })
    const incoming = song({ id: 7, cover_url: '/api/v1/songs/7/cover', artist: '服务器新歌手' })
    const merged = mergeSongKeepFilled(incoming, stored)
    expect(merged.cover_url).toBe('/api/v1/songs/7/cover')
    expect(merged.artist).toBe('服务器新歌手')
  })

  it('什么都没保留时返回 incoming 本身（引用稳定）', () => {
    const incoming = song({ id: 7 })
    expect(mergeSongKeepFilled(incoming, song({ id: 7 }))).toBe(incoming)
  })

  it('updated_at 恒取 incoming 的（缓存键跟着服务器版本走）', () => {
    const stored = song({ id: 7, cover_url: 'http://itunes/a.jpg', updated_at: '2026-01-01' })
    const incoming = song({ id: 7, cover_url: null, updated_at: '2026-02-02' })
    expect(mergeSongKeepFilled(incoming, stored).updated_at).toBe('2026-02-02')
  })

  it('数字字段 incoming 为零值时保留旧记录的', () => {
    const stored = song({ id: 7, duration: 240 })
    const incoming = song({ id: 7, duration: 0 })
    expect(mergeSongKeepFilled(incoming, stored).duration).toBe(240)
  })
})

describe('songCoverUrl', () => {
  it('后端封面优先，缺失时退到原始音源封面', () => {
    expect(songCoverUrl(song({ cover_url: '/c1', source_cover_url: 'http://x/c2' }))).toBe('/c1')
    expect(songCoverUrl(song({ cover_url: null, source_cover_url: 'http://x/c2' }))).toBe(
      'http://x/c2'
    )
    expect(songCoverUrl(song({ cover_url: '', source_cover_url: '  ' }))).toBe('')
    expect(songCoverUrl(null)).toBe('')
  })
})

describe('fallbackTitle', () => {
  it('有标题就用标题', () => {
    expect(fallbackTitle(song({ title: '标题' }))).toBe('标题')
  })

  it('没有标题时用文件名（去掉扩展名与目录）', () => {
    expect(fallbackTitle(song({ title: '', file_path: '/music/01. 某首歌.flac' }))).toBe(
      '01. 某首歌'
    )
    expect(fallbackTitle(song({ title: '  ', file_path: 'C:\\music\\track.mp3' }))).toBe('track')
  })

  it('连文件名都没有时给一句人话', () => {
    expect(fallbackTitle(song({ title: '', file_path: null }))).toBe('未知歌曲')
    expect(fallbackTitle(null)).toBe('未在播放')
  })
})

describe('metaQueryFromSong', () => {
  it('字段齐全时按标签组查询键（与本地模式同一套 queryForMeta）', () => {
    expect(metaQueryFromSong(song())).toEqual({
      title: '标题',
      artist: '歌手',
      album: '专辑',
      duration: 200
    })
  })

  it('标题缺失退到文件名，艺人缺失退到「艺人 - 标题」的拆分', () => {
    const query = metaQueryFromSong(
      song({ title: '', artist: null, album: null, file_path: '/music/周杰伦 - 夜曲.flac' })
    )
    expect(query).toEqual({ title: '夜曲', artist: '周杰伦', album: null, duration: 200 })
  })

  it('查询键不合格（无艺人/专辑且文件名拆不开）时不联网', () => {
    expect(
      metaQueryFromSong(
        song({ title: '', artist: null, album: null, file_path: '/music/track01.mp3' })
      )
    ).toBeNull()
  })

  it('时长为零时不夹带时长', () => {
    const query = metaQueryFromSong(song({ duration: 0 }))
    expect(query).toEqual({ title: '标题', artist: '歌手', album: '专辑', duration: null })
  })
})

describe('mergeRemoteSongMeta', () => {
  const online = {
    title: '远程标题',
    artist: '远程歌手',
    album: '远程专辑',
    artworkUrl: 'https://example.test/art.jpg',
    lyrics: '歌词文本'
  }

  it('只补缺字段，服务器已有的（含封面）不动', () => {
    const current = song({ title: '服务器标题', artist: null, album: null })
    const merged = mergeRemoteSongMeta(current, online)
    expect(merged).not.toBeNull()
    expect(merged!.title).toBe('服务器标题')
    expect(merged!.artist).toBe('远程歌手')
    expect(merged!.album).toBe('远程专辑')
    // 服务器已有封面：远程封面不进来
    expect(merged!.cover_url).toBe('/api/v1/songs/1/cover')
    // 远程补全不动 updated_at（它是各处缓存的键）
    expect(merged!.updated_at).toBe(current.updated_at)
  })

  it('两层封面都空时才补远程封面', () => {
    const merged = mergeRemoteSongMeta(song({ cover_url: null, source_cover_url: null }), online)
    expect(merged!.cover_url).toBe('https://example.test/art.jpg')
    // 只有原始音源封面时也不算缺（渲染会退到它，见 songCoverUrl）：不补，也就什么都不变
    expect(
      mergeRemoteSongMeta(song({ cover_url: null, source_cover_url: 'http://x/c.jpg' }), online)
    ).toBeNull()
  })

  it('远程给的占位词不会顶进来', () => {
    const merged = mergeRemoteSongMeta(song({ title: '' }), {
      ...online,
      title: '未知',
      artist: null,
      album: null,
      artworkUrl: null
    })
    expect(merged).toBeNull()
  })

  it('远程什么都没给 / 没补到时返回 null（引用稳定）', () => {
    const current = song()
    expect(mergeRemoteSongMeta(current, null)).toBeNull()
    expect(
      mergeRemoteSongMeta(current, {
        title: null,
        artist: null,
        album: null,
        artworkUrl: null,
        lyrics: null
      })
    ).toBeNull()
    // 信息齐全的歌远程什么都不用补
    expect(mergeRemoteSongMeta(current, online)).toBeNull()
  })
})
