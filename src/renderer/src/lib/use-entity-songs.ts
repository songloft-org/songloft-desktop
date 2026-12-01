/**
 * 歌手页 / 专辑页的数据入口（两页共用）。
 *
 * 两条来源：
 *   · 服务器曲库（默认）：一次 `GET /songs?artist=` / `?album=`，**不分页** ——
 *     歌手页的「M 张专辑 / 每张几首」必须来自完整集合，分页会让统计随滚动漂移。
 *     量级有界（`ARTIST_LIMIT` / `ALBUM_LIMIT`），真的超了由页脚如实写「仅显示前 N 首」。
 *   · 本机文件（免登录，或登录用户在本地档里点进来的）：内存里过滤 `useLocalFiles.songs`，
 *     一个请求都不发。
 *
 * ★ 竞态用「请求序号 + 身份键」两件套：键（歌手/专辑/local/服务器地址）一变就重拉并
 *   丢弃旧响应；只靠序号挡不住「切到另一个歌手再切回来」时先发的旧响应落地。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { Song, SongQuery } from '@shared/types'

import { getSongs } from '@/api/endpoints'
import { useAuth } from '@/state/useAuth'
import { useLocalFiles } from '@/state/useLocalFiles'
import { useSongRows } from '@/lib/use-song-rows'

import { albumTracks, artistTracks } from './entity'
import type { LibraryRow } from './song-row'

/** 歌手页一次取到上限：歌手曲目通常在几百以内，2000 足够覆盖，且不让后端扫全库 */
const ARTIST_LIMIT = 2000
/** 专辑页上限：一张专辑几十首，500 已经是极宽裕的天花板 */
const ALBUM_LIMIT = 500

export type EntityKind = 'artist' | 'album'

export type EntitySourceError = 'no-client' | 'failed'

export type EntitySongs = {
  /** 原始歌（播放 / 入队要用它） */
  songs: Song[]
  /** 展示行（useSongRows：songToRow + 最新元数据 overlay） */
  rows: LibraryRow[]
  /** 服务器返回的总数（本机来源 = 过滤后的长度） */
  total: number
  /** 本次请求的条数上限；本机来源为 0（不截断） */
  limit: number
  loading: boolean
  error: EntitySourceError | null
  reload: () => void
}

export function useEntitySongs(input: {
  kind: EntityKind
  artist?: string
  album?: string
  /** true = 读本机文件（免登录 / 从本地档进入），不发服务器请求 */
  local?: boolean
}): EntitySongs {
  const { kind, artist, album, local = false } = input

  const client = useAuth((s) => (s.status === 'authenticated' ? s.client : null))
  const baseUrl = useAuth((s) => s.baseUrl)
  const localSongs = useLocalFiles((s) => s.songs)

  const [fetched, setFetched] = useState<Song[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<EntitySourceError | null>(null)
  const [attempt, setAttempt] = useState(0)

  const limit = kind === 'artist' ? ARTIST_LIMIT : ALBUM_LIMIT
  const target = kind === 'artist' ? (artist ?? '') : (album ?? '')
  /** 身份键：目标 / 来源 / 服务器都变了才重拉 */
  const key = `${kind}|${target}|${local ? 1 : 0}|${local ? '' : (baseUrl ?? '')}`

  // 序号守卫：只让「最后一次发出的请求」落地（切歌手 / 切专辑 / 重试都算新一次）
  const seqRef = useRef(0)
  useEffect(() => {
    if (local) {
      seqRef.current += 1
      setFetched([])
      setTotal(0)
      setLoading(false)
      setError(null)
      return
    }
    if (!target) {
      seqRef.current += 1
      setFetched([])
      setTotal(0)
      setLoading(false)
      setError(null)
      return
    }
    if (!client) {
      seqRef.current += 1
      setFetched([])
      setTotal(0)
      setLoading(false)
      setError('no-client')
      return
    }
    const token = ++seqRef.current
    setLoading(true)
    setError(null)
    const query: SongQuery =
      kind === 'artist'
        ? { artist: target, limit, sort: 'album', order: 'asc' }
        : { album: target, artist: artist || undefined, limit, sort: 'title', order: 'asc' }
    getSongs(client, query)
      .then((res) => {
        if (token !== seqRef.current) return
        setFetched(res.songs)
        setTotal(res.total ?? res.songs.length)
        setLoading(false)
      })
      .catch(() => {
        if (token !== seqRef.current) return
        setFetched([])
        setTotal(0)
        setError('failed')
        setLoading(false)
      })
    // key 已经覆盖 artist/album/local/baseUrl；client 换实例（重新登录）也重拉
  }, [key, attempt, local, target, kind, artist, limit, client])

  /** 本机来源：按歌手 / 专辑名精确过滤收件箱（大小写不敏感没必要 —— 是同一份元数据写回来的） */
  const localFiltered = useMemo(() => {
    if (!local) return []
    const list = localSongs.filter((song) => {
      if (kind === 'artist') return (song.artist ?? '') === target
      if ((song.album ?? '') !== target) return false
      return !artist || (song.artist ?? '') === artist
    })
    return kind === 'artist' ? artistTracks(list) : albumTracks(list)
  }, [local, localSongs, kind, target, artist])

  const songs = useMemo(() => {
    if (local) return localFiltered
    return kind === 'artist' ? artistTracks(fetched) : albumTracks(fetched)
  }, [local, localFiltered, kind, fetched])

  const rows = useSongRows(songs)

  const reload = useCallback(() => {
    setAttempt((n) => n + 1)
    if (!local) return
    // 本机来源没有请求可重发：让主进程重读这几个文件的内嵌标签（真刷新，不是转圈）
    const ids = useLocalFiles
      .getState()
      .songs.filter((song) => {
        if (kind === 'artist') return (song.artist ?? '') === target
        return (song.album ?? '') === target
      })
      .map((song) => song.id)
    if (ids.length) useLocalFiles.getState().refreshMetadata(ids)
  }, [local, kind, target])

  return {
    songs,
    rows,
    total: local ? songs.length : total,
    limit: local ? 0 : limit,
    loading: local ? false : loading,
    error: local ? null : error,
    reload
  }
}
