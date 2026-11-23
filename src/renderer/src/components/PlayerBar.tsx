import { useMemo, useState } from 'react'

import { useNowPlayingStatus } from '@/hooks/useNowPlayingStatus'
import { displayArtist } from '@/lib/format'
import { fallbackTitle, songCoverUrl } from '@shared/metadata'
import { useDlna } from '@/state/dlna'
import { usePlayer } from '@/state/usePlayer'
import { usePlaylists } from '@/state/usePlaylists'
import { useUi } from '@/state/useUi'
import { PlayerProgress } from './PlayerProgress'
import { QueuePanel, type QueueRow } from './QueuePanel'
import { MODE_LABEL, modeIcon } from './play-mode'
import { Cover } from './ui/Cover'
import { Icon } from './ui/Icon'
import { Slider } from './ui/Slider'
import { Tooltip } from './ui/Tooltip'

const ICON_BTN =
  'icon-btn [&_.icon]:h-[15px] [&_.icon]:w-[15px] [&.on]:text-accent text-ink-2 grid duration-[150ms] h-6.5 place-items-center rounded-md transition-all w-6.5 hover:bg-surface-2 hover:text-ink disabled:opacity-40 disabled:hover:bg-transparent'

/**
 * 底部播放条。
 *
 * 左「放的是哪一首」、中「怎么放」、右「换个看法」三格，进度条是贴栏顶的 3px 细线
 * （见 PlayerProgress：拖动与键盘那套只有一份实现）。
 *
 * ★ 歌手那一行兼作**播放状态行**（放不出来时的错误、正在补齐元数据时的提示都在这一行）——
 *   播放失败刻意**不走 toast**：音源成片失效时 toast 会一首弹三条、堆满一屏，
 *   而底栏这一行位置固定、不遮挡、也不会互相盖掉。
 */
export function PlayerBar() {
  const player = usePlayer()
  const setFullPlayer = useUi((state) => state.setFullPlayer)
  const favoriteIds = usePlaylists((state) => state.favoriteIds)
  const toggleFavorite = usePlaylists((state) => state.toggleFavorite)
  const casting = useDlna((state) => state.casting)
  const deviceName = useDlna((state) => state.activeDevice?.name ?? '音箱')
  const [scrub, setScrub] = useState<number | null>(null)
  const [queueOpen, setQueueOpen] = useState(false)

  const song = useMemo(
    () =>
      player.cursor >= 0 && player.cursor < player.order.length
        ? player.queue[player.order[player.cursor]]
        : null,
    [player.cursor, player.order, player.queue]
  )

  const duration = player.duration || song?.duration || 0
  const favorited = song ? favoriteIds.has(song.id) : false
  const status = useNowPlayingStatus(song, player.error)

  const rows: QueueRow[] = player.order.map((queueIndex, position) => {
    const item = player.queue[queueIndex]
    return {
      key: `${position}-${queueIndex}-${item?.id ?? 0}`,
      index: queueIndex,
      title: item ? fallbackTitle(item) : '未知歌曲',
      artist: item ? displayArtist(item.artist) : '',
      duration: item?.duration ?? 0,
      current: position === player.cursor
    }
  })

  return (
    <footer className="playerbar bg-surface border-line border-t flex-none relative">
      <PlayerProgress
        duration={duration}
        position={player.currentTime}
        scrub={scrub}
        onScrub={setScrub}
        onSeek={(seconds) => player.seek(seconds)}
        onSeekBy={(delta) => player.seekBy(delta)}
      />

      <div className="ctrl-row grid h-14 grid-cols-[1fr_auto_1fr] items-center gap-3 px-4 pt-1.5 pb-0">
        <div className="flex min-w-0 items-center gap-2.5">
          <Tooltip content="满窗播放">
            <button
              className="group relative h-8.5 w-8.5 flex-none cursor-pointer overflow-hidden rounded-[5px]"
              onClick={() => setFullPlayer(true)}
              aria-label="满窗播放"
            >
              <Cover coverUrl={songCoverUrl(song)} width={112} size={34} radius={5} />
              <span className="absolute bottom-[1px] right-[1px] grid h-[13px] w-[13px] place-items-center rounded-[3px] bg-[rgba(0,0,0,.55)] text-white opacity-0 transition-opacity group-hover:opacity-100">
                <Icon name="i-expand" className="h-[9px] w-[9px] stroke-[2]" />
              </span>
            </button>
          </Tooltip>

          <div className="min-w-0">
            <div className="playerbar-title truncate text-[12px] font-semibold text-ink">
              {song ? fallbackTitle(song) : '未在播放'}
            </div>
            <div
              className={`truncate text-[11px] ${player.error ? 'text-danger' : 'text-ink-3'}`}
              title={player.error ?? undefined}
            >
              {status ?? (song ? displayArtist(song.artist) : '从曲库选一首开始播放')}
            </div>
          </div>

          {song ? (
            <Tooltip content={favorited ? '取消收藏' : '收藏'}>
              <button
                className={`${ICON_BTN}${favorited ? ' on' : ''}`}
                onClick={() => void toggleFavorite(song)}
                aria-label={favorited ? '取消收藏' : '收藏'}
              >
                <Icon name="i-heart" />
              </button>
            </Tooltip>
          ) : null}
        </div>

        <div className="flex items-center gap-1.5">
          <Tooltip content={MODE_LABEL[player.playMode]}>
            <button
              className={ICON_BTN}
              onClick={() => player.cyclePlayMode()}
              aria-label={MODE_LABEL[player.playMode]}
            >
              {modeIcon(player.playMode)}
            </button>
          </Tooltip>
          <span className="divider mx-1 h-4 w-[1px] bg-line" />
          <Tooltip content="上一首">
            <button
              className={ICON_BTN}
              disabled={!song}
              onClick={() => void player.previous()}
              aria-label="上一首"
            >
              <Icon name="i-prev" />
            </button>
          </Tooltip>
          <Tooltip content={player.playing ? '暂停' : '播放'}>
            <button
              className="play-main [&_.icon]:h-4 [&_.icon]:w-4 [&_.icon]:fill-white [&_.icon]:stroke-none bg-accent text-white grid h-7.5 w-7.5 flex-none place-items-center rounded-full duration-[120ms] transition-all hover:bg-accent-strong disabled:opacity-45"
              disabled={!song}
              onClick={() => void player.toggle()}
              aria-label={player.playing ? '暂停' : '播放'}
            >
              <Icon name={player.playing ? 'i-pause' : 'i-play'} />
            </button>
          </Tooltip>
          <Tooltip content="下一首">
            <button
              className={ICON_BTN}
              disabled={!song}
              onClick={() => void player.next(false)}
              aria-label="下一首"
            >
              <Icon name="i-next" />
            </button>
          </Tooltip>
          <Tooltip
            content={casting ? `正在投送到「${deviceName}」，点击更换` : '投送到音箱（DLNA）'}
          >
            <button
              className={`${ICON_BTN}${casting ? ' on' : ''}`}
              onClick={() => useDlna.getState().openDialog()}
              aria-label={casting ? '更换投送设备' : '投送到音箱'}
            >
              <Icon name="i-cast" />
            </button>
          </Tooltip>
        </div>

        <div className="flex flex-col items-end gap-[3px]">
          <div className="text-[11px] whitespace-nowrap text-ink-3">
            <b className="font-semibold text-ink-2">{formatTime(scrub ?? player.currentTime)}</b>
            {' / '}
            {formatTime(duration)}
          </div>
          <div className="flex items-center gap-1">
            <Tooltip content={`播放队列（${rows.length} 首）`}>
              <button
                className={`${ICON_BTN}${queueOpen ? ' on' : ''}`}
                onClick={() => setQueueOpen((open) => !open)}
                aria-label="播放队列"
              >
                <Icon name="i-queue" />
              </button>
            </Tooltip>
            <Tooltip content={player.muted ? '取消静音' : '静音'}>
              <button
                className={ICON_BTN}
                onClick={() => player.toggleMute()}
                aria-label={player.muted ? '取消静音' : '静音'}
              >
                <Icon name={player.muted || player.volume === 0 ? 'i-volume-x' : 'i-volume'} />
              </button>
            </Tooltip>
            <Slider
              ariaLabel="音量"
              value={player.muted ? 0 : player.volume * 100}
              max={100}
              onChange={(value) => player.setVolume(value / 100)}
              onCommit={(value) => {
                player.setVolume(value / 100)
                // 投送时那一格读到的已经是设备音量，不该当成用户的本机偏好落盘
                if (!casting) player.flushVolume()
              }}
            />
          </div>
        </div>
      </div>

      {queueOpen ? (
        <>
          <div className="fixed inset-0 z-[25]" onClick={() => setQueueOpen(false)} />
          <div className="absolute bottom-[calc(100%+6px)] right-2.5 z-30">
            <QueuePanel
              headTop
              rows={rows}
              onRowClick={(index) => player.jumpTo(index)}
              onRemove={(index) => player.removeFromQueue([index])}
              onClose={() => setQueueOpen(false)}
            />
          </div>
        </>
      ) : null}
    </footer>
  )
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00'
  const total = Math.floor(seconds)
  const minutes = Math.floor(total / 60)
  return `${minutes}:${String(total % 60).padStart(2, '0')}`
}
