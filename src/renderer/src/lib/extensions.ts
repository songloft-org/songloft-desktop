/**
 * 扩展（mock 数据）：已安装列表与商店条目分开建模——
 * 管理页关心「装了什么、开没开」，商店关心「装没装、有没有新版、撞没撞入口」，
 * 两份字段几乎不重合，硬塞一个类型只会让一半字段永远空着。
 */

export type ExtStatus = 'active' | 'disabled' | 'error'

/** 已安装扩展（管理页）。「运行异常」不是停用：入口暂不可用，但后端还在重试 */
export type InstalledExt = {
  id: string
  name: string
  version: string
  /** 真实返回可为空串（如「知音」） */
  author?: string
  desc: string
  entryPath: string
  status: ExtStatus
  /** 常驻运行（白名单）：开着 = 不随播放器退出 */
  pinned?: boolean
  /** 显示在扩展模式标题栏（以页面 tab 形态）。来自服务端 tab-config 的 plugin_tabs
   *  （出现即显示，默认空 = 全部不显示）；未勾选或标题栏放不下的收进「更多扩展」折叠菜单 */
  showInNav?: boolean
  /** 有新版可升（值为新版本号）。管理页初始并不知道有没有新版，检查过才亮 */
  update?: string
  /** 图标底色：复用封面渐变 g1..g4 */
  tone: 'g1' | 'g2' | 'g3' | 'g4'
  /** 已装插件图标在后端 static/ 下的相对路径（由 pluginIconPath 拼好），空 = 用首字母头像 */
  icon?: string
  homepage?: string
  /** 装的来源（官方源 / 社区 / 本地上传）。后端暂无此字段，由 author/homepage 派生 */
  source?: string
  /** 渲染引擎：lynx / webview / 空（后端未声明则不展示） */
  renderEngine?: string
  /** 权限清单：行内只展示数量，完整清单在详情弹窗里看 */
  permissions?: string[]
  /** 许可证（Apache-2.0 / UNLICENSED 等），详情弹窗展示 */
  license?: string
  /** 最低宿主版本，详情弹窗展示 */
  minHostVersion?: string
  /** 最近更新时间（ISO 串），详情弹窗展示 */
  updatedAt?: string
}

/** 已装列表按真实后端 /plugins 返回对齐（2026-11-22 抓包）：
 *  字段只留 UI 关心的；source 后端没有，按 author/homepage 手工标注官方/社区；
 *  status 里 error / disabled 是 mock 出来的演示态（真实返回当时全 active）。 */
export const installedExts: InstalledExt[] = [
  {
    id: 'miot',
    name: '智能音箱',
    version: '2026.11.22.1',
    author: 'Songloft Team',
    desc: '通过 MIoT 协议把歌曲投放到智能音箱设备',
    entryPath: 'miot',
    status: 'error',
    tone: 'g2',
    homepage: 'https://github.com/songloft-org/songloft-plugin-miot',
    source: '官方源',
    renderEngine: 'lynx',
    permissions: [
      'storage',
      'songs.read',
      'songs.write',
      'playlists.read',
      'playlists.write',
      'inter-plugin',
      'command',
      'net',
      'websocket'
    ],
    license: 'Apache-2.0',
    minHostVersion: '2.9.5',
    updatedAt: '2026-11-22T05:14:55Z'
  },
  {
    id: 'lyrics',
    name: '歌词搜索',
    version: '2026.10.17.0',
    author: 'Songloft Team',
    desc: '从 lrclib.net 或自定义 API 自动搜索歌词，当歌曲无歌词时由服务端自动调用',
    entryPath: 'lyrics',
    status: 'active',
    pinned: true,
    tone: 'g1',
    homepage: 'https://github.com/songloft-org/songloft-plugin-lyrics',
    source: '官方源',
    renderEngine: 'webview',
    permissions: ['storage'],
    license: 'Apache-2.0',
    minHostVersion: '2.6.0',
    updatedAt: '2026-11-22T05:14:55Z'
  },
  {
    id: 'bili',
    name: '哔哩音乐',
    version: '2026.9.1',
    author: 'songloft',
    desc: '登录 B 站后搜索、导入歌曲，浏览并导入收藏夹歌单，支持按需播放与下载到本地',
    entryPath: 'bili',
    status: 'active',
    tone: 'g3',
    source: '社区源',
    permissions: ['storage', 'playlists.read', 'songs.write', 'inter-plugin'],
    license: 'Apache-2.0',
    minHostVersion: '2.0.0',
    updatedAt: '2026-11-22T05:14:45Z'
  },
  {
    id: 'stats',
    name: '播放统计',
    version: '2026.11.9',
    author: 'Songloft Team',
    desc: '记录播放历史，统计听歌次数与艺术家排行，支持智能歌单推荐、定时推送听歌报告、WebDAV 备份和定时自动备份',
    entryPath: 'stats',
    status: 'active',
    tone: 'g4',
    homepage: 'https://github.com/songloft-org/songloft-plugin-stats',
    source: '官方源',
    permissions: ['storage', 'songs.read', 'tags.write', 'playlists.read', 'playlists.write'],
    license: 'Apache-2.0',
    minHostVersion: '1.1.0',
    updatedAt: '2026-11-22T05:14:56Z'
  },
  {
    id: 'ytdlp',
    name: 'yt-dlp',
    version: '2026.9.11',
    author: 'hanxi',
    desc: '通过 yt-dlp 从 YouTube、Bilibili 等平台导入歌单，支持按需播放和下载到本地',
    entryPath: 'ytdlp',
    status: 'active',
    tone: 'g2',
    source: 'GitHub 发现',
    permissions: [
      'storage',
      'command',
      'fs',
      'songs.write',
      'playlists.read',
      'playlists.write',
      'inter-plugin'
    ],
    license: 'Apache-2.0',
    minHostVersion: '2.0.0',
    updatedAt: '2026-11-22T05:14:56Z'
  },
  {
    id: 'playlist-importer',
    name: '歌单导入器',
    version: '1.21.0',
    author: '0klaus0',
    desc: '识别市面音乐软件分享歌单，导入至 Songloft 或通过洛雪音源下载',
    entryPath: 'playlist-importer',
    status: 'active',
    tone: 'g1',
    homepage: 'https://github.com/0klaus0/songloft-plugin-playlist-importer',
    source: 'GitHub 发现',
    renderEngine: 'webview',
    permissions: [
      'storage',
      'persistent-storage',
      'songs.read',
      'songs.write',
      'playlists.read',
      'playlists.write',
      'fs:music',
      'fs',
      'jsenv'
    ],
    license: 'Apache-2.0',
    updatedAt: '2026-11-22T05:14:56Z'
  },
  {
    id: 'lx-hunter',
    name: '音源猎手',
    version: '1.4.28',
    author: 'zlyon',
    desc: '洛雪音源搜索、去重、可用性测试，可批量灌入洛雪音源插件、知音插件，同时支持一键撤回已灌入音源。重名、同音源自动去重。自部署版 https://github.com/zlyon/lx-hub',
    entryPath: 'lx-hunter',
    status: 'active',
    tone: 'g4',
    homepage: 'https://github.com/zlyon/lx-hunter',
    source: 'GitHub 发现',
    permissions: ['storage', 'jsenv'],
    license: 'UNLICENSED',
    minHostVersion: '2.6.0',
    updatedAt: '2026-11-22T05:14:46Z'
  },
  {
    id: 'lxmusic',
    name: '洛雪音源',
    version: '3.8.0',
    author: 'LX Team',
    desc: '洛雪音源 - 多平台音乐搜索、歌单管理、音源管理',
    entryPath: 'lxmusic',
    status: 'disabled',
    tone: 'g3',
    source: 'GitHub 发现',
    permissions: [
      'storage',
      'songs.read',
      'songs.write',
      'playlists.read',
      'playlists.write',
      'jsenv',
      'inter-plugin'
    ],
    license: 'Apache-2.0',
    minHostVersion: '2.6.0',
    updatedAt: '2026-11-22T05:14:46Z'
  },
  {
    id: 'zhiyin',
    name: '知音',
    version: '1.5.3',
    desc: '汇聚喜马拉雅、心理FM、在线多平台、本地音乐库与下载功能，并可推送到音箱播放的声音聚合助手。',
    entryPath: 'zhiyin',
    status: 'active',
    showInNav: false,
    tone: 'g2',
    source: '社区源',
    permissions: [
      'storage',
      'net',
      'inter-plugin',
      'songs.read',
      'songs.write',
      'playlists.read',
      'playlists.write',
      'jsenv',
      'command'
    ],
    license: 'Apache-2.0',
    minHostVersion: '2.11.0',
    updatedAt: '2026-11-22T05:14:56Z'
  }
]

/** 商店条目的动作档位：宿主不兼容 / 入口冲突 / 可更新 / 已装最新 / 未装（判定顺序不可反） */
export type StoreActionKind = 'install' | 'update' | 'installed' | 'conflict' | 'blocked'

/** 扩展商店条目。installed/hasUpdate/conflict 由后端判，这里 mock 时直接给结论 */
export type StoreExt = {
  id: string
  name: string
  version: string
  author: string
  desc: string
  entryPath: string
  source: string
  installed?: boolean
  /** 本机已装版本（与商店 version 不同 = 有新版可升） */
  installedVersion?: string
  hasUpdate?: boolean
  conflict?: boolean
  conflictWith?: string
  homepage?: string
  /** 图标 URL（真实返回是 /api/v1/proxy 代理地址）：加载失败兜底字母头像 */
  icon?: string
  /** 安装参数：下载地址与来源 URL（后端按 URL 解析私有源 token） */
  downloadUrl?: string
  sourceUrl?: string
  /** GitHub Stars（仅「GitHub 发现」来源的条目）：tag 右边显示 star 数 */
  stars?: number
  /** 来源类别：GitHub 发现不是订阅源条目，徽标 / 详情 / 安装都据此分派 */
  sourceKind?: 'github'
  /** `owner/repo`：GitHub 卡片上的仓库身份，也是搜索匹配字段之一 */
  repository?: string
  /** Release 页面（清单的 homepage 可能为空，用它兜底详情里的「主页」） */
  releaseUrl?: string
  /** 仓库数字 id：安装成功后写进 githubInstalls 的凭据 */
  githubRepoId?: number
  /** 最低宿主版本（GitHub 清单里有，订阅源条目不给） */
  minHostVersion?: string
  /** 宿主版本低于插件要求：按钮禁用，不能让人一路点到失败 */
  incompatible?: boolean
  /** 权限清单：卡片只展示数量（悬停看明细），完整清单在详情弹窗里看。
   *  与扩展管理同 id 的条目，权限与 installedExts 保持一致 */
  permissions?: string[]
  /** 字母头像底色：不给则按入口名散列派生（48 条真实数据手写不现实） */
  tone?: InstalledExt['tone']
}

/** 字母头像底色：按入口名稳定散列到 g1..g4，同一扩展每次渲染同色 */
export function toneOf(key: string): InstalledExt['tone'] {
  let h = 0
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0
  return `g${(h % 4) + 1}` as InstalledExt['tone']
}

/** 商店 mock：2026-11-22 抓包的真实 /api/v1/store 返回（48 项 = 3 页 × 20）。
 *  字段只留 UI 关心的；icon 是相对代理地址、mock 预览加载不出来，留给真实接入。
 *  真实数据无入口冲突示例，conflict 分支保留但暂无数据触发。 */
export const storeExts: StoreExt[] = [
  {
    id: 'miot',
    name: '智能音箱',
    version: '2026.11.22.1',
    author: 'Songloft Team',
    desc: '通过 MIoT 协议把歌曲投放到智能音箱设备',
    entryPath: 'miot',
    source: '官方源',
    permissions: [
      'storage',
      'songs.read',
      'songs.write',
      'playlists.read',
      'playlists.write',
      'inter-plugin',
      'command',
      'net',
      'websocket'
    ],
    installed: true,
    installedVersion: '2026.11.22.1',
    homepage: 'https://github.com/songloft-org/songloft-plugin-miot'
  },
  {
    id: 'subsonic',
    name: 'Subsonic',
    version: '2.2.3',
    author: 'Songloft Team',
    desc: 'Subsonic 客户端（接入外部音乐库）+ 服务端（对外提供 Subsonic API）',
    entryPath: 'subsonic',
    source: '官方源',
    permissions: [
      'storage',
      'songs.read',
      'songs.write',
      'playlists.read',
      'playlists.write',
      'net',
      'websocket'
    ],
    homepage: 'https://github.com/songloft-org/songloft-plugin-subsonic'
  },
  {
    id: 'dav',
    name: 'WebDAV 音乐源',
    version: '1.2.0',
    author: 'Songloft Team',
    desc: '通过 WebDAV 协议接入外部音乐库',
    entryPath: 'dav',
    source: '官方源',
    permissions: ['storage', 'songs.read', 'songs.write', 'net'],
    homepage: 'https://github.com/songloft-org/songloft-plugin-dav'
  },
  {
    id: 'tag',
    name: '标签刮削',
    version: '2.3.1',
    author: 'Songloft Team',
    desc: '智能刮削音乐标签：多源并发搜索 + 多级目录浏览，自动修正标题/艺术家/专辑，下载封面并写入音频文件',
    entryPath: 'tag',
    source: '官方源',
    permissions: ['storage', 'songs.read', 'songs.write', 'tags.write', 'fs:music', 'net'],
    homepage: 'https://github.com/songloft-org/songloft-plugin-tag'
  },
  {
    id: 'cloudflared',
    name: 'Cloudflared 隧道',
    version: '2026.8.10',
    author: 'Songloft Team',
    desc: '通过 Cloudflare Tunnel 将本地 Songloft 服务暴露到公网',
    entryPath: 'cloudflared',
    source: '官方源',
    permissions: ['command', 'net']
  },
  {
    id: 'hostc',
    name: 'Hostc 隧道',
    version: '2026.7.2',
    author: 'Songloft Team',
    desc: '通过 hostc 将本地 Songloft 服务暴露到公网（无需安装额外二进制）',
    entryPath: 'hostc',
    source: '官方源',
    permissions: ['command', 'net']
  },
  {
    id: 'iwebplayer',
    name: 'iWebPlayer',
    version: '1.5.1',
    author: 'birdstudy-nj',
    desc: '适配iPhone的Web播放器，PWA模式下媲美原生APP。自带歌词刮削，倍速播放，记忆续播，自建歌单，多重排序，调用LXMusic插件、WebDAV插件，推送小爱音箱……',
    entryPath: 'iwebplayer',
    source: '官方源',
    permissions: ['storage', 'songs.read', 'playlists.read', 'inter-plugin', 'jsenv'],
    homepage: 'https://github.com/songloft-org/songloft-plugin-iwebplayer'
  },
  {
    id: 'audiobook',
    name: '有声书',
    version: '1.1.3',
    author: 'MiMusic Team',
    desc: '本地有声书管理与播放：扫描本地有声书目录，提供分类展示、搜索、章节播放、播放进度与收藏功能。',
    entryPath: 'audiobook',
    source: '官方源',
    permissions: [
      'storage',
      'songs.read',
      'songs.write',
      'playlists.read',
      'playlists.write',
      'fs:music'
    ],
    homepage: 'https://github.com/mimusic-org/mimusic-jsplugin-releases/tree/audiobook'
  },
  {
    id: 'stats',
    name: '播放统计',
    version: '2026.11.9',
    author: 'Songloft Team',
    desc: '记录播放历史，统计听歌次数与艺术家排行，支持智能歌单推荐、定时推送听歌报告、WebDAV 备份和定时自动备份',
    entryPath: 'stats',
    source: '官方源',
    permissions: ['storage', 'songs.read', 'tags.write', 'playlists.read', 'playlists.write'],
    installed: true,
    installedVersion: '2026.11.9',
    homepage: 'https://github.com/songloft-org/songloft-plugin-stats'
  },
  {
    id: 'mpd-player',
    name: 'MPD音箱',
    version: '2.1.5',
    author: 'Songloft Team',
    desc: '通过MPD播放器远程控制有线音箱、蓝牙音箱、DLNA设备放歌',
    entryPath: 'mpd-player',
    source: '官方源',
    permissions: ['storage', 'songs.read', 'inter-plugin', 'command', 'net'],
    homepage: 'https://github.com/songloft-org/songloft-plugin-mpd'
  },
  {
    id: 'lyrics',
    name: '歌词搜索',
    version: '2026.10.17.0',
    author: 'Songloft Team',
    desc: '从 lrclib.net 或自定义 API 自动搜索歌词，当歌曲无歌词时由服务端自动调用',
    entryPath: 'lyrics',
    source: '官方源',
    permissions: ['storage'],
    installed: true,
    installedVersion: '2026.10.17.0',
    homepage: 'https://github.com/songloft-org/songloft-plugin-lyrics'
  },
  {
    id: 'downloader',
    name: '歌曲下载',
    version: '2026.10.8',
    author: 'Songloft Team',
    desc: '将 WebDAV/Subsonic 等自有网络存储中的歌曲下载到服务端本地，支持自定义目录结构和元数据嵌入',
    entryPath: 'downloader',
    source: '官方源',
    permissions: ['storage', 'songs.read', 'songs.write', 'fs', 'net'],
    homepage: 'https://github.com/songloft-org/songloft-plugin-downloader'
  },
  {
    id: 'radio',
    name: '电台导入',
    version: '2026.7.5',
    author: 'Songloft Team',
    desc: '从 M3U/M3U8 播放列表文件导入电台到 Songloft',
    entryPath: 'radio',
    source: '官方源',
    permissions: ['storage', 'playlists.write', 'net'],
    homepage: 'https://github.com/songloft-org/songloft-plugin-radio'
  },
  {
    id: 'library-plus',
    name: '歌曲库 Plus',
    version: '0.3.1',
    author: 'charce526',
    desc: '增强 Songloft 曲库的多维浏览、批量选择、歌单与电台管理、标签编辑能力。',
    entryPath: 'library-plus',
    source: '官方源',
    permissions: [
      'storage',
      'songs.read',
      'songs.write',
      'playlists.read',
      'playlists.write',
      'tags.write'
    ],
    homepage: 'https://github.com/charce526/songloft-library-plus'
  },
  {
    id: 'folder-browser',
    name: '文件夹浏览',
    version: '0.4.7',
    author: 'charce526',
    desc: '通过文件夹视图进行歌曲浏览、整理和歌单创建',
    entryPath: 'folder-browser',
    source: '官方源',
    permissions: ['storage', 'songs.read', 'playlists.read', 'playlists.write', 'fs:music'],
    homepage: 'https://github.com/charce526/songloft-folder-browser'
  },
  {
    id: 'songloft-now-playing',
    name: '正在播放',
    version: '1.0.31',
    author: 'charce526',
    desc: '沉浸式3D专辑卡片播放扩展，用3D卡片的方式显示正在播放的歌曲和歌单。',
    entryPath: 'songloft-now-playing',
    source: '官方源',
    permissions: ['storage', 'songs.read']
  },
  {
    id: 'music-feed',
    name: '抖歌',
    version: '1.4.7',
    author: 'charce526',
    desc: '沉浸式本地音乐发现插件，借鉴信息流体验，基于用户行为不断学习，帮助你重新发现自己的音乐库。',
    entryPath: 'music-feed',
    source: '官方源',
    permissions: ['storage', 'songs.read', 'playlists.read']
  },
  {
    id: 'tv-helper',
    name: '电视助手',
    version: '0.4.0',
    author: 'boluofan',
    desc: 'Songloft TV客户端助手，提供配对码登录等功能',
    entryPath: 'tv-helper',
    source: '官方源',
    permissions: ['storage', 'net']
  },
  {
    id: 'multisource-music',
    name: '多源音乐桥',
    version: '1.4.61',
    author: 'pcyear',
    desc: '多源音乐桥：把飞牛音乐、WebDAV、Subsonic/Navidrome 统一接入 SongLoft，提供统一浏览、搜索、播放、收藏、批量入库，支持抖音方式切割、逐字歌词/桌面歌词、智能音箱投放等。',
    entryPath: 'multisource-music',
    source: '官方源',
    permissions: [
      'storage',
      'songs.read',
      'songs.write',
      'playlists.read',
      'playlists.write',
      'net',
      'inter-plugin',
      'command'
    ],
    homepage: 'https://github.com/pcyear/pcyear-bridge-release'
  },
  {
    id: 'tagger',
    name: '标签导入',
    version: '2026.8.29',
    author: 'Songloft Team',
    desc: '批量标签管理：按元数据生成标签、从 CSV/JSON 导入歌曲-标签映射、歌单转标签',
    entryPath: 'tagger',
    source: '官方源',
    permissions: ['storage', 'songs.read', 'tags.write'],
    homepage: 'https://github.com/songloft-org/songloft-plugin-tagger'
  },
  {
    id: 'ipod',
    name: 'iPod',
    version: '0.1.3',
    author: 'songloft team',
    desc: '为 Songloft 打造的 iPod Classic 经典界面，提供沉浸式点击转盘音乐体验。',
    entryPath: 'ipod',
    source: '官方源',
    permissions: ['storage', 'songs.read', 'playlists.read'],
    homepage: 'https://github.com/songloft-org/songloft-plugin-ipod'
  },
  {
    id: 'song-organizer',
    name: '歌曲信息整理',
    version: '0.1.0',
    author: '514475844',
    desc: '按歌手归拢目录、批量规范命名（歌名 - 作者 / 作者 - 歌名），支持试运行预览、范围多选与一键撤销。',
    entryPath: 'song-organizer',
    source: '官方源',
    permissions: ['storage', 'songs.read', 'songs.write', 'fs:music'],
    homepage: 'https://github.com/514475844/songloft-plugin-song-organizer'
  },
  {
    id: 'navidrome',
    name: 'Navidrome 同步',
    version: '2026.11.11.0',
    author: 'Songloft Team',
    desc: '独立同步 Navidrome 收藏与歌单，支持自动更新与直接播放',
    entryPath: 'navidrome',
    source: '官方源',
    permissions: ['storage', 'songs.read', 'playlists.read', 'playlists.write', 'net'],
    homepage: 'https://github.com/songloft-org/songloft-plugin-navidrome'
  },
  {
    id: 'speaker-remote',
    name: '小爱音箱遥控器',
    version: '0.1.8',
    author: '514475844',
    desc: '小爱音箱专用遥控器：极简大按钮界面，把旧手机变成音箱常驻遥控。点歌单/单曲推送到音箱，支持播放暂停、进度拖动、倍速、音量、播放模式、亮暗主题、全屏自适应。需先安装并启用官方「智能音箱」插件。',
    entryPath: 'speaker-remote',
    source: '官方源',
    permissions: ['storage', 'inter-plugin', 'command'],
    homepage: 'https://github.com/514475844/songloft-speaker-remote'
  },
  {
    id: 'osu-music',
    name: 'OSU音乐',
    version: '2026.11.21.10',
    author: '514475844',
    desc: '搜索 osu! 谱面，下载 osz 自动解压只留歌曲、导入曲库与歌单，支持歌手/歌名命名、统一转 MP3。Cookie 由使用者自行填写，不内置任何账号。',
    entryPath: 'osu-music',
    source: '官方源',
    permissions: ['storage', 'songs.write', 'playlists.write', 'fs:music', 'net'],
    homepage: 'https://github.com/514475844/songloft-plugin-osu-music'
  },
  {
    id: 'audio-fx',
    name: '音效工坊',
    version: '2026.11.22.1',
    author: '514475844',
    desc: '给正在播放的歌加混响、立体声展宽和均衡器。音效由宿主播放器统一处理，安卓与网页端通用，偏好自动记忆。',
    entryPath: 'audio-fx',
    source: '官方源',
    permissions: ['storage'],
    homepage: 'https://github.com/514475844/songloft-plugin-audio-fx'
  },
  {
    id: 'news',
    name: '新闻资讯',
    version: '1.3.27',
    author: 'Mars',
    desc: '新闻资讯聚合 - 多平台新闻与TTS朗读',
    entryPath: 'news',
    source: '社区源',
    permissions: ['storage', 'net'],
    homepage: 'https://github.com/moonbai/songloft-plugin-news'
  },
  {
    id: 'go-music-dl',
    name: 'GoMusicDL',
    version: '2026.11.8',
    author: 'Songloft Team',
    desc: '通过本地或远程 go-music-dl 实例聚合搜索网易云、QQ、酷狗、酷我、咪咕、Bilibili 等音源，支持试听、歌词与导入本地库。',
    entryPath: 'go-music-dl',
    source: 'GitHub 发现',
    stars: 2318,
    permissions: ['storage', 'songs.write', 'playlists.write', 'command', 'net'],
    homepage: 'https://github.com/songloft-org/songloft-plugin-go-music-dl'
  },
  {
    id: 'coco-downloader',
    name: 'CocoMusic',
    version: '2026.9.8',
    author: 'deerwan',
    desc: '基于 Coco Downloader 的音乐搜索、播放和下载插件，接入自建 Coco Server',
    entryPath: 'coco-downloader',
    source: 'GitHub 发现',
    stars: 1620,
    permissions: ['storage', 'songs.write', 'net']
  },
  {
    id: 'openlist',
    name: 'OpenList',
    version: '2026.9.8',
    author: 'deerwan',
    desc: '通过 OpenList/AList API 接入外部网盘音乐库',
    entryPath: 'openlist',
    source: '社区源',
    permissions: ['storage', 'songs.read', 'songs.write', 'net'],
    homepage: 'https://github.com/deerwan/songloft-plugin-openlist'
  },
  {
    id: 'go-music-js',
    name: 'Go Music JS',
    version: '0.19.0',
    author: 'fanliu-yi',
    desc: 'Go Music JS 是 go-music-dl 项目的 JS 插件版，面向 Songloft 插件系统使用。',
    entryPath: 'go-music-js',
    source: 'GitHub 发现',
    stars: 741,
    permissions: ['storage', 'songs.write', 'playlists.write', 'jsenv', 'net'],
    homepage: 'https://github.com/fanliu-yi/go-music-js'
  },
  {
    id: 'miot-helper',
    name: '小爱语音助手',
    version: '0.9.8',
    author: 'birdstudy-nj',
    desc: '小爱音箱语音口令扩展，自定义语音搜索，播放LXMusic、WebDAV、MusicFree中歌单和歌曲',
    entryPath: 'miot-helper',
    source: '社区源',
    permissions: ['storage', 'inter-plugin', 'command', 'net'],
    homepage: 'https://github.com/birdstudy-nj/songloft-miot-helper'
  },
  {
    id: 'lyrics-cover-helper',
    name: '歌词封面助手',
    version: '1.2.0',
    author: 'birdstudy-nj',
    desc: '为“音流”，“箭头音乐”等提供歌词封面',
    entryPath: 'lyrics-cover-helper',
    source: '社区源',
    permissions: ['storage', 'songs.read', 'net'],
    homepage: 'https://github.com/birdstudy-nj/songloft-lyrics-cover-helper'
  },
  {
    id: 'remote-caller',
    name: '远程呼唤',
    version: '0.3.1',
    author: 'birdstudy-nj',
    desc: "小爱音箱趣味互动插件。让智能音箱秒变'家庭对讲机'和'整蛊神器'！",
    entryPath: 'remote-caller',
    source: '社区源',
    permissions: ['storage', 'inter-plugin', 'command'],
    homepage: 'https://github.com/birdstudy-nj/songloft-remote-caller'
  },
  {
    id: 'starlight',
    name: 'Starlight',
    version: '2026.8.29-12.7',
    author: 'Songloft Starlight',
    desc: '智能音箱控制与 LX Music 音源搜索、歌单、榜单、URL 播放桥接插件',
    entryPath: 'starlight',
    source: '社区源',
    permissions: ['storage', 'songs.read', 'playlists.read', 'inter-plugin', 'command', 'net'],
    homepage: 'https://github.com/snakeJohn/starlight'
  },
  {
    id: 'ytdlp',
    name: 'yt-dlp',
    version: '2026.11.22.0',
    author: 'hanxi',
    desc: '通过 yt-dlp 从 YouTube、Bilibili 等平台导入歌单，支持按需播放和下载到本地',
    entryPath: 'ytdlp',
    source: 'GitHub 发现',
    stars: 8421,
    permissions: [
      'storage',
      'command',
      'fs',
      'songs.write',
      'playlists.read',
      'playlists.write',
      'inter-plugin'
    ],
    installed: true,
    installedVersion: '2026.9.11',
    hasUpdate: true
  },
  {
    id: 'bili',
    name: '哔哩音乐',
    version: '2026.11.18.1',
    author: 'songloft',
    desc: '登录 B 站后搜索、导入歌曲，浏览并导入收藏夹歌单，支持按需播放与下载到本地',
    entryPath: 'bili',
    source: '社区源',
    permissions: ['storage', 'playlists.read', 'songs.write', 'inter-plugin'],
    installed: true,
    installedVersion: '2026.9.1',
    hasUpdate: true
  },
  {
    id: 'musicfree-adapter',
    name: 'MF',
    version: '1.1.13',
    author: 'HW-RJ',
    desc: 'MF插件',
    entryPath: 'musicfree-adapter',
    source: 'GitHub 发现',
    stars: 968,
    permissions: ['storage', 'songs.read', 'songs.write', 'jsenv']
  },
  {
    id: 'lxmusic',
    name: '洛雪音源',
    version: '3.8.0',
    author: 'LX Team',
    desc: '洛雪音源 - 多平台音乐搜索、歌单管理、音源管理',
    entryPath: 'lxmusic',
    source: 'GitHub 发现',
    stars: 3672,
    permissions: [
      'storage',
      'songs.read',
      'songs.write',
      'playlists.read',
      'playlists.write',
      'jsenv',
      'inter-plugin'
    ],
    installed: true,
    installedVersion: '3.8.0'
  },
  {
    id: 'karaoke-lyric',
    name: '逐字歌词',
    version: '0.0.7',
    author: 'boluofan',
    desc: '从多个平台自动刮削歌词并关联入库',
    entryPath: 'karaoke-lyric',
    source: '社区源',
    permissions: ['storage', 'songs.read', 'songs.write', 'tags.write', 'net'],
    homepage: 'https://github.com/songloft-org/songloft-plugin-karaoke-lyric'
  },
  {
    id: 'lxbridge',
    name: 'LX音乐桥',
    version: '2.7.0',
    author: 'soundforge',
    desc: '连接lxserver与MIOT插件',
    entryPath: 'lxbridge',
    source: 'GitHub 发现',
    stars: 866,
    permissions: ['storage', 'inter-plugin', 'net'],
    homepage: 'https://github.com/youxikexue/lxbridge'
  },
  {
    id: 'neo-lxbridge',
    name: '音桥',
    version: '2.0.0',
    author: 'Neo',
    desc: '本地洛雪备份解析、歌曲匹配、歌单创建与运行诊断',
    entryPath: 'neo-lxbridge',
    source: 'GitHub 发现',
    stars: 513,
    permissions: ['storage', 'songs.read', 'songs.write', 'playlists.write', 'fs:music', 'jsenv'],
    homepage: 'https://github.com/NeoHeee/songloft-plugin-lxbridge'
  },
  {
    id: 'audiobookshelf',
    name: 'ABS书库',
    version: '0.9.2-beta.3',
    author: 'NeoHeee',
    desc: 'Audiobookshelf 有声书外部搜索源，支持 M4B 章节、系列册数、语音点播、续播定位、MIoT 不入库直播放及兼容导入模式',
    entryPath: 'audiobookshelf',
    source: 'GitHub 发现',
    stars: 1290,
    permissions: ['storage', 'songs.read', 'playlists.read', 'net', 'inter-plugin'],
    homepage: 'https://github.com/NeoHeee/songloft-plugin-audiobookshelf'
  },
  {
    id: 'playlist-importer',
    name: '歌单导入器',
    version: '1.21.0',
    author: '0klaus0',
    desc: '识别市面音乐软件分享歌单，导入至 Songloft 或通过洛雪音源下载',
    entryPath: 'playlist-importer',
    source: 'GitHub 发现',
    stars: 342,
    permissions: [
      'storage',
      'persistent-storage',
      'songs.read',
      'songs.write',
      'playlists.read',
      'playlists.write',
      'fs:music',
      'fs',
      'jsenv'
    ],
    installed: true,
    installedVersion: '1.21.0',
    homepage: 'https://github.com/0klaus0/songloft-plugin-playlist-importer'
  },
  {
    id: 'lx-hunter',
    name: '音源猎手',
    version: '1.4.28',
    author: 'zlyon',
    desc: '洛雪音源搜索、去重、可用性测试，可批量灌入洛雪音源插件、知音插件，同时支持一键撤回已灌入音源。重名、同音源自动去重。自部署版 https://github.com/zlyon/lx-hub',
    entryPath: 'lx-hunter',
    source: 'GitHub 发现',
    stars: 1204,
    permissions: ['storage', 'jsenv'],
    installed: true,
    installedVersion: '1.4.28',
    homepage: 'https://github.com/zlyon/lx-hunter'
  },
  {
    id: 'lastfm',
    name: 'Last.fm',
    version: '0.4.0',
    author: 'viazure',
    desc: '听歌自动记到 Last.fm，并在 Songloft 收藏与 Last.fm 喜欢之间同步。',
    entryPath: 'lastfm',
    source: 'GitHub 发现',
    stars: 618,
    permissions: ['storage', 'songs.read', 'net'],
    homepage: 'https://github.com/viazure/songloft-plugin-lastfm'
  },
  {
    id: 'podcast',
    name: '播客',
    version: '0.4.0',
    author: 'viazure',
    desc: '泛用型播客：订阅公开 RSS，本机进度与收听历史；固定歌单「播客」播放；支持投放到小爱音箱',
    entryPath: 'podcast',
    source: '社区源',
    permissions: [
      'storage',
      'songs.read',
      'playlists.read',
      'playlists.write',
      'net',
      'inter-plugin'
    ],
    homepage: 'https://github.com/viazure/songloft-plugin-podcast'
  },
  {
    id: 'bbc-learning-english',
    name: 'BBC Learning English',
    version: '2026.11.20.6',
    author: 'jerryrat',
    desc: '自动同步 BBC Learning English 9 个播客为歌单，定时拉取最新一期',
    entryPath: 'bbc-learning-english',
    source: '社区源',
    permissions: ['storage', 'playlists.write', 'net'],
    homepage: 'https://github.com/jerryrat/BBC-LEARNING'
  }
]

/** 订阅源（商店来源下拉 + 管理订阅源弹窗）：match 是商店条目 source 的收窄值；all 不收窄。
 *  顺序与文案对齐真实产品：「GitHub 发现」是按 topic 搜 GitHub 社区插件的发现模式，
 *  mock 里落到社区源条目上；官方源在真实产品里叫「Songloft 官方插件」，UI 统一用「官方源」。
 *  enabled：停用的源不参与「全部订阅源」聚合搜索（单独选中仍能看）；
 *  tokenTail：已配置 Token 的末尾四位（出于安全不回填，只展示尾部）；
 *  special 'github'：这一档没有订阅源地址，配置的是访问 GitHub 的 Token。 */
export type RegistrySource = {
  id: string
  name: string
  desc: string
  match?: string
  url?: string
  enabled: boolean
  /** 私有源 token（后端返回真值；弹窗里「留空 = 不修改」） */
  token?: string
  tokenTail?: string
  special?: 'github'
}

export const registrySources: RegistrySource[] = [
  { id: 'all', name: '全部订阅源', desc: '聚合所有已启用的源', enabled: true },
  {
    id: 'github',
    name: 'GitHub 发现',
    desc: '按 topic 搜 GitHub 上的社区插件',
    match: 'GitHub 发现',
    enabled: true,
    special: 'github',
    tokenTail: 'pV93'
  },
  {
    id: 'official',
    name: '官方源',
    desc: 'songloft-org/songloft-plugin-registry',
    match: '官方源',
    enabled: true,
    url: 'https://raw.githubusercontent.com/songloft-org/songloft-plugin-registry/main/registry.json'
  },
  {
    id: 'community',
    name: '社区源',
    desc: 'deerwan/songloft-plugin-market',
    match: '社区源',
    enabled: true,
    url: 'https://raw.githubusercontent.com/deerwan/songloft-plugin-market/main/registry.json'
  }
]

/** 已知权限的说明（详情弹窗 chip 的悬停提示）；未收录的原样展示权限名 */
export const permDesc: Record<string, string> = {
  storage: '本地持久化存储',
  'persistent-storage': '持久化存储，清理后保留',
  'songs.read': '读取歌曲库',
  'songs.write': '修改歌曲库',
  'playlists.read': '读取歌单',
  'playlists.write': '修改歌单',
  'tags.write': '修改歌曲标签',
  'inter-plugin': '与其他扩展通信',
  command: '执行系统命令',
  net: '访问网络',
  websocket: '建立 WebSocket 长连接',
  fs: '读写文件系统',
  'fs:music': '读写音乐目录',
  jsenv: '运行扩展脚本环境'
}

/** 敏感权限：能触达扩展沙箱之外（网络 / 文件系统 / 命令与脚本执行），详情弹窗标警示色 */
export const sensitivePerms = new Set(['net', 'websocket', 'fs', 'fs:music', 'command', 'jsenv'])
