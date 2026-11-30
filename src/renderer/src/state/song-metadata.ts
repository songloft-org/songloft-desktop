/**
 * 播放时的**元数据补齐**。
 *
 * 要解决的问题：一首歌真正开始播之前，客户端手里那份 `Song` 是「从列表接口拿来的」，
 * 它可能缺封面、缺歌词、缺歌手 / 歌名（音频文件里没内嵌、或者音源那边当时没给全）。
 * 缺的那几项**不必等用户去设置页点一次「刷新元数据」**：起播时就该自己去问一次。
 *
 * 三条边界，决定了这个模块的形状：
 *
 *   1. **只补缺失，不问已有的**。先按 `findMetadataGaps` 判一次缺口，没有缺口就一个请求都不发；
 *      发出去之后也只把缺的那几项合并进来（`mergeMetadata` / `mergeRemoteSongMeta`），
 *      不覆盖手上已有的字段 —— 用户手改过的标签不能被「刷新」擦掉。
 *   2. **三层，按优先级走：服务器 > 远程 > 缺省**。第一层是**服务器**：客户端先再问一次
 *      后端要这首歌（`GET /songs/{id}`）—— 服务端可能在这期间已经把内嵌标签 / 缓存回填
 *      做好了。还缺的才轮到第二层**远程**：经主进程问一次公共接口（iTunes / LRCLIB），
 *      查询键、候选挑选与落盘缓存与**本地模式共用同一套**（见 shared/metadata 的
 *      metaQueryFromSong 与 main/local-metadata 的 queryRemoteMeta），行为完全一致。
 *      两层都给不出、缺口还在时，才请**服务端**跑一次元数据补齐
 *      （`POST /songs/refresh-metadata`）—— 那一步要读音频文件、动辄几分钟，只能交给它
 *      后台做，做完由 useLibrary 的守望收口（号 +1 → 各处的副本重取）。三层都给不出时
 *      界面走缺省显示（封面占位 / 标题退文件名，见 shared/metadata.ts）。
 *   3. **失败要能降级，且不刷屏**。请求失败就用手上这份（界面另有降级显示：封面退到
 *      `source_cover_url`、标题退到文件名，见 shared/metadata.ts），并且把这次失败**记账**，
 *      一小段时间内不再为同一首歌重复问 —— 否则后端挂掉时每切一首歌都要白等一次超时。
 *
 * ★ 与 `useLibrary.invalidate()` 的分工：那边是「服务端任务跑完了，把各处的副本刷新一遍」，
 *   这边是「起播时发现缺东西，主动去问」。两者都会换掉队列里那一份 Song，但都要遵守同一条
 *   规矩：**只换队列里那一个对象，不动 order / cursor，也不碰 audio**（正在播的音频不该因为
 *   元数据到达而中断）。
 */

import { create } from 'zustand'

import type { MetaQuery, OnlineMeta } from '@shared/local-file'
import type { Song } from '@shared/types'
import {
  filled,
  findMetadataGaps,
  mergeRemoteSongMeta,
  metaQueryFromSong,
  metadataCacheKey,
  mergeMetadata
} from '@shared/metadata'
import { getSong, startMetadataRefresh } from '@/api/endpoints'
import { mapLimit } from '@/lib/concurrency'
import { setLocalLyric } from './local-lyrics'
import { useSongInfo } from './song-info'
import { requireClient } from './useAuth'
import { useLibrary } from './useLibrary'
import { usePlayer } from './usePlayer'

/**
 * 客户端查询的超时。
 *
 * 比 client 的默认值（15s）短：这是**后台补齐**，不是用户正等着的动作 —— 宁可早点放弃、
 * 由服务端那条路兜底，也不要让一个悬着的请求连着占住「正在获取歌曲信息」这个提示。
 */
const QUERY_TIMEOUT_MS = 8_000

/** 问了、也确实补到东西：这一版数据的有效期内不必再问 */
const FILLED_TTL_MS = 10 * 60_000
/** 问了但什么都没补到（服务端那边也没有）：隔久一点再问，避免每首歌都白问一遍 */
const EMPTY_TTL_MS = 30 * 60_000
/** 查询失败（超时 / 网络故障）：只是这一会儿不行，一分钟后就允许再试 */
const FAILED_TTL_MS = 60_000

/** 服务端那次补齐（读文件 + 探测）最多等它多久就撤掉加载提示，不让它一直挂着 */
const REFRESH_PATCHING_MAX_MS = 3 * 60_000
/**
 * 请服务端补齐的最小间隔。
 *
 * ★ 那个接口是**服务端全局任务**（一次把所有缺元数据的歌都过一遍），不是「补这一首」——
 *   从播放里自动触发它是有代价的，所以整进程内限流：十分钟最多请一次。用户想立刻再跑一遍
 *   有设置页那个按钮。
 */
const SERVER_REFRESH_INTERVAL_MS = 10 * 60_000

type Outcome = 'filled' | 'empty' | 'failed'

const TTL: Record<Outcome, number> = {
  filled: FILLED_TTL_MS,
  empty: EMPTY_TTL_MS,
  failed: FAILED_TTL_MS
}

/** 查询结果的缓存：键是「这首歌的这一版数据」（见 metadataCacheKey） */
const queryCache = new Map<string, { at: number; outcome: Outcome }>()
/** 同一版数据正在查（切歌来回切时不该并发查同一个） */
const inflight = new Set<string>()
/** 上一次请服务端补齐的时刻 */
let lastServerRefreshAt = 0
/** 撤掉加载提示的兜底定时器 */
let patchingTimer: number | null = null

interface SongMetadataState {
  /** 正在为某一首歌获取信息（客户端查询 / 服务端补齐期间都为真） */
  patching: boolean
  /** 正在获取的是哪一首（换歌之后旧的那一份不该再让界面显示「获取中」） */
  patchingSongId: number | null
}

export const useSongMetadata = create<SongMetadataState>(() => ({
  patching: false,
  patchingSongId: null
}))

function beginPatching(songId: number): void {
  if (patchingTimer !== null) window.clearTimeout(patchingTimer)
  useSongMetadata.setState({ patching: true, patchingSongId: songId })
  patchingTimer = window.setTimeout(() => endPatching(), REFRESH_PATCHING_MAX_MS)
}

function endPatching(): void {
  if (patchingTimer !== null) {
    window.clearTimeout(patchingTimer)
    patchingTimer = null
  }
  useSongMetadata.setState({ patching: false, patchingSongId: null })
}

/** 只换队列里那一个对象 —— 与 refreshCurrentSong 同一套做法（见 playerCore） */
function replaceInQueue(song: Song): void {
  usePlayer.setState((state) => ({
    queue: state.queue.map((item) => (item.id === song.id ? song : item))
  }))
}

/**
 * 请服务端去补齐元数据。
 *
 * 限流 + 失败静默：这是**尽力而为**的后台动作，失败不值得打扰用户（曲库照样能放，
 * 只是那几项元数据暂时还是空的）。成功发起之后靠 useLibrary 的守望收口 ——
 * 它会在任务结束时把曲库版本号 +1，队列里这一首随之重取（见 useLibrary.invalidate）。
 */
function requestServerRefresh(song: Song): boolean {
  if (song.type === 'radio') return false
  const now = Date.now()
  if (now - lastServerRefreshAt < SERVER_REFRESH_INTERVAL_MS) return false

  let client
  try {
    client = requireClient()
  } catch {
    return false
  }
  lastServerRefreshAt = now
  void startMetadataRefresh(client)
    .then(() => {
      // 已经在跑的话后端回 409，那也没关系：守望照样能等到它结束
      useLibrary.getState().watchTasks()
    })
    .catch(() => undefined)
  return true
}

/**
 * 客户端远程补全：服务器数据也没给全的那几项，问一次公共接口（iTunes / LRCLIB）。
 *
 * 与本地模式共用主进程那套查询（shared 里组装查询键，IPC 到 main/local-metadata）：
 * 候选挑选与「查询键不合格不联网」的闸门都一样 —— 两个模式行为一致，缓存也共用。
 * 只补缺字段（mergeRemoteSongMeta），服务器已有的一律不动。补到的歌词是**文本**
 * （LRCLIB），不是地址，经 local-lyrics 交给播放器（只在没有歌词来源时才写，
 * 服务器自己给了 lyric_url 时它优先）。
 */
async function completeFromRemote(
  song: Song
): Promise<{ song: Song | null; lyrics: string | null }> {
  const query = metaQueryFromSong(song)
  if (!query) return { song: null, lyrics: null }

  let online: OnlineMeta | null
  try {
    online = await window.songloft.metadata.remote({ query })
  } catch {
    // 主进程那条路坏了：与「远程也没有」同一待遇，界面继续用手上这份
    return { song: null, lyrics: null }
  }

  return {
    song: mergeRemoteSongMeta(song, online),
    /*
     * LRCLIB 歌词是**文本**不是地址：服务器没给歌词来源（lyric_url / lyric_remote_url
     * 都空）时才写进 local-lyrics —— 包括服务器的本地档（后端没扫出歌词的那批，
     * 见 findMetadataGaps.lyric）。播放时 loadLyrics 仍先问服务器端点，问不到才用
     * 这份文本 —— 优先级：服务器 > 远程。
     */
    lyrics:
      online?.lyrics?.trim() && !filled(song.lyric_url) && !filled(song.lyric_remote_url)
        ? online.lyrics
        : null
  }
}

/**
 * 确保这首歌的元数据尽量齐全。
 *
 * 幂等，随便调：没有缺口、缓存还没过期、或同一版数据正在查（切歌来回切会撞上）时都直接返回，
 * 一个请求都不会多发。缓存以「歌 + 那一版数据」为键（见 metadataCacheKey），所以
 * 服务端刷新过之后（updated_at 变了）会自然重新问一次，不必手动作废。
 */
export async function ensureSongMetadata(song: Song): Promise<void> {
  /*
   * 双击打开的本地文件不入曲库（id 为负，见 shared/local-file）：它的元数据只能从文件名来。
   * ★ 必须在这里让开 —— 否则下面那段兜底会去请服务端跑一次「全库刷新元数据」：那是个
   *   服务端全局任务（读一遍所有音频文件、动辄几分钟），为一首本机文件触发它，代价完全不成比例。
   */
  if (song.id <= 0) return

  // 没有缺口 = 一个请求都不发（「网络查询只针对缺失字段」的第一道闸）
  if (!findMetadataGaps(song).any) return

  const key = metadataCacheKey(song)
  const cached = queryCache.get(key)
  if (cached && Date.now() - cached.at < TTL[cached.outcome]) return
  if (inflight.has(key)) return

  let client
  try {
    client = requireClient()
  } catch {
    // 未登录 / 还没配好服务器：不起加载提示，也不用记账
    return
  }

  inflight.add(key)
  beginPatching(song.id)

  let current = song
  let patched = false
  let serverFailed = false
  let requestedServer = false
  try {
    const fresh = await getSong(client, song.id, { timeoutMs: QUERY_TIMEOUT_MS })
    const merged = mergeMetadata(song, fresh)
    if (merged !== song) {
      patched = true
      current = merged
      replaceInQueue(merged)
      // 集中状态也更新：曲库/最近播放等处的副本 overlay 后立刻看到补到的封面等信息
      useSongInfo.getState().put(merged)
      /*
       * 补齐可能让这首歌**第一次有了歌词**（补到了 lyric_url）：起播那一刻的 loadLyrics
       * 是按当时那份数据判的「有没有歌词来源」，它当时判的是没有。这里补上之后得再取一次，
       * 否则歌名歌手都出来了、歌词却一直空着，直到用户手动点「重试」。
       */
      const player = usePlayer.getState()
      const playing = player.currentSong()
      if (
        playing?.id === merged.id &&
        player.lyrics.lines.length === 0 &&
        filled(merged.lyric_url)
      ) {
        void player.reloadLyrics()
      }
    }
  } catch {
    // 超时 / 网络故障：先别急着记账 —— 下面还有远程补全那条路，它不依赖服务器
    serverFailed = true
  } finally {
    inflight.delete(key)
  }

  /*
   * 服务器数据没给全 → 远程补全（与本地模式同一套公共接口，只补服务器也没给的缺字段）。
   * 电台跳过：它的标题/歌手是流信息，不是固定曲目的标签，按曲目匹配容易补错，
   * 直播流也没有歌词可查。
   */
  let remoteLyrics: string | null = null
  if (current.type !== 'radio' && findMetadataGaps(current).any) {
    const remote = await completeFromRemote(current)
    if (remote.song) {
      patched = true
      current = remote.song
      replaceInQueue(current)
      useSongInfo.getState().put(current)
    }
    remoteLyrics = remote.lyrics
  }

  /*
   * 记账口径是「这一版数据最终补到没有」：远程补到了按 filled；服务器问挂了且远程也
   * 没补到按 failed（一分钟后允许再试）；其余沿用服务器那条路的结论。
   */
  if (patched) queryCache.set(key, { at: Date.now(), outcome: 'filled' })
  else queryCache.set(key, { at: Date.now(), outcome: serverFailed ? 'failed' : 'empty' })

  if (remoteLyrics) {
    /*
     * 远程补到了歌词文本：先入 local-lyrics（loadLyrics 在没有歌词来源时会读它），
     * 正在放的这一首再装一次 —— 与上面补到 lyric_url 的处理同一套。
     */
    setLocalLyric(song.id, remoteLyrics)
    const player = usePlayer.getState()
    if (player.currentSong()?.id === song.id && player.lyrics.lines.length === 0) {
      void player.reloadLyrics()
    }
  }

  // 两条客户端的路都没补齐 → 请服务端去补。请不动（限流 / 未登录）就把加载提示收掉，别让它空转
  if (!patched) requestedServer = requestServerRefresh(song)
  if (!requestedServer) endPatching()
}

/*
 * ── 列表后台补齐 ─────────────────────────────────────────────────────────
 *
 * 本地模式的列表在「收进收件箱那一刻」就后台补齐（见 useLocalFiles.enrichLocalSongs），
 * 服务器模式此前只有起播守望 —— 列表里没播过的歌永远占位。enrichSongsForDisplay
 * 补上这条线：对**已加载到内存**、仍有缺口的歌查一次远程，结果写进 useSongInfo
 * （列表行 overlay 它之后封面立刻可见）。与 ensureSongMetadata 共用 inflight 与
 * completeFromRemote，但不共用 queryCache —— 那边的记账会挡住起播时的服务器查询，
 * 这里只记「远程这一层问过没有」，两层职责分开。
 */

/** 展示层补齐自己的记账：远程「确认没有」后这一段时间内不为展示再问 */
const displayCache = new Map<string, { at: number; outcome: 'filled' | 'empty' }>()
/** 与 EMPTY_TTL_MS 同口径：同一版数据的「没有」记半小时 */
const DISPLAY_EMPTY_TTL_MS = 30 * 60_000
/** 展示层批量查询的并发上限（主进程那一头有 8s 超时与落盘缓存，这里限并发即可） */
const DISPLAY_ENRICH_CONCURRENCY = 3
/** 整个批量补齐在同一时刻只有一份在跑（两个页面同时挂载会各起一份，去重靠它收口） */
let enriching = false

/**
 * 为一批**列表里的歌**补齐缺的元数据（只补缺字段，结果写 useSongInfo）。
 *
 * 幂等、随便调：没有缺口 / 记账未过期 / 正在查的都直接让开。电台与本地文件
 * （id ≤ 0）跳过 —— 电台是流信息，本地文件走 useLocalFiles 自己那条线。
 * 失败静默：这是尽力而为的展示优化，列表照样能用。
 */
export async function enrichSongsForDisplay(songs: readonly Song[]): Promise<void> {
  if (enriching) return
  const now = Date.now()
  const targets: Song[] = []
  const seen = new Set<string>()
  for (const song of songs) {
    if (song.id <= 0 || song.type === 'radio') continue
    if (!findMetadataGaps(song).any) continue
    const key = metadataCacheKey(song)
    if (seen.has(key)) continue
    seen.add(key)
    if (inflight.has(key)) continue
    const cached = displayCache.get(key)
    if (cached && now - cached.at < DISPLAY_EMPTY_TTL_MS) continue
    targets.push(song)
  }
  if (targets.length === 0) return

  enriching = true
  const changed: Song[] = []
  const lyricsById = new Map<number, string>()
  try {
    await mapLimit(targets, DISPLAY_ENRICH_CONCURRENCY, async (song) => {
      const key = metadataCacheKey(song)
      inflight.add(key)
      try {
        const remote = await completeFromRemote(song)
        if (remote.lyrics) {
          // 歌词文本不进 Song，先存起来：之后真播到这首时 loadLyrics 直接读它
          setLocalLyric(song.id, remote.lyrics)
          lyricsById.set(song.id, remote.lyrics)
        }
        displayCache.set(key, {
          at: Date.now(),
          outcome: remote.song ? 'filled' : 'empty'
        })
        if (remote.song) changed.push(remote.song)
      } finally {
        inflight.delete(key)
      }
    })
  } finally {
    enriching = false
  }

  // 一次性 putAll：N 首补齐只触发一次列表重渲（put 逐首发会每首一帧）
  if (changed.length > 0) useSongInfo.getState().putAll(changed)

  // 正在放的这首刚好补到了歌词：再装一次（与 ensureSongMetadata 同一套）
  const player = usePlayer.getState()
  const playing = player.currentSong()
  if (playing && lyricsById.has(playing.id) && player.lyrics.lines.length === 0) {
    void player.reloadLyrics()
  }
}

/**
 * **手动检索歌词**：按用户给的歌名 / 歌手去公共歌词库（LRCLIB）搜，命中就装到这首歌上。
 *
 * ★ 什么时候需要：自动补齐按标签里的歌名去查，而下载来的歌名常带一堆后缀
 *   （`Wonderful U(Demo Version)-《圆》英语版`）—— 库里只有干净歌名（`Wonderful U`），
 *   自动那条路必然落空。这时让人改一改名字再搜，是唯一可靠的办法。
 * ★ force：绕过「查空」缓存（否则之前判定「没有」的那条会把用户的检索挡掉）。
 * ★ alias：把命中结果按**原键**也缓存一份 —— 下次自动补齐按原键查时直接命中，
 *   不必再发一次请求（主进程那边落盘缓存，见 main/local-metadata 的 writeOnlineCache）。
 * ★ 命中后写进 local-lyrics（歌词文本的中转站）并让播放器重装一次：正在放的这首
 *   立刻出词；还没放的歌，等播到它时自然生效。
 */
export async function searchLyricsManually(song: Song, query: MetaQuery): Promise<boolean> {
  const alias = metaQueryFromSong(song)
  const online = await window.songloft.metadata.remote({
    query,
    force: true,
    onlyLyrics: true,
    alias: alias ?? undefined
  })
  const text = online?.lyrics?.trim()
  if (!text) return false

  setLocalLyric(song.id, text)
  const player = usePlayer.getState()
  if (player.currentSong()?.id === song.id) await player.reloadLyrics()
  return true
}

/**
 * 装上「起播即补齐」的守望。主窗口启动时调一次（与 installLocalFileIntake 那几条同一处）。
 *
 * ★ 判据是 `playing || buffering` 而不是「当前曲目变了」：`restoreLastQueue` 会在启动时
 *   恢复上次的队列但**不自动播放**，那时去补齐是白花一次请求（用户可能一整天都不碰它）。
 *   一个订阅就够 —— 它每次播放状态变化都会跑一遍，里面那两道判断（有缺口没有 / 缓存没过期）
 *   才是真正的闸门，它们比在这里记一堆「上次处理到哪儿」可靠得多。
 * ★ 「上次处理过哪一首」在**停下来时清空**（见下面那条注释）：它只用来挡 timeupdate 的
 *   高频重复，不该变成「同一首这一趟会话里永远不再补」。
 *
 * ★ 另加一条对 `useLibrary.revision` 的订阅：那是「服务端的后台任务跑完了」的信号。有它
 *   才能把「正在获取歌曲信息…」这个提示**及时**收掉 —— 只靠上面那条 3 分钟的兜底定时器的话，
 *   服务端几秒钟就补完了，提示还会一直挂在那里，比不提示更糟。
 */
export function installMetadataWatch(): () => void {
  let lastSongId = -1

  const disposePlayer = usePlayer.subscribe((state) => {
    const song = state.currentSong()
    if (!song || (!state.playing && !state.buffering)) {
      /*
       * ★ 停下来就把「上次处理过哪一首」忘掉，否则一次瞬时失败（超时 / 网络抖动）会连累
       *   这一整趟会话：同一首再播时 id 相等、直接让开，而缓存里那条失败记账 60 秒就过期了 ——
       *   TTL 想让它重试，这里却永远不再进来。别的歌放一首再回来能绕过，但那不该是前提。
       */
      lastSongId = -1
      return
    }
    // 同一首不重复触发（timeupdate 每秒四次，全靠这一条把订阅的开销压到可忽略）
    if (song.id === lastSongId) return
    lastSongId = song.id
    void ensureSongMetadata(song)
  })

  const disposeLibrary = useLibrary.subscribe((state, previous) => {
    if (state.revision !== previous.revision) endPatching()
  })

  return () => {
    disposePlayer()
    disposeLibrary()
  }
}
