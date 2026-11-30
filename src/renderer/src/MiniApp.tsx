import { useEffect, useMemo } from 'react'

import type { PlayMode } from '@shared/types'

import { MiniForm } from './components/MiniForm'
import { MiniLyricsPanel } from './components/MiniLyricsPanel'
import { QueuePanel, type QueueRow } from './components/QueuePanel'
import type { Track } from './lib/data'
import { rowDuration } from './lib/song-row'
import { trackOf } from './lib/track-of'
import { installLocalSession } from './state/local-session'
import { installMiniBridge, toggleFavoriteRemote } from './state/remotePlayer'
import { isPlayerHost, usePlayer } from './state/usePlayer'
import { selectPanelHeight, useMiniView } from './state/useMiniView'
import { useSettings } from './state/useSettings'

/** 没有当前曲时的占位：条上要有个说法，不能把上一首的残影留在那儿 */
const EMPTY_TRACK: Track = {
  title: '未在播放',
  artist: '',
  album: '',
  duration: '0:00',
  cover: 'g1'
}

/** 与主窗口同一张档序表（随机 → 列表循环 → 单曲循环 ↔ PlayMode） */
const PROTO_MODES: PlayMode[] = ['random', 'loop', 'single']

/**
 * 迷你窗的根（`#mini` / `#mini-host` 两个 hash 都挂它）。
 *
 * 这个窗口有两种身份（见 lib/window-role 与 state/usePlayer 的分流）：
 *   · **跟随者**（`#mini`，普通会话）：播放器在主窗口那边，这里只显示 + 发遥控命令
 *     （`state/remotePlayer.ts` 的镜像 ↔ 主窗口的 `state/mini-host.ts`）；
 *   · **宿主**（`#mini-host`，双击音频文件起的那一趟）：这里没有主窗口，它自己就是播放器
 *     （`state/local-session.ts` 起播 + 系统媒体控件 + 托盘 / 媒体键 + 本地文件收件）。
 *
 * ★ 两种身份**共用同一套界面**：条是 `components/MiniForm`（与主窗口缩成迷你形态时同一份），
 *   队列是 `components/QueuePanel` —— 它们读的都是 `usePlayer`，由分流器决定读到的是哪一份。
 *   `standalone` 只做一件事：藏掉投送与歌词窗两颗钮（这两条路在独立迷你窗里不存在）。
 * ★ 版式照原型 s-mini 的「方案 A」：迷你条在上、队列浮层向下展开、与条同宽。
 *   主进程按 `mini.resize` 报上来的尺寸摆窗口，`mini.ready()` 之后才显示 ——
 *   展开/收起都走同一句 resize，窗口只会向下长，位置不动。
 */
export function MiniApp() {
  const panel = useMiniView((s) => s.panel)
  const panelHeight = useMiniView(selectPanelHeight)
  const favorite = useMiniView((s) => s.favorite)

  const playing = usePlayer((s) => s.playing)
  const playMode = usePlayer((s) => s.playMode)
  const queue = usePlayer((s) => s.queue)
  const order = usePlayer((s) => s.order)
  const cursor = usePlayer((s) => s.cursor)

  /* 当前曲 = queue[order[cursor]]，与播放核心 / 主窗口同一套算法 */
  const curIdx = cursor >= 0 && cursor < order.length ? order[cursor] : -1
  const curSong = curIdx >= 0 ? (queue[curIdx] ?? null) : null

  /*
   * 挂线：**先把设置读完**，再装宿主 / 镜像，最后 ready。
   * · 顺序不能换：本地会话的 primeAudio 与随后那次起播都要吃设置里的音量 / 播放模式；
   * · ready 是「界面就绪」的信号：主进程据此显示窗口，并请主窗口推第一份快照。
   */
  useEffect(() => {
    let disposed = false
    let dispose: (() => void) | undefined
    // 迷你窗也要跟着别的窗口改出来的外观设置走（换肤 / 明暗），否则这里停在上一次的样子
    const offSettings = window.songloft.on.settingsChanged((app) =>
      useSettings.getState().apply(app)
    )
    void (async () => {
      await useSettings
        .getState()
        .load()
        .catch(() => undefined)
      if (disposed) return
      const settings = useSettings.getState().settings
      useMiniView.getState().applyHeights({
        lyrics: settings.miniLyricsPanelHeight,
        queue: settings.miniQueuePanelHeight
      })
      dispose = isPlayerHost ? installLocalSession() : installMiniBridge()
      await window.songloft.mini.ready()
    })()
    return () => {
      disposed = true
      dispose?.()
      offSettings()
    }
  }, [])

  /*
   * 高度上报：展开 / 收起、切面板、拖把手都要报一次 —— 主进程按它摆窗口。
   * 三个量必须**一次传齐**：分两次的话，主进程会在两次调用之间先摆一个中间尺寸（看得见的那一下）。
   */
  useEffect(() => {
    void window.songloft.mini.resize({ expanded: panel !== null, panelHeight, menu: false })
  }, [panel, panelHeight])

  const rows = useMemo<QueueRow[]>(
    () =>
      queue.map((song, i) => ({
        idx: String(i + 1).padStart(2, '0'),
        tt: song.title,
        dur: rowDuration(song.duration),
        cur: i === curIdx,
        cv: song.cover_url || song.source_cover_url || null,
        artist: song.artist ?? ''
      })),
    [queue, curIdx]
  )

  const togglePanel = (target: 'lyrics' | 'queue') => useMiniView.getState().togglePanel(target)

  return (
    <div className="mq-stage flex w-[300px] flex-col gap-1.5">
      <MiniForm
        track={curSong ? trackOf(curSong) : EMPTY_TRACK}
        playing={playing}
        mode={Math.max(0, PROTO_MODES.indexOf(playMode))}
        onMode={() => usePlayer.getState().cyclePlayMode()}
        onToggle={() => void usePlayer.getState().toggle()}
        onPrev={() => void usePlayer.getState().previous()}
        onNext={() => void usePlayer.getState().next()}
        queueOn={panel === 'queue'}
        onQueue={() => togglePanel('queue')}
        /* 同一个 cc 图标：主窗口形态开桌面歌词窗，这里展开下方歌词面板 */
        subtitleOn={panel === 'lyrics'}
        onSubtitle={() => togglePanel('lyrics')}
        /*
         * 收藏是主窗口那边的表（迷你窗只拿到一个布尔镜像），所以这里发一条遥控命令过去；
         * 本地文件会话里没有账号，也就没有收藏这回事 —— 那一下什么都不做。
         */
        liked={favorite}
        onLike={() => {
          if (!isPlayerHost) toggleFavoriteRemote()
        }}
        onRestore={() => void window.songloft.mini.setOpen(false)}
        standalone
      />
      {panel === 'queue' ? (
        <QueuePanel
          rows={rows}
          small
          height={panelHeight}
          onClose={() => togglePanel('queue')}
          /* 行上的序号与判据都是**队列下标**（不是播放顺序），原样交给播放器 */
          onRowClick={(i) => void usePlayer.getState().jumpTo(i)}
          onRemove={(i) => usePlayer.getState().removeFromQueue([i])}
        />
      ) : null}
      {panel === 'lyrics' ? (
        <MiniLyricsPanel height={panelHeight} onClose={() => togglePanel('lyrics')} />
      ) : null}
    </div>
  )
}
