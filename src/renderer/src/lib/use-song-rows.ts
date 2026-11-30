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
 */

import { useEffect, useMemo } from 'react'

import type { Song } from '@shared/types'
import { mergeMetadata } from '@shared/metadata'
import { songInfoOf, useSongInfo } from '@/state/song-info'
import { enrichSongsForDisplay } from '@/state/song-metadata'

import { songToRow, type LibraryRow } from './song-row'

export function useSongRows(songs: readonly Song[]): LibraryRow[] {
  const info = useSongInfo((state) => state.byId)

  const rows = useMemo(
    () => songs.map((song) => songToRow(mergeMetadata(song, songInfoOf(song, info)))),
    [songs, info]
  )

  useEffect(() => {
    void enrichSongsForDisplay(songs)
  }, [songs])

  return rows
}
