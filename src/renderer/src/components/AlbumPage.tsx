import { useEffect, useMemo, useRef, useState } from 'react'
import type { MouseEvent } from 'react'

import type { Song } from '@shared/types'
import {
  durationText,
  pickCoverUrl,
  totalDuration,
  truncatedNote,
  UNKNOWN_ALBUM
} from '@/lib/entity'
import { gradOf } from '@/lib/grad-of'
import { BTN_SOFT } from '@/lib/wbui'
import { useEntitySongs } from '@/lib/use-entity-songs'
import { useAuth } from '@/state/useAuth'
import { usePlayer } from '@/state/usePlayer'
import { usePlaylists } from '@/state/usePlaylists'
import { toast as pushToast } from '@/state/useToasts'
import { useUi, type NativeRoute } from '@/state/useUi'

import { EntityBack, EntityCover, EntityEmpty, EntityFoot } from './EntityPageParts'
import { LibraryList } from './LibraryCore'
import { ptRect } from './rmenu'
import { SongMenu, type SongMenuAction } from './SongMenu'
import { Icon } from './ui/Icon'

type AlbumRoute = Extract<NativeRoute, { name: 'album' }>

/**
 * 专辑页：封面 / 专辑名 / 歌手（可进歌手页）/ 年份、曲目数、总时长 / 播放全部 / 曲目列表。
 *
 * ★ 曲目顺序走 lib/entity 的 albumTracks（后端没有音轨号字段，按标题/文件名里的前导号降级），
 *   与歌手页横带里的同一张专辑顺序一致。
 * ★ `route.artist` 用来消歧同名专辑（不同歌手可能各有一张《精选》）；本机来源也能用它。
 */
export function AlbumPage({ route, active = true }: { route: AlbumRoute; active?: boolean }) {
  const navigate = useUi((s) => s.navigate)
  const back = useUi((s) => s.back)
  const authed = useAuth((s) => s.status === 'authenticated')
  const local = route.local === true || !authed
  const album = route.album
  const albumLabel = album || UNKNOWN_ALBUM

  const data = useEntitySongs({ kind: 'album', album, artist: route.artist, local })
  const favoriteIds = usePlaylists((s) => s.favoriteIds)
  const favs = useMemo(() => new Set(Array.from(favoriteIds, String)), [favoriteIds])
  const currentId = usePlayer((s) => {
    const song = s.currentSong()
    return song ? String(song.id) : null
  })

  const paneRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const [menu, setMenu] = useState<{ id: string; rect: DOMRect } | null>(null)

  useEffect(() => {
    setMenu(null)
    paneRef.current?.closest('.page-keep')?.scrollTo(0, 0)
  }, [album, route.artist, local])

  const cover = pickCoverUrl(data.songs)
  const year = data.songs.find((song) => Number(song.year) > 0)?.year ?? 0
  const albumArtist = route.artist || data.songs.find((song) => !!song.artist)?.artist || ''
  const menuSong = menu ? (data.songs.find((song) => String(song.id) === menu.id) ?? null) : null

  const goBack = () => {
    if (useUi.getState().history.length) back()
    else navigate({ name: 'library' })
  }
  const notify = (message: string) => pushToast(message)

  const playRow = (id: string) => {
    const index = data.songs.findIndex((song) => String(song.id) === id)
    if (index < 0) return
    void usePlayer.getState().playSongs(data.songs, index, { type: 'album', key: album })
  }
  const playAll = () => {
    if (!data.songs.length) {
      notify('这张专辑还没有可播放的歌')
      return
    }
    void usePlayer.getState().playSongs(data.songs, 0, { type: 'album', key: album })
    notify('播放「' + albumLabel + '」全部 ' + data.songs.length + ' 首')
  }
  const queue = (song: Song, position: 'next' | 'end') => {
    usePlayer.getState().addToQueue([song], position)
    notify(position === 'next' ? '已加入下一首播放' : '已加入播放队列')
  }
  const toggleFav = (id: string) => {
    const fav = !favoriteIds.has(Number(id))
    void usePlaylists
      .getState()
      .setFavorite(Number(id), fav)
      .then(() => notify(fav ? '已收藏' : '已取消收藏'))
      .catch((error: unknown) => {
        notify('收藏失败：' + (error instanceof Error ? error.message : '未知错误'))
      })
  }
  const openArtist = (name: string) => {
    if (!name) return
    navigate({ name: 'artist', artist: name, local })
  }

  const openMenu = (id: string, e: MouseEvent<HTMLElement>) => {
    if (!data.songs.some((song) => String(song.id) === id)) return
    if (e.type === 'contextmenu') {
      e.preventDefault()
      setMenu({ id, rect: ptRect(e.clientX, e.clientY) })
      return
    }
    if (menu && menu.id === id) {
      setMenu(null)
      return
    }
    setMenu({ id, rect: e.currentTarget.getBoundingClientRect() })
  }

  const actions: SongMenuAction[] = menuSong
    ? [
        { key: 'play', icon: 'i-play', label: '播放', run: () => playRow(String(menuSong.id)) },
        { key: 'next', icon: 'i-next', label: '下一首播放', run: () => queue(menuSong, 'next') },
        { key: 'queue', icon: 'i-queue', label: '加入播放队列', run: () => queue(menuSong, 'end') },
        ...(authed
          ? [
              {
                key: 'playlist',
                icon: 'i-list-add',
                label: '加入歌单…',
                sepBefore: true,
                run: () => notify('选择要加入的歌单…')
              },
              {
                key: 'fav',
                icon: 'i-heart',
                label: favs.has(String(menuSong.id)) ? '取消收藏' : '收藏',
                on: favs.has(String(menuSong.id)),
                run: () => toggleFav(String(menuSong.id))
              }
            ]
          : []),
        ...(menuSong.artist || albumArtist
          ? [
              {
                key: 'artist',
                icon: 'i-user',
                label: '查看歌手：' + (menuSong.artist || albumArtist),
                run: () => openArtist(menuSong.artist || albumArtist)
              }
            ]
          : [])
      ]
    : []

  const total = totalDuration(data.songs)
  const foot = [
    '共 ' + data.songs.length + ' 首',
    year ? String(year) + ' 年' : '',
    data.songs.length ? durationText(total) : '',
    local ? '本机文件' : truncatedNote(data.total, data.limit),
    '按音轨排序'
  ]
    .filter(Boolean)
    .join(' · ')

  const sub = data.loading
    ? '正在读取…'
    : data.songs.length
      ? `${data.songs.length} 首 · ${durationText(total)}` + (local ? ' · 本机文件' : '')
      : local
        ? '本机文件里没有这张专辑'
        : '曲库里没有这张专辑'

  return (
    <div
      ref={paneRef}
      className="content on flex min-h-full flex-col gap-3.5 relative px-7.5 py-6.5"
      data-pane="album"
    >
      <div className="entity-head">
        <EntityCover
          cover={cover}
          grad={gradOf(albumLabel)}
          initial={albumLabel.charAt(0).toUpperCase()}
        />
        <div className="entity-info">
          <EntityBack onClick={goBack} />
          <div className="entity-name">{albumLabel}</div>
          <div className="entity-sub">
            {albumArtist ? (
              <button className="entity-link" onClick={() => openArtist(albumArtist)}>
                {albumArtist}
              </button>
            ) : (
              <span>未知歌手</span>
            )}
            {year ? <span>{' · ' + year}</span> : null}
            <span>{' · ' + sub}</span>
          </div>
          <div className="entity-acts">
            <button className={`btn-solid${data.songs.length ? '' : ' is-off'}`} onClick={playAll}>
              <Icon name="i-play" />
              播放全部
            </button>
            <button className={BTN_SOFT} onClick={data.reload}>
              刷新
            </button>
          </div>
        </div>
      </div>

      {data.loading && !data.songs.length ? (
        <div className="entity-loading">正在读取…</div>
      ) : data.error === 'no-client' ? (
        <EntityEmpty
          icon="i-alert"
          title="未连接服务器"
          hint="连接服务器后，就能查看服务器曲库里的这张专辑"
        />
      ) : data.error === 'failed' ? (
        <EntityEmpty
          icon="i-alert"
          title="读取失败"
          hint="服务器没有按时响应，可以重试一次"
          onRetry={data.reload}
        />
      ) : !data.songs.length ? (
        <EntityEmpty
          icon={local ? 'i-folder' : 'i-disc'}
          title={local ? '本机没有这张专辑的歌' : '曲库里没有这张专辑的歌'}
          hint={
            local
              ? '打开过的本机文件里没有匹配的歌；可以再拖一批文件进来'
              : '可能这些歌已被移除，或者当前服务器上没有这张专辑'
          }
          onRetry={data.reload}
        />
      ) : (
        <LibraryList
          flow
          songs={data.rows}
          view="list"
          current={active ? currentId : null}
          selected={null}
          withSrc={!local}
          withAct
          favs={favs}
          moreId={menu?.id}
          footer={<EntityFoot>{foot}</EntityFoot>}
          onSelect={() => undefined}
          onPlay={playRow}
          onFav={authed ? toggleFav : undefined}
          onMore={openMenu}
        />
      )}

      <SongMenu
        menu={menu}
        onClose={() => setMenu(null)}
        menuRef={menuRef}
        song={menuSong}
        actions={actions}
      />
    </div>
  )
}
