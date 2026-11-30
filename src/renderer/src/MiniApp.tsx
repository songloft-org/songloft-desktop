import { useEffect, useMemo } from 'react'

import type { PlayMode } from '@shared/types'

import { MiniForm } from './components/MiniForm'
import { MiniLyricsPanel } from './components/MiniLyricsPanel'
import { QueuePanel, type QueueRow } from './components/QueuePanel'
import type { Track } from './lib/data'
import { rowDuration } from './lib/song-row'
import { trackOf } from './lib/track-of'
import { installLocalSession } from './state/local-session'
import { songInfoOf, useSongInfo } from './state/song-info'
import { usePlayer } from './state/usePlayer'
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
 * 迷你窗的根（`#mini-host`）。
 *
 * ★ 这是**本地文件会话**专用的窗口：双击一个音频文件起的那一趟里没有主窗口，这一窗自己就是
 *   播放器（`state/local-session.ts`：起播 + 系统媒体控件 + 托盘 / 媒体键 + 本地文件收件）。
 *   普通会话里的「迷你播放器」**不在这里** —— 那是主窗口的一个形态（`useUi.windowForm`），
 *   同一个 BrowserWindow、同一棵 React 树，见 App.tsx 的 `form-mini`。
 * ★ 界面与主窗口缩成迷你形态时**共用** `components/MiniForm` 与两块面板（队列 / 歌词）：
 *   它们读的都是同一个 `usePlayer`，没有「镜像」这一层。
 * ★ 版式照原型 s-mini 的「方案 A」：迷你条在上、面板向下展开、与条同宽。
 *   主进程按 `mini.resize` 报上来的尺寸摆窗口，`mini.ready()` 之后才显示 ——
 *   展开/收起都走同一句 resize，窗口只会向下长，位置不动。
 */
export function MiniApp() {
  const panel = useMiniView((s) => s.panel)
  const panelHeight = useMiniView(selectPanelHeight)

  const playing = usePlayer((s) => s.playing)
  const playMode = usePlayer((s) => s.playMode)
  const queue = usePlayer((s) => s.queue)
  const order = usePlayer((s) => s.order)
  const cursor = usePlayer((s) => s.cursor)
  const songInfo = useSongInfo((s) => s.byId)

  /* 当前曲 = queue[order[cursor]]，与播放核心 / 主窗口同一套算法 */
  const curIdx = cursor >= 0 && cursor < order.length ? order[cursor] : -1
  const rawSong = curIdx >= 0 ? (queue[curIdx] ?? null) : null
  const curSong = rawSong ? songInfoOf(rawSong) : null

  /*
   * 挂线：**先把设置读完**，再装本地会话，最后 ready。
   * · 顺序不能换：primeAudio 与随后那次起播都要吃设置里的音量 / 播放模式；
   * · ready 是「界面就绪」的信号：主进程据此显示窗口（这一窗没有别人推状态，它自己就是播放器）。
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
      dispose = installLocalSession()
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
      queue.map((raw, i) => {
        const song = songInfoOf(raw)
        return {
          idx: String(i + 1).padStart(2, '0'),
          tt: song.title,
          dur: rowDuration(song.duration),
          cur: i === curIdx,
          cv: song.cover_url || song.source_cover_url || null,
          artist: song.artist ?? ''
        }
      }),
    // songInfo 变动时也要重算队列行（封面/歌名补齐）
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [queue, curIdx, songInfo]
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
        /* 本地文件会话里没有账号，也就没有收藏这回事：这颗心由 standalone 一并摘掉 */
        liked={false}
        onLike={() => undefined}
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
