/**
 * 歌曲元数据的「缺口判定」与「补齐」（纯函数，可单测）。
 *
 * ★ 判据是**界面到底能不能用**，而不是「字段是不是空字符串」。后端给回来的 Song 是
 *   「音频文件内嵌标签 + 网络（音源插件 / 缓存回填）」两条路的合并结果，两边都可能只给一半 ——
 *   于是「标题空」「歌手空」「两个封面字段都空」「没有歌词地址」这几种形态必须在**同一条判据**
 *   上定义：补齐（要不要发网络查询）与降级显示（拿什么顶上去）各判各的，就会出现
 *   「界面已经显示『未知歌手』了，补齐逻辑却认为信息齐全、不去查」这种自相矛盾的组合。
 *
 * ★ 补齐只填空缺、绝不覆盖：手上这份数据里已经有的字段（含用户手动编辑过的标签）永远优先。
 *   这条不是为了省事 —— 「刷新元数据」是服务端的后台任务，它跑完时队列里那份副本可能还是旧的，
 *   拿「新查到的空值」去盖有值的那份，等于把用户刚编辑好的标签擦掉。
 */

import { isMissingTag, queryForMeta, titleOf, type MetaQuery, type OnlineMeta } from './local-file'
import type { Song } from './types'

/** 一首歌在元数据上有哪些空缺 */
export interface MetadataGaps {
  title: boolean
  artist: boolean
  album: boolean
  /** 后端封面与原始音源封面**都**没有（只有其中一个不算缺，见 songCoverUrl） */
  cover: boolean
  /** 没有歌词来源（本地歌曲不判：它的歌词可能内嵌在文件里，后端按需现取） */
  lyric: boolean
  /** 技术元数据（时长 / 码率 / 采样率 / 格式）缺失 —— 只有网络歌曲会这样 */
  technical: boolean
  /** 有任何一项缺失，即「值得发一次网络查询」 */
  any: boolean
}

/** 字段「有内容」的判据：`null`、`undefined`、空白串一视同仁 */
export function filled(value: string | null | undefined): boolean {
  return (value ?? '').trim().length > 0
}

/**
 * 找出这首歌缺了哪些字段。
 *
 * 三个刻意的例外：
 *   * **歌词**：客户端本地文件（id ≤ 0）不判 —— 它的歌词内嵌在音频文件里 / 由本地
 *     补全管线（main/local-metadata → local-lyrics）负责，且它根本不走服务端补齐。
 *     **服务器的本地档（type='local'、id>0）照判**：后端没扫出歌词是常态（一批歌
 *     `lyric_url` 为空），此时客户端的远程补全（LRCLIB 文本）应该顶上 —— 否则同一首
 *     歌在本地模式有词、在服务器模式没有。播放时的优先级仍是「服务器端点 > 远程
 *     文本」，见 playerCore 的 loadLyrics。
 *   * **封面**：`cover_url`（后端出图）与 `source_cover_url`（原始音源地址）任一非空即算有，
 *     因为渲染时本来就会退到后者（songCoverUrl）。
 *   * **技术元数据**：只有 `remote` 会缺 —— 本地歌曲是扫描时 ffprobe 出来的，缺了说明文件本身
 *     没读出来，那也不是「再查一次网络」能解决的（后端那套补齐同样只看网络歌曲）。
 */
export function findMetadataGaps(song: Song): MetadataGaps {
  const title = !filled(song.title)
  const artist = !filled(song.artist)
  const album = !filled(song.album)
  const cover = !filled(song.cover_url) && !filled(song.source_cover_url)
  const lyric = song.id > 0 && !filled(song.lyric_url) && !filled(song.lyric_remote_url)
  const technical =
    song.type === 'remote' &&
    (song.duration <= 0 || song.bit_rate <= 0 || song.sample_rate <= 0 || !filled(song.format))

  return {
    title,
    artist,
    album,
    cover,
    lyric,
    technical,
    any: title || artist || album || cover || lyric || technical
  }
}

/** 可以用「补齐」填上的字段 —— 列表只有这一份，mergeMetadata 按它逐个判 */
const PATCHABLE_TEXT_FIELDS = [
  'title',
  'artist',
  'album',
  'genre',
  'language',
  'style',
  'format',
  'cover_url',
  'source_cover_url',
  'lyric_url',
  'lyric_remote_url'
] as const satisfies readonly (keyof Song)[]

const PATCHABLE_NUMBER_FIELDS = [
  'duration',
  'bit_rate',
  'sample_rate',
  'file_size',
  'year'
] as const satisfies readonly (keyof Song)[]

/**
 * 把 `fresh` 里**当前这份缺的**字段补进 `current`（原地不动，返回新对象）。
 *
 * ★ 什么都没补到时**返回原对象**（引用不变）。这件小事有两个作用：
 *   1. 队列里那份副本不会被无谓地换掉 —— 播放条、媒体控件、托盘都靠引用比较决定要不要动；
 *   2. 调用方据 `merged === current` 就能知道「服务端那边也没有」，进而去请服务端补齐
 *      （见 state/song-metadata.ts），不必再比一遍字段。
 *
 * ★ `updated_at` 只在真的有字段被补上时才采用 `fresh` 的值：它是各处缓存（歌词等）的键，
 *   没有变化就换掉它等于把已有的缓存全部作废。
 */
export function mergeMetadata(current: Song, fresh: Song): Song {
  if (current.id !== fresh.id) return current

  const next: Song = { ...current }
  let patched = false

  for (const field of PATCHABLE_TEXT_FIELDS) {
    const before = current[field]
    const after = fresh[field]
    if (filled(before) || !filled(after)) continue
    // 上面两道判断已经排除了空值，这里的断言只是让 TS 认下 after 的类型
    next[field] = after as string
    patched = true
  }

  for (const field of PATCHABLE_NUMBER_FIELDS) {
    const before = current[field]
    const after = fresh[field]
    // 0 就是「没有」：时长/码率这些字段后端缺席时给的是零值
    if (before > 0 || after <= 0) continue
    next[field] = after
    patched = true
  }

  if (!patched) return current
  next.updated_at = fresh.updated_at
  return next
}

/**
 * 集中状态（useSongInfo）的写入合并：**新来的副本为准，另一份里补齐过的字段不丢**。
 *
 * useSongInfo 按 id 存「每首歌的最新一份」，写它的来源有两类：
 *   · 服务器数据（曲库列表 / GET /songs/{id}）—— 它不知道客户端补齐过什么，整份盖会把
 *     iTunes 补到的 `cover_url` 擦回空，播放条 / 队列当场退回缺省渐变；
 *   · 客户端补齐结果（远程查询 / 本地元数据）—— 字段本来就齐全，原样落。
 * 口径：incoming **有值**的字段一律以它为准（服务器的更新照常传播）；incoming **留空**
 * 的字段保留 stored 的值（多半是客户端补齐的；少数是服务器旧版给的 —— 「服务器主动清空
 * 某字段」这个方向不传播，可接受的代价）。`updated_at` 恒取 incoming 的：缓存键跟着
 * 服务器版本走，不因保留补齐字段而漂移。
 *
 * 什么都没保留时返回 incoming 本身（引用稳定：调用方据引用判断要不要动界面）。
 */
export function mergeSongKeepFilled(incoming: Song, stored: Song | undefined): Song {
  if (!stored || stored.id !== incoming.id) return incoming

  const next: Song = { ...incoming }
  let kept = false

  for (const field of PATCHABLE_TEXT_FIELDS) {
    if (filled(incoming[field]) || !filled(stored[field])) continue
    next[field] = stored[field] as string
    kept = true
  }

  for (const field of PATCHABLE_NUMBER_FIELDS) {
    if (incoming[field] > 0 || stored[field] <= 0) continue
    next[field] = stored[field]
    kept = true
  }

  return kept ? next : incoming
}

/**
 * 封面地址：后端封面缺失时退到**原始音源封面**。
 *
 * 后端的两个字段是分开的：`cover_url` 是它自己出图（内嵌封面 / 缓存的本地图），
 * `source_cover_url` 是音源那边给的原始地址（`cover_url` 非空时也照样保留，供编辑用）。
 * 于是「内嵌封面没有、但音源给了图」是很常见的一种状态 —— 不接上的话播放条与满窗播放
 * 就是一块灰底，而图其实一直躺在数据里。返回空串表示两边都没有（调用方走占位封面）。
 */
export function songCoverUrl(song: Song | null | undefined): string {
  if (!song || filled(song.cover_url)) return (song?.cover_url ?? '').trim()
  return filled(song.source_cover_url) ? song.source_cover_url!.trim() : ''
}

/**
 * 标题兜底：元数据里没有标题时用**文件名**（去掉扩展名），再没有才给一句人话。
 *
 * 只用在展示上 —— 不写回数据，也不参与「有没有缺口」的判定：文件名是猜测，不是元数据。
 */
export function fallbackTitle(song: Song | null | undefined): string {
  if (!song) return '未在播放'
  if (filled(song.title)) return song.title
  const base = (song.file_path ?? '').split(/[\\/]/).pop() ?? ''
  const stem = base.replace(/\.[a-z0-9]{2,5}$/i, '').trim()
  return stem || '未知歌曲'
}

/**
 * 元数据缓存键：`id + updated_at`。
 *
 * 与歌词缓存同一套口径（见 playerCore 的 lyricCacheKey）：同一首歌的数据被服务端改过之后
 * `updated_at` 会变，键也就变了 —— 于是「扫描 / 刷新元数据之后要重新问一次」是自动成立的，
 * 不必额外去作废缓存。
 */
export function metadataCacheKey(song: Song): string {
  return `${song.id}:${song.updated_at}`
}

/* ─────────────────── 服务器歌曲的远程补全 ─────────────────── */

/*
 * 本地模式（main/local-metadata）在起播时会用公共接口（iTunes / LRCLIB）补缺字段；
 * 服务器模式此前只有「再问一次后端」这一条路，后端也给不出时封面就是一块灰底。
 * 下面两个纯函数让服务器歌曲走**同一套**远程补全：查询键、候选挑选与「键不合格
 * 不联网」的闸门全在 shared 里（queryForMeta 等都在 local-file.ts），主进程只负责
 * 发请求与缓存（见 main/local-metadata 的 queryRemoteMeta）—— 两个模式共用一份
 * 落盘缓存，同一个键两边都查过时第二次直接吃缓存。
 */

/**
 * 从一首**服务器歌曲**组装远程补全的查询键。
 *
 * 与本地模式走同一个 `queryForMeta`：标题 / 艺人 / 专辑有哪个用哪个，标题缺失退到
 * 文件名，艺人缺失退到「艺人 - 标题」形态的拆分；查询键不合格（纯 track01.mp3 这类，
 * 且没有艺人/专辑可依）返回 null —— 那种键去问公共接口只会补回另一首歌。
 */
export function metaQueryFromSong(song: Song): MetaQuery | null {
  return queryForMeta(
    {
      path: song.file_path ?? '',
      title: song.title,
      artist: song.artist,
      album: song.album,
      albumArtist: null,
      year: song.year > 0 ? song.year : null,
      genre: song.genre,
      track: null,
      duration: song.duration > 0 ? song.duration : null,
      coverDataUrl: null,
      lyrics: null
    },
    song.file_path ? titleOf(song.file_path) : song.title
  )
}

/**
 * 远程补全结果并入服务器歌曲。
 *
 * ★ 只补缺、不覆盖：服务器已给的（含用户手改过的标签）一律保留 —— 与 mergeMetadata
 *   同一条规矩。优先级即「服务器数据 > 远程数据 > 缺省显示」：这一步只发生在服务器
 *   查询（GET /songs/{id} + mergeMetadata）**之后**，缺的才轮到远程；两层都给不出时
 *   界面走既有的降级（封面占位 / 标题退文件名，见 songCoverUrl / fallbackTitle）。
 *   * 封面只在两层都空时补 `cover_url`（与 findMetadataGaps.cover 同一口径 ——
 *     `source_cover_url` 有值时渲染本来就会退到它，轮不到远程）；
 *   * 远程补到的歌词是**文本**（LRCLIB），不是地址，不进 Song —— 由调用方经
 *     local-lyrics 交给播放器。
 * 什么都没补到返回 null（引用稳定的约定同 mergeMetadata），且**不动 `updated_at`**
 * —— 数据本身没被服务端改过，换掉它只会无谓作废歌词等缓存。
 */
export function mergeRemoteSongMeta(
  song: Song,
  online: OnlineMeta | null | undefined
): Song | null {
  if (!online) return null

  const next: Song = { ...song }
  let patched = false

  for (const field of ['title', 'artist', 'album'] as const) {
    const remote = online[field]
    if (isMissingTag(song[field]) && !isMissingTag(remote)) {
      // 上面已经排除了空值，这里的断言只是让 TS 认下 remote 的类型
      next[field] = remote as string
      patched = true
    }
  }

  if (!filled(song.cover_url) && !filled(song.source_cover_url) && filled(online.artworkUrl)) {
    next.cover_url = online.artworkUrl
    patched = true
  }

  return patched ? next : null
}
