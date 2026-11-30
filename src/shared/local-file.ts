/**
 * 本地文件播放：路径 ↔ 可播放地址 ↔ Song 的换算。
 *
 * 三处都要用同一份口径，所以放在 shared 里（纯函数，无副作用）：
 *   * 主进程：从启动参数 / macOS 的 open-file / 文件对话框里挑出音频文件（见 main/local-files.ts）；
 *   * 协议处理器：把地址还原回绝对路径去读字节（见 main/media-protocol.ts）；
 *   * 渲染层：把路径变成队列里的一首歌（见 renderer 的 state/useLocalFiles.ts）。
 *
 * ★ 为什么本地文件也要经一个**自定义协议**，而不是直接把 `file://` 交给 `<audio>`：
 *   页面运行在 http://localhost（开发态）或 file://（打包态），而 Chromium 不允许 http(s)
 *   页面加载 file:// 子资源（"Not allowed to load local resource"），于是这条路只在打包态
 *   成立、开发态静默哑掉。自定义协议两种运行方式下都成立，且响应头（Content-Type / Range）
 *   由我们自己给 —— 大文件拖动进度条要靠它。
 *
 * ★ 为什么只认这几类扩展名：它们都是 Chromium **真能解码**的格式。认领了却放不出来
 *   （wma / ape / wv / dsf 这类）比不认领更糟 —— 用户双击之后只得到一句「无法解码」，
 *   而系统里那份文件关联已经被我们抢走了。
 */

import { foldScript } from './s2t'
import type { Song } from './types'

/** 本地文件的播放协议（主进程在 ready 之前注册为特权协议，见 main/media-protocol.ts） */
export const LOCAL_FILE_SCHEME = 'songloft-media'
/** URL 里的固定 host。带 host 才是「标准 URL」，Chromium 才会给它与 http 同等的待遇 */
export const LOCAL_FILE_HOST = 'local'

/** 认得（且放得出）的音频扩展名 → MIME */
export const AUDIO_MIME_TYPES: Readonly<Record<string, string>> = {
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  wav: 'audio/x-wav'
}

/** 全部认得的音频扩展名（不带点，小写） */
export const AUDIO_EXTENSIONS: readonly string[] = Object.keys(AUDIO_MIME_TYPES)

/** 扩展名（小写，不带点）；没有扩展名时返回空串 */
export function extensionOf(path: string): string {
  const name = baseName(path)
  const dot = name.lastIndexOf('.')
  if (dot <= 0 || dot === name.length - 1) return ''
  return name.slice(dot + 1).toLowerCase()
}

/**
 * 取路径最后一段。
 *
 * ★ 刻意不 import node:path：这个模块要能被渲染层（沙箱里没有 Node）直接用，
 *   而 Windows 的 `\` 与 POSIX 的 `/` 都得认 —— 两端各写一份才是真正会漂移的地方。
 */
export function baseName(path: string): string {
  const normalized = path.replace(/[\\/]+$/, '')
  const at = Math.max(normalized.lastIndexOf('/'), normalized.lastIndexOf('\\'))
  return at < 0 ? normalized : normalized.slice(at + 1)
}

/** 文件名的「标题」形态：去掉扩展名（`05 - 夜曲.flac` → `05 - 夜曲`） */
export function titleOf(path: string): string {
  const name = baseName(path)
  const ext = extensionOf(path)
  return ext ? name.slice(0, name.length - ext.length - 1) : name
}

/** 这是不是一个我们放得出来的音频文件 */
export function isAudioFile(path: string): boolean {
  return extensionOf(path) in AUDIO_MIME_TYPES
}

/** 该文件的 MIME；认不出来返回 null */
export function audioMimeFor(path: string): string | null {
  return AUDIO_MIME_TYPES[extensionOf(path)] ?? null
}

/**
 * 从一串参数里挑出「像是音频文件路径」的那些。
 *
 * 启动参数里混着开关（`--inspect`）、应用自己的可执行文件路径（`/opt/.../songloft-desktop`）、
 * 以及 Electron 的其它参数，所以只按扩展名挑 —— 真实存在与否由主进程去 stat（这里没有 fs）。
 */
export function pickAudioPaths(args: readonly string[]): string[] {
  return args.filter((arg) => !arg.startsWith('-') && isAudioFile(arg))
}

/** 绝对路径 → 可播放地址 */
export function localFileUrl(absolutePath: string): string {
  return `${LOCAL_FILE_SCHEME}://${LOCAL_FILE_HOST}/${encodeURIComponent(absolutePath)}`
}

/** 可播放地址 → 绝对路径（不是我们的地址就返回 null） */
export function pathFromLocalFileUrl(url: string): string | null {
  if (!isLocalFileUrl(url)) return null
  try {
    const { pathname } = new URL(url)
    const decoded = decodeURIComponent(pathname.replace(/^\/+/, ''))
    return decoded || null
  } catch {
    return null
  }
}

/** 这个地址是我们的本地文件协议吗 */
export function isLocalFileUrl(url: string | null | undefined): boolean {
  return typeof url === 'string' && url.toLowerCase().startsWith(`${LOCAL_FILE_SCHEME}://`)
}

/** 这首歌来自本地文件吗（看地址而不是看 type：type 是后端曲库的语义，本地文件不入库） */
export function isLocalFileSong(song: Pick<Song, 'url' | 'source_url'>): boolean {
  return isLocalFileUrl(song.url) || isLocalFileUrl(song.source_url)
}

/** FNV-1a（32 位）—— 只为把路径折成一个稳定的数字，不做任何安全用途 */
function fnv1a(input: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash >>> 0
}

/**
 * 本地文件的歌曲 id：路径的稳定散列**取负**。
 *
 * ★ 为什么取负：服务端曲库的 id 全是正整数，负数于是永远撞不上 —— 而「撞上」的后果是
 *   灾难性的（收藏 / 播放上报会落到曲库里另一首歌头上）。顺带还有一个好处：界面上
 *   `id < 0` 一眼就是「这不是曲库里的歌」（所有要走服务端的动作都据此让开）。
 * ★ 为什么按路径散列而不是用一个自增计数：同一首歌反复打开（双击、拖入、重启后再开）
 *   拿到的 id 必须一样，否则队列去重、歌词缓存、React key 都会各自认成两首。
 */
export function localSongId(absolutePath: string): number {
  return -(fnv1a(absolutePath) % 0x7fffffff) - 1
}

/**
 * 主进程从音频文件读出的元数据（只含本机来源：内嵌标签 + 同名附带文件）。
 *
 * ★ 字段一律可为 null：「没有」和「空串」是两回事，在线补全要靠它判断该不该补。
 *   coverDataUrl 直接是 data:image/...;base64,...，渲染层的 CoverImg 能直接显示；
 *   lyrics 是 LRC 文本，交给既有 parseLyrics 解析。
 */
export interface LocalMeta {
  path: string
  title: string | null
  artist: string | null
  album: string | null
  albumArtist: string | null
  year: number | null
  genre: string | null
  track: number | null
  duration: number | null
  coverDataUrl: string | null
  lyrics: string | null
}

/** 公共 API 只用来补这几项；本地已有的值永远优先 */
export interface OnlineMeta {
  title: string | null
  artist: string | null
  album: string | null
  artworkUrl: string | null
  lyrics: string | null
}

/** 查询键：只含标题/艺人/专辑与时长，绝不夹带本地路径 */
export interface MetaQuery {
  title: string
  artist: string | null
  album: string | null
  duration: number | null
}

const MISSING_TAGS = new Set([
  '未知',
  '未知艺术家',
  '未知歌手',
  '未知专辑',
  '无标题',
  'unknown',
  'untitled',
  'n/a',
  '-',
  '--'
])

/** 标签算不算「缺」：空白、占位词、纯轨道号都算；半角/全角空格先归一 */
export function isMissingTag(value: string | number | null | undefined): boolean {
  if (value == null) return true
  if (typeof value === 'number') return !Number.isFinite(value) || value <= 0
  const normalized = value
    .replace(/[\s\u3000]+/g, ' ')
    .trim()
    .toLowerCase()
  return !normalized || MISSING_TAGS.has(normalized) || /^\d+$/.test(normalized)
}

/** 归一化用于匹配：大小写、空白、常见括号不计 */
export function normalizeTag(value: string | null | undefined): string {
  return (value ?? '')
    .replace(/[\s\u3000]+/g, '')
    .replace(/[（）()【】]|\[|\]/g, '')
    .toLowerCase()
}

/** 从「艺人 - 标题」形态的文件名拆出候选（拆分失败返回 null） */
export function splitArtistTitle(fallbackTitle: string): { artist: string; title: string } | null {
  const at = fallbackTitle.search(/\s+[-–—]\s+/)
  if (at < 0) return null
  const artist = fallbackTitle.slice(0, at).trim()
  const title = fallbackTitle
    .slice(at)
    .trim()
    .replace(/^\s*[-–—]\s*/, '')
    .trim()
  return artist && title ? { artist, title } : null
}

/**
 * 组查询键：必须有内嵌艺人/专辑，或文件名是「艺人 - 标题」；纯 track01.mp3 不查外网。
 * 标题只有文件名时仍可查，但查询串里不含路径。
 */
export function queryForMeta(meta: LocalMeta | null, fallbackTitle: string): MetaQuery | null {
  const split = splitArtistTitle(fallbackTitle.trim())
  const hasTagKey = !isMissingTag(meta?.artist) || !isMissingTag(meta?.album)
  if (!hasTagKey && !split) return null

  const title = !isMissingTag(meta?.title)
    ? String(meta?.title).trim()
    : (split?.title ?? fallbackTitle.trim())
  if (isMissingTag(title)) return null
  const artist = !isMissingTag(meta?.artist)
    ? String(meta?.artist).trim()
    : !isMissingTag(meta?.albumArtist)
      ? String(meta?.albumArtist).trim()
      : split && !isMissingTag(split.artist)
        ? split.artist
        : null
  const album = !isMissingTag(meta?.album) ? String(meta?.album).trim() : null
  return { title, artist, album, duration: meta?.duration ?? null }
}

/**
 * iTunes 查询的地区降级链。
 *
 * 实测（2026-11）：CN 区的 Search API 对华语歌**一律回 0**（连周杰伦 / 王心凌都搜不到），
 * 而美区默认对内地歌返回**拼音/罗马化**（'Jie Mao Wan Wan'）和英文艺名（'Joey Yung'）——
 * 精确匹配必失败。真正带中文元数据的是港台区（繁体），所以含汉字的查询按
 * TW → HK → CN 降级（CN 兜底在链尾，成本一个请求）；纯西文查询维持美区默认。
 */
export function itunesCountryChain(query: MetaQuery): readonly string[] {
  const text = `${query.title}${query.artist ?? ''}`
  return /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/.test(text) ? ['TW', 'HK', 'CN'] : ['']
}

/** iTunes 候选：标题或艺人对不上就丢，避免把同名曲补成另一首 */
export function pickItunesCandidate<T extends { trackName?: string; artistName?: string }>(
  results: readonly T[],
  query: MetaQuery
): T | null {
  /*
   * 两边都先做**简繁折算**再比：港台区曲库的元数据是繁体（揮著翅膀的女孩 / 容祖兒），
   * 简体查询不做折算永远精确匹配不上 —— 这正是那批「明明 iTunes 有图却补不到封面」的歌。
   */
  const wantedTitle = foldScript(normalizeTag(query.title))
  const wantedArtist = foldScript(normalizeTag(query.artist))
  let loose: T | null = null
  for (const item of results) {
    const titleMatch = foldScript(normalizeTag(item.trackName)) === wantedTitle
    const artistMatch =
      Boolean(wantedArtist) && foldScript(normalizeTag(item.artistName)) === wantedArtist
    if (titleMatch && artistMatch) return item
    if (!loose && (titleMatch || artistMatch)) loose = item
  }
  return loose
}

/**
 * 剥掉歌名里的**版本后缀** —— 只为检索用，不改显示。
 *
 * ★ 为什么需要：下载来的歌常带一串后缀（`Wonderful U(Demo Version)-《圆》英语版`），
 *   公共歌词库里只有干净的歌名（`Wonderful U`）—— 带后缀去查必然落空。
 *   两条规则（都保守）：
 *   1. 去掉成对括号段（半角/全角圆括号、方括号、六角括号）；
 *   2. 去掉 `-` 之后的补充段（`Wonderful U-《圆》英语版` → `Wonderful U`）。
 *   ★ 只影响**歌词检索**：切错了顶多查不到（查不到就退回原样那个变体），
 *     显示用的歌名一个字都不改。
 */
export function stripVersionSuffix(title: string): string {
  const withoutBrackets = title.replace(/[(（[【][^)）\]】]*[)）\]】]/g, ' ').trim()
  // 横杠**前**必须有空格（免得切掉 'Love-Can' 这类词内连字符），后随可有可无
  // （'Wonderful U -《圆》英语版' 里横杠后紧跟书名号、没有空格）
  const dash = withoutBrackets.search(/\s[-–—]\s*/)
  if (dash > 1) return withoutBrackets.slice(0, dash).trim()
  return withoutBrackets
}

/**
 * 歌词查询的**变体**：原样 + 去版本后缀 + 繁体折算（后两者再组合一次）。
 *
 * ★ 为什么需要：公共歌词库（LRCLIB）里的中文条目**以繁体为主** —— 实测
 *   「一千零一个愿望」在 LRCLIB 里是「一千零一個願望」：用简体查 `/api/get` 回 404、
 *   `/api/search` 命中 0；换繁体立刻命中 6 条（含时长与本文件完全一致的那条）。
 *   与 iTunes 那侧同一个病（港台区元数据是繁体），所以查询键先折算一遍再查。
 * ★ 顺序即优先级，**逐个试到命中为止**（不会一次全打出去）：
 *   原样 → 去后缀 → 繁体 → 繁体+去后缀；排在后面的只在前面都落空时才发请求。
 */
export function lyricsQueryVariants(query: MetaQuery): MetaQuery[] {
  const trad = (value: string | null): string | null => (value ? foldScript(value) : null)
  const stripped = stripVersionSuffix(query.title)
  const trimmed = stripped && stripped !== query.title ? stripped : null
  const tradTitle = trad(query.title)

  const list: MetaQuery[] = [query]
  if (trimmed) list.push({ ...query, title: trimmed })
  if (tradTitle && tradTitle !== query.title) {
    list.push({ ...query, title: tradTitle, artist: trad(query.artist), album: trad(query.album) })
  }
  if (trimmed && tradTitle) {
    list.push({
      ...query,
      title: trad(trimmed) ?? trimmed,
      artist: trad(query.artist),
      album: trad(query.album)
    })
  }
  // 去重（折算 / 去后缀后可能与原样撞上）
  const seen = new Set<string>()
  return list.filter((item) => {
    const key = JSON.stringify(item)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/**
 * LRCLIB 候选：同步歌词优先，其次纯文本；确认纯音乐的记下来不再重试。
 *
 * ★ 给了 query 时先挑**对得上名字**的那条：LRCLIB 的 `/api/search` 是模糊匹配，
 *   同一个歌名的多个版本（Live / 翻唱 / 不同专辑）会一起回来 —— 不筛就可能把
 *   别的版本的词贴到这首歌上。名字比较与 iTunes 那边同一套口径（归一 + 简繁折算）。
 */
export function pickLyricsRecord<
  T extends {
    syncedLyrics?: string | null
    plainLyrics?: string | null
    instrumental?: boolean
    trackName?: string
    artistName?: string
  }
>(records: readonly T[], query?: MetaQuery): { lyrics: string | null; instrumental: boolean } {
  const wantedTitle = query ? foldScript(normalizeTag(query.title)) : ''
  const named = (record: T): boolean => {
    if (!query || !wantedTitle) return false
    // 标题对上即可：歌手名在库里常是英文别名（容祖儿 / Joey Yung），对不上很常见
    return foldScript(normalizeTag(record.trackName)) === wantedTitle
  }
  const pool = query && records.some(named) ? records.filter(named) : records
  for (const record of pool) {
    if (record.syncedLyrics?.trim()) return { lyrics: record.syncedLyrics, instrumental: false }
  }
  for (const record of pool) {
    if (record.plainLyrics?.trim()) return { lyrics: record.plainLyrics, instrumental: false }
  }
  return { lyrics: null, instrumental: records.length > 0 }
}

/** 按优先级表合并：本地（内嵌 > 同名文件）已有值一律保留，缺的才用在线结果 */
export function mergeOnlineMeta(meta: LocalMeta, online: OnlineMeta | null): LocalMeta {
  if (!online) return meta
  return {
    ...meta,
    title: isMissingTag(meta.title) ? (online.title ?? null) : meta.title,
    artist: isMissingTag(meta.artist)
      ? isMissingTag(meta.albumArtist)
        ? (online.artist ?? null)
        : meta.albumArtist
      : meta.artist,
    album: isMissingTag(meta.album) ? (online.album ?? null) : meta.album,
    coverDataUrl: meta.coverDataUrl ?? online.artworkUrl ?? null,
    lyrics: meta.lyrics ?? online.lyrics ?? null
  }
}

/** 最近播放的本地文件记录上限（与 recentSongIds 同口径） */
export const RECENT_LOCAL_LIMIT = 200

/**
 * 本地文件播放记录：按路径去重、最新置顶、超出上限丢最旧的。
 *
 * ★ 与主进程无关：纯函数，返回新数组，方便单测，也免得 patch 时误改 store 里的原数组。
 */
export function rememberLocalPath(paths: readonly string[], path: string): string[] {
  if (!path) return [...paths]
  return [path, ...paths.filter((p) => p !== path)].slice(0, RECENT_LOCAL_LIMIT)
}

/* ─────────────────── 按区间读文件（协议处理器用）─────────────────── */

export interface ByteRange {
  /** 起始字节（含） */
  start: number
  /** 结束字节（含） */
  end: number
}

/**
 * 解析 `Range: bytes=…` 请求头（**单区间**）。
 *
 * 为什么本地文件也要撑住 Range：`<audio>` 拖动进度条时不会重拉整份文件，而是发一个
 * 「从第 N 字节开始」的请求（大 FLAC 动辄几十上百 MB，整份重发等于拖动条卡死）。
 *
 * 返回值三种，调用方各走各的：
 *   * `null` —— 没有 Range、或写法认不出来 → 按整份响应处理（200）；
 *   * `'unsatisfiable'` —— 区间落在文件之外 → 回 416（按 RFC 7233，此时 Content-Range
 *     里的区间写作「未知」+ 文件总长）；
 *   * `{start, end}` —— 回 206 与这一段字节。
 *
 * ★ 多区间（`bytes=0-9,20-29`）只取第一段：Chromium 的媒体栈从不发多区间，而完整实现
 *   multipart/byteranges 要多一层封装 —— 那种复杂度换不来任何实际收益。
 */
export function parseByteRange(
  header: string | null | undefined,
  size: number
): ByteRange | 'unsatisfiable' | null {
  if (!header) return null
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim().split(',')[0]?.trim() ?? '')
  if (!match) return null
  const [, rawStart, rawEnd] = match
  if (size <= 0) return 'unsatisfiable'

  // `bytes=-500`：最后 500 个字节
  if (rawStart === '') {
    if (rawEnd === '') return null
    const suffix = Number(rawEnd)
    if (!Number.isFinite(suffix) || suffix <= 0) return 'unsatisfiable'
    return { start: Math.max(0, size - suffix), end: size - 1 }
  }

  const start = Number(rawStart)
  if (!Number.isFinite(start) || start >= size) return 'unsatisfiable'
  // `bytes=100-`：从 100 到文件末尾
  if (rawEnd === '') return { start, end: size - 1 }

  const end = Number(rawEnd)
  if (!Number.isFinite(end) || end < start) return 'unsatisfiable'
  return { start, end: Math.min(end, size - 1) }
}

/**
 * 绝对路径 → 一首「够播放器用」的 Song。
 *
 * 除标题（文件名）与格式（扩展名）之外一律留空：本地文件没有后端解析出的标签，
 * 硬塞假值（比如把路径当歌手）只会让界面显示一些并不存在的信息。
 */
export function songFromLocalFile(absolutePath: string): Song {
  const format = extensionOf(absolutePath)
  return {
    id: localSongId(absolutePath),
    // 归到 'local'：播放器据此走「没有别的源可找」那条重试策略（见 playerCore）
    type: 'local',
    title: titleOf(absolutePath),
    artist: null,
    album: null,
    year: 0,
    genre: null,
    language: null,
    style: null,
    duration: 0,
    file_path: absolutePath,
    url: localFileUrl(absolutePath),
    cover_url: null,
    lyric_url: null,
    lyric_remote_url: null,
    file_size: 0,
    format: format || null,
    bit_rate: 0,
    sample_rate: 0,
    source_url: null,
    source_cover_url: null,
    is_live: false,
    is_video: false,
    added_at: '',
    updated_at: ''
  }
}
