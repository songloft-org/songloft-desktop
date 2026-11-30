/**
 * 歌曲信息的唯一「最新值」：按 id 记住各处拿到的 Song，播放列表 / 播放器 / 媒体控件都读它。
 *
 * ★ 为什么需要它：queue 里的 Song 是起播那一刻的副本，而曲库刷新、本地元数据补齐、
 *   `GET /songs/{id}` 回填都会得到**更新过的同一首歌**。只换 queue 里那一个对象不够 ——
 *   其它页面持有的副本还是旧的，反过来也一样。把「最新一份」集中在这里，
 *   各处读的时候 overlay 一下，就能保证封面 / 歌名 / 歌手在曲库更新后同步变化，
 *   同时不动 order / cursor，也不碰正在播放的 audio。
 */

import { create } from 'zustand'

import { mergeSongKeepFilled } from '@shared/metadata'
import type { Song } from '@shared/types'

interface SongInfoState {
  /** 按 id 存最新一份（同 id 后写覆盖先写） */
  byId: Record<number, Song>
  put: (song: Song) => void
  putAll: (songs: readonly Song[]) => void
}

/*
 * ★ 写入是**合并**，不是整份盖（mergeSongKeepFilled）：曲库列表 / refreshCurrentSong 送来的
 *   服务器副本不知道客户端补齐过什么 —— 整份盖会把 iTunes 补到的封面擦回空，
 *   播放条 / 队列当场退回缺省渐变。incoming 有值的字段照常以它为准（服务器更新传播），
 *   留空的保留旧记录里的值（多半是客户端补齐的）。
 */
export const useSongInfo = create<SongInfoState>((set) => ({
  byId: {},
  put: (song) =>
    set((state) => {
      const merged = mergeSongKeepFilled(song, state.byId[song.id])
      if (merged === state.byId[song.id]) return state
      return { byId: { ...state.byId, [song.id]: merged } }
    }),
  putAll: (songs) =>
    set((state) => {
      const next = { ...state.byId }
      let changed = false
      for (const song of songs) {
        const merged = mergeSongKeepFilled(song, next[song.id])
        if (next[song.id] === merged) continue
        next[song.id] = merged
        changed = true
      }
      return changed ? { byId: next } : state
    })
}))

/**
 * 用最新一份覆盖手头副本的所有字段；没有记录就用原对象（引用不变）。
 *
 * `byId` 可显式传入：已经用 `useSongInfo` 订阅了 byId 的调用方（如 useSongRows）
 * 应当把手头这一份递进来 —— 一是让依赖数组里的 byId 名正言顺（否则 lint 会判成
 * 「多余依赖」，而删掉它行就永远不重建），二是保证构建行用的是本次渲染看到的那一份。
 */
export function songInfoOf(song: Song, byId?: Record<number, Song>): Song {
  const info = (byId ?? useSongInfo.getState().byId)[song.id]
  return info && info !== song ? { ...song, ...info } : song
}
