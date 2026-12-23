/**
 * 主进程入口。
 *
 * 职责边界（结构性的，不靠代码自觉）：
 *   * 只有主进程能碰文件系统与系统调用；
 *   * 渲染层没有任何 Node 能力，它要的一切都经 preload 白名单（见 src/preload）；
 *   * 承载界面的窗口 contextIsolation + sandbox 全开。
 */

import { existsSync, mkdirSync } from 'node:fs'
import { dirname, isAbsolute, join } from 'node:path'

import { BrowserWindow, app, ipcMain, session, shell } from 'electron'

import type { StoredCredentials } from '@shared/bridge-types'
import type { GithubDiscoveryRequest } from '@shared/github-discovery'
import { isAudioFile } from '@shared/local-file'
import {
  IPC,
  type AppInfo,
  type AppSettings,
  type ClientUpdateDownloadRequest,
  type ClientUpdateProxies,
  type MediaCommand,
  type MiniWindowLayout,
  type RemoteMetaRequest,
  type ServerEntry,
  type SubtitleLayout,
  type SubtitleLyricState,
  type SubtitleMenuRoom,
  type WindowForm,
  type TraySnapshot
} from '@shared/ipc'
import type { PendingClientUpdate } from '@shared/update'
import { installAppMenu } from './app-menu'
import { applyLocalCacheLimit, clearLocalCache, readLocalCache } from './cache'
import { installClientVersionHeader } from './client-version'
import { discoverGithubPlugins } from './github-discovery'
import { checkClientUpdate } from './release'
import {
  cancelClientUpdate,
  downloadedFileIntact,
  downloadClientUpdate,
  inFlightUpdatePaths,
  revealDownloadedUpdate,
  reuseDownloadedUpdate
} from './update-download'
import { pruneUpdatePackages } from './update-cleanup'
import { dlnaController } from './dlna'
import { openTextFile, saveTextFile } from './files'
import {
  announceLocalFiles,
  openLocalFilesDialog,
  pathsFromArgv,
  rememberLocalFiles,
  setLocalFilesNotifier,
  takePendingPaths
} from './local-files'
import { queryRemoteMeta, readLocalMetadata } from './local-metadata'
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
  toggleSubtitlePin
} from './subtitle-window'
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
import { isTrustedRendererUrl } from './trusted-frame'
import { usesNativeWayland } from './wayland'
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
 * window.setAlwaysOnTop() 在那条路上会被合成器**无声忽略**（含迷你形态的置顶）；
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
 * 这一次启动是不是「双击音频文件」叫起来的（Windows / Linux 的文件关联把路径追加在 argv 里）。
 *
 * ★ 它必须在**抢锁之前**算出来：双击文件刻意不抢单实例锁 —— 要的就是「双击一个文件就
 *   另起一个以迷你形态启动的实例」，而不是把文件塞给已经在跑的那个主界面（见下面 fileLaunch）。
 */
const launchFiles = pathsFromArgv(process.argv.slice(1))

/** macOS：`open-file` 在 `ready` **之前**到达（双击关联文件启动那一趟就是这样，见下面 fileLaunch） */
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
 * 这一趟是不是由双击音频文件启动的。
 *
 * ★ 判据在 `whenReady` 里才落定（那时才知道 macOS 那份 `open-file` 来没来），此后不变。
 *   它只决定一件事：主窗口首帧以迷你形态呈现（`?form=mini`）。窗口仍然是同一个主窗口，
 *   渲染层也仍然是同一个 `App` —— 用户点恢复按钮就能切回完整界面。
 */
let fileLaunch = false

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

/** 托盘菜单与全局媒体键的命令：播放器永远在主窗口里，直接送过去。 */
function broadcastMediaCommand(command: MediaCommand): void {
  sendToRenderer(IPC.onMediaCommand, command)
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
 * 退出握手等渲染层回执的上限（ms）。
 *
 * ★ 必须有：渲染进程崩了 / 卡住 / 根本没有监听时，等不到回执的退出就是把窗口永远卡在
 *   那儿 —— 一个退不掉的应用比丢一次音量糟得多。
 */
const FLUSH_TIMEOUT_MS = 400

/** 正在等渲染层回执的那一次收尾（null = 没有在等） */
let pendingFlush: (() => void) | null = null

/** 渲染层回执到了（也由超时兜底调用）：真正的收尾动作只跑一次 */
function finishFlush(): void {
  const done = pendingFlush
  pendingFlush = null
  done?.()
}

/**
 * 先请渲染层把挂着的写盘落地，再执行 `after`（退出 / 销毁窗口）。
 *
 * 为什么要这一趟：渲染层的音量走 400ms 合并写、播放队列走 1500ms 节流，两者都可能还挂在
 * 定时器里；而窗口一销毁，在途的 invoke 就不再有保证。所以顺序反过来 —— 主进程先拦住
 * 关闭，拿到回执（或超时）才放行。
 *
 * ★ 不能让渲染层在 `beforeunload` 里自己写：那条路也是异步的，窗口照样在写之前销毁。
 * ★ `after` 只会在握手结束时被调用一次；握手失败（超时）也必须调用 —— 退出优先。
 */
function requestFlushThen(window: BrowserWindow, after: () => void): void {
  // 已经在等回执（连点关闭、托盘退出与窗口关闭同时发生）：不要排第二次收尾
  if (pendingFlush) return
  const contents = window.isDestroyed() ? null : window.webContents
  if (!contents || contents.isDestroyed()) {
    after()
    return
  }
  const timer = setTimeout(() => {
    console.warn('[main] 退出前的落盘握手超时，直接放行')
    finishFlush()
  }, FLUSH_TIMEOUT_MS)
  pendingFlush = () => {
    clearTimeout(timer)
    after()
  }
  try {
    contents.send(IPC.appFlushRequest, null)
  } catch {
    // 帧已经没了（极窄的竞态）：照样放行，别把关闭卡住
    finishFlush()
  }
}

/** 退出应用：先握手落盘，再置 isQuitting 并 app.quit() */
function requestFlushThenQuit(): void {
  const target = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null
  if (!target) {
    // 没有渲染层可握手：配置里若有还没合并落盘的改动，这里补一次同步写
    store.flushSync()
    isQuitting = true
    app.quit()
    return
  }
  requestFlushThen(target, () => {
    /*
     * ★ 渲染层那份会话状态已经交上来了，主进程这份配置也要同步落地再退：
     *   store 的写盘是「50ms 合并 + 异步」的（见 store.persist），此刻可能还有
     *   一次没写完 —— 直接 quit 会把它丢掉（队列 / 进度 / 窗口尺寸）。
     */
    store.flushSync()
    isQuitting = true
    app.quit()
  })
}

/**
 * 托盘双击的判定窗口（ms）：第二击落在这段内就按双击算。
 * GNOME 默认双击间隔 400ms（org.gnome.desktop.peripherals.mouse double-click），取同一档。
 */
const TRAY_DOUBLE_CLICK_MS = 400
/** 上一次托盘图标点击的时刻（0 = 没有待判定的前一击） */
let lastTrayClickAt = 0

/**
 * 托盘图标的左键 'click'：**单击什么都不做，双击激活**。
 *
 * ★ 双击有两个来源，两条路都要认：
 *   * Linux（AppIndicator）不发 'double-click'，双击只会连发两次 'click' —— 只能自己数：
 *     两次 'click' 落在 TRAY_DOUBLE_CLICK_MS 内算一次双击，其余全是单击。
 *   * Windows / macOS 双击的第二击被系统识别为原生 'double-click' 事件而不是第二次
 *     'click'，计数永远凑不齐（issue #28：双击不弹主界面，三连击才歪打正着）——
 *     那条路走 onTrayIconDoubleClick 直接激活。
 * ★ 双击 = 激活：还最小化着就先还原，然后 show + focus 置前，不做任何显隐翻转 ——
 *   收起主窗口请走托盘菜单里那一项（即时的 toggleWindowVisibility）。
 */
function onTrayIconActivate(): void {
  const now = Date.now()
  if (now - lastTrayClickAt > TRAY_DOUBLE_CLICK_MS) {
    // 单击：只记下时刻等第二击，不做事
    lastTrayClickAt = now
    return
  }
  // 双击的第二击：清掉前击并激活
  lastTrayClickAt = 0
  showMainWindowFromTray()
}

/**
 * 托盘图标的原生 'double-click'（Windows / macOS 双击的第二击，见 onTrayIconActivate）：
 * 不经过 click 计数，直接按双击激活 —— 顺手清掉可能还挂着的那次单击计数，
 * 免得它把紧随其后的一次真实单击误判成第二击。
 */
function onTrayIconDoubleClick(): void {
  lastTrayClickAt = 0
  showMainWindowFromTray()
}

/** 双击判定命中后的共同动作：还原最小化 → show + focus → 菜单文案跟着变 */
function showMainWindowFromTray(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
  // 从最小化 / 隐藏里叫回来后菜单那一项的文案要跟着变（同 toggleWindowVisibility）
  refreshTray()
}

/**
 * 托盘那颗图标 / 托盘菜单里那一项：把主窗口收起来或叫回来。
 *
 * 双击文件起的那一趟也有主窗口（只是首帧是迷你形态），托盘行为与普通启动一致。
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
  })

  // 关闭即最小化到托盘（默认关）：拦下 close，改成收起（hide / Wayland 下 minimize，见 collapseWindow）。
  // ★ closeToTray 关闭（或托盘画不出来）时放行 close，但要**主动退出**：歌词窗还开着的话
  //   window-all-closed 不会触发（它数的是「所有窗口」），应用就会剩一个只有歌词窗的幽灵进程。
  //   macOS 照惯例关窗不退出（点坞图标走 activate 重建窗口）。
  // ★ 两条路都先拦下这次 close，等渲染层把挂着的写盘落完再走（见 requestFlushThen）：
  //   窗口一销毁，在途的写入就没了 —— 症状是「拖完音量立刻关窗，下次启动音量回旧值」。
  window.on('close', (event) => {
    if (isQuitting) return
    if (!store.getSettings().closeToTray || !isTraySupported()) {
      event.preventDefault()
      if (process.platform === 'darwin') requestFlushThen(window, () => window.destroy())
      else requestFlushThenQuit()
      return
    }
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
 * ★ 判据本身在 `main/trusted-frame.ts`（纯函数、有单测）：这里只负责从事件里取 URL。
 */
function isTrustedSender(event: Electron.IpcMainInvokeEvent): boolean {
  try {
    return isTrustedRendererUrl(event.senderFrame?.url ?? '', DEV_SERVER_URL)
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
    }
    broadcastSettings(next, event.sender)
    return next
  })
  /*
   * 恢复默认（本机那一半）：
   *   · 选项回出厂值，会话 / 记录类数据由 store.resetSettings 保留（见 shared/ui-settings.ts）；
   *   · 服务端那 8 项由**渲染层**在复位成功后推送 —— token 只在渲染层的会话里，主进程碰不到；
   *   · 本机缓存上限属「下次启动生效」（Chromium 只在解析启动参数时读一次），
   *     所以这里不调 applyLocalCacheLimit，设置页也会提示重启。
   */
  handle(IPC.settingsReset, (event) => {
    const next = store.resetSettings()
    applyTlsPolicy(next.allowInsecureTls)
    // 复位会把迷你置顶打回默认（开）；主窗口按当前形态落（与 patch 同一条规则）
    if (mainWindow && !mainWindow.isDestroyed()) applyFormOnTop(mainWindow, store)
    broadcastSettings(next, event.sender)
    return next
  })
  /*
   * 退出握手的回执（见 requestFlushThen）：渲染层那边是**等主进程写完**这一份设置之后
   * 才发的，所以这里只管放行收尾，不再读参数。
   */
  handle(IPC.appFlushDone, () => finishFlush())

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
   * 双击文件起的那一趟只是把初始形态设为迷你，切换走的是同一条 IPC。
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

  // ── 桌面歌词窗（几何与转发都在 subtitle-window.ts 里，见那里的说明）────────────
  /*
   * 「开 / 关」只认主窗口：歌词窗是纯显示窗，连「再开一个」或「还原」的入口都没有，
   * 所以这一条比别的 IPC 收得更紧，只接受来自主窗口的请求。
   */
  handle(IPC.subtitleSetOpen, (event, open: boolean) => {
    if (senderWindow(event) !== mainWindow) return
    setSubtitleWindowOpen(open)
  })
  /* 「歌词窗此刻开着没有」：窗口是主进程开的，这个事实只有它知道（能问就别指望推）。 */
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
  /*
   * 歌词窗的重试：reloadLyrics 只存在于主窗口的播放核心里，歌词窗自己什么也没有 ——
   * 这条只做转发：歌词窗 → 主进程 → 主窗口（onSubtitleRetryLyric），主窗口的
   * App 接线里调 reloadLyrics，结果经常规快照推回歌词窗。
   */
  handle(IPC.subtitleRetryLyric, (event) => {
    const sender = senderWindow(event)
    if (!sender || !sender.webContents.getURL().includes('#subtitle')) return
    sendToRenderer(IPC.onSubtitleRetryLyric, null)
  })
  /*
   * 设置菜单「上 / 下两侧各放得下多少」+「这个平台能不能改窗口位置」：同样只认歌词窗自己
   * （读侧查询，判错也无害，但对齐口径）。不是歌词窗发来的就回一份「哪儿都没有空间」的
   * 空答案 —— 渲染层据此只会走钳高滚动那条兜底，不会去尝试上翻。
   */
  handle(IPC.subtitleMenuRoom, (event): SubtitleMenuRoom => {
    const sender = senderWindow(event)
    if (!sender || !sender.webContents.getURL().includes('#subtitle')) {
      return { below: 0, above: 0, canReposition: false }
    }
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
  handle(IPC.localFilesMetadata, (_event, filePath: string, force?: boolean) =>
    readLocalMetadata(filePath, force)
  )
  // 服务器歌曲的远程补全（iTunes / LRCLIB；查询键校验见 main/local-metadata）
  handle(IPC.remoteMetaQuery, (_event, request: RemoteMetaRequest) => queryRemoteMeta(request))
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
   * 最后清一遍旧包（main/update-cleanup.ts）：只留这一份与待安装那份；同时把在途下载
   * 的 `.part` 报给清理，避免多窗口下第二次下载刚起就被顺手删掉。
   */
  handle(IPC.clientUpdateDownload, async (event, request: ClientUpdateDownloadRequest) => {
    const known = request.version ? store.getDownloadedUpdate(request.version) : null
    if (known && (await downloadedFileIntact(known))) {
      reuseDownloadedUpdate(known)
      if (isNewerVersion(request.version, app.getVersion())) store.setPendingUpdate(known)
      await pruneUpdatePackages(store, inFlightUpdatePaths())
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
    await pruneUpdatePackages(store, inFlightUpdatePaths())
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
  // 双击文件起的那一趟也有主窗口，托盘行为与普通启动完全一致；
  // 图标点击走单击/双击区分（见 onTrayIconActivate）：单击不做事，双击激活
  // —— Linux 靠两次 click 计数，Windows / macOS 的第二击走 onTrayIconDoubleClick。
  // 收起主窗口走托盘菜单那一项（即时的 toggleWindowVisibility）
  onActivate: () => onTrayIconActivate(),
  onDoubleClick: () => onTrayIconDoubleClick(),
  windowItem: () => ({
    label: mainWindow?.isVisible() ? '隐藏主窗口' : '显示主窗口',
    click: () => toggleWindowVisibility()
  }),
  onQuit: () => {
    // 与关窗同一条路：先把播放状态落盘再退（托盘退出同样会丢掉最后 400ms 的音量）
    requestFlushThenQuit()
  }
}

// ─────────────────────────────── 生命周期 ───────────────────────────────
if (gotTheLock) {
  /*
   * ★ 双击文件启动没有这一条：它刻意不抢单实例锁（双击就该另起一个以迷你形态开场的
   *   主窗口实例，而不是把文件塞给在跑的那个界面），没抢锁的进程收不到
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
     * ★ 先落定「这一趟是不是双击文件起的」，再建窗口 —— 它决定主窗口首帧的形态。
     *   两个来源：启动参数里有音频文件（Windows / Linux 的文件关联把路径追加在 argv 里），
     *   或 macOS 那份 `open-file` 赶在 ready 之前就到了（双击关联文件启动那一趟正是如此）。
     * ★ startupDone 同时在这里置位：此后到达的 open-file 都算「应用开着时又双击了一个文件」，
     *   那一条走的是普通会话（拖进已开着的界面），不改变形态。
     */
    fileLaunch = launchFiles.length > 0 || openedByFileBeforeReady
    startupDone = true

    const settings = store.getSettings()
    applyTlsPolicy(settings.allowInsecureTls)
    /*
     * 上次的本机文件队列与「最近播放」都是真实播过的路径：重启后白名单是空的，不补公告的话
     * media-protocol 会 403，看起来就是「上次的本地队列 / 最近播放点了没反应」。
     * 只认绝对路径 + 音频扩展名，且文件现在还在（被删 / 搬走的不预告，点了照常 404，
     * 不会白占白名单）。
     */
    rememberLocalFiles(
      [...settings.lastLocalQueue, ...settings.recentLocalPaths].filter(
        (filePath) => isAbsolute(filePath) && isAudioFile(filePath) && existsSync(filePath)
      )
    )
    applyCsp()
    // 给后端 API 请求补客户端版本头（在主进程加，避开开发态 CORS 预检，见 client-version.ts）
    installClientVersionHeader()
    // 本地文件的播放地址由它来读（必须在页面开始请求之前装好）
    installLocalFileProtocol()
    // 外链 HLS 的中继出口（没有 CORS 的源靠它，见 main/hls-relay.ts）
    installHlsRelayProtocol()
    // 「又有本地文件要打开」送到主窗口：渲染层收到后回来 takePendingPaths()
    setLocalFilesNotifier(() => sendToRenderer(IPC.onLocalFilesPending, null))
    // 必须早于任何 webview 挂载：它注册的 web-contents-created 只在创建时生效一次
    hardenPluginSession()
    /*
     * 客户端版本变了就清一次渲染缓存（见 shared/render-cache.ts）。**不 await**：
     * 清掉几百兆可能要几秒，而启动不该等它；此刻还没有任何窗口，缓存里也没有人在读的字节。
     * 后端版本与插件列表那两路要等渲染层拿到（它们经 IPC 报回来，见 registerIpcHandlers）。
     */
    void reconcileClientCache(store)
    /*
     * 顺手清掉历史攒下的旧安装包（下载成功后也会清一次）：启动时没有窗口、更不会有
     * 在途下载，不必 await。清理内部自己吞错，不会把启动带崩。
     */
    void pruneUpdatePackages(store)
    registerIpcHandlers()
    installAppMenu(() => mainWindow)

    /*
     * 歌词窗的接线：它要的两样东西是「通知主窗口开/关」「向主窗口要一份歌词快照」——
     * 全是转发（主进程不持有任何歌词状态）。同样必须早于窗口创建：歌词窗报到 ready
     * 当场就会要快照，接线晚一步那一份就落空、只能等 1.5 秒兜底。
     */
    installSubtitleWindow({
      onOpenChanged: (open) => sendToRenderer(IPC.onSubtitleOpen, open),
      onRequestSnapshot: () => {
        if (mainWindow && !mainWindow.isDestroyed()) sendToRenderer(IPC.onSubtitleRequest, null)
      }
    })

    /*
     * 永远只创建主窗口；双击文件起的那一趟把初始形态设为迷你。形态由 window-form
     * 摆在窗口上，渲染层从 `?form=mini` 读出同一个值，首帧就直接是迷你条。
     */
    const boot = (): void => {
      mainWindow = createMainWindow(store, fileLaunch ? 'mini' : 'main')
      attachWindowHandlers(mainWindow)
      if (fileLaunch) setWindowForm(mainWindow, store, 'mini')
    }
    /*
     * X11（XWayland）口子下，透明窗口要**等合成器就绪再创建**（~150ms）：合成器没就绪
     * 就 new BrowserWindow，transparent 的 ARGB surface 挂不上，窗口整个画不出来
     * （2026-11-24 实测：XGetWindowAttributes failed，ready-to-show 永不来，只剩 1.5s 兜底）。
     * Wayland / Windows / macOS 不需要，零延迟直开。延迟期间 mainWindow 为 null 是安全的：
     * 引用它的都是回调（installAppMenu / 歌词窗接线 / activate），此刻不会被触发。
     */
    if (process.env.SONGLOFT_OZONE === 'x11') setTimeout(boot, 150)
    else boot()

    // 托盘支持探测是异步的（DBus 询问），结果供 close 拦截与托盘菜单使用；不等它，越快越好
    detectTraySupport()
    createTray(trayDeps)
    disposeMediaKeys = registerMediaKeys(broadcastMediaCommand)

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        mainWindow = createMainWindow(store)
        // ★ 重建的窗口也要挂上监听，否则 closeToTray 与 mainWindow 置空就只对首个窗口有效
        attachWindowHandlers(mainWindow)
      } else {
        mainWindow?.show()
      }
    })
  })

  app.on('before-quit', (event) => {
    // 已经是我们自己在收尾（握手完成后的 app.quit）：放行
    if (isQuitting) return
    /*
     * 系统级退出（Cmd+Q、注销、菜单退出）也要落盘 —— 它不经过窗口的 close 事件。
     * 没有主窗口（例如只剩歌词窗）就没有可落的会话状态，直接退。
     */
    if (!mainWindow || mainWindow.isDestroyed()) {
      store.flushSync()
      isQuitting = true
      return
    }
    event.preventDefault()
    requestFlushThenQuit()
  })

  app.on('will-quit', () => {
    // 兜底：任何一条退出路径漏了 flushSync，都在这一步把配置同步落盘
    store.flushSync()
    disposeMediaKeys?.()
    disposeMediaKeys = null
    destroyTray()
    disposeSubtitleWindow()
  })

  app.on('window-all-closed', () => {
    // Linux 上托盘常驻是常见用法，但这个应用默认「关掉窗口就退出」，
    // 只有用户显式开了 closeToTray 才留在后台（那条路径下窗口不会真的 close）。
    if (process.platform !== 'darwin') app.quit()
  })
}
