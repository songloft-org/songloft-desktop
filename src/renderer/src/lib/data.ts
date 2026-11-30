export type Track = {
  title: string
  artist: string
  album: string
  duration: string
  cover: 'g1' | 'g2' | 'g3' | 'g4'
  /**
   * 服务端封面的**原始路径**（cover_url 优先、source_cover_url 兜底，与曲库 cvUrl 同口径）。
   * 有值时播放条/大屏用 CoverImg 渲真图，无值回退品牌占位 —— mock 数据不带它。
   */
  coverUrl?: string
  /**
   * 电台播放态（type=radio 或外链直播）：控制栏 / 迷你播放器据此改用电台缺省封面
   * （RadioCover，与电台列表同一套渐变 + 台标），封面优先级高于 coverUrl。
   */
  radio?: boolean
  /**
   * 视频歌曲 / 视频电台（后端 `is_video`）：满窗播放整块换成画面（见 `VideoStage`）。
   * 底栏、队列、迷你条仍按封面显示 —— 与原版桌面端一致。
   */
  video?: boolean
}

export const recentTracks: Track[] = [
  { title: '夜航星', artist: '不才', album: '夜航星', duration: '04:32', cover: 'g1' },
  {
    title: '十七岁的雨季',
    artist: '林志颖',
    album: '不是每个恋曲都有美好回忆',
    duration: '05:14',
    cover: 'g2'
  },
  { title: '山海', artist: '草东没有派对', album: '丑奴儿', duration: '04:41', cover: 'g3' },
  { title: '千千阙歌', artist: '陈慧娴', album: '永远是你的朋友', duration: '04:59', cover: 'g4' },
  { title: '海阔天空', artist: 'Beyond', album: '乐与怒', duration: '05:26', cover: 'g2' },
  { title: '今年夏天', artist: '尹诗涵', album: '今年夏天', duration: '04:58', cover: 'g1' },
  { title: '夜空中最亮的星', artist: '逃跑计划', album: '世界', duration: '04:12', cover: 'g3' }
]

export const recentAlbums: { title: string; artist: string; cover: Track['cover'] }[] = [
  { title: '夜航星', artist: '不才', cover: 'g2' },
  { title: '丑奴儿', artist: '草东没有派对', cover: 'g3' },
  { title: '千千阙歌', artist: '陈慧娴', cover: 'g4' },
  { title: '海阔天空', artist: 'Beyond', cover: 'g1' }
]

// 侧栏歌单名与卡片共用原稿 PLS 真实数据，避免两处漂移。
export const playlists: { name: string; cover: Track['cover'] }[] = []

export const screens = [
  { id: 's-normal', label: '音乐模式' },
  { id: 's-extended', label: '扩展模式' },
  { id: 's-big', label: '大屏播放' },
  { id: 's-mini', label: '迷你播放器' },
  { id: 's-subtitle', label: '字幕功能' },
  { id: 's-popovers', label: '换肤 / 设置面板' }
] as const

export type ScreenId = (typeof screens)[number]['id']

export const navItems = [
  { id: 'home', label: '首页', icon: 'i-home' },
  { id: 'library', label: '曲库', icon: 'i-library' },
  { id: 'playlists', label: '歌单', icon: 'i-list-music' },
  { id: 'liked', label: '我的收藏', icon: 'i-heart' },
  { id: 'recent', label: '最近播放', icon: 'i-clock' }
] as const

// 'settings' / 'search' 不在侧边栏导航里：分别由顶栏齿轮与搜索框打开，
// 在主内容区以一页的形式呈现；扩展不进侧边栏：入口在扩展模式屏顶栏的「管理」页签
export type PaneId = (typeof navItems)[number]['id'] | 'settings' | 'search'

export const themes = [
  { id: 'default', label: '暮紫' },
  { id: 'forest', label: '森野' },
  { id: 'sun', label: '暖阳' },
  { id: 'sakura', label: '樱粉' },
  { id: 'ocean', label: '海雾' },
  { id: 'graphite', label: '墨玉' }
] as const

export type ThemeId = (typeof themes)[number]['id']

import {
  localSongs as rawLocal,
  serverSongs as rawServer,
  radios as rawRadios,
  favSongs as rawFavSongs,
  favRadios as rawFavRadios,
  recSongs as rawRecSongs,
  playlistsReal as rawPlaylists,
  type SongRow
} from './dataset'

export type Song = SongRow & { id: string; pt?: string }

// 设计稿三张歌表各只有 10-14 首（小样），无限滚动要能真实翻页，
// 这里按序轮换扩充（×8 → 80-112 首）：字段原样循环、id 仍按序号唯一。
// 真实接接口后删掉 expand，直接 map 接口数据即可。
function expand<T>(rows: readonly T[], times: number): T[] {
  return Array.from({ length: rows.length * times }, (_, i) => rows[i % rows.length])
}
const SONG_TIMES = 8

export const localSongs: Song[] = expand(rawLocal, SONG_TIMES).map((s, i) => ({
  ...s,
  id: 'l' + (i + 1),
  src: 'loc'
}))
export const serverLibSongs: Song[] = expand(rawServer, SONG_TIMES).map((s, i) => ({
  ...s,
  id: 's' + (i + 1),
  pt: '2026-11-21 ' + String(8 + (i % 10)).padStart(2, '0') + ':12'
}))
export const radioStations = rawRadios

export const favLibSongs: Song[] = expand(rawFavSongs, SONG_TIMES).map((s, i) => ({
  ...s,
  id: 'f' + (i + 1)
}))
export const favRadioStations = rawFavRadios
export const recTracks: Song[] = expand(rawRecSongs, SONG_TIMES).map((s, i) => ({
  ...s,
  id: 'h' + i
}))

/** 兼容旧引用：默认曲库 = 服务器数据 */
export const libSongs: Song[] = serverLibSongs

export const playlistCards = rawPlaylists.map((p) => ({
  key: p.n,
  name: p.n,
  meta: p.m,
  cv: p.cv,
  hid: !!p.hid
}))

// 侧栏歌单列表也用真实名字与封面序号（g1..g4 随 cv 0..3 轮换）。
// 原稿侧栏只有 13 项：待整理只存在于歌单页卡片，不进侧栏（原稿 675-687 行）。
playlists.push(
  ...playlistCards
    .filter((p) => p.name !== '待整理')
    .map((p) => ({
      name: p.name,
      cover: ('g' + ((p.cv % 4) + 1)) as Track['cover']
    }))
)
