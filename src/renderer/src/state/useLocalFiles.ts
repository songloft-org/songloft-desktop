/**
 * 本地文件（双击打开 / 菜单挑的那些）的**收件箱**。
 *
 * 一份职责：把主进程交出来的**路径**变成播放器认得的歌，并且记住这次会话里打开过哪些。
 *
 * ★ 为什么要有这么一层，而不是各处自己 `playSongs([songFromLocalFile(path)])`：
 *   路径有三个来源（双击关联、二次启动、菜单/页面上的「打开文件」），而它们**到达的时刻**
 *   很随意 —— 可能早于界面就绪。统一收在这里，加上主进程那边的排队（见 main/local-files.ts），
 *   「早到晚到都只处理一次」这件事就只有一处实现。
 *
 * ★ 播放本地文件**不需要登录**：`guest` 那一位在这里只负责「把人放进主界面」，播放本身
 *   从头到尾不问登录状态（见 useAuth 的说明）。
 *
 * ★ 双击文件启动的那一趟也挂同一个 `App`（只是首帧是迷你形态），所以这条收件线始终只有
 *   一份实现、一个收件箱，不存在「另一个窗口也在收文件」的歧义。
 */

import { create } from 'zustand'

import { localSongId, songFromLocalFile } from '@shared/local-file'
import type { Song } from '@shared/types'
import { mapLimit } from '@/lib/concurrency'
import { useAuth } from './useAuth'
import { setLocalLyric } from './local-lyrics'
import { useSettings } from './useSettings'
import { useSongInfo } from './song-info'
import { usePlayer } from './usePlayer'
import { useUi } from './useUi'

/**
 * 播放上下文（面板上那个「来自本地文件」的徽标读它）。
 *
 * 不用英文标识符是因为它会**直接显示出来**（见 Panel 的 NowPlaying），而这里没有第二个
 * 消费方需要拿它做判断。
 */
export const LOCAL_CONTEXT = { type: '本地文件', key: 'local' }

interface LocalFilesState {
  /** 这次会话里打开过的本地文件（按打开顺序，已去重） */
  songs: Song[]
  /** 本地歌词（LRC 文本），按 Song.id 索引；内嵌/同名 .lrc 读回来后填这里 */
  lyrics: Record<number, string>
  /** 标题仍来自文件名（未拿到内嵌/在线标题）的那些歌，留给在线补全判定 */
  fallbackTitles: ReadonlySet<number>
  /** 收下一批路径；返回其中**新收下的**那些（已经在列表里的不算） */
  add: (paths: readonly string[]) => Song[]
  /** 手动刷新：忽略磁盘缓存，重新读文件并重新查公共接口 */
  refreshMetadata: (ids: readonly number[]) => void
  /** 从列表里去掉（不影响已经排进播放队列的那一份） */
  remove: (paths: readonly string[]) => void
  clear: () => void
}

/**
 * 后台补齐本地元数据：先按文件名起播，读回来的标签只 patch 收件箱里那一份 Song。
 * 播放条 / 大屏 / 队列 / 曲库本地档都读同一个对象，不需要各自接一遍。
 */
async function enrichLocalSongs(fresh: readonly Song[], force = false): Promise<void> {
  const withMeta = await mapLimit(fresh, 4, async (song) => ({
    id: song.id,
    meta: song.file_path
      ? await window.songloft.localFiles.metadata(song.file_path, force).catch(() => null)
      : null
  }))
  const state = useLocalFiles.getState()
  const alive = new Set(state.songs.map((song) => song.id))
  if (!withMeta.some((entry) => alive.has(entry.id))) return

  const songs = [...state.songs]
  const lyrics = { ...state.lyrics }
  const fallbackTitles = new Set(state.fallbackTitles)
  const changed: Song[] = []
  for (const { id, meta } of withMeta) {
    if (!meta || !alive.has(id)) continue
    const at = songs.findIndex((song) => song.id === id)
    if (at < 0) continue
    const song = songs[at]
    const title = meta.title?.trim()
    songs[at] = {
      ...song,
      title: title || song.title,
      artist: meta.artist || meta.albumArtist || song.artist,
      album: meta.album || song.album,
      duration: meta.duration && meta.duration > 0 ? Math.round(meta.duration) : song.duration,
      cover_url: meta.coverDataUrl || song.cover_url
    }
    changed.push(songs[at])
    if (title) fallbackTitles.delete(id)
    if (meta.lyrics?.trim()) {
      lyrics[id] = meta.lyrics
      setLocalLyric(id, meta.lyrics)
    }
  }
  useLocalFiles.setState({ songs, lyrics, fallbackTitles })
  if (changed.length > 0) useSongInfo.getState().putAll(changed)

  // 起播时歌词还没读回来（元数据是后台到的）：正在放的这一首有歌词就再装一次
  const currentId = usePlayer.getState().currentSong()?.id
  if (currentId != null && withMeta.some((entry) => entry.id === currentId && entry.meta?.lyrics)) {
    void usePlayer.getState().reloadLyrics()
  }
}

export const useLocalFiles = create<LocalFilesState>((set, get) => ({
  songs: [],
  lyrics: {},
  fallbackTitles: new Set<number>(),

  add: (paths) => {
    const known = new Set(get().songs.map((song) => song.file_path))
    const fresh = paths.filter((path) => !known.has(path)).map(songFromLocalFile)
    if (fresh.length > 0) {
      set((state) => ({
        songs: [...state.songs, ...fresh],
        fallbackTitles: new Set([...state.fallbackTitles, ...fresh.map((song) => song.id)])
      }))
      useSongInfo.getState().putAll(fresh)
      void enrichLocalSongs(fresh)
    }
    return fresh
  },

  refreshMetadata: (ids) => {
    const wanted = new Set(ids)
    const songs = get().songs.filter((song) => wanted.has(song.id))
    if (songs.length > 0) void enrichLocalSongs(songs, true)
  },

  remove: (paths) => {
    const drop = new Set(paths)
    set((state) => {
      const songs = state.songs.filter((song) => !drop.has(song.file_path ?? ''))
      const alive = new Set(songs.map((song) => song.id))
      const lyrics = Object.fromEntries(
        Object.entries(state.lyrics).filter(([id]) => alive.has(Number(id)))
      )
      return {
        songs,
        lyrics,
        fallbackTitles: new Set([...state.fallbackTitles].filter((id) => alive.has(id)))
      }
    })
  },

  clear: () => set({ songs: [], lyrics: {}, fallbackTitles: new Set<number>() })
}))

/** 列表里第 index 首开始播（曲库页「本地」那一半的行双击与「播放全部」都走它） */
export function playLocalFileAt(index: number): void {
  const songs = useLocalFiles.getState().songs
  if (songs.length === 0) return
  const start = Math.min(Math.max(0, index), songs.length - 1)
  void usePlayer.getState().playSongs(songs, start, LOCAL_CONTEXT)
}

/**
 * 把一批路径交给播放器：收进列表，然后**从这批里的第一首开始**播。
 *
 * 队列取整个列表（而不是只有这次带来的这几首）：列表就是「我打开过的本地文件」，
 * 双击第 3 首时还能往下接着放 —— 这也是用户对一张播放列表的预期。
 */
export function playLocalFiles(paths: readonly string[]): void {
  if (paths.length === 0) return
  useLocalFiles.getState().add(paths)
  const songs = useLocalFiles.getState().songs
  const at = songs.findIndex((song) => song.file_path === paths[0])
  playLocalFileAt(at < 0 ? 0 : at)
}

/**
 * 恢复上次的**本机文件**队列（免登录 / 双击文件那一趟的会话还原）。
 *
 * ★ 为什么放在这一层而不是 player-core：player-core 不许 import 本模块（那会成环，见它
 *   文件头的说明），而「路径 → Song」的编排本来就在这里（见 playLocalFiles）。
 * ★ 先 `add` 再取：add 会把路径收进收件箱并排上后台元数据补齐，随后取的 Song 与列表里
 *   那份是同一个对象 —— 标题 / 封面 / 歌词到货后自动反映到播放条与队列上。
 * ★ 只重建**收件箱里还在**的那些：主进程启动时已经把不存在 / 非音频的路径挡在白名单外，
 *   这里再按收件箱过滤一遍；顺序仍按落盘的顺序。
 * ★ 游标按 id（= 路径散列）重新定位：落盘的下标是原队列里的位置，少了几首之后沿用下标
 *   就会停到别的歌上 —— 与在线队列那条是同一个坑。
 */
export async function restoreLocalQueue(): Promise<void> {
  const { settings } = useSettings.getState()
  const paths = settings.lastLocalQueue
  if (paths.length === 0) return
  useLocalFiles.getState().add(paths)
  const byPath = new Map(
    useLocalFiles
      .getState()
      .songs.filter((song) => song.file_path)
      .map((song) => [song.file_path as string, song])
  )
  const songs = paths.map((path) => byPath.get(path)).filter((song): song is Song => !!song)
  if (songs.length === 0) return
  const wanted = settings.lastLocalQueueIndex
  const targetId = wanted >= 0 && wanted < paths.length ? localSongId(paths[wanted]) : null
  const index = targetId === null ? -1 : songs.findIndex((song) => song.id === targetId)
  // 进度由 restoreQueue 判（开关关着 / 歌对不上时它自己会忽略）
  usePlayer.getState().restoreQueue(songs, index, LOCAL_CONTEXT, {
    songId: settings.lastPositionSongId,
    seconds: settings.lastPosition
  })
}

/**
 * 有本地文件要放，却还停在登录页上 —— 把人放进来。
 *
 * 双击一个音频文件时，用户要的是「听这首歌」—— 拦在登录页上什么都做不了（曲库确实得有
 * 会话，本地文件不需要）。所以这里替他把登录页收掉，并把界面切到曲库页的「本地」那一半：
 * 两个结果都摆在眼前，「我刚打开的那首歌」和「还能放别的什么」。
 *
 * ★ 已经登录、或已经在免登录的主界面里，就什么都不做：此刻用户多半正看着别的页面，
 *   为一个后台到达的文件把他拽走是打扰。
 * ★ 冷启动那一趟不归这里管：没会话时主界面默认就落在「本地文件」那一页
 *   （见 App 的启动编排），这里只需要处理「人正站在登录页上」这一种。
 */
function enterGuestIfNeeded(): void {
  const auth = useAuth.getState()
  if (auth.status === 'authenticated' || auth.guest) return
  auth.closeLogin()
  // ★ 原型没有「本机磁盘文件」这一页（本地只是曲库的一个筛选档），严格 1:1 下不再跳页：
  //   打开本地文件只负责「起播」，界面留在原处。
  useUi.getState().showSurface('native')
}

/** 收件箱的入口：一切「要放这些本地文件」都从这里进 */
export function openLocalFiles(paths: readonly string[]): void {
  if (paths.length === 0) return
  enterGuestIfNeeded()
  playLocalFiles(paths)
}

/** 「打开文件」：弹系统文件框，挑中的直接开播（取消就什么也不发生） */
export async function pickLocalFiles(): Promise<void> {
  const paths = await window.songloft.localFiles.open()
  openLocalFiles(paths)
}

/**
 * 装上收件线。主窗口启动时调一次（见 renderer/src/main.tsx）。
 *
 * 两件事：**开机取一次**（双击关联启动 / 命令行带文件进来的那批，主进程已经替我们排好队），
 * 以及**每次收到摇铃再取一次**。摇铃本身不带路径 —— 它是「来取一下」的信号，而不是那批
 * 文件本身；这样「早到晚到都只处理一次」不必依赖「渲染层是否已经装好监听」（见 IPC 里的说明）。
 */
export function installLocalFileIntake(): () => void {
  const dispose = window.songloft.localFiles.onPending(() => void drain())
  void drain()
  return dispose
}

async function drain(): Promise<void> {
  try {
    openLocalFiles(await window.songloft.localFiles.takePending())
  } catch {
    // 主进程这条路没接上（不该发生）：不弹错 —— 用户手点「打开文件」照样能用，
    // 而开机时冒一条红字只会让人以为应用坏了
  }
}
