/**
 * 主进程 ↔ 渲染层的 IPC 契约。
 *
 * 渲染层**不能**直接 import electron（ESLint 会拦）。所有跨边界能力都经 preload
 * 白名单暴露成 `window.songloft`，渠道名只能从这里取 —— 避免两边各写一份字符串。
 */

import type { GithubInstalls } from './github-discovery'
import type { MetaQuery } from './local-file'
import type { RenderCacheTarget } from './render-cache'
import type { PlayMode } from './types'
import type { ClientUpdateAsset } from './update'

export const IPC = {
  // ── 配置持久化（主进程持有 JSON 文件，渲染层只透过 IPC 读写）────────────────
  settingsGet: 'settings:get',
  settingsPatch: 'settings:patch',
  settingsReset: 'settings:reset',

  /**
   * 退出前的**落盘握手**（主进程 → 渲染层 → 主进程）。
   *
   * 渲染层的音量走 400ms 合并写、播放队列走 1500ms 节流，两者都可能还挂在定时器里。
   * 用户拖完音量立刻关窗时，直接退就等于把最后一次改动丢了 —— 所以关窗前主进程先
   * `appFlushRequest`，渲染层把挂着的写盘发出去、等主进程写完，再 `appFlushDone` 回执，
   * 主进程才真的退（另有超时兜底，见 main/index.ts 的 requestFlushThen）。
   */
  appFlushRequest: 'app:flush-request',
  appFlushDone: 'app:flush-done',

  // ── 凭据：token 落主进程，渲染层启动时拉一次 ──────────────────────────────
  credentialsGet: 'credentials:get',
  credentialsSet: 'credentials:set',
  credentialsClear: 'credentials:clear',

  // ── 服务器列表 ─────────────────────────────────────────────────────────
  serversList: 'servers:list',
  serversUpsert: 'servers:upsert',
  serversRemove: 'servers:remove',
  serversProbe: 'servers:probe',
  /** 各已保存服务器上登录过的账号名（只回非敏感的那一半，不含 token） */
  serversAccounts: 'servers:accounts',

  // ── 窗口 / 托盘 / 系统集成 ─────────────────────────────────────────────
  windowMinimize: 'window:minimize',
  windowToggleMaximize: 'window:toggle-maximize',
  windowClose: 'window:close',
  windowGetState: 'window:get-state',
  /** 主窗口在「完整界面 / 迷你条」两种形态之间切换（同一个 BrowserWindow，不重载） */
  windowSetForm: 'window:set-form',
  /** 迷你形态下的布局（面板展开 / 高度）：只改窗口几何，不动渲染进程 */
  windowMiniLayout: 'window:mini-layout',
  /** 启动后做一次 1px 尺寸微调：强制 Chromium 重算窗口的拖拽/非拖拽区域 */
  windowNudge: 'window:nudge',
  /**
   * 登录态窗口锁：true = 窗口换成固定 1024×680 并堵死缩放与一切最大化途径（登录页
   * 专用），false = 还原进登录页之前那份尺寸。作用于发来这条 IPC 的那个窗口
   * （迷你形态恒为解锁态，见 window-form.ts）
   */
  windowSetLocked: 'window:set-locked',
  trayUpdate: 'tray:update',
  openExternal: 'shell:open-external',
  /** 弹保存框把文本写盘（导出歌单备份；渲染层没有文件系统权限） */
  fileSave: 'file:save',
  /** 弹打开框读文本（导入歌单备份）；取消返回 null */
  fileOpen: 'file:open',
  /**
   * 弹系统文件框挑**本地音频文件**（取消返回空数组）。
   *
   * ★ 与上面 fileOpen 是两件事，别合并：那个读的是「一首歌的备份文本」，这个挑的是
   *   「要拿去播放的音频文件」—— 过滤器、是否多选、返回什么（路径 vs 内容）全不一样。
   */
  localFilesOpen: 'localfile:open',
  /**
   * 取走主进程替我们排好的那批本地文件路径（**取走即清空**）。
   *
   * ★ 为什么是「取」而不是「推」：路径可能在任何时刻产生（启动参数、macOS 的 open-file、
   *   第二次启动），而渲染层可能还没装好监听。只推送的话那几条消息会直接消失（用户双击了
   *   文件却什么都没发生）；排队 + 取走，则「早到晚到都只处理一次」。
   *   与 subtitleIsOpen 是同一条理由：能问就别指望推。
   */
  localFilesTakePending: 'localfile:take-pending',
  /**
   * 读一个本地音频文件的元数据（内嵌标签/封面/歌词 + 同名 .lrc/图片）。
   * 只接受本次会话公告过的路径，且格式在音频白名单内；解析不到返回 null。
   */
  localFilesMetadata: 'localfile:metadata',
  /**
   * 主进程代查公共元数据接口（iTunes / LRCLIB）：**服务器模式**的歌曲在服务端数据
   * 没给全时，客户端用它补缺（封面 / 歌名 / 歌手 / 歌词），与本地文件那条
   * （localFilesMetadata）共用同一套查询键与落盘缓存。
   *
   * ★ 只收查询键（标题/艺人/专辑/时长），本机路径不经这条通道；查询键不合格或
   *   查询失败返回 null（「确认没有」的结果也会被缓存，重复查询不再发请求）。
   */
  remoteMetaQuery: 'metadata:remote-query',
  /** 本机磁盘缓存（Chromium 的 HTTP 缓存）占用。服务端缓存那套走 HTTP 接口，这个是本机自己的 */
  localCacheStats: 'cache:stats',
  /** 清掉本机磁盘缓存，返回清理后的占用 */
  localCacheClear: 'cache:clear',
  /**
   * 版本协调：把「后端版本 / 插件列表签名」交给主进程比对，变了就清掉对应的会话缓存。
   *
   * 渲染层是唯一拿得到这两样东西的地方（`/version` 要会话、插件列表也只有它去取），
   * 而清缓存只有主进程能做 —— 于是判定规则放在 shared/render-cache.ts，两边各做自己那一半。
   */
  renderCacheReconcile: 'cache:reconcile',
  /** 主进程代取封面字节（canvas 取主色需要，绕开跨域画布污染） */
  colorExtract: 'cover:extract',
  appInfo: 'app:info',
  /** 主进程代查 GitHub 上的最新 release（渲染层不直连第三方，也省掉 CORS 与 UA 的坑） */
  clientUpdateCheck: 'app:check-client-update',
  /** 把安装包下到「下载」目录（只下载，不替换自身二进制，见 main/update-download.ts） */
  clientUpdateDownload: 'app:download-client-update',
  /** 取消正在跑的下载 */
  clientUpdateCancel: 'app:cancel-client-update',
  /** 在文件管理器里定位刚下好的安装包 */
  clientUpdateReveal: 'app:reveal-client-update',
  /**
   * 上次下载好、等着在下次启动时提示安装的那一份（没有就是 null）。
   *
   * ★ 读的时候会顺手校验：文件还在、大小没变、目标版本仍比当前新。不可用的记录当场清掉，
   *   所以这里返回的是「真能装的那一份」，界面不必再判断一遍。
   */
  clientUpdatePending: 'app:client-update-pending',
  /**
   * 打开待安装的安装程序并**退出应用**（「立即更新 / 立即安装」）。
   *
   * ★ 顺序是先拉起安装器、再退出自己：安装器是独立进程，应用退出不会把它带走。
   *   用户在安装器里取消，下次启动的还是旧版本（应用既没替换文件，也没留下半装状态）。
   */
  clientUpdatePendingInstall: 'app:install-pending-update',
  /**
   * 主进程代查「GitHub 发现」（插件商店里的那一份社区来源）。
   *
   * 与 clientUpdateCheck 同一条理由 —— 渲染层不直连第三方。另外这里还要逐仓库核对清单与
   * release 资产，一页就是几十个请求，放在主进程才能共享那份 1 小时的清单缓存。
   */
  githubDiscovery: 'github:discover',

  // ── 桌面歌词窗（独立 BrowserWindow，见 main/subtitle-window.ts）──────────────
  //
  // 与迷你窗同一套转发架构（两个渲染层之间没有直接通道，一切经主进程转手），
  // 但歌词窗比迷你窗更「哑」：它不回发任何播放命令，只画主窗口算好的三行歌词。
  /** 主窗口 → 主进程：开 / 关歌词窗 */
  subtitleSetOpen: 'subtitle:set-open',
  /** 歌词窗 → 主进程：界面就绪了（主进程据此显示窗口） */
  subtitleReady: 'subtitle:ready',
  /** 歌词窗 → 主进程：报一下此刻需要的窗口尺寸（字号变化 / 设置面板开合都会变） */
  subtitleLayout: 'subtitle:layout',
  /** 主窗口 → 主进程：推一份歌词快照（转给歌词窗） */
  subtitlePush: 'subtitle:push',
  /** 歌词窗 → 主进程：关闭自己（标题栏那颗 ×）。不走 windowClose：那一条带 closeToTray 的主窗语义 */
  subtitleClose: 'subtitle:close',
  /** 歌词窗 → 主进程：切换置顶，返回切换后的状态 */
  subtitlePin: 'subtitle:pin',
  /**
   * 主窗口 → 主进程：歌词窗**此刻**开着没有。
   *
   * onSubtitleOpen 只在开合那一刻响一次，而主窗口的接线
   * （推流那一份）可能比窗口晚到 —— HMR、渲染层刷新都会把它重装一遍。
   */
  subtitleIsOpen: 'subtitle:is-open',
  /**
   * 歌词窗 → 主进程：设置菜单往哪边开 —— 上 / 下两侧各有多少屏幕空间（DIP），
   * 以及本平台能不能编程改窗口位置（见 SubtitleMenuRoom）。
   *
   * 返回 `{ below, above, canReposition }`：判错由渲染层的钳高滚动兜底
   * （菜单永远可滚到、不会伸到屏幕外被裁）。
   */
  subtitleMenuRoom: 'subtitle:menu-room',

  // ── 投送到局域网音箱（DLNA）────────────────────────────────────────────
  /*
   * ★ 这一组全在**主进程**：SSDP 要发 UDP 组播，渲染层是浏览器上下文开不了 socket。
   *   服务端不参与（控制点在客户端，与上游 Flutter 版一致），所以这里没有对应的 HTTP 端点。
   */
  /** 搜一轮设备（缓存 60 秒） */
  castDevices: 'cast:devices',
  /** 把某一首推给设备并开始播放 */
  castStart: 'cast:start',
  /** 播放 / 暂停 / 停止 / 拖进度 / 音量 */
  castControl: 'cast:control',
  /** 读一次当前投送状态（应用启动时接回会话用） */
  castStatus: 'cast:status',
  /** 取消投送（让设备 Stop 并解绑） */
  castStop: 'cast:stop',

  // ── 主进程 → 渲染层（单向推送）────────────────────────────────────────
  /** 安装包下载进度（推给主窗口；下载不随弹窗开关而中断，所以状态由订阅方自己收着） */
  onClientUpdateProgress: 'app:client-update-progress',
  onMediaCommand: 'media:command',
  /** 投送状态（进度 / 在不在放 / 播完了） */
  onCastState: 'cast:state',
  onWindowState: 'window:state',
  onNavigate: 'app:navigate',
  /** 有本地文件等着被打开（推给主窗口：来取一下，见 localFilesTakePending） */
  onLocalFilesPending: 'localfile:pending',
  /** 歌词窗开没开（推给主窗口：那颗按钮的高亮、以及要不要推歌词快照都看它） */
  onSubtitleOpen: 'subtitle:open',
  /** 歌词快照（推给歌词窗：主窗口算好的三行） */
  onSubtitleState: 'subtitle:state',
  /** 歌词窗置顶状态变了（推给歌词窗：重载后它不知道自己现在浮不浮着） */
  onSubtitlePin: 'subtitle:pin-state',
  /**
   * 歌词窗拖动中（推给歌词窗：标题栏显隐状态机看它）。主进程监听窗口 move 事件：
   * 用户按住可拖动区拖窗时，按下那一刻窗口会先失焦（Linux 上 Electron #34967 类
   * 缺陷），合成器接管拖动期间指针事件又完全断流 —— 渲染层收不到任何鼠标事件、
   * 也无从分辨这次失焦，标题栏会在拖动一开始就被藏掉。move 连续到来即拖动中，
   * 停摆一段（subtitle-window 的 DRAG_SETTLE_MS）即结束。
   */
  onSubtitleDragging: 'subtitle:dragging',
  /** 歌词窗在要快照（推给主窗口：请立刻推一份歌词快照） */
  onSubtitleRequest: 'subtitle:request',
  /** 歌词窗 → 主进程：歌词拿不到，请求主窗口重拉一次（主进程转给主窗口） */
  subtitleRetryLyric: 'subtitle:retry-lyric',
  /** 主进程 → 主窗口：歌词窗请求重拉歌词（重试按钮在歌词窗，重拉只发生在主窗口） */
  onSubtitleRetryLyric: 'subtitle:retry-lyric-req',
  /**
   * 设置被某个窗口改了（推给**其余**窗口）。
   *
   * 两个窗口各有一份 useSettings，而皮肤 / 主题色 / 两份不透明度都是「一改就该两处同时变」
   * 的东西。只靠调用方自己刷新的话，主窗口改主题、迷你条还停在旧主题上。
   */
  onSettingsChanged: 'settings:changed'
} as const

export interface WindowState {
  maximized: boolean
  fullscreen: boolean
  focused: boolean
}

/** 主窗口的两种形态：完整界面 / 迷你条（同一个 BrowserWindow） */
export type WindowForm = 'main' | 'mini'

/** 渲染层还没量出舞台尺寸时的兜底面板高度；舞台化后由 stage 直接决定窗口尺寸 */
export const MINI_PANEL_DEFAULT_HEIGHT = 416

/**
 * 迷你形态的窗口布局。
 *
 * `stage` 是渲染层量好的舞台尺寸（透明容器 + 迷你条/队列浮层），主进程按它钉窗口；
 * 前三个量只在 stage 缺席时作兜底（例如首帧还没量到）。
 */
export interface MiniWindowLayout {
  expanded: boolean
  panelHeight: number
  menu: boolean
  stage?: { width: number; height: number }
}

// ── 桌面歌词窗的类型与常量（窗口本体见 main/subtitle-window.ts）────────────────

/**
 * 歌词窗可见面的**默认**宽度。
 *
 * ★ 520 不是随手挑的：桌面歌词要整句可读，一句十来字的歌词在 28px 字号下约占 400px，
 *   长句折行也要折得体面 —— 太窄每行两三个字，太宽浮在屏幕上像条横幅。
 * ★ 真实宽度由用户拖右缘的手柄调整（subtitleWidth 设置，下限见 SUBTITLE_WIDTH_MIN，
 *   **没有配置上限** —— 能拖多宽由屏幕决定），这个值只是出厂默认与开窗瞬间的兜底；
 *   调好落盘记住，之后宽度锁定不变。
 * ★ 高度**不在**几何设置里：歌词窗高度永远由字号与行数（内容）自动撑出，
 *   不提供任何拖高的手段。
 */
export const SUBTITLE_WIDTH = 520
/** 歌词窗宽度可拖拽调整的下限（px）。宽度**没有上限**：拖多宽由窗口所在显示器决定 */
export const SUBTITLE_WIDTH_MIN = 240
/** 歌词字号范围（px）。下限是「桌面上隔着一步还能读」的下限，上限受窗口宽度约束（同 miniLyricFontSize 的思路） */
export const SUBTITLE_FONT_SIZE_MIN = 16
export const SUBTITLE_FONT_SIZE_MAX = 64
/** 歌词窗显示行数的范围：1 = 仅当前句；2 = 当前句 + 下一句；3 = 上一句 + 当前句 + 下一句 */
export const SUBTITLE_LINES_MIN = 1
export const SUBTITLE_LINES_MAX = 3
/**
 * 歌词窗失焦后标题栏的隐藏延迟（ms）：窗口失去焦点开始计时，3 秒后标题栏
 * 平滑淡出到全透明；期间窗口重新拿回焦点（或菜单开着 / 偏移量在编辑）就取消。
 */
export const SUBTITLE_TITLEBAR_HIDE_DELAY = 3000
/** 歌词进度微调的范围与步进（秒）：±10s、每按一下 0.5s —— 0.5 的二进制表示精确，连按不积累误差 */
export const SUBTITLE_LYRIC_OFFSET_RANGE = 10
export const SUBTITLE_LYRIC_OFFSET_STEP = 0.5

/**
 * 歌词窗要显示的歌词快照 —— 主窗口算好推过来的**三行**。
 *
 * ★ 只推三行而不是整份歌词：歌词可能上百行，每次行进都整份重发纯属白烧；
 *   歌词窗也只需要画这三行（当前句居中、上下各露一行）。
 * ★ 空串 = 那一行不存在（歌曲开头没有上一句、结尾没有下一句、没词时三行全空）。
 *   歌曲开头**还没唱到第一句**时 cur 是第一句（前奏预显示，推流处换行，见
 *   App.tsx 的 effIdx 注）—— 开头不空白。
 */
export interface SubtitleLyricState {
  prev: string
  cur: string
  next: string
  /** 当前歌曲标题（null = 没在播歌，标题栏显示占位） */
  songTitle: string | null
  /**
   * 歌手（多歌手已由 displayArtist 格式化成展示串；null = 未知）。
   * 标题栏拼「歌名 - 歌手」，歌手缺失就只显示歌名。
   */
  songArtist: string | null
  /** 有没有可用歌词（false = 显示「暂无歌词」的占位，三行内容不看） */
  hasLyric: boolean
  /** 歌词加载失败（后端挂了 / 这一首取不到）——歌词窗据此显示重试按钮 */
  lyricFailed?: boolean
  /** 正在获取歌词（重试期间按钮让位给「正在获取歌词…」） */
  lyricLoading?: boolean
  /** 是否正在播放（暂停时歌词窗不跟着走，当前句也不再呼吸） */
  playing: boolean
  /**
   * 播放位置（秒）——**已含用户偏移**（subtitleLyricOffset）：逐字亮起与行定位
   * 都拿它和 words 的时间轴直接比，歌词窗不必知道偏移这回事。
   */
  position: number
  /**
   * 当前句的逐字时间轴（无逐字数据的歌词是空数组 —— 此时整句高亮，不逐字）。
   *
   * ★ 只推**当前句**的：上一句已经唱完（整句亮）、下一句还没开始（整句暗），
   *   逐字亮起只发生在当前句上。
   * ★ end = 下一个词的起点；句尾那个词的 end 兜底用下一行起点（推流处算好，
   *   歌词窗只做「position 落在哪个区间」的比较，不背任何歌词结构知识）。
   */
  words: { text: string; start: number; end: number }[]
}

/**
 * 歌词窗此刻需要的窗口尺寸。
 *
 * ★ 由**渲染层量好**报上来而不是主进程算：字号可调、长句会折行、设置面板一开要多高
 *   只有 DOM 自己知道 —— 主进程拿三个常数拼不出这些。
 * ★ 主进程收到后钉成 min=max（同 mini 的 applyBounds），歌词条永远不多不少正好。
 */
export interface SubtitleLayout {
  width: number
  height: number
  /**
   * 窗口按哪条边不动地长。
   *
   * · `'top'`（默认，现状）：窗口顶边不动，变大时**向下**长 —— 字号变大、面板向下展开都走这条。
   * · `'bottom'`：窗口**底边不动**，变大时**向上**长 —— 设置菜单上翻时用（字幕卡片钉在
   *   窗口底部，于是卡片的屏幕位置一动不动，多出来的高度全长在卡片上方给菜单用）。
   *
   * ★ 只有能编程定位窗口的平台才谈得上 `'bottom'`（原生 Wayland 的 setBounds 会被合成器
   *   忽略 x/y，见 main/wayland.ts）。主进程侧**不看平台**，照锚定模式算 y 就行：渲染层
   *   （见 shared/subtitle-menu-placement）保证只在能定位时才报 `'bottom'`。
   */
  anchor?: 'top' | 'bottom'
}

/** 主进程摆完窗之后**实际采纳**的窗口矩形（DIP）—— 渲染层拿它做上翻的握手 */
export interface SubtitleWindowBounds {
  x: number
  y: number
  width: number
  height: number
}

/**
 * 歌词窗设置菜单「往哪边开」的原料：上 / 下两侧各有多少屏幕空间 + 本平台能不能改窗口位置。
 *
 * ★ 为什么由主进程给：屏幕工作区只有主进程量得到，平台身份也只有它认得准。
 * ★ 两侧都是**从窗口顶边量起**的 DIP 距离：
 *   · `below` = 工作区底 − 窗口顶（含窗口自身高度）→ 向下展开的可用空间；
 *   · `above` = 窗口顶 − 工作区顶 → 向上展开的可用空间（上翻时窗口要往这个方向长）。
 *   两者相加恰好是工作区高度，渲染层不用再问第二次。
 * ★ 原生 Wayland 下这两个数**只是最佳近似**（`getPosition()` 是 SetBounds 的缓存值，
 *   用户拖动过窗口就失真）。但恰好这条路 `canReposition === false`，渲染层只会走
 *   「向下 + 钳高滚动」的兜底，判错的代价只是菜单矮一点，永远可滚到、不会被裁。
 */
export interface SubtitleMenuRoom {
  below: number
  above: number
  /** 本平台能不能编程改窗口位置：原生 Wayland 为 false，其余为 true */
  canReposition: boolean
}

export type MediaCommand =
  | { kind: 'play-pause' }
  | { kind: 'next' }
  | { kind: 'previous' }
  | { kind: 'seek'; delta: number }
  | { kind: 'volume'; delta: number }
  | { kind: 'toggle-mute' }
  | { kind: 'toggle-favorite' }
  | { kind: 'toggle-lyrics' }

/** 托盘菜单要显示的当前播放概要 */
export interface TraySnapshot {
  title: string | null
  artist: string | null
  playing: boolean
  favorite: boolean
}

/** 写盘结果：用户取消对话框时为 saved=false */
export interface FileSaveResult {
  saved: boolean
  path: string | null
}

/** 读到的文件（只回文本内容，路径不出主进程） */
export interface FileOpenResult {
  name: string
  contents: string
}

/**
 * 本机磁盘缓存（客户端自己的那份）。
 *
 * 与 `CacheStats`（服务端音乐缓存）是两码事：那份在服务器上、所有设备共用；这份是本机
 * Chromium 会话的 HTTP 缓存，落在 userData 里，换服务器 / 换账号都清，换台机器就没有。
 */
export interface LocalCacheStats {
  /** 已占用字节 */
  size: number
  /** 生效中的上限字节（0 = 交给 Chromium 按可用磁盘空间自行决定） */
  maxSize: number
}

/**
 * 渲染缓存协调的结果。
 *
 * `cleared` 是这一轮真正清掉的会话 —— 界面不看它（清了什么对用户不可见），留着是给排障：
 * 一句 `console` 就能回答「到底是它清的，还是别处清的」。
 */
export interface RenderCacheReconcileResult {
  cleared: RenderCacheTarget[]
}

export interface ServerProbeResult {
  ok: boolean
  /** 探到的后端版本（`/api/v1/version`） */
  version: string | null
  /** `/api/v1/health` 是否 200 */
  healthy: boolean
  /** 失败原因，ok 为 false 时给出 */
  error: string | null
  /** 探测耗时（毫秒） */
  elapsedMs: number
}

export interface AppInfo {
  name: string
  version: string
  electron: string
  chrome: string
  node: string
  platform: string
  /** 是否以 AppImage 运行（决定要不要提示手动装 AppArmor profile） */
  appImage: boolean
  /** 打包态 / 开发态 */
  packaged: boolean
}

/**
 * 「按给定查询键去公共接口补元数据」的请求体（渲染层 → 主进程）。
 *
 * ★ force：绕过「查空」缓存 —— 手动检索必须重查，否则之前判定「没有」的那条
 *   会把用户的检索直接挡掉。
 * ★ onlyLyrics：只查歌词（手动检索只缺词，不必顺带查 iTunes 的封面与信息）。
 * ★ alias：把结果**按这个查询键也缓存一份**。手动检索用的键常常是用户改过的
 *   （原歌名带版本后缀，库里只有干净歌名）—— 不写别名的话，下次自动补齐仍会
 *   按原键去查、再落空一次。
 */
export interface RemoteMetaRequest {
  query: MetaQuery
  force?: boolean
  onlyLyrics?: boolean
  alias?: MetaQuery
}

/**
 * 客户端更新的方式。**只作用于客户端** —— 服务端不主动检查更新：升级要在服务器上动手，
 * 归连着服务器的那个人管，客户端不替他盯（见设置页「更新方式」那一行）。
 */
export type UpdateMode = 'off' | 'check' | 'download'

/**
 * 服务端设置里的两项代理，原样传给主进程（客户端不保存它们，也不改它们）。
 *
 * ★ 它们可能只跑在服务器本机或它的内网里，客户端未必连得到 —— 所以主进程用之前会先判定，
 *   用不上就直连。换路这件事**不进界面**（只在主进程日志里记一笔，见 main/net-path.ts）：
 *   那是我方的配置差异，用户既改不了也不关心。
 */
export interface ClientUpdateProxies {
  /** 「GitHub 加速代理」：拼在 GitHub 地址前面的前缀，如 https://ghfast.top/ */
  githubProxy: string
  /** 「HTTP 代理」：后端访问外链用的代理；客户端用之前会先探一次 TCP */
  httpProxy: string
}

/**
 * 「客户端更新」的检查结果。
 *
 * 只报「有没有新版本」与发布页地址，**不含**安装：桌面端的二进制归安装包与包管理器管，
 * 应用自己去换自己这件事另有代价（见 src/main/release.ts 的说明）—— 客户端只把安装包
 * 下下来，装由系统安装程序完成。
 */
export interface ClientUpdateCheck {
  /** GitHub 上最新 release 的 tag（一般是 v1.2.3） */
  latestTag: string
  /** 该 release 的页面地址 —— 「打开发布页」用的就是它 */
  latestUrl: string
  /** 发布时间（ISO 字符串；拿不到就是空串） */
  publishedAt: string
  /**
   * 本机该下的那一份安装包（挑法见 shared/update.ts）；这次发布里没有本机可用的产物时是 null。
   *
   * ★ 挑的动作在主进程做：`process.platform` / `process.arch` / `APPIMAGE` 只有它知道，
   *   渲染层拿到的 AppInfo.platform 是拼出来的字符串，反解析只会多一处漂移。
   */
  asset: ClientUpdateAsset | null
}

/** 下载安装包的请求：要下哪一份，以及那两项服务端代理（主进程据此决定走哪条通路） */
export interface ClientUpdateDownloadRequest extends ClientUpdateProxies {
  /** 要下的那一份 —— 就是 ClientUpdateCheck.asset 给出来的那个 */
  asset: ClientUpdateAsset
  /**
   * 目标版本 tag（`ClientUpdateCheck.latestTag`）。
   *
   * 主进程拿它落一份「下次启动时提示安装」的记录 —— 没有版本就判不出「是不是已经装着
   * 这个版本了」，下次启动会变成一个永远弹的提示。
   */
  version: string
}

export interface ClientUpdateDownloadResult {
  /** 落到本机的绝对路径（在应用数据目录的 updates/ 里，见 main/update-download.ts） */
  path: string
  /** 实际写入的字节数 */
  bytes: number
}

/** 下载进度。`total` 为 0 表示两边都不知道总长，只能显示「已下载多少」 */
export interface ClientUpdateProgress {
  received: number
  total: number
}

/** 扩展主框架里那条侧边栏的形态：展开 / 折叠成图标条 / 整个隐藏 */
export type ExtensionSidebarState = 'expanded' | 'collapsed' | 'hidden'

/**
 * 界面皮肤（六套配色）。
 *
 * 与 `theme`（明暗）正交：皮肤决定那一套 --color-* token，明暗决定用其中亮色还是暗色那一档。
 * 名字与设计稿的 data-theme 取值一一对应 —— 样式表按它选 token，不要在这里另起别名。
 */
export type SkinId = 'default' | 'forest' | 'sun' | 'sakura' | 'ocean' | 'graphite'

/**
 * 设置页（原型 1:1 那一屏）的偏好。
 *
 * ★ 为什么单独存一份：设置页的 24 个控件用的是**档位**（0/1/2…）而不是 AppSettings 的
 *   字符串枚举，而且还有 AppSettings 根本没有的项（启动行为、记忆进度、排除目录…）。
 *   只做映射的话这些项关掉窗口就丢；整份存下来，界面状态才能精确还原。
 *   其中语义与 AppSettings 重合的字段（音量/播放模式/音质/皮肤/明暗等）在保存时
 *   **同时**写进顶层那一份，保证播放器、窗口等真实模块立即生效。
 */
export interface ClientUiSettings {
  theme: SkinId
  themeMode: 'light' | 'dark' | 'auto'
  /**
   * 主题色覆盖（#rrggbb）。**空串 = 跟随皮肤**（常态）——皮肤各自带一套 accent token。
   * 与 AppSettings 顶层同名双写；「跟随封面」开着时它被封面主色临时压过（见 useSettings）。
   */
  accent: string
  /** 主题色跟随封面取色（与 AppSettings 顶层同名双写） */
  accentFromCover: boolean
  /**
   * 最近一次自定义的主题色（#rrggbb；空串 = 从未自定义过）。**持久化的记忆值**：
   * 切到「跟随主题 / 跟随封面」会清 accent，但这里不清 —— 取色器块常显它、
   * 重新进自定义档时回填它，设置页重开 / 应用重启都不丢。
   * 只存 uiSettings，不与顶层双写（外观模块不消费它，仅设置页用）。
   */
  lastAccent: string
  /**
   * 底色 / 文字色的自定义记忆值（#rrggbb；空串 = 从未自定义过），**明亮 / 暗黑各一份**
   * —— 与 surfaceLight/Dark、inkLight/Dark 的明暗语义对齐（共用一份会让切暗色时错乱）。
   * 语义同 lastAccent：切「跟随主题」清掉的是种子（surface/ink），这里不清 ——
   * 取色器块常显记忆值，重新进自定义档回填它，重开设置页 / 重启都不丢。
   * 只存 uiSettings，不与顶层双写（外观模块不消费，仅设置页用）。
   */
  lastSurfaceLight: string
  lastSurfaceDark: string
  lastInkLight: string
  lastInkDark: string
  /*
   * 自定义主题的底色 / 文字色种子（#rrggbb；空串 = 跟随所选皮肤）。
   *
   * ★ **明亮 / 暗黑各存一份**：这两个色是有明暗语义的（亮色形态白底黑字、暗色形态深底
   *   亮字），共用一对种子会让切暗色时底色失效。
   * ★ 只有这两个是种子，其余派生色（surface-2 / stage / line / ink-2 / ink-3）由
   *   useSettings 用 color-mix 从种子自动协调（见 applyToDocument）—— 预设的精细配色
   *   保留在预设档，自定义档走中性协调。
   * ★ 与 AppSettings 顶层同名双写（顶层由 store 读盘时对齐回 uiSettings，见 store.ts）。
   */
  surfaceLight: string
  surfaceDark: string
  inkLight: string
  inkDark: string
  /** 界面缩放：整体放大 / 缩小的倍率 0.75–1.5，1 = 原始大小（与 AppSettings 顶层同名双写） */
  uiScale: number
  startup: number
  rememberProgress: boolean
  autoNext: boolean
  trayIcon: boolean
  /**
   * 迷你条形态的窗口置顶（与 AppSettings 的同名顶层字段语义重合，保存时同时写两份）。
   * 原型设置面板没有这项，是后来补的：miniAlwaysOnTop 默认开（迷你条浮在别的东西旁边
   * 才有意义）。主窗口置顶已移除（大窗口是拿来并排用的）。
   */
  miniAlwaysOnTop: boolean
  /** 隐藏顶栏左上角的 SONGLOFT 程序名文字（LOGO 图标保留）；纯渲染层项，不与顶层双写 */
  hideBrandName: boolean
  quality: number
  normalize: boolean
  autoPlaylist: number
  titleSource: number
  scanInterval: number
  fingerprint: boolean
  writeTags: boolean
  useTagTitle: boolean
  exTab: number
  /**
   * 客户端磁盘缓存上限（**字节**，0 = 不限制）。
   *
   * ★ 以前是 0–3 的档位（`clientCacheMax`）：自定义大小表达不了，且与顶层的
   *   `localCacheMaxSize` 各存一份、默认值一度不一致（界面 5 GB / 实际 1 GB）。
   *   现在这里是权威，顶层那一份由 `alignDerivedTopLevel` 单向对齐。
   * ★ 旧配置的档位键在 `shared/ui-settings.ts` 的 `normalizeUiSettings` 里一次性迁移。
   */
  clientCacheLimit: number
  hlsProxy: boolean
  skipTlsVerify: boolean
  updateMode: number
  logLevel: number
  /** 三个页签各自的排除列表：名称 / 路径 / 歌单 */
  excludedDirs: string[][]
}

/** 设置页档位白名单：主进程读盘归一与渲染层提交前校验共用，避免两边规则漂移 */
export const UI_SETTING_RANGES = {
  startup: [0, 1],
  quality: [0, 3],
  autoPlaylist: [0, 3],
  titleSource: [0, 1],
  scanInterval: [0, 7],
  exTab: [0, 2],
  updateMode: [0, 2],
  logLevel: [0, 3]
} as const satisfies Record<string, readonly [number, number]>

export type UiRangeKey = keyof typeof UI_SETTING_RANGES

export const UI_BOOLEAN_KEYS = [
  'accentFromCover',
  'rememberProgress',
  'autoNext',
  'trayIcon',
  'miniAlwaysOnTop',
  'normalize',
  'fingerprint',
  'writeTags',
  'useTagTitle',
  'hlsProxy',
  'skipTlsVerify',
  'hideBrandName'
] as const satisfies readonly (keyof ClientUiSettings)[]

export const DEFAULT_UI_SETTINGS: ClientUiSettings = {
  theme: 'default',
  // 出厂「跟随系统」：与 AppSettings.theme 默认 'system' 同值（双写映射 auto→system）
  themeMode: 'auto',
  // 空串 = 跟随皮肤（见 ClientUiSettings.accent；与 AppSettings.accent 默认一致）
  accent: '',
  accentFromCover: false,
  // 空串 = 从未自定义过（见 ClientUiSettings.lastAccent）
  lastAccent: '',
  // 同上语义，明暗各一份（见 ClientUiSettings.lastSurfaceLight 注释）
  lastSurfaceLight: '',
  lastSurfaceDark: '',
  lastInkLight: '',
  lastInkDark: '',
  // 自定义底色 / 文字色种子：空 = 跟随所选皮肤（见 ClientUiSettings.surfaceLight 注释）
  surfaceLight: '',
  surfaceDark: '',
  inkLight: '',
  inkDark: '',
  uiScale: 1,
  startup: 0,
  rememberProgress: true,
  autoNext: true,
  trayIcon: true,
  // 与 AppSettings 顶层那份同名字段同值起步（迷你条开），保存时双写保证不漂移
  miniAlwaysOnTop: true,
  // 程序名默认显示：隐藏是少数人的偏好，出厂保持品牌可见
  hideBrandName: false,
  quality: 0,
  normalize: false,
  autoPlaylist: 0,
  titleSource: 0,
  scanInterval: 3,
  fingerprint: true,
  writeTags: false,
  useTagTitle: true,
  exTab: 0,
  // 出厂 5 GB：与设置页下拉的默认档一致（以前这里是档位 2，顶层那份却写 1 GB，新装即错）
  clientCacheLimit: 5 * 1024 ** 3,
  hlsProxy: false,
  skipTlsVerify: false,
  updateMode: 0,
  logLevel: 0,
  // 原型出厂的三份示例排除项（名称 / 路径 / 歌单），照抄保证界面 1:1
  excludedDirs: [['@eaDir', 'tmp'], ['music/#recycle', 'music/@eaDir', 'music/故事'], ['downloads']]
}

/*
 * 内容页视图档：哪一页能有哪些视图、缓存坏了回哪一档，权威都在这一小块。
 *
 * ★ 键是**页面**不是实例：歌单详情不管打开哪一个歌单都读 playlist 一份 ——
 *   「每个页面分别保存」指的是页面种类；按歌单实例存会让键空间跟着歌单数量涨，没有收益。
 * ★ fold（文件夹视图）只有曲库有：它按目录树浏览「服务器曲库」，收藏 / 最近播放 / 歌单
 *   都没有目录结构可折。
 */
export const PANE_VIEW_KEYS = ['library', 'liked', 'recent', 'playlist', 'artist', 'album'] as const
export type PaneViewKey = (typeof PANE_VIEW_KEYS)[number]
export type PaneViewMode = 'list' | 'grid' | 'fold'
export type PaneViewModes = Partial<Record<PaneViewKey, PaneViewMode>>

/** 各页允许的视图档位（as const 是为了让 PaneViewOf 能按页键推出字面量并集） */
const PANE_VIEW_MODE_SETS = {
  library: ['list', 'grid', 'fold'],
  liked: ['list', 'grid'],
  recent: ['list', 'grid'],
  playlist: ['list', 'grid'],
  // 歌手页 / 专辑页只有列表与缩略图（没有目录树可折）
  artist: ['list', 'grid'],
  album: ['list', 'grid']
} as const

/** 某一页允许的视图档并集（hook 的 view/choose/show 按它收窄，别处不要再抄字面量） */
export type PaneViewOf<K extends PaneViewKey> = (typeof PANE_VIEW_MODE_SETS)[K][number]

/** 运行时白名单（归一与 resolvePaneView 共用；与 PANE_VIEW_MODE_SETS 同源同序） */
export const PANE_VIEW_MODES: Record<PaneViewKey, readonly PaneViewMode[]> = PANE_VIEW_MODE_SETS

/** 缓存缺失 / 读取失败时的默认视图（各页当前都是列表起步） */
export const PANE_VIEW_DEFAULT: PaneViewMode = 'list'

/**
 * 把盘上读回来的 viewModes 归一成合法记录：坏类型整份丢弃、未知键与非法档位逐键剔除。
 * 归一放在主进程读盘这一层（与 playMode 同策略），不让每个消费者各自兜底。
 */
export function normalizePaneViewModes(value: unknown): PaneViewModes {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {}
  const raw = value as Record<string, unknown>
  const out: PaneViewModes = {}
  for (const key of PANE_VIEW_KEYS) {
    const mode = raw[key]
    if (mode !== undefined && PANE_VIEW_MODES[key].includes(mode as PaneViewMode)) {
      out[key] = mode as PaneViewMode
    }
  }
  return out
}

/** 桌面端偏好设置（纯本地，不属于后端 configs） */
export interface AppSettings {
  /** 上次使用的服务器（按 URL 定位） */
  activeServerUrl: string | null
  theme: 'system' | 'dark' | 'light'
  /** 配色皮肤；换肤只改这一项 */
  skin: SkinId
  /**
   * 主题色覆盖。**空串 = 跟随皮肤**（常态）。
   *
   * 皮肤各自带一套 accent，用户只有在设置页主动选了自定义色时才写这里 ——
   * 默认给一个具体色值会让六皮肤只剩下「暮紫」一种主题色。
   */
  accent: string
  /** 主题色是否跟随封面取色 */
  accentFromCover: boolean
  /*
   * 自定义主题的底色 / 文字色种子，明亮 / 暗黑各一份（#rrggbb；空串 = 跟随皮肤）。
   * 权威在 uiSettings（同 accent：store 读盘对齐、toAppPatch 双写），
   * 派生关系见 renderer 的 applyToDocument。
   */
  surfaceLight: string
  surfaceDark: string
  inkLight: string
  inkDark: string
  /** 界面缩放倍率 0.75–1.5，1 = 原始大小（权威在 uiSettings，同 accent：store 读盘对齐、toAppPatch 双写） */
  uiScale: number
  /**
   * **普通（非迷你）窗口**的整窗不透明度 0–100：100 = 完全实心（默认，观感与改动前一致），
   * 0 = 整窗消失。
   *
   * ★ 它调的是**整个程序这一层窗口**，与「某个面**自己那层底色**」那种浓度不是一类东西，
   *   别混着看：底色浓度只能透出同一窗口里它下面的一层，**桌面永远进不来**。
   *   要让整个客户端透出后面的桌面 / 别的窗口，只能动窗口这一层，且必须**两件事同时成立**：
   *     1. 主进程把窗口做成透明窗口（main/windows.ts 的 `transparent`）——
   *        否则渲染层再淡，也只是与窗口那块不透明底色混在一起，看着像「变暗」而不是「透明」；
   *     2. 渲染层给整棵界面树一个 opacity（styles/base.css 的 body）。
   *   ★ 这个值**只在渲染层生效**，主进程不读它：透明窗口是**恒开**的（见 windows.ts 的说明），
   *     所以调它不需要重建窗口、也不需要重启。
   */
  windowOpacity: number
  /**
   * **迷你形态**的整窗不透明度 0–100，与 windowOpacity 各存一份、互不影响。
   *
   * ★ 两种形态共用同一棵界面树，靠 <html data-form> 区分（见 base.css 的两条 opacity）。
   * ★ 为什么不共用一个值：主窗常与别的窗口并排看，迷你条则要浮在角落、还能瞧见底下在放什么。
   */
  miniWindowOpacity: number
  /*
   * ── 桌面歌词窗的偏好（独立 BrowserWindow 那一块，见 main/subtitle-window.ts）────
   *
   * ★ 只放 AppSettings 顶层、不进 ClientUiSettings：这六项的入口在**歌词窗自己的
   *   设置面板**里，设置页（那套档位界面）没有它们的座 —— 放 uiSettings 只会多一层
   *   「档位 ↔ 实值」的映射。
   */
  /**
   * 歌词窗内容区的背景不透明度 0–100（原样生效：0 = 完全透明，不留地板）。
   * 三档渲染见 SubtitleApp 的 contentBg：悬停（菜单没开）不透明 / 菜单开着按此值
   * （调滑条时实时预览）/ 鼠标移出按此值。标题栏那块底色自成一档（显示时不透明、
   * 藏起时全透），不吃这个值。
   */
  subtitleBgOpacity: number
  /** 歌词窗字号 px（范围见 SUBTITLE_FONT_SIZE_MIN / MAX）。与主窗/迷你窗歌词字号各存一份，互不影响 */
  subtitleFontSize: number
  /**
   * 歌词窗宽度 px（≥ SUBTITLE_WIDTH_MIN，**无上限**：能拖到屏幕宽）。右缘的手柄
   * 拖拽调整，落盘持久；调好之后宽度锁定，文字只在宽度内自动换行。高度不在设置里
   * —— 由字号与行数自动算出，不给拖的余地。
   */
  subtitleWidth: number
  /**
   * 歌词窗显示的歌词行数（SUBTITLE_LINES_MIN–MAX）：
   * 1 = 仅当前句；2 = 当前句 + 下一句；3 = 上一句 + 当前句 + 下一句。
   */
  subtitleLyricLines: number
  /** 已播放与当前句的颜色：true = 跟随主题色（accent），false = 用 subtitlePlayedColor */
  subtitlePlayedFollow: boolean
  /** 已播放与当前句的自定义颜色（#rrggbb）。subtitlePlayedFollow 为 true 时不生效；空串 = 从未自定义过 */
  subtitlePlayedColor: string
  /** 未播放句的颜色：true = 跟随默认字色（ink），false = 用 subtitleUnplayedColor */
  subtitleUnplayedFollow: boolean
  /** 未播放句的自定义颜色（#rrggbb）。subtitleUnplayedFollow 为 true 时不生效；空串 = 从未自定义过 */
  subtitleUnplayedColor: string
  /**
   * 歌词进度微调（秒，±10）：逐字亮起与行定位用的播放位置 = 实际位置 + 这里的值。
   *
   * ★ 为什么存在：逐字时间轴来自歌词源（lxlyric / 内联标记），与真实音频的演唱进度
   *   常差半拍 —— 用户在歌词窗设置面板里 ±0.5s 地挪，直到亮起跟得上嘴。
   * ★ 只作用于**歌词窗**这一处（行定位 + 逐字亮起），主窗歌词面板不吃这个偏移。
   */
  subtitleLyricOffset: number
  /** 歌词是否显示翻译 / 罗马音 */
  lyricShowTranslation: boolean
  lyricShowRoman: boolean
  /** 关闭窗口时最小化到托盘而不是退出 */
  closeToTray: boolean
  /**
   * 迷你窗口是否置顶。**默认开**：迷你模式就是「挂在屏幕一角、停在别的东西旁边」，
   * 不浮着就失去意义了（想让它安静待着的人可以在迷你条上右键关掉）。
   *
   * 主窗口置顶曾与它并存（各存一份、互不影响），已移除：大窗口是拿来跟别的窗口
   * 并排用的，浮在最上层只会碍事；且 Wayland 原生会话根本不支持置顶。
   */
  miniAlwaysOnTop: boolean
  /** 默认音量 0–1 */
  volume: number
  playMode: PlayMode
  /** 播放时是否把音量归一化参数带给后端 */
  volumeNormalize: boolean
  /** 音质偏好：'original' | '128' | '192' | '320' */
  quality: 'original' | '128' | '192' | '320'
  /** 忽略 TLS 证书校验（自签/内网证书）。只影响 Chromium 网络栈的本机会话。 */
  allowInsecureTls: boolean
  /**
   * 本机磁盘缓存上限（字节，0 = 不限）。
   *
   * Chromium 只在启动那一刻读一次上限（`--disk-cache-size`），运行中改不了 —— 所以这个值
   * 存下来、下次启动时交给它，设置页会明说「重启后生效」。
   */
  localCacheMaxSize: number
  /**
   * 客户端更新的方式（见 UpdateMode）：关闭更新 / 仅检查更新 / 自动下载更新。
   *
   * 启动时由它决定查不查、查到之后只提示还是顺手把安装包下到本机。
   * **只作用于客户端** —— 服务端不主动检查更新（旧版的 autoCheckUpdate 开关由
   * main/store.ts 的读盘迁移接过来：false → 'off'）。
   */
  updateMode: UpdateMode
  /** 侧栏是否折叠 */
  sidebarCollapsed: boolean
  /**
   * 扩展主框架里那条侧边栏的形态：展开 / 折叠成图标条 / 整个隐藏。
   *
   * 与主侧栏分开存（两者宽度与用途都不同）。**它既是「默认」也是「当前」**：
   * 右下角那颗按钮只在前两者之间来回切，三档选择器在插件管理页 —— 一个设置而已，
   * 不必再分「默认值」与「临时值」两份（那两份迟早对不上）。
   */
  extensionSidebarState: ExtensionSidebarState
  /**
   * 各内容页记住的视图类型：`页键 → 档位`。
   *
   * 与 playlistView 那个死字段的差别在**分页**：曲库 / 收藏 / 最近播放 / 歌单详情 / 歌手页 / 专辑页各自一份，
   * 在哪页切过视图就只记住哪页的（页与页互不影响）。缺页 / 非法档位由 normalizePaneViewModes
   * 与 resolvePaneView 双层兜底回默认档 —— 配置是用户数据，永远不能信。
   */
  viewModes: PaneViewModes
  /** 记住的播放队列（会话恢复） */
  lastQueue: number[]
  lastQueueIndex: number
  lastQueueContext: { type: string; key: string } | null
  /**
   * 上次停下的播放位置（秒）。**只记当前这一首**，配 `lastPositionSongId` 一起用：
   * 恢复时只有「记录的那首歌」正好是恢复出来的这一首，位置才会被采纳。
   *
   * ★ 为什么不建 songId → 秒数的表：那份表要清理策略、会随听歌数量膨胀、而且每记一次
   *   都要整份写回。而「上次在听哪一首」本来就由队列游标确定了，记一张表没有收益。
   * ★ 开关是 `uiSettings.rememberProgress`：关掉时既不写也不恢复（设置页那个开关）。
   */
  lastPosition: number
  /** lastPosition 属于哪一首（服务端正 id / 本机文件负 id）；-1 = 没有 */
  lastPositionSongId: number
  /**
   * 上次的**本机文件**队列（绝对路径，与在线队列分开存）。
   *
   * ★ 为什么按路径而不是负 id：`localSongId` 是路径的散列，反推不回去；而主进程的读文件
   *   白名单（rememberLocalFiles）也只认路径 —— 重启后要靠它把这一批重新公告一遍，
   *   否则 media 协议对它们一律 403。
   * ★ 两份队列的写入条件互斥（在线要求登录 + 至少一首正 id；本地要求整队都是本机文件），
   *   所以不会互相抹除，也不需要给记录加「来源类型」这种跨端字段。
   */
  lastLocalQueue: string[]
  /** lastLocalQueue 停在哪一项（songs 里的下标）；-1 = 没有 */
  lastLocalQueueIndex: number
  /**
   * 上次停留的**原生面页面**（侧栏那五项之一），配 `uiSettings.startup` 用：
   * 选「恢复上次播放」时启动落在这里，选「打开首页」时恒落首页。
   *
   * ★ 只有可恢复的那五个页面进来（见 RESTORABLE_PANES）：设置页、搜索结果、歌单详情都是
   *   「带着参数 / 半截状态」的地方（详情要一个已存在的歌单 id，搜索要关键词），把用户
   *   扔回一个空壳页比落回首页更糟。
   * ★ 类型是 shared 的字面量并集而不是渲染层的 PaneId：这一份要经 config.json 落盘，
   *   主进程读盘时得能校验（PaneId 是渲染层从 navItems 推出来的，主进程看不见）。
   */
  lastPane: RestorablePane | null
  /** 最近播放（本地，最多 200 条，最新在前） */
  recentSongIds: number[]
  /** 最近播放的本地文件（绝对路径，最多 200 条，最新在前；不上传、不进后端） */
  recentLocalPaths: string[]
  /**
   * 从「GitHub 发现」装上的插件：`entryPath → 来源（仓库 id + 版本）`。
   *
   * ★ 必须**跟着设置一起落盘**，不能只是商店页的临时 state：插件包装上之后服务端存的是
   *   **包内**清单（多半没有 `download_url`、`updateUrl` 也可能为空），除此之外没有任何东西
   *   能证明「本机这一份就是从那个仓库装的」。丢了它，同一张卡片再进商店就会被判成
   *   「入口冲突」（警告要替换掉的其实是它自己）。
   */
  githubInstalls: GithubInstalls
  /**
   * 「GitHub 发现」这一条来源，在**订阅源列表**里的那一行。
   *
   * ★ 它不是服务端 registries 里的一条：后端拿 `url` 去 fetch，而这一档没有注册表文件
   *   （由主进程按 `topic:songloft-plugin` 搜 GitHub 再逐个核对清单与 release）。
   *   所以「列表里有没有它 / 开没开 / 叫什么」是这台机器的偏好，落在本地设置里；
   *   **凭据仍在服务端**（`/settings/github-discovery-token`），同一台服务器上的客户端共用。
   */
  githubDiscovery: GithubDiscoverySource
  /** 设置页新版面的偏好（档位原样存；语义重合项另写顶层字段，见 ClientUiSettings 说明） */
  uiSettings: ClientUiSettings
}

/**
 * 「GitHub 发现」这一条来源的状态。
 *
 * ★ 只有「开 / 关」一维：它在订阅源管理里是**固定卡片、不可删除**（见 RegistrySourcesDialog）——
 *   它不是某个可以换掉的第三方源，也没有注册表地址；能改的只有「参不参与聚合搜索」。
 *   所以既没有「在不在列表里」，也没有「叫什么」（名字固定是 `GITHUB_DISCOVERY_NAME`）。
 */
export interface GithubDiscoverySource {
  /** 参与「全部订阅源」的聚合搜索吗（关掉之后单独选中它仍然能看，与 URL 源的停用同义） */
  enabled: boolean
}

/**
 * 「GitHub 发现」的默认显示名。
 *
 * 订阅源管理里它可以被改名（与 URL 源一样），但**下拉、提示、空态**都得有个名字可用，
 * 所以默认值只在这一处定义 —— 三处各写一份「GitHub 发现」，迟早有一处会漏改。
 */
export const GITHUB_DISCOVERY_NAME = 'GitHub 发现'

export const DEFAULT_SETTINGS: AppSettings = {
  activeServerUrl: null,
  theme: 'system',
  skin: 'default',
  // 空串 = 跟随皮肤（见 AppSettings.accent）
  accent: '',
  // 默认不跟封面取色：六皮肤是这一版界面的主要识别点，一播放就整窗换色会把它抹掉
  accentFromCover: false,
  // 自定义底色 / 文字色种子：空 = 跟随皮肤（见 AppSettings.surfaceLight 注释）
  surfaceLight: '',
  surfaceDark: '',
  inkLight: '',
  inkDark: '',
  uiScale: 1,
  // 两个整窗浓度都默认实心：透明窗口只是提供可能，要不要真透由用户拧滑块决定
  windowOpacity: 100,
  // 迷你形态同样默认实心
  miniWindowOpacity: 100,
  // 桌面歌词窗：背景默认 85（浮在桌面上，微透一点能看出是悬浮层，又不至于看不清字）；
  // 两档颜色默认都「跟随」——自定义色只在用户主动选过之后才写进来
  subtitleBgOpacity: 85,
  subtitleFontSize: 28,
  // 字幕宽度默认 SUBTITLE_WIDTH（520）：右缘手柄拖拽调整，见 AppSettings.subtitleWidth
  subtitleWidth: SUBTITLE_WIDTH,
  // 显示行数默认 3（上一句 + 当前句 + 下一句）= 行数可调之前写死的行为
  subtitleLyricLines: 3,
  subtitlePlayedFollow: true,
  subtitlePlayedColor: '',
  subtitleUnplayedFollow: true,
  subtitleUnplayedColor: '',
  // 进度微调默认不偏（0）：时间轴本身是对的歌词一秒都不用挪
  subtitleLyricOffset: 0,
  lyricShowTranslation: true,
  lyricShowRoman: false,
  closeToTray: false,
  // 迷你条默认置顶：见 AppSettings.miniAlwaysOnTop 的说明
  miniAlwaysOnTop: true,
  // 出厂音量 50%；播放中调整会落盘，之后每次启动沿用上次的值（设置页已无「默认音量」入口）
  volume: 0.5,
  // 出厂播放模式：列表循环（PLAY_MODES[0]）；播放条上可切，之后每次启动沿用上次（同上）
  playMode: 'loop',
  volumeNormalize: false,
  quality: 'original',
  allowInsecureTls: false,
  // 本机缓存上限：**镜像** uiSettings.clientCacheLimit（权威在那边，store 每次合并后对齐，
  // 见 shared/ui-settings.ts 的 alignDerivedTopLevel）。默认 5 GB，与设置页下拉默认档一致。
  localCacheMaxSize: DEFAULT_UI_SETTINGS.clientCacheLimit,
  // 默认「仅检查更新」：查一次很便宜，而「不知道自己落后了」的代价更大；嫌烦的人可以关掉
  updateMode: 'check',
  sidebarCollapsed: false,
  extensionSidebarState: 'expanded',
  // 各页视图默认都空：缺失即回 PANE_VIEW_DEFAULT（list），不预填假记忆
  viewModes: {},
  lastQueue: [],
  lastQueueIndex: -1,
  lastQueueContext: null,
  lastPosition: 0,
  lastPositionSongId: -1,
  lastLocalQueue: [],
  lastLocalQueueIndex: -1,
  lastPane: null,
  recentSongIds: [],
  recentLocalPaths: [],
  // 没装过任何 GitHub 插件时是空的；老配置读回来由 { ...DEFAULT_SETTINGS, ...persisted } 补齐
  githubInstalls: {},
  // 默认开启：与改造之前的行为一致（那时它无条件参与聚合搜索）
  githubDiscovery: { enabled: true },
  uiSettings: DEFAULT_UI_SETTINGS
}

/**
 * 启动时**可以恢复**的页面：与侧栏 navItems 那五项一一对应（见 lib/data.ts）。
 *
 * ★ 两份清单必须同步：这边是落盘与读盘校验的权威，那边是界面渲染的权威。加一项侧栏页面
 *   时两边都要改，否则新页面永远恢复不出来（或反过来，恢复到一个不存在的页）。
 * ★ settings / search / 歌单详情**刻意不在**这里：它们要么带参数、要么只是过路状态。
 */
export const RESTORABLE_PANES = ['home', 'library', 'playlists', 'liked', 'recent'] as const
export type RestorablePane = (typeof RESTORABLE_PANES)[number]

/** 盘上读回来的值是不是一个可恢复页面（配置是用户能改的 JSON，不能信） */
export function isRestorablePane(value: unknown): value is RestorablePane {
  return typeof value === 'string' && (RESTORABLE_PANES as readonly string[]).includes(value)
}

/**
 * 会话还原时落盘的队列长度上限（在线 / 本机两份共用）。
 *
 * ★ 为什么要上限：恢复时是按 id 逐个反查（在线）或按路径逐个建 Song（本机）的，一份几千
 *   条的队列会让每次启动都发几百个请求、白等好几秒 —— 而没人会从第 501 首接着听。
 */
export const SESSION_QUEUE_LIMIT = 500

export interface ServerEntry {
  url: string
  name: string
  lastUsedAt: number
}

/**
 * 本机关于一台服务器还记得的登录信息（登录页的「已保存的登录」用它）。
 *
 * 刻意**不含 token**：登录页只需要显示账号名、判断这台还有没有凭据、以及把当时那个
 * 「允许无效 TLS 证书」的开关还原回来。键集本身就是「哪些服务器还有凭据」。
 */
export interface ServerCredentialSummary {
  username: string
  /** 登录这台服务器时是否放行了无效 TLS 证书（旧凭据里没有这一项，按 false） */
  skipTlsVerify: boolean
}
