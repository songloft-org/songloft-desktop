/**
 * 本地音频的元数据：内嵌标签/封面/歌词 + 同目录同名附带文件。
 *
 * ★ 只读两个来源：音频文件本身（music-metadata）与它旁边的 `.lrc` / 图片。
 *   不猜 `cover.jpg`、不扫整棵目录；同名判定大小写不敏感（POSIX 上很常见）。
 * ★ 路径必须先在本次会话里公告过（见 main/local-files.ts），且扩展名在音频白名单内 ——
 *   与 media-protocol 同一套双闸，别的进程不能借这条 IPC 读任意文件。
 * ★ 在线补全（iTunes / LRCLIB）只在本机读到的字段确实缺失时发生，且只发标题/艺人/专辑/时长；
 *   查询键不合格（纯 track01.mp3 这类）完全不联网，网络失败一律保留本地值。
 *   本地路径永远不发给任何外部服务。
 */

import { readFileSync } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'

import { app, net } from 'electron'
import { parseFile, type IAudioMetadata, type ILyricsTag } from 'music-metadata'

import type { RemoteMetaRequest } from '@shared/ipc'
import {
  isAudioFile,
  isMissingTag,
  itunesCountryChain,
  lyricsQueryVariants,
  mergeOnlineMeta,
  pickItunesCandidate,
  pickLyricsRecord,
  queryForMeta,
  titleOf,
  type LocalMeta,
  type MetaQuery,
  type OnlineMeta
} from '@shared/local-file'

import { isAnnouncedLocalFile } from './local-files'

const COVER_LIMIT = 2 * 1024 * 1024
const LYRIC_LIMIT = 256 * 1024

/** 同一首歌反复打开不重复解析（本次会话有效） */
const cache = new Map<string, Promise<LocalMeta | null>>()

/* ─────────────────── 在线补全（只补缺字段）─────────────────── */

interface ItunesTrack {
  trackName?: string
  artistName?: string
  collectionName?: string
  artworkUrl100?: string
}

interface LrclibRecord {
  syncedLyrics?: string | null
  plainLyrics?: string | null
  instrumental?: boolean
  /** 条目标题 / 歌手（search 的候选靠它筛出「对得上名字」的那条） */
  trackName?: string
  artistName?: string
}

/*
 * 远程查询结果**落盘**缓存：命中（包括「确认没有」）一直沿用，直到用户手动刷新。
 * 放在 userData 而不是内存里 —— 关掉应用再打开时不能又向 iTunes / LRCLIB 问一遍。
 */
interface CachedOnline {
  at: number
  value: OnlineMeta | null
}

const ONLINE_CACHE_LIMIT = 500
const ONLINE_TIMEOUT = 8000
const ONLINE_LIMIT = 2 * 1024 * 1024
let onlineCache: Record<string, CachedOnline> | null = null

function onlineCacheFile(): string {
  return path.join(app.getPath('userData'), 'local-metadata-cache.json')
}

function loadOnlineCache(): Record<string, CachedOnline> {
  if (onlineCache) return onlineCache
  try {
    const parsed: unknown = JSON.parse(readFileSync(onlineCacheFile(), 'utf8'))
    onlineCache =
      parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, CachedOnline>)
        : {}
  } catch {
    onlineCache = {}
  }
  return onlineCache
}

/** 合并写缓存的窗口（ms）：一批补齐会连着调好几次 saveOnlineCache */
const ONLINE_SAVE_DELAY = 200
let onlineSaveTimer: ReturnType<typeof setTimeout> | null = null

/**
 * 落盘（合并 + 异步）。
 *
 * ★ 以前是同步 writeFileSync：每补完一首都要在主进程里序列化整份缓存并写盘，
 *   一次补齐几十首就把事件循环切碎几十次。
 * ★ 不挂退出 flush：这份是**纯缓存**，丢了只是下次重新查一遍（命中与「确认没有」
 *   都会重查一次而已），不值得为它阻塞退出流程。
 */
function saveOnlineCache(): void {
  if (!onlineCache) return
  if (onlineSaveTimer) return
  onlineSaveTimer = setTimeout(() => {
    onlineSaveTimer = null
    void flushOnlineCache()
  }, ONLINE_SAVE_DELAY)
}

async function flushOnlineCache(): Promise<void> {
  if (!onlineCache) return
  try {
    const file = onlineCacheFile()
    const tmp = `${file}.${process.pid}.tmp`
    await fs.mkdir(path.dirname(file), { recursive: true })
    await fs.writeFile(tmp, JSON.stringify(onlineCache))
    await fs.rename(tmp, file)
  } catch {
    // 缓存是快路径，写不进去就继续用内存里的那份，不影响播放
  }
}

async function getJson<T>(
  url: string,
  extraHeaders: Record<string, string> = {}
): Promise<T | null> {
  try {
    const response = await net.fetch(url, {
      signal: AbortSignal.timeout(ONLINE_TIMEOUT),
      headers: {
        Accept: 'application/json',
        'User-Agent': `SongloftDesktop/${app.getVersion()}`,
        ...extraHeaders
      }
    })
    if (!response.ok) return null
    const text = await response.text()
    if (text.length > ONLINE_LIMIT) return null
    return JSON.parse(text) as T
  } catch {
    // 离线 / 限流 / 解析失败：一律当作「这次补不到」，本地值原样保留
    return null
  }
}

async function fetchItunes(query: MetaQuery): Promise<OnlineMeta> {
  const term = [query.title, query.artist].filter(Boolean).join(' ')
  // 含汉字 → 港台区（繁体中文元数据）逐区降级；纯西文 → 美区默认（链里空串 = 不带 country）
  for (const country of itunesCountryChain(query)) {
    const suffix = country ? `&country=${country}` : ''
    const url = `https://itunes.apple.com/search?media=music&entity=song&limit=5${suffix}&term=${encodeURIComponent(term)}`
    const payload = await getJson<{ results?: ItunesTrack[] }>(url)
    const chosen = pickItunesCandidate(payload?.results ?? [], query)
    // 这一区没有认得出的候选 → 降到下一区（CN 区常回 0，链尾兜底）
    if (!chosen) continue
    const art = chosen.artworkUrl100?.replace('100x100bb', '600x600bb') ?? null
    return {
      title: chosen.trackName ?? null,
      artist: chosen.artistName ?? null,
      album: chosen.collectionName ?? null,
      artworkUrl: art && /^https:\/\//i.test(art) ? art : null,
      lyrics: null
    }
  }
  return { title: null, artist: null, album: null, artworkUrl: null, lyrics: null }
}

/**
 * LRCLIB 查询：一个变体一轮，三步由准到宽。
 *
 * ★ 为什么有「繁体变体」：公共歌词库里的中文条目以繁体为主（实测「一千零一个愿望」
 *   在库里是「一千零一個願望」，简体查 /api/get 回 404、/api/search 命中 0）。
 *   与 iTunes 那侧同一个病，所以查询键先折算一遍（见 shared 的 lyricsQueryVariants）。
 * ★ 三步的顺序有讲究：get 带专辑最准（同名不同专辑会分开），不带专辑次之，
 *   search 最宽（模糊匹配，会把 Live / 翻唱一起带回来 —— 候选里再按名字筛）。
 */
async function fetchLyricsOnce(variant: MetaQuery): Promise<OnlineMeta> {
  const empty: OnlineMeta = {
    title: null,
    artist: null,
    album: null,
    artworkUrl: null,
    lyrics: null
  }
  const params = new URLSearchParams({ track_name: variant.title })
  if (variant.artist) params.set('artist_name', variant.artist)
  if (variant.album) params.set('album_name', variant.album)
  if (variant.duration && variant.duration >= 1 && variant.duration <= 3600) {
    params.set('duration', String(Math.round(variant.duration)))
  }
  const exact = await getJson<LrclibRecord | null>(
    `https://lrclib.net/api/get?${params.toString()}`
  )
  // 官方建议相邻请求至少隔 200ms（限流口径）
  await new Promise((resolve) => setTimeout(resolve, 200))
  if (exact && (exact.syncedLyrics?.trim() || exact.plainLyrics?.trim())) {
    return {
      ...empty,
      lyrics: exact.syncedLyrics?.trim() || exact.plainLyrics?.trim() || null
    }
  }
  // 专辑名对不上（库里是繁体 / 别的写法）时，去掉专辑再取一次
  if (variant.album) {
    const noAlbum = new URLSearchParams({ track_name: variant.title })
    if (variant.artist) noAlbum.set('artist_name', variant.artist)
    if (variant.duration && variant.duration >= 1 && variant.duration <= 3600) {
      noAlbum.set('duration', String(Math.round(variant.duration)))
    }
    const again = await getJson<LrclibRecord | null>(
      `https://lrclib.net/api/get?${noAlbum.toString()}`
    )
    await new Promise((resolve) => setTimeout(resolve, 200))
    if (again && (again.syncedLyrics?.trim() || again.plainLyrics?.trim())) {
      return {
        ...empty,
        lyrics: again.syncedLyrics?.trim() || again.plainLyrics?.trim() || null
      }
    }
  }
  // 最后放宽到模糊搜索：候选里按名字筛（见 pickLyricsRecord）
  const records: LrclibRecord[] = await getJson<LrclibRecord[]>(
    `https://lrclib.net/api/search?${new URLSearchParams({
      track_name: variant.title,
      ...(variant.artist ? { artist_name: variant.artist } : {})
    }).toString()}`
  ).then((list) => list ?? [])
  const picked = pickLyricsRecord(records, variant)
  return { ...empty, lyrics: picked.lyrics }
}

async function fetchLyrics(query: MetaQuery): Promise<OnlineMeta> {
  for (const variant of lyricsQueryVariants(query)) {
    const result = await fetchLyricsOnce(variant)
    if (result.lyrics) return result
  }
  return { title: null, artist: null, album: null, artworkUrl: null, lyrics: null }
}

/**
 * 在线补全结果的缓存键：查询键 + **查询策略版本**。
 *
 * ★ 版本号的作用：查询策略变过（iTunes 换港台区降级、LRCLIB 加繁体变体）之后，
 *   之前查空的那些键必须重新查一遍 —— 否则「确认没有」会被永久沿用，改了策略也
 *   体现不出来。策略一改就把版本 +1，旧记录自然作废。
 */
const ONLINE_CACHE_VERSION = 2

/** 只在缺字段时查外网；两路各自失败各自兜底，不互相拖累 */
async function completeOnline(
  query: MetaQuery,
  needInfo: boolean,
  needLyrics: boolean,
  force: boolean
): Promise<OnlineMeta | null> {
  const cache = loadOnlineCache()
  const key = `${ONLINE_CACHE_VERSION}:${JSON.stringify(query)}`
  const hit = cache[key]
  if (hit && !force && 'value' in hit) return hit.value

  const [info, lyrics] = await Promise.all([
    needInfo ? fetchItunes(query) : Promise.resolve(null),
    needLyrics ? fetchLyrics(query) : Promise.resolve(null)
  ])
  const value: OnlineMeta | null =
    info || lyrics
      ? {
          title: info?.title ?? null,
          artist: info?.artist ?? null,
          album: info?.album ?? null,
          artworkUrl: info?.artworkUrl ?? null,
          lyrics: lyrics?.lyrics ?? null
        }
      : null
  cache[key] = { at: Date.now(), value }
  const keys = Object.keys(cache)
  if (keys.length > ONLINE_CACHE_LIMIT) {
    for (const old of keys.slice(0, keys.length - ONLINE_CACHE_LIMIT)) delete cache[old]
  }
  saveOnlineCache()
  return value
}

/** 字节 → data URL；超上限就不给（一张封面顶多几 MB，IPC 不该扛更大的） */
export function localDataUrl(mime: string, bytes: Uint8Array): string | null {
  if (!mime.startsWith('image/') || bytes.byteLength === 0 || bytes.byteLength > COVER_LIMIT) {
    return null
  }
  return `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`
}

/** 同步歌词帧的毫秒时间戳 → LRC 的 `[mm:ss.xx]` */
function lrcTime(ms: number): string {
  const minutes = Math.floor(ms / 60_000)
  const seconds = Math.floor((ms % 60_000) / 1000)
  const hundredths = Math.floor((ms % 1000) / 10)
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`
}

/** 取第一条有内容的歌词帧：普通文本优先，其次把同步帧折成 LRC 行 */
export function lyricsFromTags(lyrics: readonly ILyricsTag[] | undefined): string | null {
  for (const tag of lyrics ?? []) {
    if (tag.text?.trim()) return tag.text
    const lines = tag.syncText ?? []
    if (lines.length > 0) {
      return lines
        .map((line) =>
          line.timestamp == null ? line.text : `[${lrcTime(line.timestamp)}]${line.text}`
        )
        .join('\n')
    }
  }
  return null
}

/** 同名附带文件的文件名（不含目录）；大小写留给用户所在文件系统去判 */
export function sidecarNamesFor(filePath: string): {
  lrc: string
  covers: readonly string[]
} {
  const base = path
    .basename(filePath)
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
  return { lrc: `${base}.lrc`, covers: [`${base}.jpg`, `${base}.jpeg`, `${base}.png`] }
}

function emptyMeta(filePath: string): LocalMeta {
  return {
    path: filePath,
    title: null,
    artist: null,
    album: null,
    albumArtist: null,
    year: null,
    genre: null,
    track: null,
    duration: null,
    coverDataUrl: null,
    lyrics: null
  }
}

/** music-metadata 的通用标签 → 我们的元数据；字段有值才写，缺失留给在线补全裁决 */
export function tagsToMeta(filePath: string, parsed: IAudioMetadata): LocalMeta {
  const common = parsed.common
  const picture = common.picture?.[0]
  const duration = parsed.format.duration
  return {
    path: filePath,
    title: common.title ?? null,
    artist: common.artist ?? null,
    album: common.album ?? null,
    albumArtist: common.albumArtist ?? null,
    year: common.year ?? null,
    genre: common.genres?.[0] ?? null,
    track: common.trackNumber ?? null,
    duration: duration != null && Number.isFinite(duration) ? duration : null,
    coverDataUrl: picture ? localDataUrl(picture.format, picture.data) : null,
    lyrics: lyricsFromTags(common.lyrics)
  }
}

/** 在同目录里按同名（大小写不敏感）找 `.lrc` 与封面图，各取一份、都有体积上限 */
async function readSidecar(
  filePath: string
): Promise<{ lyrics: string | null; coverDataUrl: string | null }> {
  const empty = { lyrics: null, coverDataUrl: null }
  const { lrc, covers } = sidecarNamesFor(filePath)
  const dir = path.dirname(filePath)
  let entries: string[]
  try {
    entries = await fs.readdir(dir)
  } catch {
    return empty
  }
  const byLower = new Map(entries.map((name) => [name.toLowerCase(), name]))
  const read = async (name: string | undefined, limit: number): Promise<Buffer | null> => {
    if (!name) return null
    const found = byLower.get(name.toLowerCase())
    if (!found) return null
    try {
      const full = path.join(dir, found)
      const stat = await fs.stat(full)
      if (!stat.isFile() || stat.size === 0 || stat.size > limit) return null
      return await fs.readFile(full)
    } catch {
      return null
    }
  }

  const lrcBytes = await read(lrc, LYRIC_LIMIT)
  const lyrics = lrcBytes ? lrcBytes.toString('utf8') : null
  let coverDataUrl: string | null = null
  for (const name of covers) {
    const bytes = await read(name, COVER_LIMIT)
    if (!bytes) continue
    const mime = name.endsWith('.png')
      ? 'image/png'
      : name.endsWith('.jpg')
        ? 'image/jpeg'
        : 'image/jpeg'
    coverDataUrl = localDataUrl(mime, bytes)
    if (coverDataUrl) break
  }
  return { lyrics, coverDataUrl }
}

async function load(filePath: string, force: boolean): Promise<LocalMeta> {
  const [parsed, sidecar] = await Promise.all([
    parseFile(filePath, { duration: true }).catch(() => null),
    readSidecar(filePath)
  ])
  const base = parsed ? tagsToMeta(filePath, parsed) : emptyMeta(filePath)
  const local: LocalMeta = {
    ...base,
    // 同名文件是用户显式放在旁边的，优先级高于内嵌帧（见方案里的字段优先级表）
    lyrics: sidecar.lyrics ?? base.lyrics,
    coverDataUrl: sidecar.coverDataUrl ?? base.coverDataUrl
  }

  const query = queryForMeta(local, titleOf(filePath))
  if (!query) return local
  const needInfo =
    isMissingTag(local.title) ||
    isMissingTag(local.artist) ||
    isMissingTag(local.album) ||
    !local.coverDataUrl
  const needLyrics = !local.lyrics?.trim()
  if (!needInfo && !needLyrics) return local
  return mergeOnlineMeta(local, await completeOnline(query, needInfo, needLyrics, force))
}

/** IPC 入口：先过白名单，再解析；失败一律返回 null，不把异常抛进渲染层 */
export function readLocalMetadata(filePath: string, force = false): Promise<LocalMeta | null> {
  if (typeof filePath !== 'string' || !isAnnouncedLocalFile(filePath) || !isAudioFile(filePath)) {
    return Promise.resolve(null)
  }
  if (force) cache.delete(filePath)
  const hit = cache.get(filePath)
  if (hit) return hit
  const task = load(filePath, force).catch((error: unknown) => {
    console.warn('[local-meta] 读取失败', error)
    return null
  })
  cache.set(filePath, task)
  return task
}

/**
 * IPC 入口：**服务器歌曲**的远程补全查询（渲染层经 state/song-metadata 调它）。
 *
 * 与本地文件那条（readLocalMetadata → load）共用同一套 completeOnline —— 同一个查询键
 * 两边都查过时，第二次直接吃落盘缓存，不再发请求。查询键在这里再校一遍：类型不对的当
 * 没有、标题缺失直接回 null —— 公共接口拿空键只会查回无关结果。失败与「确认没有」一律
 * 返回 null，不把异常抛进渲染层。
 */
export function queryRemoteMeta(request: RemoteMetaRequest): Promise<OnlineMeta | null> {
  const query = request?.query
  if (!query || typeof query !== 'object' || typeof query.title !== 'string') {
    return Promise.resolve(null)
  }
  const clean = cleanQuery(query)
  if (!clean) return Promise.resolve(null)
  const alias = request.alias ? cleanQuery(request.alias) : null
  const needInfo = !request.onlyLyrics
  return completeOnline(clean, needInfo, true, request.force ?? false).then((value) => {
    /*
     * 别名缓存：手动检索用的键常是用户改过的（原歌名带版本后缀，库里只有干净歌名）。
     * 把结果按原键也存一份 —— 下次自动补齐按原键查时直接命中，不必再发请求。
     */
    if (value && alias) writeOnlineCache(alias, value)
    return value
  })
}

/** 查询键归一：类型不对的当没有、标题缺失回 null（公共接口拿空键只会查回无关结果） */
function cleanQuery(query: MetaQuery): MetaQuery | null {
  if (!query || typeof query !== 'object' || typeof query.title !== 'string') return null
  const title = query.title.trim()
  if (!title) return null
  return {
    title,
    artist:
      typeof query.artist === 'string' && !isMissingTag(query.artist) ? query.artist.trim() : null,
    album:
      typeof query.album === 'string' && !isMissingTag(query.album) ? query.album.trim() : null,
    duration:
      typeof query.duration === 'number' && Number.isFinite(query.duration) && query.duration > 0
        ? query.duration
        : null
  }
}

/** 把一份结果写进落盘缓存（手动检索的别名用） */
function writeOnlineCache(query: MetaQuery, value: OnlineMeta | null): void {
  const cache = loadOnlineCache()
  cache[`${ONLINE_CACHE_VERSION}:${JSON.stringify(query)}`] = { at: Date.now(), value }
  const keys = Object.keys(cache)
  if (keys.length > ONLINE_CACHE_LIMIT) {
    for (const old of keys.slice(0, keys.length - ONLINE_CACHE_LIMIT)) delete cache[old]
  }
  saveOnlineCache()
}
