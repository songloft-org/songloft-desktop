/**
 * 主进程入口。
 *
 * 职责边界（结构性的，不靠代码自觉）：
 *   * 只有主进程能碰文件系统与系统调用；
 *   * 渲染层没有任何 Node 能力，它要的一切都经 preload 白名单（见 src/preload）；
 *   * 承载界面的窗口 contextIsolation + sandbox 全开。
 */

import { existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { BrowserWindow, app, ipcMain, session, shell } from 'electron'

import type { StoredCredentials } from '@shared/bridge-types'
import type { GithubDiscoveryRequest } from '@shared/github-discovery'
import {
  IPC,
  type AppInfo,
  type AppSettings,
  type ClientUpdateDownloadRequest,
  type ClientUpdateProxies,
  type MediaCommand,
  type MiniCommand,
  type MiniPlayerSnapshot,
  type MiniWindowLayout,
  type ServerEntry,
  type SubtitleLayout,
  type SubtitleLyricState,
  type WindowForm,
  type TraySnapshot
} from '@shared/ipc'
import type { PendingClientUpdate } from '@shared/update'
import { installAppMenu } from './app-menu'
import { applyLocalCacheLimit, clearLocalCache, readLocalCache } from './cache'
import { discoverGithubPlugins } from './github-discovery'
import { checkClientUpdate } from './release'
import {
  cancelClientUpdate,
  downloadedFileIntact,
  downloadClientUpdate,
  revealDownloadedUpdate,
  reuseDownloadedUpdate
} from './update-download'
import { dlnaController } from './dlna'
import { openTextFile, saveTextFile } from './files'
import {
  announceLocalFiles,
  openLocalFilesDialog,
  pathsFromArgv,
  setLocalFilesNotifier,
  takePendingPaths
} from './local-files'
import { installHlsRelayProtocol } from './hls-relay'
import { registerMediaSchemes, installLocalFileProtocol } from './media-protocol'
import { registerMediaKeys } from './media-keys'
import {
  closeSubtitleWindow,
  disposeSubtitleWindow,
  handleSubtitleLayout,
  handleSubtitleReady,
  getSubtitleMenuRoom,
  installSubtitleWindow,
  isSubtitleWindowOpen,
  sendSubtitleState,
  setSubtitleWindowOpen,
  showSubtitleWindow,
  toggleSubtitlePin
} from './subtitle-window'
import {
  applyMiniWindowOnTop,
  closeMiniWindow,
  disposeMiniWindow,
  handleMiniReady,
  handleMiniResize,
  installMiniWindow,
  isMiniWindowOpen,
  openMiniWindow,
  sendMiniSnapshot,
  sendToMiniWindow,
  setMiniWindowOpen,
  showMiniWindow
} from './mini-window'
import { fetchCoverBytes, probeServer } from './probe'
import { reconcileClientCache, reconcileFromRenderer } from './render-cache'
import type { CastAction, CastRequest } from '@shared/dlna'
import { HLS_RELAY_SCHEME } from '@shared/hls-relay'
import { LOCAL_FILE_SCHEME } from '@shared/local-file'
import { PLUGIN_PARTITION } from '@shared/plugin'
import type { RenderCacheRequest } from '@shared/render-cache'
import { PORTABLE_MARKER_FILE, chooseUserDataDir, portableDataDir } from '@shared/user-data'
import { isNewerVersion } from '@shared/version'
import { acceptPendingUpdate, readPendingUpdate } from './pending-update'
import { ConfigStore } from './store'
import {
  createTray,
  destroyTray,
  detectTraySupport,
  isTraySupported,
  refreshTray,
  render as renderTray,
  type TrayDeps
} from './tray'
import { DEV_SERVER_URL, createMainWindow } from './windows'
import {
  applyFormOnTop,
  forgetWindowForm,
  setMiniFormLayout,
  setWindowForm,
  setWindowLoginLock
} from './window-form'

/**
 * ★ Linux 桌面集成身份（Wayland 的 app_id / X11 的 WM_CLASS）。
 *
 *   权威口径：app.setDesktopName(name) 的 name 是 **.desktop 的文件名**；而 name **去掉结尾
 *   那层 .desktop** 才是应用身份 —— GNOME / Dock 就是拿这个身份去找同名条目，并把窗口与
 *   已固定的启动器图标合并。
 *
 *   身份取反域名形态 io.github.edwinhuish.songloft-desktop，**刻意不以 `.desktop` 结尾**。
 *   若身份本身以 `.desktop` 结尾（例如 com.songloft.desktop），"去掉一层后缀"就会把它削成
 *   另一个名字，必须靠多写一层后缀来抵消，极易看错且错法完全静默 —— 详见 electron-builder.yml。
 *
 *   于是三处取值是（身份不以 `.desktop` 结尾，所以不必"多写一层后缀"）：
 *     package.json → desktopName             = 身份
 *     本行入参（setDesktopName）              = 身份
 *     electron-builder.yml → StartupWMClass   = 身份
 *     产物 .desktop 文件名                     = 身份 + ".desktop"
 *
 *   对不上的症状是静默的：图标回落成占位齿轮；GNOME 50 起 xdg-desktop-portal 还会拒绝用该
 *   身份申请的 globalShortcut 授权，而错误不会冒到应用层。
 *   scripts/verify-package.sh 会断言这一组关系。
 */
app.setDesktopName('io.github.edwinhuish.songloft-desktop')

/*
 * 本应用的两条自定义协议：本地文件的播放地址（media-protocol.ts）与外链 HLS 的中继
 * （hls-relay.ts）。★ 这一句必须越过 app ready —— Chromium 只在启动那一刻读特权协议的
 * 声明，晚一步注册就会把它当成一个普通（不安全、且不能流式）的来源，媒体加载直接失败
 * 且几乎不给原因。
 */
registerMediaSchemes()

/**
 * 免安装（绿色）版该用的数据目录 —— 拿不到就返回 null。
 *
 * 判据两件事都要满足：exe 旁边有标记文件（见 shared/user-data.ts 的 PORTABLE_MARKER_FILE），
 * 且那个目录**真建得出来**。只读介质上（U 盘写了保护、解压到 Program Files）落不了数据，
 * 这时宁可退回系统默认位置，也不能让应用因为一个目录建不出来就起不来。
 * ★ 判「能不能写」用的是真去建一次目录，不是 fs.accessSync(W_OK) —— 后者在 Windows 上
 *   只看文件属性里的只读位，目录权限不足时它照样说能写。
 */
function portableUserDataDir(): string | null {
  const exeDir = dirname(app.getPath('exe'))
  const dir = portableDataDir(exeDir, existsSync(join(exeDir, PORTABLE_MARKER_FILE)))
  if (!dir) return null

  try {
    mkdirSync(dir, { recursive: true })
    return dir
  } catch (error) {
    console.warn(`[songloft] 免安装版的数据目录建不出来（${dir}），改用系统默认位置`, error)
    return null
  }
}

/**
 * 配置目录落在哪儿，三档里挑一个（优先级见 shared/user-data.ts 的 chooseUserDataDir）：
 *   1. `SONGLOFT_USER_DATA` 显式指定 —— 自动化冒烟测试给一份预置凭据的配置，不去碰用户真实的
 *      ~/.config/songloft-desktop；用户想同时挂两套服务器配置时也可以自己指定；
 *   2. 免安装（绿色）版：数据放在 exe 旁边，整个文件夹拷走就带走全部配置；
 *   3. 系统默认位置（`%APPDATA%\Songloft Desktop` / `~/.config/…` / `~/Library/Application Support/…`）。
 * 必须在任何 app.getPath('userData') 被读取之前定下来，所以放在 ConfigStore 实例化之前。
 */
const systemUserDataDir = app.getPath('userData')
const userDataDir = chooseUserDataDir({
  override: process.env.SONGLOFT_USER_DATA ?? '',
  portableDir: portableUserDataDir(),
  fallback: systemUserDataDir
})
if (userDataDir !== systemUserDataDir) app.setPath('userData', userDataDir)

/**
 * Linux 下改用 X11 后端（XWayland）—— **只在显式要求时**（`SONGLOFT_OZONE=x11`），默认不动。
 *
 * 这个口子是为了「置顶」：Wayland 的 xdg-shell 里没有这个请求，GNOME 也没实现替代扩展，
 * window.setAlwaysOnTop() 在那条路上会被合成器**无声忽略**（迷你条那份见 mini-window.ts）；
 * 走 XWayland 之后它落到 _NET_WM_STATE_ABOVE 上，窗口图标
 * （_NET_WM_ICON）与 globalShortcut 的 X11 抓取也一并回到正常路径。
 *
 * ★ 但**不能默认切**：本机实测（GNOME 45 / Wayland + XWayland）一进 dev 就
 *   `GPU process exited unexpectedly: exit_code=139`（SIGSEGV）连发三发、窗口整个画不出来，
 *   紧跟一句 `XGetWindowAttributes failed for window 1`。默认切过去等于把「能用的应用」换成
 *   「要置顶但打不开的应用」—— 所以默认一切照平台走（本机 = 原生 Wayland），
 *   只有明确要置顶的人才吃这份代价。默认态下置顶在 GNOME 上就是不成立，这是平台的账。
 * ★ 连着 `--disable-gpu` 一起给：崩的是 XWayland 那条 GPU 路径，而这条路的唯一目的是置顶，
 *   用软件合成换它稳定（e2e 那条路也是这么跑的，见 scripts/e2e/run.sh）。
 *
 * ★ **本机结论（2026-11-24，GNOME 50 / Electron 44）**：三次实测全部无法呈现窗口 ——
 *   ①裸切 GPU SIGSEGV；②+`--disable-gpu` 软件渲染，`XGetWindowAttributes failed` 黑屏；
 *   ③再加 `enable-transparent-visuals` + 主窗口延迟 150ms（等合成器）仍旧黑屏。
 *   transparent 透明窗口在本机 XWayland 上**彻底画不出来**，此路径对本机不可用；
 *   开关与延迟保留（其它环境可能可用），但别再在本机上花时间。
 *
 * ★ 必须赶在 app ready 之前设：Chromium 只在启动时读一次平台，运行中改不了 —— 所以它和
 *   SONGLOFT_USER_DATA 一样放在文件顶部这一段。
 */
if (process.platform === 'linux' && process.env.SONGLOFT_OZONE === 'x11') {
  app.commandLine.appendSwitch('ozone-platform', 'x11')
  app.commandLine.appendSwitch('disable-gpu')
  // X11 的透明 visual 选择：transparent 窗口拿不到 ARGB visual 时，
  // 软件呈现器会报 XGetWindowAttributes failed 且窗口画不出来（2026-11-24 实测）。
  // 强制启用透明 visual 是 X11 透明窗口的经典对策；Wayland 下无此开关的需求。
  app.commandLine.appendSwitch('enable-transparent-visuals')
  // 防呆：Wayland 会话下走 XWayland，透明窗口在本机实测无法呈现（见上注释的三次黑屏）。
  // 不强行覆盖用户的 x11 选择（置顶需求仍可能需要它），但要让黑屏的原因当场可见 ——
  // 不打这条，现象只是「进程活着、窗口永远不出来」，排查者会从零开始再踩一遍。
  const waylandSession =
    process.env.XDG_SESSION_TYPE === 'wayland' || Boolean(process.env.WAYLAND_DISPLAY)
  if (waylandSession) {
    console.warn(
      '[Songloft-Desktop] SONGLOFT_OZONE=x11：Wayland 会话下走的是 XWayland，' +
        '透明窗口在 GNOME 50+ / Electron 44 上实测无法呈现（窗口将不显示）。' +
        '原生 Wayland 才是本环境的可用模式；x11 口子仅供纯 X11 会话或置顶调试。'
    )
  }
}

/**
 * Linux 的截图变暗缓解：外部截图工具（微信截图 / GNOME 截图）截出来的成图里，
 * 本应用窗口比屏显明显偏暗 —— 屏幕上颜色正常，截图里整体压暗一档。
 *
 * 根因在 Chromium 原生 Wayland 的颜色管线（上游 issues.chromium.org/471769943，
 * vscode#284464 同象）：wp-color-manager-v1 色彩管理协议下的合成与截图走的
 * 颜色变换不一致，截到的帧带了额外的 gamma / 色调映射。两个开关：
 *   · `force-color-profile=srgb` —— 强制按 sRGB 处理屏幕色彩，跳过 ICC / 广色域
 *     映射（本机内屏是 sRGB 色域 LCD，无可感知副作用；X11 下同样无害）。
 *   · `disable-features=WaylandWpColorManagerV1` —— 禁掉 Wayland 色彩管理协议
 *     客户端，颜色走 sRGB 直通；协议不存在时 Chromium 自行忽略，无害。
 *     **只在原生 Wayland 下加**（usesNativeWayland 的判定已把 x11 口子算进去）。
 *
 * ★ 若将来还需要 disable 其它 feature，必须合并进**同一个** disable-features 值
 *   （逗号分隔）—— 后一次 appendSwitch 会整体覆盖前一次。
 * ★ 与上面 x11 口子同理，必须赶在 app ready 之前设，Chromium 只读一次。
 * ★ 已桌面验证（2026-11-24）：加开关后原生 Wayland 下截图成图不再偏暗，保留。
 */
if (process.platform === 'linux') {
  app.commandLine.appendSwitch('force-color-profile', 'srgb')
  if (usesNativeWayland()) {
    app.commandLine.appendSwitch('disable-features', 'WaylandWpColorManagerV1')
  }
}

/**
 * 当前这份会话是**原生 Wayland** 吗。
 *
 * ★ 只有一处用它（collapseWindow），但那一处不这么判就会错：Wayland 下把窗口 hide() 掉再
 *   show()，合成器会把它当成**新窗口**重新摆放（GNOME 直接放到屏幕中间），而 Wayland
 *   **禁止客户端自己定位** —— `win.setPosition()` 是空操作（Electron 官方口径），实测那一路上
 *   `getPosition()` 从头到尾只是最后一次 SetBounds 的缓存值，跟真位置无关。所以「原位回来」
 *   在那条路上做不到「show 之前先摆回去」，只能**不拆掉这次映射**（用 minimize）。
 * ★ 判据以**命令行上的 ozone 开关优先**：`--ozone-platform=x11` 意味着「这次跑的是 XWayland」，
 *   窗口语义按 X11 算（hide→show 原位回来）。本应用自己的 SONGLOFT_OZONE=x11 走的正是上面那两行
 *   appendSwitch，所以也落在这一条上；e2e 是直接在命令行上给的这个开关。
 * ★ 其余靠会话变量：XDG_SESSION_TYPE 是桌面给的，WAYLAND_DISPLAY 兜底。
 */
function usesNativeWayland(): boolean {
  if (process.platform !== 'linux') return false
  const forced = app.commandLine.getSwitchValue('ozone-platform')
  if (forced) return forced === 'wayland'
  return process.env.XDG_SESSION_TYPE === 'wayland' || Boolean(process.env.WAYLAND_DISPLAY)
}

/**
 * 这一次启动是不是「双击音频文件」叫起来的（Windows / Linux 的文件关联把路径追加在 argv 里）。
 *
 * ★ 它必须在**抢锁之前**算出来：本地文件会话刻意不抢单实例锁 —— 要的就是「双击一个文件就
 *   另起一个只有迷你播放器的实例」，而不是把文件塞给已经在跑的那个主界面（见下面 localSession）。
 */
const launchFiles = pathsFromArgv(process.argv.slice(1))

/** macOS：`open-file` 在 `ready` **之前**到达（双击关联文件启动那一趟就是这样，见下面 localSession） */
let openedByFileBeforeReady = false
/** `whenReady` 跑过了没有（用来认「这个 open-file 是启动那一下，还是应用开着时又双击的」） */
let startupDone = false

// 普通启动只允许一个实例：第二次启动就把已有窗口顶到前面，而不是再开一个播放器。
const gotTheLock = launchFiles.length > 0 || app.requestSingleInstanceLock()
if (!gotTheLock) {
  app.quit()
}

/**
 * 本地文件的三个来源里，有两个**可能早于窗口**（见 local-files.ts）：先把它们收下排进队，
 * 渲染层就绪后会自己来取（它开机就来取一次）。
 *
 * 没拿到锁的那个进程马上就会退出，它 argv 里的文件由 `second-instance` 那条路交给真正在跑的
 * 这个实例 —— 那条路只有**普通启动**才有（本地文件会话不抢锁，也就没有「转交」这回事）。
 */
if (gotTheLock) {
  // macOS：双击关联文件启动、或应用已开着时再双击一个
  app.on('open-file', (event, path) => {
    event.preventDefault()
    if (!startupDone) openedByFileBeforeReady = true
    announceLocalFiles([path])
  })
  announceLocalFiles(launchFiles)
}

const store = new ConfigStore()

// 本机缓存上限得赶在 ready 之前交给 Chromium（它只在解析启动参数时读一次，运行中改不了），
// 所以放在这里、而不是等界面来要。设置页会照这个事实提示「重启后生效」。
applyLocalCacheLimit(store.getSettings().localCacheMaxSize)

let mainWindow: BrowserWindow | null = null
let isQuitting = false
let disposeMediaKeys: (() => void) | null = null

/**
 * 这一趟会话是**本地文件会话**吗（双击音频文件起的那一趟）。
 *
 * ★ 判据在 `whenReady` 里才落定（那时才知道 macOS 那份 `open-file` 来没来），此后全程不变。
 *   它同时决定四件事，缺一样都会露馅：
 *     · **不创建主窗口**，只开一个宿主身份的迷你窗（见 mini-window.ts 的 role）；
 *     · 托盘里**没有**「显示 / 隐藏主窗口」那一项 —— 没有那个窗口，迷你条就是全部界面；
 *     · 关掉迷你条就退出应用（那一趟里它是唯一的界面，留着只剩一个看不见的进程）；
 *     · 主进程要往渲染层送的东西（本地文件的摇铃、托盘与媒体键的命令）一律送给**迷你窗**。
 *   「主播放器保持关闭状态且不可打开」这条需求，落到实现上就是上面这四句。
 */
let localSession = false

/** 自签证书开关：只作用于本应用的默认会话，不动系统设置。 */
function applyTlsPolicy(allowInsecure: boolean): void {
  const ses = session.defaultSession
  ses.setCertificateVerifyProc((_request, callback) => {
    // 0 = 接受；-3 = 交回 Chromium 默认校验
    callback(allowInsecure ? 0 : -3)
  })
}

/**
 * ★ CSP 只在打包态注入。开发态要连 electron-vite 的 HMR websocket 与内联的
 *   react-refresh preamble，套上 CSP 会直接把热更新打断 —— 开发体验与安全性在
 *   这里是有取舍的，选择「打包态严格」。
 *
 * 打包后渲染层需要的东西其实只有三样：自己的 bundle（file://）、后端地址
 * （http/https，地址由用户在设置里填）、以及封面取色的 blob:/data:。
 */
function applyCsp(): void {
  if (!app.isPackaged) return
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [
          [
            "default-src 'self'",
            "script-src 'self'",
            // 样式里大量用了行内 style（尺寸/进度条 width），必须放开 inline style
            "style-src 'self' 'unsafe-inline'",
            "img-src 'self' data: blob: http: https:",
            // ★ 带上媒体协议：本地文件的播放地址走的是它（见 main/media-protocol.ts）。
            //   漏掉这一项时打包态下本地文件一首也放不出来，且 CSP 的拦截**只写在控制台**里。
            `media-src 'self' blob: http: https: ${LOCAL_FILE_SCHEME}:`,
            // ★ 中继协议走的是 connect-src（hls.js 用 XHR 取播放列表与切片，不是 <video> 直接
            //   加载）。漏掉它时表现是「打包态下外链电台一律放不出来」，开发态却一切正常 ——
            //   因为 CSP 只在打包态注入。
            `connect-src 'self' http: https: ws: wss: ${HLS_RELAY_SCHEME}:`,
            "font-src 'self' data:",
            "object-src 'none'",
            "frame-src 'none'",
            "base-uri 'self'",
            "form-action 'none'"
          ].join('; ')
        ]
      }
    })
  })
}

/**
 * `url` 是否已经不在 `base` 这个源上了。
 *
 * 解析不出来的一律按「离开了」处理：宁可把它交给系统浏览器，也不要在应用窗口里
 * 导航到一个来路不明的地址（同一条取舍见 windows.ts 主窗口的 will-navigate）。
 */
function isForeignOrigin(url: string, base: string): boolean {
  try {
    return new URL(url).origin !== new URL(base).origin
  } catch {
    return true
  }
}

/**
 * ★ 扩展页（webview guest）的 session 隔离与围栏。
 *
 * 两条与主窗口不同的地方：
 *   1. **独立 session**（见 shared/plugin.ts 的 PLUGIN_PARTITION）。上面那个 applyCsp()
 *      是 `session.defaultSession.webRequest.onHeadersReceived`，它改写的是整个会话的
 *      响应头 —— 插件页那份 HTML 也在同一个来源上，不隔离就会被套上宿主的 CSP，
 *      表现为插件莫名其妙地坏掉、且没有任何报错。代价是权限、证书校验这些要给
 *      这份 session 单独配一遍。
 *   2. guest 是**第三方代码**：开新窗口一律拒绝并改用系统浏览器，非 http(s) 的导航
 *      直接拦掉。与主窗口同一条围栏，只是对象不同。
 */
function hardenPluginSession(): void {
  const pluginSession = session.fromPartition(PLUGIN_PARTITION)

  // 麦克风/摄像头/通知/地理位置：候选页要的一个都不给，与主窗口一致
  pluginSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))

  // 「忽略自签证书」这项要跟着走，否则会出现「接口连得上、插件页打不开」的怪状态。
  // 读的是当前设置而不是启动时那份：这一项在设置页随时可改。
  pluginSession.setCertificateVerifyProc((_request, callback) => {
    callback(store.getSettings().allowInsecureTls ? 0 : -3)
  })

  app.on('web-contents-created', (_event, contents) => {
    if (contents.getType() !== 'webview') return

    contents.setWindowOpenHandler(({ url }) => {
      if (/^https?:/i.test(url)) void shell.openExternal(url)
      return { action: 'deny' }
    })
    /**
     * 插件页里的链接走哪条路，看它是不是「离开了插件页」：
     *
     *   * **同源** → 让它自己跳。插件内部换页是正常的（`pushState` / hash 这类更是连
     *     这个事件都不产生，只有顶层导航才会走到这里）；
     *   * **跨源** → 判为离开，改交给系统浏览器，guest 留在原地。不做这一条的话，点一个
     *     普通的 `<a href="https://…">`（作者没写 `target`）会把这**一整格**换成那个外部
     *     站点 —— 而扩展框架里没有「后退」，用户只能切走再切回来。
     *
     * ★ 判据取 guest **当前**的 URL，不是当初那个 src：插件自己也可能换过页（同源），
     *   拿起始地址比会把它自己的后续导航误判成外链。
     * ★ 最初那一次加载不经过这里（`<webview src>` 等同 loadURL，本就不派发 will-navigate），
     *   所以后端连不上、重定向这些加载期的事不受影响。
     */
    contents.on('will-navigate', (event, url) => {
      // 非 http(s)（file:// 、自定义协议）一律挡掉：同一条围栏，主窗口那边也是这么写的
      if (!/^https?:/i.test(url)) {
        event.preventDefault()
        return
      }
      if (!isForeignOrigin(url, contents.getURL())) return
      event.preventDefault()
      void shell.openExternal(url)
    })
  })
}

function sendToRenderer(channel: string, payload: unknown): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload)
  }
}

/**
 * 送给**正在播放的那个窗口**（见 renderer 的 state/usePlayer 分流）。
 *
 * 两个窗口都可能是宿主：普通会话里是主窗口，本地文件会话里是迷你窗。凡是有明确「主人」的
 * 推送都走这一句 —— 各自写 sendToRenderer 的话，本地会话里那些东西（第二个双击的文件、
 * 托盘上按下的播放键）会静默地掉进一个不存在的窗口里，症状是「点了没反应，也没有报错」。
 */
function sendToHost(channel: string, payload: unknown): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload)
    return
  }
  sendToMiniWindow(channel, payload)
}

/**
 * 这条 IPC 是哪个窗口发来的。
 *
 * ★ 几颗窗口钮（最小化 / 最大化 / 关闭）一律作用于**它自己**：迷你窗那颗关闭只该关掉迷你条，
 *   不该把主界面一起收掉（迷你条上那颗最小化已撤掉，但语义照旧）。原先一律打到 mainWindow 上，
 *   是因为当时只有一个窗。
 */
function senderWindow(event: Electron.IpcMainInvokeEvent): BrowserWindow | null {
  return BrowserWindow.fromWebContents(event.sender)
}

/**
 * 设置被改了：把新的一份推给**其余**窗口。
 *
 * 两个窗口各有一份 useSettings（迷你窗是另一个渲染进程），而主题 / 主题色 / 两份整窗浓度
 * 都是「一改就该两处同时变」的东西 —— 只靠调用方自己刷新的话，主窗口改主题、迷你条还停在
 * 旧主题上。不改调用的那个窗口是因为它拿到的返回值就是新的一份，再推一遍只是白跑。
 */
function broadcastSettings(settings: AppSettings, from: Electron.WebContents): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (win.isDestroyed() || win.webContents === from) continue
    win.webContents.send(IPC.onSettingsChanged, settings)
  }
}

/**
 * 托盘菜单与全局媒体键的命令：送给**当宿主的那一个窗口**执行。
 *
 * ★ 不能写死主窗口：本地文件会话里播放器在迷你窗手里（见 renderer 的 local-session），
 *   送给不存在的窗口 = 托盘按了没反应。
 */
function broadcastMediaCommand(command: MediaCommand): void {
  sendToHost(IPC.onMediaCommand, command)
}

/**
 * 把主窗口「收起来」—— 托盘那颗图标、托盘菜单里那一项、closeToTray 拦下的关闭，都走这一句。
 *
 * ★ Wayland 下用 minimize() 而不是 hide()：hide 会**拆掉窗口的映射**，再显示时合成器把它当新
 *   窗口摆（GNOME 直接居中）——「双击托盘回来」于是变成「窗口跳到屏幕中间」。minimize 只把窗口
 *   挂起来，映射不动，几何留在合成器手里，唤回时自然落在原处。
 *   （为什么不能「show 之前再 setPosition 摆回去」：见 usesNativeWayland 那段。）
 * ★ 代价写在明处：Wayland 下它会出现在任务栏 / Alt-Tab 里 —— skipTaskbar 在 Wayland 没有对应
 *   协议（Electron 20 的说明）。两害相权，把「原样回来」放在前面。
 * ★ 其余平台照旧 hide()：Windows / macOS / X11 上 hide→show 本来就会原位回来。
 *   另外实测（本机 GNOME/Wayland）：minimize() 之后 isVisible()=false、isMinimized()=true，
 *   restore() 与 show() 都能叫回来 —— 所以上面那份「看得见吗」的判据一个字都不用改。
 */
function collapseWindow(window: BrowserWindow): void {
  if (usesNativeWayland()) window.minimize()
  else window.hide()
  // 收起后菜单那一项要从「隐藏主窗口」变成「显示主窗口」——窗口显隐不走播放状态推送，单独重渲染
  refreshTray()
}

/**
 * 托盘那颗图标 / 托盘菜单里那一项：把主窗口收起来或叫回来。
 *
 * ★ 只作用于**主窗口**：本地文件会话里压根没有它（`mainWindow` 一直是 null），这一句于是
 *   什么都不做 —— 「主播放器不可打开」是这么落地的（那一趟的托盘里也没有这一项，
 *   见下面 trayDeps 的 windowItem）。
 */
function toggleWindowVisibility(): void {
  if (!mainWindow) return
  if (mainWindow.isVisible() && !mainWindow.isMinimized()) {
    collapseWindow(mainWindow)
  } else {
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
    // 同 collapseWindow：叫回来之后菜单那一项要跟着变回「隐藏主窗口」
    refreshTray()
  }
}

/**
 * 装配一个主窗口的监听。
 *
 * ★ 必须可重复调用：macOS 在「窗口都关掉但应用还活着」时会走 `activate` 重建窗口。
 *   原先只在启动路径上挂这两个监听，重建出来的窗口于是既不会在关闭时把 mainWindow
 *   置空（留下野引用），也不受 `closeToTray` 约束 —— 一次重建就静默丢掉两个行为。
 */
function attachWindowHandlers(window: BrowserWindow): void {
  window.on('closed', () => {
    forgetWindowForm(window)
    // 只清理「当前这一个」：旧窗口延迟到达的 closed 不该抹掉新窗口的引用
    if (mainWindow !== window) return
    mainWindow = null
    /*
     * 主界面没了，迷你条也就失去了宿主：播放由它驱动、遥控命令要它执行、连它上那份状态
     * 也是它推的。留着一个既放不出声、点也点不动的条没有意义，一并关掉。
     */
    if (isMiniWindowOpen()) closeMiniWindow()
  })

  // 关闭即最小化到托盘（默认关）：拦下 close，改成收起（hide / Wayland 下 minimize，见 collapseWindow）
  window.on('close', (event) => {
    if (isQuitting) return
    if (!store.getSettings().closeToTray) return
    /*
     * ★ 托盘图标画不出来的环境（GNOME 缺 AppIndicator 扩展，见 tray.ts 的探测），
     *   藏起来就是一个找不到的幽灵进程 —— 用户从界面再也够不到退出键。这种环境下
     *   放行关闭，走 window-all-closed → 退出；closeToTray 只在图标真的存在时生效。
     */
    if (!isTraySupported()) return
    event.preventDefault()
    collapseWindow(window)
  })

  // ── 进程级异常：不能让用户对着一个白窗口，也不能陷入重载死循环 ──────────
  // 渲染进程崩掉（OOM / GPU 驱动）后 Chromium 不会自行恢复，重新加载是最直白的兜底；
  // 但连续崩溃必须有闸门 —— 反复 reload 比白窗口更糟，这里退化成「只记日志」。
  let lastCrashReloadAt = 0
  const CRASH_RELOAD_COOLDOWN_MS = 30_000

  window.webContents.on('render-process-gone', (_event, details) => {
    console.error(`[main] 渲染进程退出：${details.reason}（exitCode=${details.exitCode}）`)
    if (details.reason === 'clean-exit') return
    if (Date.now() - lastCrashReloadAt < CRASH_RELOAD_COOLDOWN_MS) {
      console.error('[main] 短时间内重复退出，放弃自动重载，请看上方日志')
      return
    }
    lastCrashReloadAt = Date.now()
    console.warn('[main] 正在重新加载界面')
    window.webContents.reload()
  })

  // 卡死**不**自动重载：那会把用户正在做的事直接丢掉，只留日志等它自己缓过来
  window.on('unresponsive', () => {
    console.warn('[main] 界面无响应，等待其自行恢复')
  })
  window.on('responsive', () => {
    console.warn('[main] 界面已恢复响应')
  })

  // file:// 加载失败（产物损坏、路径不对）时只剩白屏，至少要留下可查的日志。
  // -3 是 ABORTED（正常的导航取消），不算错误。
  window.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
    if (errorCode === -3) return
    console.error(`[main] 页面加载失败：${errorDescription}（${errorCode}）${validatedURL}`)
  })
}

// ────────────────────────────────── IPC ──────────────────────────────────

/**
 * patch 里**显式**给了这一项吗。
 *
 * 用 hasOwnProperty 而不是判值：`{ volume: 0 }` 与「没提 volume」是两回事，
 * 有些 patch 项带着副作用（改置顶要落窗口、改 TLS 要重装策略），只有显式给了才该触发。
 */
function has(obj: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key)
}

/**
 * 这条 IPC 是不是**本应用自己的页面**发来的。
 *
 * ★ 为什么要这道闸：`ipcMain.handle` 的入参完全由发送方页面决定，而我们开了 `webviewTag`
 *   —— 扩展页是第三方代码。眼下插件页没有 preload、拿不到 `ipcRenderer`，但这道保护依赖
 *   「别的文件没写错」；一旦哪天给 guest 加 preload，或者主窗口被注入了脚本，56 个处理器
 *   （凭据读写、文件对话框、安装包下载、任意 URL 探测…）就全部对来客开放。
 *
 * ★ 判据用 `senderFrame` 而不是 `event.sender`：两者都是我们自己的窗口没错，但**帧**才是
 *   真正的来源 —— 同一个 webContents 里挂一个 iframe，`sender` 一样、`frame` 不同。
 * ★ 本应用所有窗口（主窗口 / 迷你窗 / 迷你宿主窗 / 歌词窗）加载的都是同一个
 *   `index.html`（区别只在 hash），所以一条判据就够；开发态换成 electron-vite 的地址。
 */
function isTrustedSender(event: Electron.IpcMainInvokeEvent): boolean {
  try {
    const url = event.senderFrame?.url ?? ''
    if (!url) return false
    if (DEV_SERVER_URL && url.startsWith(DEV_SERVER_URL)) return true
    return url.startsWith('file://') && url.includes('/renderer/index.html')
  } catch {
    // 帧已经销毁（窗口关掉那一刻在途的 invoke）：按不可信处理，别让异常冒到调用方
    return false
  }
}

/**
 * `ipcMain.handle` 的统一入口：先验来源，再交给真正的处理器。
 *
 * 被拒时返回 `undefined` 并打一条 warn —— 渲染层那边会拿到一个 undefined，看起来像「接口
 * 哑了」。这在正常路径上不会发生（能走到这里说明有非本应用的帧在发 IPC），宁可哑掉也不能
 * 让来客改凭据 / 拉安装包。
 */
function handle<Args extends unknown[], Result>(
  channel: string,
  listener: (event: Electron.IpcMainInvokeEvent, ...args: Args) => Result
): void {
  ipcMain.handle(channel, (event, ...args) => {
    if (!isTrustedSender(event)) {
      console.warn(`[main] 丢弃一条来源不明的 IPC：${channel}`)
      return undefined
    }
    return listener(event, ...(args as Args))
  })
}

function registerIpcHandlers(): void {
  // 设置
  handle(IPC.settingsGet, () => store.getSettings())
  handle(IPC.settingsPatch, (event, patch: Partial<AppSettings>) => {
    const next = store.patchSettings(patch)
    if (has(patch, 'allowInsecureTls')) {
      applyTlsPolicy(next.allowInsecureTls)
    }
    /*
     * 迷你置顶是**窗口状态**而不是界面状态：写入配置只是记住了偏好，还得当场落到真窗口上。
     * ★ 主窗口按**当前形态**落（applyFormOnTop）：迷你形态下改的就是这份设置，
     *   不落的话要等下次切换形态才生效。主窗口那份置顶设置已移除（恒不置顶）。
     */
    if (has(patch, 'miniAlwaysOnTop')) {
      if (mainWindow && !mainWindow.isDestroyed()) applyFormOnTop(mainWindow, store)
      applyMiniWindowOnTop()
    }
    broadcastSettings(next, event.sender)
    return next
  })
  handle(IPC.settingsReset, (event) => {
    const next = store.resetSettings()
    applyTlsPolicy(next.allowInsecureTls)
    // 复位会把迷你置顶打回默认（开）；主窗口按当前形态落（与 patch 同一条规则）
    if (mainWindow && !mainWindow.isDestroyed()) applyFormOnTop(mainWindow, store)
    applyMiniWindowOnTop()
    broadcastSettings(next, event.sender)
    return next
  })

  // 凭据
  handle(IPC.credentialsGet, (_event, url: string) => store.getCredentials(url))
  handle(IPC.credentialsSet, (_event, url: string, creds: Omit<StoredCredentials, 'savedAt'>) => {
    store.setCredentials(url, creds)
  })
  handle(IPC.credentialsClear, (_event, url: string) => {
    store.clearCredentials(url)
  })

  // 服务器
  handle(IPC.serversList, () => store.listServers())
  handle(IPC.serversUpsert, (_event, entry: ServerEntry) => store.upsertServer(entry))
  handle(IPC.serversRemove, (_event, url: string) => store.removeServer(url))
  handle(IPC.serversProbe, (_event, url: string) => probeServer(url))
  handle(IPC.serversAccounts, () => store.listAccounts())

  // 窗口（一律作用于**发来这条 IPC 的那个窗口**，见 senderWindow 的说明）
  handle(IPC.windowMinimize, (event) => senderWindow(event)?.minimize())
  handle(IPC.windowToggleMaximize, (event) => {
    const win = senderWindow(event)
    if (!win) return false
    /*
     * 迷你形态把 maximizable 关掉了（见 window-form.ts 的 enforceNonMaximized）：
     * 程序化调用这条路也要堵 —— 不可最大化的窗口对这条 IPC 一律不动。
     */
    if (!win.isMaximizable()) return win.isMaximized()
    if (win.isMaximized()) win.unmaximize()
    else win.maximize()
    return win.isMaximized()
  })
  handle(IPC.windowClose, (event) => senderWindow(event)?.close())
  /*
   * 形态切换：同一个 BrowserWindow 在「完整界面 / 迷你条」之间换尺寸与外形。
   * 迷你形态只对主窗口（本进程启动的那个普通窗口）成立；本地文件会话的宿主窗本来就是迷你条，
   * 那个窗口走的是 mini:* 那组通道（mini.resize / ready），不在这里换形态。
   */
  handle(IPC.windowSetForm, (event, form: WindowForm) => {
    const win = senderWindow(event)
    if (win) setWindowForm(win, store, form)
  })
  handle(IPC.windowMiniLayout, (event, layout: MiniWindowLayout) => {
    const win = senderWindow(event)
    if (win) setMiniFormLayout(win, layout)
  })
  /* 登录态窗口锁：登录页挂载时锁、离开时解锁（见 window-form.ts setWindowLoginLock） */
  handle(IPC.windowSetLocked, (event, locked: boolean) => {
    const win = senderWindow(event)
    if (win) setWindowLoginLock(win, locked)
  })
  /*
   * 强制重算拖拽区域：Chromium 在首帧算出的 draggable region 偶尔会把
   * `no-drag` 的按钮一并算成拖拽区（按钮点不动、按下变拖窗口）。
   * 任何一次尺寸变化都会让它重算，所以这里做一次 1px 往返 —— 用户看不见。
   */
  handle(IPC.windowNudge, (event) => {
    const win = senderWindow(event)
    if (!win || win.isDestroyed() || win.isMaximized() || win.isFullScreen()) return
    const bounds = win.getBounds()
    win.setBounds({ ...bounds, width: bounds.width + 1 })
    setTimeout(() => {
      if (!win.isDestroyed()) win.setBounds(bounds)
    }, 40)
  })
  handle(IPC.windowGetState, (event) => {
    const win = senderWindow(event)
    return {
      maximized: win?.isMaximized() ?? false,
      fullscreen: win?.isFullScreen() ?? false,
      focused: win?.isFocused() ?? false
    }
  })

  // ── 迷你窗口（几何与转发都在 mini-window.ts 里，见那里的说明）───────────────
  handle(IPC.miniSetOpen, (event, open: boolean) => {
    const sender = senderWindow(event)
    if (!sender) return
    const fromMain = sender === mainWindow
    /*
     * 「开」只认主窗口：本应用只有主界面能开迷你窗，迷你窗自己不该再开一个。
     * 「关」必须也认迷你窗自己 —— 它那条「还原」按钮走的就是 mini.setOpen(false)，
     * 之前只认主窗口的来源检查把这条 IPC 直接丢掉，点了还原毫无反应。
     */
    const fromMini = !fromMain && sender.webContents.getURL().includes('#mini')
    if (open && !fromMain) return
    if (!open && !fromMain && !fromMini) return
    setMiniWindowOpen(open)
    if (!open) {
      // 关掉浮窗后把主界面露出来并给焦点，才算真正「还原为主播放器」
      mainWindow?.show()
      mainWindow?.focus()
    }
  })
  /*
   * 「迷你窗此刻开着没有」：窗口是主进程开的，这个事实只有它知道（见 IPC.miniIsOpen 的说明）。
   * 不限定来源 —— 主窗口与迷你窗问到的都是同一个答案，为一个查询分来源没有意义。
   */
  handle(IPC.miniIsOpen, () => isMiniWindowOpen())
  handle(IPC.miniResize, (_event, layout: MiniWindowLayout) => handleMiniResize(layout))
  handle(IPC.miniReady, () => handleMiniReady())
  handle(IPC.miniPush, (_event, snapshot: MiniPlayerSnapshot) => sendMiniSnapshot(snapshot))
  handle(IPC.miniCommand, (_event, command: MiniCommand) => {
    sendToRenderer(IPC.onMiniCommand, command)
  })

  // ── 桌面歌词窗（几何与转发都在 subtitle-window.ts 里，见那里的说明）────────────
  /*
   * 「开 / 关」只认主窗口：歌词窗上没有任何能再开一个歌词窗的入口（它比迷你窗还哑，
   * 连「还原」这种反向按钮都没有），来源检查于是可以比 miniSetOpen 更紧。
   */
  handle(IPC.subtitleSetOpen, (event, open: boolean) => {
    if (senderWindow(event) !== mainWindow) return
    setSubtitleWindowOpen(open)
  })
  /* 「歌词窗此刻开着没有」：与 miniIsOpen 同一条理由（窗口是主进程开的，事实只有它知道）。 */
  handle(IPC.subtitleIsOpen, () => isSubtitleWindowOpen())
  handle(IPC.subtitleLayout, (_event, layout: SubtitleLayout) => handleSubtitleLayout(layout))
  handle(IPC.subtitleReady, () => handleSubtitleReady())
  handle(IPC.subtitlePush, (_event, state: SubtitleLyricState) => sendSubtitleState(state))
  /* 关闭自己：只认歌词窗的 webContents（#subtitle 那一窗），别的主窗口发来的不算数 */
  handle(IPC.subtitleClose, (event) => {
    const sender = senderWindow(event)
    if (!sender || !sender.webContents.getURL().includes('#subtitle')) return
    closeSubtitleWindow()
  })
  /* 切置顶：同样只认歌词窗自己 */
  handle(IPC.subtitlePin, (event) => {
    const sender = senderWindow(event)
    if (!sender || !sender.webContents.getURL().includes('#subtitle')) return false
    return toggleSubtitlePin()
  })
  /* 设置菜单「下方放不放得下」：同样只认歌词窗自己（读侧查询，判错也无害，但对齐口径） */
  handle(IPC.subtitleMenuRoom, (event) => {
    const sender = senderWindow(event)
    if (!sender || !sender.webContents.getURL().includes('#subtitle')) return 0
    return getSubtitleMenuRoom()
  })

  /*
   * 投送到局域网音箱（DLNA）。整组都在主进程：SSDP 要 UDP 组播，渲染层开不了 socket。
   * 状态由 dlnaController 推回渲染层（下面 onUpdate 那一句），渲染层不再自己轮询。
   */
  handle(IPC.castDevices, (_event, refresh: boolean) => dlnaController.discover(refresh))
  handle(IPC.castStart, (_event, request: CastRequest) => dlnaController.cast(request))
  handle(IPC.castControl, (_event, action: CastAction, value: number) =>
    dlnaController.control(action, value)
  )
  handle(IPC.castStatus, () => dlnaController.status())
  handle(IPC.castStop, () => dlnaController.stop())
  dlnaController.onUpdate((status) => sendToRenderer(IPC.onCastState, status))

  // 托盘 / 系统
  handle(IPC.trayUpdate, (_event, snapshot: TraySnapshot) => {
    renderTray(trayDeps, snapshot)
  })
  handle(IPC.openExternal, (_event, url: string) => {
    // 只放行 http(s)，别让渲染层用 file:// 或自定义协议拉起本机程序
    if (/^https?:\/\//i.test(url)) return shell.openExternal(url)
    return Promise.resolve()
  })
  handle(IPC.fileSave, (_event, suggestedName: string, contents: string) =>
    saveTextFile(mainWindow, suggestedName, contents)
  )
  handle(IPC.fileOpen, () => openTextFile(mainWindow))
  // 本地文件：挑一批（对话框）+ 取走排着队的那批（推给我们的是「有新的」这条摇铃）
  handle(IPC.localFilesOpen, (event) => openLocalFilesDialog(senderWindow(event) ?? mainWindow))
  handle(IPC.localFilesTakePending, () => takePendingPaths())
  handle(IPC.localCacheStats, () => readLocalCache())
  handle(IPC.localCacheClear, () => clearLocalCache())
  /*
   * 版本协调（客户端那一路在 whenReady 里自己比对，见 reconcileClientCache）：
   * 渲染层只负责把「后端版本 / 插件列表签名」报上来，比不比、清不清全在主进程这边。
   */
  handle(IPC.renderCacheReconcile, (_event, request: RenderCacheRequest) =>
    reconcileFromRenderer(store, request)
  )
  handle(IPC.colorExtract, (_event, url: string) => fetchCoverBytes(url))
  handle(IPC.appInfo, (): AppInfo => ({
    name: app.getName(),
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    platform: `${process.platform} ${process.arch}`,
    appImage: Boolean(process.env.APPIMAGE),
    packaged: app.isPackaged
  }))
  handle(IPC.clientUpdateCheck, (_event, proxies?: ClientUpdateProxies) =>
    checkClientUpdate(proxies)
  )
  /*
   * 安装包下载。进度发回**发起下载的那个窗口**（`event.sender`）而不是 sendToRenderer：
   * 这条流只属于它，发广播会让迷你窗也收到一份没人看的进度。
   *
   * **同一版本不重复下载**：先查落盘记录（ConfigStore.downloadedUpdates），文件还在且
   * 大小对得上就直接复用那一份，不走网络 —— 「自动下载更新」每次启动都会走到这里，
   * 没有这一层就成了每天重下一遍。
   *
   * 下完之后**落两份记录**：待安装记录（main/pending-update.ts，下次启动时提示安装）
   * 与已下载版本记录（上面的去重依据）。前者只在目标版本确实比当前新时记 —— 拿它去
   * 拉起安装器装一个同版本或旧版本没有意义；后者无条件记，去重只看「下没下过」。
   */
  handle(IPC.clientUpdateDownload, async (event, request: ClientUpdateDownloadRequest) => {
    const known = request.version ? store.getDownloadedUpdate(request.version) : null
    if (known && (await downloadedFileIntact(known))) {
      reuseDownloadedUpdate(known)
      if (isNewerVersion(request.version, app.getVersion())) store.setPendingUpdate(known)
      return { path: known.path, bytes: known.size }
    }

    const result = await downloadClientUpdate(request, (progress) => {
      if (!event.sender.isDestroyed()) event.sender.send(IPC.onClientUpdateProgress, progress)
    })
    const record: PendingClientUpdate = {
      path: result.path,
      version: request.version,
      name: request.asset.name,
      size: result.bytes,
      downloadedAt: Date.now()
    }
    store.setDownloadedUpdate(record)
    if (request.version && isNewerVersion(request.version, app.getVersion())) {
      store.setPendingUpdate(record)
    }
    return result
  })
  handle(IPC.clientUpdateCancel, () => cancelClientUpdate())
  handle(IPC.clientUpdateReveal, () => revealDownloadedUpdate())
  /*
   * 待安装记录：读的时候主进程会顺手校验（文件还在、大小没变、版本仍更新），不可用的
   * 记录当场清掉。渲染层拿到的就是「真能装的那一份」，界面不必再判断一遍。
   */
  handle(IPC.clientUpdatePending, () => readPendingUpdate(store))
  /*
   * 「立即更新 / 立即安装」：拉起安装器 → 回包 → 退出应用。
   *
   * ★ 顺序不能反：安装器是独立进程，应用退出不会把它带走；先退出就没人去开它。
   * ★ 退出延后 300ms：这条 invoke 的 promise 得先回包，否则渲染层会把它当成一次失败
   *   弹红字 —— 而它其实已经成功了。
   */
  handle(IPC.clientUpdatePendingInstall, async () => {
    await acceptPendingUpdate(store)
    setTimeout(() => app.quit(), 300)
  })
  handle(IPC.githubDiscovery, (_event, request: GithubDiscoveryRequest) =>
    discoverGithubPlugins(request)
  )
}

// ───────────────────────────── 托盘依赖（提前声明）─────────────────────────────
const trayDeps: TrayDeps = {
  onCommand: (command: MediaCommand) => broadcastMediaCommand(command),
  /*
   * 点托盘图标：本地文件会话里把迷你条唤回来（那是那一趟唯一的窗口），其余照旧切主窗口。
   * ★ 迷你条关掉就退出应用（见下面 whenReady 里 onOpenChanged 那一段），所以这条路上不会
   *   留下「窗口关掉了、托盘还在，却没有任何界面」的僵尸。
   */
  onActivate: () => (localSession ? showMiniWindow() : toggleWindowVisibility()),
  windowItem: () =>
    localSession
      ? null
      : {
          label: mainWindow?.isVisible() ? '隐藏主窗口' : '显示主窗口',
          click: () => toggleWindowVisibility()
        },
  onQuit: () => {
    isQuitting = true
    app.quit()
  }
}

// ─────────────────────────────── 生命周期 ───────────────────────────────
if (gotTheLock) {
  /*
   * ★ 本地文件会话没有这一条：它**刻意不抢单实例锁**（双击一个音频文件就该另起一个只有
   *   迷你播放器的实例，而不是把文件塞给在跑的那个主界面），没抢锁的进程收不到
   *   `second-instance`，也就没有「转交」这回事。
   */
  if (launchFiles.length === 0) {
    app.on('second-instance', (_event, argv, workingDirectory) => {
      /*
       * 第二次启动被拦下了，但它命令行里的东西不能丢：`songloft-desktop song.mp3` 在应用
       * 已开着时正是「再加一首放进去」。相对路径按**那个进程**的目录解（见 pathsFromArgv）。
       */
      announceLocalFiles(pathsFromArgv(argv, workingDirectory))

      if (!mainWindow) return
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.show()
      mainWindow.focus()
    })
  }

  app.whenReady().then(() => {
    /*
     * ★ 先落定「这一趟是不是本地文件会话」，再建任何窗口 —— 它决定建**哪一个**窗口。
     *   两个来源：启动参数里有音频文件（Windows / Linux 的文件关联把路径追加在 argv 里），
     *   或 macOS 那份 `open-file` 赶在 ready 之前就到了（双击关联文件启动那一趟正是如此）。
     * ★ startupDone 同时在这里置位：此后到达的 open-file 都算「应用开着时又双击了一个文件」，
     *   那一条走的是普通会话（拖进已开着的界面），不该把这一趟变成本地会话。
     */
    localSession = launchFiles.length > 0 || openedByFileBeforeReady
    startupDone = true

    applyTlsPolicy(store.getSettings().allowInsecureTls)
    applyCsp()
    // 本地文件的播放地址由它来读（必须在页面开始请求之前装好）
    installLocalFileProtocol()
    // 外链 HLS 的中继出口（没有 CORS 的源靠它，见 main/hls-relay.ts）
    installHlsRelayProtocol()
    // 「又有本地文件要打开」送到**当宿主的那一个窗口**：渲染层收到后回来 takePendingPaths()
    setLocalFilesNotifier(() => sendToHost(IPC.onLocalFilesPending, null))
    // 必须早于任何 webview 挂载：它注册的 web-contents-created 只在创建时生效一次
    hardenPluginSession()
    /*
     * 客户端版本变了就清一次渲染缓存（见 shared/render-cache.ts）。**不 await**：
     * 清掉几百兆可能要几秒，而启动不该等它；此刻还没有任何窗口，缓存里也没有人在读的字节。
     * 后端版本与插件列表那两路要等渲染层拿到（它们经 IPC 报回来，见 registerIpcHandlers）。
     */
    void reconcileClientCache(store)
    registerIpcHandlers()
    installAppMenu(() => mainWindow)

    /*
     * 迷你窗的接线：跟随时它要的三样东西分别是「通知主窗口开/关」「问主窗口要一份状态」
     * 「把遥控命令交给主窗口执行」—— 全是转发，主进程自己一个播放状态都不持有。
     * ★ 必须**早于**下面开窗那两句：本地会话里 openMiniWindow 当场就会问它要第一份状态
     *   （见 onRequestSnapshot），接线晚一步那一窗只能等 1.5 秒的兜底才露面。
     */
    installMiniWindow(store, {
      onOpenChanged: (open) => {
        sendToRenderer(IPC.onMiniOpen, open)
        /*
         * ★ 本地文件会话里「关掉迷你条」= 退出应用：那一趟只有这一个界面，留着它只剩一个
         *   看不见的进程（音频照放、托盘之外没有任何入口）。普通会话不这么做 —— 迷你条只是
         *   主界面旁边的一条挂件，关掉它不该把整个应用带走（那是 closeToTray 的事）。
         */
        if (!open && localSession) app.quit()
      },
      onRequestSnapshot: () => {
        /*
         * 迷你窗在要第一份状态：普通会话转问主窗口 —— 主窗口推回来，窗口随之露面。
         * ★ 本地会话里**没有人在推**（那一窗自己就是播放器），所以直接让它露面，
         *   别让它干等 handleMiniReady 那 1.5 秒的兜底。
         */
        if (mainWindow) sendToRenderer(IPC.onMiniRequest, null)
        else showMiniWindow()
      },
      onCommand: (command) => sendToRenderer(IPC.onMiniCommand, command)
    })

    /*
     * 歌词窗的接线：它要的两样东西是「通知主窗口开/关」「向主窗口要一份歌词快照」——
     * 全是转发（主进程不持有任何歌词状态）。同样必须早于窗口创建：歌词窗报到 ready
     * 当场就会要快照，接线晚一步那一份就落空、只能等 1.5 秒兜底。
     */
    installSubtitleWindow({
      onOpenChanged: (open) => sendToRenderer(IPC.onSubtitleOpen, open),
      onRequestSnapshot: () => {
        if (mainWindow) sendToRenderer(IPC.onSubtitleRequest, null)
        else showSubtitleWindow()
      }
    })

    /*
     * 两个窗口只会有**一个**：
     *   · 普通启动 → 主窗口（完整界面），迷你窗按需由它开出来（跟随者身份）；
     *   · 本地文件会话 → **只有**迷你窗，而且是宿主身份 —— 它自己就是播放器（音频、队列、
     *     歌词都在它手里），主窗口压根不创建。这就是「仅启动迷你播放器，主播放器保持关闭
     *     状态且不可打开」：没有那个窗口，也就没有「打开」这回事（托盘里那一项也随之撤掉，
     *     见上面 trayDeps 的 windowItem）。
     */
    if (localSession) {
      openMiniWindow('mini-host')
    } else {
      const boot = (): void => {
        mainWindow = createMainWindow(store)
        attachWindowHandlers(mainWindow)
      }
      /*
       * X11（XWayland）口子下，透明窗口要**等合成器就绪再创建**（~150ms）：合成器没就绪
       * 就 new BrowserWindow，transparent 的 ARGB surface 挂不上，窗口整个画不出来
       * （2026-11-24 实测：XGetWindowAttributes failed，ready-to-show 永不来，只剩 1.5s 兜底）。
       * Wayland / Windows / macOS 不需要，零延迟直开。延迟期间 mainWindow 为 null 是安全的：
       * 引用它的都是回调（installAppMenu / 迷你窗接线 / activate），此刻不会被触发。
       */
      if (process.env.SONGLOFT_OZONE === 'x11') setTimeout(boot, 150)
      else boot()
    }

    // 托盘支持探测是异步的（DBus 询问），结果供 close 拦截与托盘菜单使用；不等它，越快越好
    detectTraySupport()
    createTray(trayDeps)
    disposeMediaKeys = registerMediaKeys(broadcastMediaCommand)

    app.on('activate', () => {
      // 本地会话：唯一那个窗口就是迷你条，唤回它（它关掉就等于退出，见上面那一段）
      if (localSession) {
        openMiniWindow('mini-host')
        return
      }
      if (BrowserWindow.getAllWindows().length === 0) {
        mainWindow = createMainWindow(store)
        // ★ 重建的窗口也要挂上监听，否则 closeToTray 与 mainWindow 置空就只对首个窗口有效
        attachWindowHandlers(mainWindow)
      } else {
        mainWindow?.show()
      }
    })
  })

  app.on('before-quit', () => {
    isQuitting = true
  })

  app.on('will-quit', () => {
    disposeMediaKeys?.()
    disposeMediaKeys = null
    destroyTray()
    disposeMiniWindow()
    disposeSubtitleWindow()
  })

  app.on('window-all-closed', () => {
    // Linux 上托盘常驻是常见用法，但这个应用默认「关掉窗口就退出」，
    // 只有用户显式开了 closeToTray 才留在后台（那条路径下窗口不会真的 close）。
    if (process.platform !== 'darwin') app.quit()
  })
}
