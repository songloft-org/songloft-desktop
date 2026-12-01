import { useEffect, useMemo, useRef, useState } from 'react'
import type { MouseEvent } from 'react'

import type { Song } from '@shared/types'
import { albumGroups, durationText, pickCoverUrl, totalDuration, truncatedNote } from '@/lib/entity'
import { BTN_SOFT } from '@/lib/wbui'
import { useEntitySongs } from '@/lib/use-entity-songs'
import { useAuth } from '@/state/useAuth'
import { usePlayer } from '@/state/usePlayer'
import { usePlaylists } from '@/state/usePlaylists'
import { toast as pushToast } from '@/state/useToasts'
import { useUi, type NativeRoute } from '@/state/useUi'

import { AlbumCard, EntityBack, EntityCover, EntityEmpty, EntityFoot } from './EntityPageParts'
import { LibraryList } from './LibraryCore'
import { ptRect } from './rmenu'
import { SongMenu, type SongMenuAction } from './SongMenu'
import { Icon } from './ui/Icon'

type ArtistRoute = Extract<NativeRoute, { name: 'artist' }>

/**
 * 歌手页：头像 / 名称 / 歌曲数与专辑数 / 播放全部 / 专辑横带 / 全部歌曲。
 *
 * ★ 数据源由路由的 `local` 与登录态共同决定（见 useEntitySongs）：服务器曲库按 artist 精确查，
 *   本机文件在收件箱里过滤。两条来源的展示与交互完全一致，只有页脚会注明「本机文件」。
 * ★ 页面在槽里常驻（App 的 page-keep）：切歌手只换 route，不重新挂载 —— 所以菜单与滚动
 *   要跟着歌手变，见下面那条 effect。
 */
export function ArtistPage({ route, active = true }: { route: ArtistRoute; active?: boolean }) {
  const navigate = useUi((s) => s.navigate)
  const back = useUi((s) => s.back)
  const authed = useAuth((s) => s.status === 'authenticated')
  // 路由明确要走本机，或当前根本没有会话（登录页之外切回来 / 退出登录）：都按本机数据看
  const local = route.local === true || !authed
  const artist = route.artist

  const data = useEntitySongs({ kind: 'artist', artist, local })
  const favoriteIds = usePlaylists((s) => s.favoriteIds)
  const favs = useMemo(() => new Set(Array.from(favoriteIds, String)), [favoriteIds])
  const currentId = usePlayer((s) => {
    const song = s.currentSong()
    return song ? String(song.id) : null
  })

  const paneRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const [menu, setMenu] = useState<{ id: string; rect: DOMRect } | null>(null)

  // 换歌手 / 换来源：菜单收起、页面滚回顶部（槽常驻，不重置就会停在上一位歌手的滚动位置）
  useEffect(() => {
    setMenu(null)
    paneRef.current?.closest('.page-keep')?.scrollTo(0, 0)
  }, [artist, local])

  /* 缺专辑名的歌（`album` 为空）仍留在下面的歌曲列表里，但不进横带：
     横带是「进专辑页」的入口，而空专辑名没有独立的页可进。 */
  const albums = useMemo(
    () => albumGroups(data.songs).filter((group) => !!group.name),
    [data.songs]
  )
  const cover = pickCoverUrl(data.songs)
  const grad = albums.find((group) => group.coverUrl)?.grad ?? 'g1'
  const menuSong = menu ? (data.songs.find((song) => String(song.id) === menu.id) ?? null) : null

  const goBack = () => {
    // 历史为空（深链 / 刷新后直接落在这一页）：回曲库，不要让返回键变成死按钮
    if (useUi.getState().history.length) back()
    else navigate({ name: 'library' })
  }

  const notify = (message: string) => pushToast(message)

  const playRow = (id: string) => {
    const index = data.songs.findIndex((song) => String(song.id) === id)
    if (index < 0) return
    void usePlayer.getState().playSongs(data.songs, index, { type: 'artist', key: artist })
  }
  const playAll = () => {
    if (!data.songs.length) {
      notify('这位歌手还没有可播放的歌')
      return
    }
    void usePlayer.getState().playSongs(data.songs, 0, { type: 'artist', key: artist })
    notify('播放「' + artist + '」全部 ' + data.songs.length + ' 首')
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

  // 菜单条目由本页能力决定：不含「从曲库移除」这类破坏性动作（那是曲库页的事）
  const actions: SongMenuAction[] = menuSong
    ? [
        { key: 'play', icon: 'i-play', label: '播放', run: () => playRow(String(menuSong.id)) },
        {
          key: 'next',
          icon: 'i-next',
          label: '下一首播放',
          run: () => queue(menuSong, 'next')
        },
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
        ...(menuSong.album
          ? [
              {
                key: 'album',
                icon: 'i-disc',
                label: '查看专辑：' + menuSong.album,
                sepBefore: !authed,
                run: () =>
                  navigate({
                    name: 'album',
                    album: menuSong.album ?? '',
                    artist: menuSong.artist ?? artist,
                    local
                  })
              }
            ]
          : [])
      ]
    : []

  const foot = [
    '共 ' + data.songs.length + ' 首',
    albums.length ? albums.length + ' 张专辑' : '',
    data.songs.length ? durationText(totalDuration(data.songs)) : '',
    local ? '本机文件' : truncatedNote(data.total, data.limit),
    '按专辑分组，同一专辑内按音轨'
  ]
    .filter(Boolean)
    .join(' · ')

  const sub = data.loading
    ? '正在读取…'
    : data.songs.length
      ? `${data.songs.length} 首歌曲 · ${albums.length} 张专辑` + (local ? ' · 本机文件' : '')
      : local
        ? '本机文件里没有这位歌手'
        : '曲库里没有这位歌手'

  return (
    <div
      ref={paneRef}
      className="content on flex min-h-full flex-col gap-3.5 relative px-7.5 py-6.5"
      data-pane="artist"
    >
      <div className="entity-head">
        <EntityCover cover={cover} grad={grad} initial={artist.charAt(0).toUpperCase()} round />
        <div className="entity-info">
          <EntityBack onClick={goBack} />
          <div className="entity-name">{artist}</div>
          <div className="entity-sub">{sub}</div>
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

      {albums.length ? (
        <section className="entity-section">
          <div className="entity-sec-head">
            <b>专辑</b>
            <span>{albums.length} 张</span>
          </div>
          <div className="entity-band">
            {albums.map((group) => (
              <AlbumCard
                key={group.name || group.label}
                group={group}
                onOpen={() =>
                  navigate({
                    name: 'album',
                    album: group.name,
                    artist: group.artist || artist,
                    local
                  })
                }
              />
            ))}
          </div>
        </section>
      ) : null}

      {data.loading && !data.songs.length ? (
        <div className="entity-loading">正在读取…</div>
      ) : data.error === 'no-client' ? (
        <EntityEmpty
          icon="i-alert"
          title="未连接服务器"
          hint="连接服务器后，就能查看服务器曲库里的这位歌手"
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
          icon={local ? 'i-folder' : 'i-user'}
          title={local ? '本机没有这位歌手的歌' : '曲库里没有这位歌手的歌'}
          hint={
            local
              ? '打开过的本机文件里没有匹配的歌；可以再拖一批文件进来'
              : '可能这些歌已被移除，或者当前服务器上没有这位歌手'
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
