// 从设计稿逐字提取的三张数据表（LOCAL / SERVER / RADIO）。
// hid 从数字 1 转成 boolean，其余字段保持原样。

export type SongRow = {
  t: string
  r: string
  b: string
  cv: 'g1' | 'g2' | 'g3' | 'g4'
  /** 远程封面 URL：有值时列表/卡片渲染 <img>，渐变 cv 留作加载中/失败的品牌兜底 */
  cvUrl?: string
  gen?: string
  lang?: string
  st?: string
  src?: 'loc' | 'net'
  f: string
  d: string
  p?: string
  hid?: boolean
  /** 加入时间（ISO 原始值，pt 只是它的展示文案）：客户端排序用，mock 行可缺省 */
  adAt?: string
  /** 年份（原始数值）：客户端排序用，mock 行可缺省 */
  yr?: number
}

export type RadioRow = {
  n: string
  url: string
  fmt: string
  br: number
  live: boolean
  /** 行对应的曲库歌曲 id：收藏心形要走 usePlaylists（内置歌单 2），mock 行可缺省 */
  songId?: number
  cv: SongRow['cv']
  now?: string
}

export const localSongs: SongRow[] = [
  { t: '夜航星', r: '不才', b: '夜航星', cv: 'g1', f: 'FLAC 24/48', d: '04:32' },
  {
    t: '十七岁的雨季',
    r: '林志颖',
    b: '不是每个恋曲都有美好回忆',
    cv: 'g2',
    f: 'MP3 320k',
    d: '05:14'
  },
  { t: '山海', r: '草东没有派对', b: '丑奴儿', cv: 'g3', f: 'FLAC 16/44', d: '04:41' },
  { t: '千千阙歌', r: '陈慧娴', b: '永远是你的朋友', cv: 'g4', f: 'FLAC 24/96', d: '04:59' },
  { t: '海阔天空', r: 'Beyond', b: '乐与怒', cv: 'g2', f: 'MP3 320k', d: '05:26' },
  { t: '今年夏天', r: '尹诗涵', b: '今年夏天', cv: 'g1', f: 'FLAC 16/44', d: '04:58' },
  { t: '夜空中最亮的星', r: '逃跑计划', b: '世界', cv: 'g3', f: 'FLAC 24/48', d: '04:12' },
  { t: '稻香', r: '周杰伦', b: '魔杰座', cv: 'g1', f: 'MP3 320k', d: '03:43' },
  { t: '平凡之路', r: '朴树', b: '猎户星座', cv: 'g4', f: 'FLAC 24/48', d: '05:00' },
  { t: '成都', r: '赵雷', b: '无法长大', cv: 'g3', f: 'FLAC 16/44', d: '05:28' }
]

export const serverSongs: SongRow[] = [
  {
    t: '千千阙歌',
    r: '陈慧娴',
    b: '永远是你的朋友',
    cv: 'g4',
    gen: '流行',
    lang: '粤语',
    st: '经典',
    src: 'loc',
    f: 'FLAC 24/96',
    d: '04:59',
    p: '/Music/华语/陈慧娴/永远是你的朋友'
  },
  {
    t: '飘雪',
    r: '陈慧娴',
    b: '永远是你的朋友',
    cv: 'g2',
    gen: '流行',
    lang: '粤语',
    st: '经典',
    src: 'loc',
    f: 'FLAC 16/44',
    d: '04:12',
    p: '/Music/华语/陈慧娴/永远是你的朋友'
  },
  {
    t: '海阔天空',
    r: 'Beyond',
    b: '乐与怒',
    cv: 'g2',
    gen: '摇滚',
    lang: '粤语',
    st: '经典',
    src: 'loc',
    f: 'MP3 320k',
    d: '05:26',
    p: '/Music/华语/Beyond/乐与怒'
  },
  {
    t: '情人',
    r: 'Beyond',
    b: '乐与怒',
    cv: 'g1',
    gen: '摇滚',
    lang: '粤语',
    st: '经典',
    src: 'loc',
    f: 'MP3 320k',
    d: '04:37',
    p: '/Music/华语/Beyond/乐与怒',
    hid: true
  },
  {
    t: '夜航星',
    r: '不才',
    b: '夜航星',
    cv: 'g1',
    gen: '流行',
    lang: '国语',
    st: '独立',
    src: 'loc',
    f: 'FLAC 24/48',
    d: '04:32',
    p: '/Music/华语/不才/夜航星'
  },
  {
    t: '稻香',
    r: '周杰伦',
    b: '魔杰座',
    cv: 'g1',
    gen: '流行',
    lang: '国语',
    st: '主流',
    src: 'loc',
    f: 'MP3 320k',
    d: '03:43',
    p: '/Music/华语/周杰伦/魔杰座'
  },
  {
    t: '说好的幸福呢',
    r: '周杰伦',
    b: '魔杰座',
    cv: 'g3',
    gen: '流行',
    lang: '国语',
    st: '主流',
    src: 'net',
    f: 'MP3 320k',
    d: '04:23',
    p: '/Music/华语/周杰伦/魔杰座',
    hid: true
  },
  {
    t: '富士山下',
    r: '陈奕迅',
    b: "What's Going On...?",
    cv: 'g4',
    gen: '流行',
    lang: '粤语',
    st: '主流',
    src: 'loc',
    f: 'FLAC 16/44',
    d: '04:19',
    p: '/Music/华语'
  },
  {
    t: '十年',
    r: '陈奕迅',
    b: '黑白灰',
    cv: 'g3',
    gen: '流行',
    lang: '国语',
    st: '主流',
    src: 'loc',
    f: 'MP3 320k',
    d: '03:25',
    p: '/Music/华语'
  },
  {
    t: 'Blue in Green',
    r: 'Miles Davis',
    b: 'Kind of Blue',
    cv: 'g2',
    gen: '爵士',
    lang: '英语',
    st: '器乐',
    src: 'loc',
    f: 'FLAC 24/192',
    d: '05:37',
    p: '/Music/Jazz/Miles Davis/Kind of Blue'
  },
  {
    t: 'So What',
    r: 'Miles Davis',
    b: 'Kind of Blue',
    cv: 'g4',
    gen: '爵士',
    lang: '英语',
    st: '器乐',
    src: 'loc',
    f: 'FLAC 24/192',
    d: '09:22',
    p: '/Music/Jazz/Miles Davis/Kind of Blue'
  },
  {
    t: 'Clocks',
    r: 'Coldplay',
    b: 'A Rush of Blood to the Head',
    cv: 'g3',
    gen: '摇滚',
    lang: '英语',
    st: '主流',
    src: 'net',
    f: 'MP3 320k',
    d: '05:07',
    p: '/网络/UK/Coldplay/A Rush of Blood to the Head',
    hid: true
  },
  {
    t: 'In My Place',
    r: 'Coldplay',
    b: 'A Rush of Blood to the Head',
    cv: 'g2',
    gen: '摇滚',
    lang: '英语',
    st: '主流',
    src: 'net',
    f: 'MP3 320k',
    d: '03:48',
    p: '/网络/UK/Coldplay/A Rush of Blood to the Head'
  },
  {
    t: 'Fix You',
    r: 'Coldplay',
    b: 'X&Y',
    cv: 'g1',
    gen: '摇滚',
    lang: '英语',
    st: '主流',
    src: 'net',
    f: 'MP3 320k',
    d: '04:55',
    p: '/网络/UK/Coldplay'
  }
]

export const radios: RadioRow[] = [
  {
    n: '音乐之声',
    url: 'https://satellitepull.cnr.cn/live/wxyyzs/playlist.m3u8',
    fmt: 'HLS',
    br: 128,
    live: true,
    cv: 'g3'
  },
  {
    n: '中国之声',
    url: 'https://satellitepull.cnr.cn/live/zgzs/playlist.m3u8',
    fmt: 'HLS',
    br: 96,
    live: true,
    cv: 'g1'
  },
  {
    n: '城市爵士',
    url: 'https://jazz24.streamguys1.com/jazz24-128k.aac',
    fmt: 'AAC',
    br: 128,
    live: true,
    cv: 'g2',
    now: 'Blue in Green'
  },
  {
    n: 'Classic FM',
    url: 'https://media-ssl.musicradio.com/ClassicFMMP3',
    fmt: 'MP3',
    br: 128,
    live: true,
    cv: 'g4'
  },
  {
    n: 'Lo-Fi 自习室',
    url: 'https://stream.laut.fm/lofi',
    fmt: 'MP3',
    br: 128,
    live: true,
    cv: 'g3',
    now: 'rainy window'
  },
  {
    n: '白噪与雨声',
    url: 'https://radio.rainymood.fm/live/rain.m3u8',
    fmt: 'HLS',
    br: 96,
    live: true,
    cv: 'g3'
  },
  {
    n: '经济之声',
    url: 'https://satellitepull.cnr.cn/live/jjzs/playlist.m3u8',
    fmt: 'HLS',
    br: 96,
    live: false,
    cv: 'g2'
  },
  {
    n: 'KEXP 90.3',
    url: 'https://kexp-mp3-128.streamguys1.com/kexp128.mp3',
    fmt: 'MP3',
    br: 128,
    live: true,
    cv: 'g1'
  }
]

// ===== 我的收藏（FAV_SONGS / FAV_RADIO）=====
export const favSongs: SongRow[] = [
  {
    t: '夜航星',
    r: '不才',
    b: '夜航星',
    cv: 'g1',
    gen: '流行',
    lang: '国语',
    st: '独立',
    src: 'loc',
    f: 'FLAC 24/48',
    d: '04:32',
    p: '/Music/华语/不才/夜航星'
  },
  {
    t: '千千阙歌',
    r: '陈慧娴',
    b: '永远是你的朋友',
    cv: 'g4',
    gen: '流行',
    lang: '粤语',
    st: '经典',
    src: 'loc',
    f: 'FLAC 24/96',
    d: '04:59',
    p: '/Music/华语/陈慧娴/永远是你的朋友'
  },
  {
    t: '海阔天空',
    r: 'Beyond',
    b: '乐与怒',
    cv: 'g2',
    gen: '摇滚',
    lang: '粤语',
    st: '经典',
    src: 'loc',
    f: 'MP3 320k',
    d: '05:26',
    p: '/Music/华语/Beyond/乐与怒'
  },
  {
    t: '富士山下',
    r: '陈奕迅',
    b: "What's Going On...?",
    cv: 'g4',
    gen: '流行',
    lang: '粤语',
    st: '主流',
    src: 'loc',
    f: 'FLAC 16/44',
    d: '04:19',
    p: "/Music/华语/陈奕迅/What's Going On"
  },
  {
    t: '十年',
    r: '陈奕迅',
    b: '黑白灰',
    cv: 'g3',
    gen: '流行',
    lang: '国语',
    st: '主流',
    src: 'loc',
    f: 'MP3 320k',
    d: '03:25',
    p: '/Music/华语/陈奕迅/黑白灰'
  },
  {
    t: '稻香',
    r: '周杰伦',
    b: '魔杰座',
    cv: 'g1',
    gen: '流行',
    lang: '国语',
    st: '主流',
    src: 'loc',
    f: 'MP3 320k',
    d: '03:43',
    p: '/Music/华语/周杰伦/魔杰座'
  },
  {
    t: '说好的幸福呢',
    r: '周杰伦',
    b: '魔杰座',
    cv: 'g3',
    gen: '流行',
    lang: '国语',
    st: '主流',
    src: 'net',
    f: 'MP3 320k',
    d: '04:23',
    p: '/Music/华语/周杰伦/魔杰座',
    hid: true
  },
  {
    t: '山海',
    r: '草东没有派对',
    b: '丑奴儿',
    cv: 'g3',
    gen: '摇滚',
    lang: '国语',
    st: '独立',
    src: 'loc',
    f: 'FLAC 16/44',
    d: '04:41',
    p: '/Music/华语/草东没有派对/丑奴儿'
  },
  {
    t: '平凡之路',
    r: '朴树',
    b: '猎户星座',
    cv: 'g4',
    gen: '民谣',
    lang: '国语',
    st: '主流',
    src: 'loc',
    f: 'FLAC 24/48',
    d: '05:00',
    p: '/Music/华语/朴树/猎户星座'
  },
  {
    t: 'Blue in Green',
    r: 'Miles Davis',
    b: 'Kind of Blue',
    cv: 'g2',
    gen: '爵士',
    lang: '英语',
    st: '器乐',
    src: 'loc',
    f: 'FLAC 24/192',
    d: '05:37',
    p: '/Music/Jazz/Miles Davis/Kind of Blue'
  },
  {
    t: 'So What',
    r: 'Miles Davis',
    b: 'Kind of Blue',
    cv: 'g4',
    gen: '爵士',
    lang: '英语',
    st: '器乐',
    src: 'loc',
    f: 'FLAC 24/192',
    d: '09:22',
    p: '/Music/Jazz/Miles Davis/Kind of Blue'
  },
  {
    t: 'Clocks',
    r: 'Coldplay',
    b: 'A Rush of Blood to the Head',
    cv: 'g3',
    gen: '摇滚',
    lang: '英语',
    st: '主流',
    src: 'net',
    f: 'MP3 320k',
    d: '05:07',
    p: '/网络/UK/Coldplay/A Rush of Blood to the Head',
    hid: true
  },
  {
    t: 'Fix You',
    r: 'Coldplay',
    b: 'X&Y',
    cv: 'g1',
    gen: '摇滚',
    lang: '英语',
    st: '主流',
    src: 'net',
    f: 'MP3 320k',
    d: '04:55',
    p: '/网络/UK/Coldplay/X&Y'
  },
  {
    t: '晚风',
    r: '陈婧霏',
    b: '晚风',
    cv: 'g2',
    gen: '民谣',
    lang: '国语',
    st: '独立',
    src: 'net',
    f: 'AAC 256k',
    d: '03:58',
    p: '/网络/CN/陈婧霏/晚风'
  }
]

export const favRadios: RadioRow[] = [
  {
    n: '音乐之声',
    url: 'https://satellitepull.cnr.cn/live/wxyyzs/playlist.m3u8',
    fmt: 'HLS',
    br: 128,
    live: true,
    cv: 'g3'
  },
  {
    n: '城市爵士',
    url: 'https://jazz24.streamguys1.com/jazz24-128k.aac',
    fmt: 'AAC',
    br: 128,
    live: true,
    cv: 'g2',
    now: 'Blue in Green'
  },
  {
    n: 'Lo-Fi 自习室',
    url: 'https://stream.laut.fm/lofi',
    fmt: 'MP3',
    br: 128,
    live: true,
    cv: 'g3',
    now: 'rainy window'
  },
  {
    n: 'Classic FM',
    url: 'https://media-ssl.musicradio.com/ClassicFMMP3',
    fmt: 'MP3',
    br: 128,
    live: true,
    cv: 'g4'
  },
  {
    n: 'KEXP 90.3',
    url: 'https://kexp-mp3-128.streamguys1.com/kexp128.mp3',
    fmt: 'MP3',
    br: 128,
    live: true,
    cv: 'g1'
  },
  {
    n: '经济之声',
    url: 'https://satellitepull.cnr.cn/live/jjzs/playlist.m3u8',
    fmt: 'HLS',
    br: 96,
    live: false,
    cv: 'g2'
  }
]

// ===== 最近播放（REC）=====
export type RecRow = SongRow & { pt: string }
export const recSongs: RecRow[] = [
  {
    t: '夜航星',
    r: '不才',
    b: '夜航星',
    cv: 'g1',
    src: 'loc',
    f: 'FLAC 24/48',
    d: '04:32',
    pt: '刚刚'
  },
  {
    t: '十七岁的雨季',
    r: '林志颖',
    b: '不是每个恋曲都有美好回忆',
    cv: 'g2',
    src: 'loc',
    f: 'MP3 320k',
    d: '05:14',
    pt: '今天 14:20'
  },
  {
    t: '山海',
    r: '草东没有派对',
    b: '丑奴儿',
    cv: 'g3',
    src: 'net',
    f: 'FLAC 16/44',
    d: '04:41',
    pt: '今天 13:05'
  },
  {
    t: '千千阙歌',
    r: '陈慧娴',
    b: '永远是你的朋友',
    cv: 'g4',
    src: 'loc',
    f: 'FLAC 24/96',
    d: '04:59',
    pt: '今天 09:12'
  },
  {
    t: '海阔天空',
    r: 'Beyond',
    b: '乐与怒',
    cv: 'g2',
    src: 'loc',
    f: 'MP3 320k',
    d: '05:26',
    pt: '昨天 22:41'
  },
  {
    t: '今年夏天',
    r: '尹诗涵',
    b: '今年夏天',
    cv: 'g1',
    src: 'net',
    f: 'FLAC 16/44',
    d: '04:58',
    pt: '昨天 20:18'
  },
  {
    t: '夜空中最亮的星',
    r: '逃跑计划',
    b: '世界',
    cv: 'g3',
    src: 'loc',
    f: 'FLAC 24/48',
    d: '04:12',
    pt: '昨天 08:30'
  },
  {
    t: '稻香',
    r: '周杰伦',
    b: '魔杰座',
    cv: 'g1',
    src: 'loc',
    f: 'MP3 320k',
    d: '03:43',
    pt: '11-18 23:02'
  },
  {
    t: '平凡之路',
    r: '朴树',
    b: '猎户星座',
    cv: 'g4',
    src: 'net',
    f: 'FLAC 24/48',
    d: '05:00',
    pt: '11-18 19:44'
  },
  {
    t: '成都',
    r: '赵雷',
    b: '无法长大',
    cv: 'g3',
    src: 'loc',
    f: 'FLAC 16/44',
    d: '05:28',
    pt: '11-17 21:10'
  }
]

// ===== 歌单（PLS）=====
export type PlaylistRow = { n: string; m: string; cv: number; hid?: boolean }
export const playlistsReal: PlaylistRow[] = [
  { n: '深夜电台', m: '24 本地 · 8 网络', cv: 1 },
  { n: '通勤路上', m: '46 本地 · 2 网络', cv: 0 },
  { n: '专注工作', m: '24 本地', cv: 2 },
  { n: '雨天钢琴', m: '18 本地', cv: 3 },
  { n: '90 年代华语', m: '40 本地 · 16 网络', cv: 2 },
  { n: '城市夜跑', m: '31 本地', cv: 1 },
  { n: '周末打扫', m: '22 本地', cv: 3 },
  { n: '清晨咖啡', m: '27 本地', cv: 0 },
  { n: '旧日磁带', m: '40 本地', cv: 1 },
  { n: '睡前白噪', m: '16 本地', cv: 2, hid: true },
  { n: '爵士午后', m: '20 本地 · 14 网络', cv: 0 },
  { n: '深夜代码', m: '41 本地', cv: 1 },
  { n: '雨天读书', m: '8 本地 · 11 网络', cv: 3, hid: true },
  { n: '待整理', m: '0 歌曲', cv: 0 }
]
