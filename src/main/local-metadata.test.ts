/**
 * 本地元数据的纯函数单测：不碰文件系统，只验证「标签怎么折成我们的字段」。
 * 真正读文件和同名附带文件那部分由 IPC 入口的调用方兜底（失败返回 null）。
 */

import { describe, expect, it } from 'vitest'

import type { IAudioMetadata, ILyricsTag } from 'music-metadata'

import { localDataUrl, lyricsFromTags, sidecarNamesFor, tagsToMeta } from './local-metadata'

describe('localDataUrl', () => {
  it('图片字节转成 data URL，非图片与空数据不给', () => {
    expect(localDataUrl('image/jpeg', new Uint8Array([1, 2, 3]))).toBe(
      'data:image/jpeg;base64,AQID'
    )
    expect(localDataUrl('audio/mpeg', new Uint8Array([1]))).toBeNull()
    expect(localDataUrl('image/png', new Uint8Array())).toBeNull()
  })

  it('超过 2MB 的封面不塞进 IPC', () => {
    expect(localDataUrl('image/png', new Uint8Array(2 * 1024 * 1024 + 1))).toBeNull()
  })
})

describe('lyricsFromTags', () => {
  it('普通歌词帧优先', () => {
    const tags = [
      { text: '[00:01.00]第一句', syncText: [] },
      { text: '[00:02.00]第二句', syncText: [] }
    ] as unknown as ILyricsTag[]
    expect(lyricsFromTags(tags)).toBe('[00:01.00]第一句')
  })

  it('没有普通文本时把同步帧折成 LRC 行', () => {
    const tags = [
      {
        syncText: [
          { text: '第一句', timestamp: 1000 },
          { text: '第二句', timestamp: 61_230 }
        ]
      }
    ] as unknown as ILyricsTag[]
    expect(lyricsFromTags(tags)).toBe('[00:01.00]第一句\n[01:01.23]第二句')
  })

  it('没有歌词帧就是 null', () => {
    expect(lyricsFromTags(undefined)).toBeNull()
    expect(lyricsFromTags([])).toBeNull()
    expect(lyricsFromTags([{ syncText: [] } as unknown as ILyricsTag])).toBeNull()
  })
})

describe('tagsToMeta', () => {
  it('只抄有值的字段，缺的留 null 给在线补全裁决', () => {
    const parsed = {
      common: {
        title: '夜曲',
        artist: '周杰伦',
        albumArtist: '周杰伦',
        album: '十一月的萧邦',
        genres: ['流行'],
        trackNumber: 5,
        year: 2005,
        picture: [{ format: 'image/jpeg', data: new Uint8Array([1]) }]
      },
      format: { duration: 264.5 }
    } as unknown as IAudioMetadata
    expect(tagsToMeta('/music/夜曲.mp3', parsed)).toMatchObject({
      path: '/music/夜曲.mp3',
      title: '夜曲',
      artist: '周杰伦',
      album: '十一月的萧邦',
      albumArtist: '周杰伦',
      genre: '流行',
      track: 5,
      year: 2005,
      duration: 264.5,
      coverDataUrl: 'data:image/jpeg;base64,AQ==',
      lyrics: null
    })

    const bare = tagsToMeta('/x/a.wav', { common: {}, format: {} } as unknown as IAudioMetadata)
    expect(bare.title).toBeNull()
    expect(bare.artist).toBeNull()
    expect(bare.duration).toBeNull()
    expect(bare.coverDataUrl).toBeNull()
  })
})

describe('sidecarNamesFor', () => {
  it('同名附带文件不带原扩展名，大小写统一小写', () => {
    expect(sidecarNamesFor('/Music/夜曲.FLAC')).toEqual({
      lrc: '夜曲.lrc',
      covers: ['夜曲.jpg', '夜曲.jpeg', '夜曲.png']
    })
  })
})
