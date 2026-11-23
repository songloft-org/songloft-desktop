import { useMemo, useState } from 'react'

import { useNowPlayingStatus } from '@/hooks/useNowPlayingStatus'
import { displayArtist } from '@/lib/format'
import { buildCoverUrl } from '@/lib/url'
import { fallbackTitle, songCoverUrl } from '@shared/metadata'
import { resourceContext } from '@/state/useAuth'
import { usePlayer } from '@/state/usePlayer'
import { usePlaylists } from '@/state/usePlaylists'
import { useUi } from '@/state/useUi'
import { LyricsView } from './LyricsView'
import { PlayerProgress } from './PlayerProgress'
import { VideoStage } from './VideoStage'
import { MODE_LABEL, modeIcon } from './play-mode'
import { Cover } from './ui/Cover'
import { Icon } from './ui/Icon'
import { Slider } from './ui/Slider'
import { Tooltip } from './ui/Tooltip'

const ICON_BTN =
  'icon-btn [&_.icon]:h-6 [&_.icon]:w-6 [&.on]:text-accent text-ink-2 grid h-9 w-9 place-items-center rounded-lg duration-[120ms] transition-all hover:bg-[rgba(127,119,221,.12)] hover:text-accent disabled:opacity-40'

/**
 * 满窗播放：底栏封面点出来的那一层。
 *
 * ★ 它是**原生面上的浮层**，不是第三种 surface、也不是一条路由：
 *   收起来时底下那一页（列表、滚动位置、已加载的数据）一个都不该被换掉。
 * ★ 「状态一致」不是同步出来的，而是**同一份状态的另一种画法**：同一个 usePlayer、
 *   同一个 PlayerProgress、同一份歌词 —— 既不会重新缓冲，也没有两处谁说了算。
 * ★ 上边界伸到标题栏底下（top: -titlebar-h，内容靠 padding-top 让开），标题栏在满窗时
 *   换成透明底：这两块要的是同一张底色，各画一份「看着差不多」的糊封面在接缝处一定对不上。
 */
export function FullPlayer() {
  const player = usePlayer()
  const setFullPlayer = useUi((state) => state.setFullPlayer)
  const favoriteIds = usePlaylists((state) => state.favoriteIds)
  const toggleFavorite = usePlaylists((state) => state.toggleFavorite)
  const [scrub, setScrub] = useState<number | null>(null)
  // 视频时字幕是歌词唯一的出口 —— 默认开（关掉就真的无处可看）
  const [subtitle, setSubtitle] = useState(true)

  const song = useMemo(
    () =>
      player.cursor >= 0 && player.cursor < player.order.length
        ? player.queue[player.order[player.cursor]]
        : null,
    [player.cursor, player.order, player.queue]
  )

  const duration = player.duration || song?.duration || 0
  const favorited = song ? favoriteIds.has(song.id) : false
  const coverUrl = songCoverUrl(song)
  const status = useNowPlayingStatus(song, player.error)
  const hasTrackSwitch = player.tracks.length > 1

  const { baseUrl, accessToken } = resourceContext()
  // 只问 96px：它要被糊到几十像素以上，给原图纯粹是白拉几百 KB
  const artUrl = useMemo(
    () => buildCoverUrl(coverUrl, { baseUrl, accessToken }, 96),
    [coverUrl, baseUrl, accessToken]
  )

  return (
    <section className="fullplayer" aria-label="满窗播放" data-video={Boolean(song?.is_video)}>
      {/* 氛围层：同一张封面糊成的大色块 + 两团主色光晕。aria-hidden —— 它是氛围不是内容 */}
      <div
        className="fullplayer-bg absolute inset-0 scale-110 bg-cover bg-center opacity-40 blur-2xl"
        aria-hidden="true"
        style={artUrl ? { backgroundImage: `url("${artUrl}")` } : undefined}
      />
      <div
        className="absolute inset-0"
        aria-hidden="true"
        style={{
          background:
            'linear-gradient(180deg, color-mix(in srgb, var(--color-surface) 82%, transparent) 0%, color-mix(in srgb, var(--color-surface) 92%, transparent) 55%, var(--color-surface) 100%)'
        }}
      />
      <div
        className="pointer-events-none absolute -left-24 -top-16 h-[360px] w-[360px] rounded-full bg-accent opacity-[.16] blur-3xl"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute -bottom-20 -right-16 h-[300px] w-[300px] rounded-full bg-accent opacity-[.12] blur-3xl"
        aria-hidden="true"
      />

      <header className="relative z-[2] flex flex-none items-center gap-1 px-5 py-3">
        <button
          className="exit-big [&_.icon]:h-3.5 [&_.icon]:w-3.5 items-center text-ink-3 flex duration-[150ms] text-[11px] gap-1.5 hover:bg-[rgba(127,119,221,.1)] hover:text-accent px-[9px] py-[5px] rounded-md transition-all"
          onClick={() => setFullPlayer(false)}
          aria-label="收起满窗播放"
        >
          <Icon name="i-chev-down" />
          收起
        </button>
        <div className="flex-1" />
        {song?.is_video ? (
          <Tooltip content={subtitle ? '关闭字幕' : '显示字幕'}>
            <button
              className={`${ICON_BTN}${subtitle ? ' on' : ''}`}
              onClick={() => setSubtitle((value) => !value)}
              aria-label="字幕"
            >
              <Icon name="i-cc" />
            </button>
          </Tooltip>
        ) : null}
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
      </header>

      {song?.is_video ? (
        <div className="relative z-[2] min-h-0 flex-1 overflow-hidden bg-black">
          <VideoStage subtitle={subtitle} />
        </div>
      ) : song ? (
        <div className="relative z-[2] flex min-h-0 flex-1 items-center gap-10 px-12 py-2">
          <div className="relative flex-none">
            {/* 封面环境投影：主色光晕垫底，让封面从背景上「浮」起来 */}
            <div
              className="absolute inset-2 h-full w-full translate-y-4 scale-95 rounded-full bg-accent opacity-25 blur-2xl"
              aria-hidden="true"
            />
            <div className="relative h-[240px] w-[240px] overflow-hidden rounded-[14px] shadow-[0_20px_50px_rgba(40,35,80,.25)]">
              <Cover coverUrl={coverUrl} width={768} size="100%" radius={14} />
            </div>
          </div>

          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <div className="flex items-center gap-2.5 text-[24px] font-bold text-ink">
              <span className="truncate">{fallbackTitle(song)}</span>
              {player.playing ? (
                <span className="eq flex h-3.5 flex-none items-end gap-[2.5px]" aria-hidden="true">
                  <i className="animate-eq h-full w-[3px] origin-bottom rounded-full bg-accent" />
                  <i className="animate-eq h-full w-[3px] origin-bottom rounded-full bg-accent [animation-delay:.15s]" />
                  <i className="animate-eq h-full w-[3px] origin-bottom rounded-full bg-accent [animation-delay:.3s]" />
                </span>
              ) : null}
            </div>
            <div
              className={`text-[13px] ${player.error ? 'text-danger' : 'text-ink-3'}`}
              title={player.error ?? undefined}
            >
              {status ?? (
                <>
                  {displayArtist(song.artist)}
                  {song.album ? ` · ${song.album}` : ''}
                </>
              )}
            </div>
            <div className="mb-1 mt-1 flex flex-wrap gap-1.5">
              {player.context ? (
                <span className="rounded-[5px] bg-surface-2 px-1.5 py-0.5 text-[9px] text-ink-3">
                  来自{player.context.type === 'playlist' ? '歌单' : player.context.type}
                </span>
              ) : null}
              {song.format ? (
                <span className="rounded-[5px] bg-surface-2 px-1.5 py-0.5 text-[9px] text-ink-3">
                  {song.format.toUpperCase()}
                </span>
              ) : null}
              {song.bit_rate ? (
                <span className="rounded-[5px] bg-surface-2 px-1.5 py-0.5 text-[9px] text-ink-3">
                  {Math.round(song.bit_rate / 1000)}k
                </span>
              ) : null}
              {song.year ? (
                <span className="rounded-[5px] bg-surface-2 px-1.5 py-0.5 text-[9px] text-ink-3">
                  {song.year}
                </span>
              ) : null}
            </div>
            <div className="min-h-0 flex-1">
              <LyricsView />
            </div>
          </div>
        </div>
      ) : (
        <div className="relative z-[2] flex flex-1 flex-col items-center justify-center gap-2 text-ink-3">
          <Icon name="i-disc" className="h-7 w-7" />
          <div className="text-[12px]">还没有在播放</div>
          <div className="text-[10.5px]">从曲库挑一首，或按 Ctrl+K 搜索</div>
        </div>
      )}

      <footer className="relative z-[2] flex-none border-line border-t border-solid bg-surface px-6 pb-2 pt-3">
        <PlayerProgress
          duration={duration}
          position={player.currentTime}
          scrub={scrub}
          onScrub={setScrub}
          onSeek={(seconds) => player.seek(seconds)}
          onSeekBy={(delta) => player.seekBy(delta)}
        />
        <div className="flex items-center gap-3">
          <div className="flex flex-1 items-center gap-1.5">
            <Tooltip content={MODE_LABEL[player.playMode]}>
              <button
                className={ICON_BTN}
                onClick={() => player.cyclePlayMode()}
                aria-label={MODE_LABEL[player.playMode]}
              >
                {modeIcon(player.playMode, 'h-5 w-5')}
              </button>
            </Tooltip>
            <Tooltip content="上一首">
              <button
                className={ICON_BTN}
                disabled={!song}
                onClick={() => void player.previous()}
                aria-label="上一首"
              >
                <Icon name="i-prev" className="h-7 w-7" />
              </button>
            </Tooltip>
            <button
              className="play-btn [&_.icon]:fill-white [&_.icon]:stroke-none bg-accent text-white grid h-10 w-10 place-items-center rounded-full duration-[120ms] transition-all hover:bg-accent-strong disabled:opacity-45"
              disabled={!song}
              onClick={() => void player.toggle()}
              aria-label={player.playing ? '暂停' : '播放'}
            >
              <Icon name={player.playing ? 'i-pause' : 'i-play'} className="h-5 w-5" />
            </button>
            <Tooltip content="下一首">
              <button
                className={ICON_BTN}
                disabled={!song}
                onClick={() => void player.next(false)}
                aria-label="下一首"
              >
                <Icon name="i-next" className="h-7 w-7" />
              </button>
            </Tooltip>
          </div>

          <span className="text-[11px] whitespace-nowrap text-ink-3">
            <b className="font-semibold text-ink-2">{formatTime(scrub ?? player.currentTime)}</b>
            {' / '}
            {formatTime(duration)}
          </span>

          <div className="flex flex-1 items-center justify-end gap-2">
            {hasTrackSwitch ? (
              <select
                className="h-7 rounded-md border border-solid border-line bg-surface px-2 text-[10.5px] text-ink outline-none"
                value={player.activeTrack}
                onChange={(event) => void player.setActiveTrack(Number(event.target.value))}
                title="切换音轨（原唱 / 伴奏）"
              >
                {player.tracks.map((track) => (
                  <option key={track.index} value={track.index}>
                    {track.title || track.language || `音轨 ${track.index + 1}`}
                  </option>
                ))}
              </select>
            ) : null}
            <Tooltip content={player.muted ? '取消静音' : '静音'}>
              <button
                className={ICON_BTN}
                onClick={() => player.toggleMute()}
                aria-label={player.muted ? '取消静音' : '静音'}
              >
                <Icon
                  name={player.muted || player.volume === 0 ? 'i-volume-x' : 'i-volume'}
                  className="h-5 w-5"
                />
              </button>
            </Tooltip>
            <Slider
              ariaLabel="音量"
              value={player.muted ? 0 : player.volume * 100}
              max={100}
              onChange={(value) => player.setVolume(value / 100)}
              onCommit={(value) => {
                player.setVolume(value / 100)
                player.flushVolume()
              }}
            />
          </div>
        </div>
      </footer>
    </section>
  )
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00'
  const total = Math.floor(seconds)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}
