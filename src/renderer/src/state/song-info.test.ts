import { beforeEach, describe, expect, it } from 'vitest'

import type { Song } from '@shared/types'

import { songInfoOf, useSongInfo } from './song-info'

function fakeSong(id: number, cover: string | null): Song {
  return { id, title: `歌 ${id}`, cover_url: cover } as Song
}

beforeEach(() => {
  useSongInfo.setState({ byId: {} })
})

describe('歌曲信息集中状态', () => {
  it('没有记录时返回原对象（引用不变）', () => {
    const song = fakeSong(1, null)
    expect(songInfoOf(song)).toBe(song)
  })

  it('曲库更新封面后，队列里的旧副本 overlay 到新封面', () => {
    const queued = fakeSong(1, 'old.jpg')
    useSongInfo.getState().put(fakeSong(1, 'new.jpg'))
    expect(songInfoOf(queued).cover_url).toBe('new.jpg')
    // 不动原副本：queue / order / cursor 都不该被这里的 overlay 改掉
    expect(queued.cover_url).toBe('old.jpg')
  })

  it('putAll 批量写入，后写的覆盖先写的', () => {
    useSongInfo.getState().putAll([fakeSong(1, 'a.jpg'), fakeSong(2, null)])
    useSongInfo.getState().putAll([fakeSong(1, 'b.jpg')])
    expect(songInfoOf(fakeSong(1, null)).cover_url).toBe('b.jpg')
    expect(songInfoOf(fakeSong(2, null)).cover_url).toBeNull()
  })

  it('写回服务器副本不会擦掉客户端补齐的封面（远程查询结果不被曲库刷新冲掉）', () => {
    // 客户端补齐：iTunes 的封面进了集中状态
    useSongInfo.getState().put(fakeSong(1, 'http://itunes/a.jpg'))
    // 之后曲库翻页 / 静默刷新把服务器原始副本（封面空）送回来
    useSongInfo.getState().putAll([fakeSong(1, null)])
    expect(songInfoOf(fakeSong(1, null)).cover_url).toBe('http://itunes/a.jpg')
  })

  it('服务器副本有值的字段照常覆盖（服务器的更新要能传播）', () => {
    useSongInfo.getState().put(fakeSong(1, 'old.jpg'))
    useSongInfo.getState().put(fakeSong(1, 'server-new.jpg'))
    expect(songInfoOf(fakeSong(1, null)).cover_url).toBe('server-new.jpg')
  })
})
