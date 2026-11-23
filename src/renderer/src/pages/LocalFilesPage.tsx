import { useMemo } from 'react'

import { EmptyState } from '@/components/EmptyState'
import { LibrarySourceSwitch } from '@/components/LibrarySourceSwitch'
import { PageHeader } from '@/components/PageHeader'
import { SongTable } from '@/components/SongTable'
import { openSongMenu } from '@/components/SongMenu'
import { Icon } from '@/components/ui/Icon'
import { usePlayer } from '@/state/usePlayer'
import { pickLocalFiles, useLocalFiles } from '@/state/useLocalFiles'
import { formatDurationLong } from '@/lib/format'

/**
 * 本地文件：本机磁盘上的音频，**唯一不需要登录的内容页**。
 *
 * 列表只记这次会话里打开过的文件（见 state/useLocalFiles 的说明）：读的是本机磁盘，
 * 不经过后端，也没有「曲库」可言 —— 双击文件、菜单挑文件、拖进来，三条入口都落到这里。
 */
export function LocalFilesPage() {
  const songs = useLocalFiles((state) => state.songs)
  const remove = useLocalFiles((state) => state.remove)
  const player = usePlayer()

  const totalDuration = useMemo(
    () => songs.reduce((sum, song) => sum + (song.duration || 0), 0),
    [songs]
  )

  return (
    <div className="flex min-h-full flex-col gap-3 px-6 pb-4 pt-4">
      <PageHeader
        title="本地文件"
        subtitle={
          songs.length > 0
            ? `${songs.length} 个文件 · ${formatDurationLong(totalDuration)}`
            : '双击音频文件、或从下面挑一个，就能开始听'
        }
        actions={
          <>
            <LibrarySourceSwitch active="local" />
            <button className="btn-soft" onClick={() => void pickLocalFiles()}>
              <Icon name="i-plus" className="h-3 w-3" />
              添加文件
            </button>
            <button
              className="btn-solid"
              disabled={songs.length === 0}
              onClick={() => void player.playSongs(songs, 0)}
            >
              <Icon name="i-play" className="h-3 w-3" />
              播放全部
            </button>
          </>
        }
      />

      <SongTable
        songs={songs}
        onPlay={(song) => void player.playSongs([song], 0)}
        onMenu={(song, event) => openSongMenu(song, event)}
        empty={
          <EmptyState
            icon="i-folder"
            title="还没有打开过本地文件"
            description="点右上角「添加文件」挑几个音频，或者直接把文件拖进窗口。这一页不需要登录，也不会上传任何东西。"
            action={
              <button className="btn-soft mt-2" onClick={() => void pickLocalFiles()}>
                挑几个文件
              </button>
            }
          />
        }
      />

      {songs.length > 0 ? (
        <button
          className="btn-danger sm self-start"
          onClick={() => remove(songs.map((song) => song.file_path ?? ''))}
        >
          清空这次打开的列表
        </button>
      ) : null}
    </div>
  )
}
