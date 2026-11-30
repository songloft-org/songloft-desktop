/**
 * 本地音频的元数据：内嵌标签/封面/歌词 + 同目录同名附带文件。
 *
 * ★ 只读两个来源：音频文件本身（music-metadata）与它旁边的 `.lrc` / 图片。
 *   不猜 `cover.jpg`、不扫整棵目录；同名判定大小写不敏感（POSIX 上很常见）。
 * ★ 路径必须先在本次会话里公告过（见 main/local-files.ts），且扩展名在音频白名单内 ——
 *   与 media-protocol 同一套双闸，别的进程不能借这条 IPC 读任意文件。
 * ★ 这个文件此刻只做**本机**读取；在线补全（iTunes / LRCLIB）由后续的同名流程按缺字段补，
 *   永不把本地路径发出去。
 */

import fs from 'node:fs/promises'
import path from 'node:path'

import { parseFile, type IAudioMetadata, type ILyricsTag } from 'music-metadata'

import { isAudioFile, type LocalMeta } from '@shared/local-file'

import { isAnnouncedLocalFile } from './local-files'

const COVER_LIMIT = 2 * 1024 * 1024
const LYRIC_LIMIT = 256 * 1024

/** 同一首歌反复打开不重复解析（本次会话有效） */
const cache = new Map<string, Promise<LocalMeta | null>>()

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

async function load(filePath: string): Promise<LocalMeta> {
  const [parsed, sidecar] = await Promise.all([
    parseFile(filePath, { duration: true }).catch(() => null),
    readSidecar(filePath)
  ])
  const base = parsed ? tagsToMeta(filePath, parsed) : emptyMeta(filePath)
  return {
    ...base,
    // 同名文件是用户显式放在旁边的，优先级高于内嵌帧（见方案里的字段优先级表）
    lyrics: sidecar.lyrics ?? base.lyrics,
    coverDataUrl: sidecar.coverDataUrl ?? base.coverDataUrl
  }
}

/** IPC 入口：先过白名单，再解析；失败一律返回 null，不把异常抛进渲染层 */
export function readLocalMetadata(filePath: string): Promise<LocalMeta | null> {
  if (typeof filePath !== 'string' || !isAnnouncedLocalFile(filePath) || !isAudioFile(filePath)) {
    return Promise.resolve(null)
  }
  const hit = cache.get(filePath)
  if (hit) return hit
  const task = load(filePath).catch((error: unknown) => {
    console.warn('[local-meta] 读取失败', error)
    return null
  })
  cache.set(filePath, task)
  return task
}
