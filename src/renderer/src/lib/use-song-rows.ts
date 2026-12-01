/**
 * 歌曲数组 → 曲库界面行（songToRow），外加两件列表侧的附加工作：
 *
 * 1. **overlay「最新一份」歌曲信息**：远程补齐 / 服务端刷新到达的封面与歌名先落
 *    useSongInfo（见 state/song-info），行构建时经 songInfoOf overlay 回来。
 *    ★ 用 mergeMetadata 的「只填空缺」口径而不是整份替换：曲库刷新回来的新数据
 *      永不回退，info 只负责填列表数据还空着的字段。
 * 2. **触发列表后台补齐**（enrichSongsForDisplay）：与本地模式对齐 —— 本地列表在
 *    收件那一刻就后台补齐，服务器列表此前只有起播守望，没播过的歌永远占位。
 *
 * ★ 为什么行构建要订阅 useSongInfo：补齐结果只写 store，不订阅的话行还是旧数据，
 *   「补到了但列表看不见」—— 本地列表不经过这里（它自己 patch 收件箱那份 Song），
 *   服务器列表的实时性全靠这一条。
 *
 * ★ 为什么要**逐行缓存**：`byId` 每补完一批就整张换引用，而一个曲库有一千多首。
 *   不缓存时每次 putAll 都要把整份列表重跑一遍 songToRow + mergeMetadata；缓存之后
 *   只重建「这首歌的引用变了」或「它自己的 info 条目变了」的那几行 —— 其余行连
 *   `LibraryRow` 对象都复用同一个引用，配合 `TrackRow` 的 memo 连渲染都省掉。
 */

import { useEffect, useMemo, useRef } from 'react'

import type { Song } from '@shared/types'
import { mergeMetadata } from '@shared/metadata'
import { songInfoOf, useSongInfo } from '@/state/song-info'
import { enrichSongsForDisplay } from '@/state/song-metadata'

import { songToRow, type LibraryRow } from './song-row'

interface RowCacheEntry {
  /** 构建这行时用的原始歌（引用相等即视为未变） */
  song: Song
  /** 构建这行时 overlay 上去的最新一份（同上） */
  info: Song | undefined
  row: LibraryRow
}

export function useSongRows(songs: readonly Song[]): LibraryRow[] {
  const info = useSongInfo((state) => state.byId)
  const cacheRef = useRef(new Map<number, RowCacheEntry>())

  const rows = useMemo(() => {
    const cache = cacheRef.current
    if (songs.length === 0) {
      // 空列表：顺手把缓存丢掉，别留着一份用不上的行
      cache.clear()
      return []
    }
    const next = new Map<number, RowCacheEntry>()
    const out = songs.map((song) => {
      const latest = songInfoOf(song, info)
      const hit = cache.get(song.id)
      if (hit && hit.song === song && hit.info === latest) {
        next.set(song.id, hit)
        return hit.row
      }
      const entry: RowCacheEntry = {
        song,
        info: latest,
        row: songToRow(mergeMetadata(song, latest))
      }
      next.set(song.id, entry)
      return entry.row
    })
    // 用新表替换旧表：已经不在列表里的 id 跟着被丢掉（列表只会越加载越长，不清理就是无界内存）
    cacheRef.current = next
    return out
  }, [songs, info])

  useEffect(() => {
    void enrichSongsForDisplay(songs)
  }, [songs])

  return rows
}
