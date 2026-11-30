/**
 * 主窗口：无边框 + 自绘标题栏（媒体播放器的常见形态），位置尺寸记忆，
 * 以及「不许离开自家界面」的导航围栏。
 *
 * ★ 迷你播放器就是这个窗口的另一种形态（`main/window-form.ts`），不是第二个 BrowserWindow。
 *   双击音频文件启动时以 `?form=mini` 加载，首帧直接是迷你条；点恢复按钮切回完整界面，
 *   全程同一个渲染进程、同一棵 React 树。
 */

import { BrowserWindow, app, shell } from 'electron'
import { join } from 'node:path'

import { IPC, type WindowForm, type WindowState } from '@shared/ipc'
import { loadAppIcon } from './app-icon'
import { getWindowForm, getWindowLoginBounds } from './window-form'
import type { ConfigStore } from './store'

/**
 * 窗口最小尺寸 = 原最小尺寸（1080×660）的 75%，取整。
 *
 * ★ 初始尺寸（store 的 DEFAULT_WINDOW）已经压到 1080×660，所以「能缩到多小」这一档
 *   跟着往下让：不然一个 1080 宽的窗口配 1080 的最小宽，等于不能缩。
 */
export const MIN_WIDTH = 810
export const MIN_HEIGHT = 495

/** 开发态由 electron-vite 注入；打包后为 undefined */
export const DEV_SERVER_URL = process.env.ELECTRON_RENDERER_URL

export function createMainWindow(
  store: ConfigStore,
  initialForm: WindowForm = 'main'
): BrowserWindow {
  const saved = store.getWindowBounds()

  const window = new BrowserWindow({
    x: saved.x,
    y: saved.y,
    width: saved.width,
    height: saved.height,
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    // 任务栏 / Alt-Tab / Dock 里的图标由窗口自己声明：不显式给就会退回 Electron 自带
    // 那枚（开发态尤其明显）。拿不到图标也不拦启动，交给系统默认值。
    icon: loadAppIcon() ?? undefined,
    // ★ 无边框：标题栏由渲染层自绘，和播放器主题统一
    frame: false,
    /*
     * ★ 透明窗口。整个程序的「窗口不透明度」（AppSettings.windowOpacity）全靠它 ——
     *   不透明的窗口里，渲染层把界面调得再淡也只是与窗口底色混在一起（看着像「变暗」），
     *   桌面永远透不进来（见 shared/ipc.ts 里那条说明）。
     *
     * ★ 恒开，不按设置开关：transparent 是**创建窗口时**生效的属性，运行中改不了 ——
     *   若跟着设置走，用户拧一次滑块就得重启应用才看得到，或者还得再做一个「重启后生效」
     *   的提示。代价只是「窗口带 alpha 通道」这一件事本身（默认 windowOpacity=100 时
     *   界面照旧实心，观感与改动前一致）。
     *
     * 两句必须成对：transparent 要求窗口底色也是透明的，否则 Chromium 会把透明像素
     * 合成到下面那块底色上，等于没开。（原先这里是不透明的深色，用来挡加载期的白闪；
     * 现在首帧由渲染层的 .shell 铺底，一样没有白闪。）
     *
     * ⚠ 平台限制（都与「窗口透明度」相关，别在这里顺手改回去）：
     *   · Linux：要合成器（有 alpha 通道的 surface）。GNOME / KDE 默认都有；裸 WM 下
     *     表现为不透（退回实心），不会崩。另外 Chromium 的 backdrop-filter **只能模糊
     *     同一窗口里它下面的内容**，透明窗口不会让它去模糊桌面 —— 别指望毛玻璃看穿。
     *   · Windows：DWM 关了会失效；老版本还有「透明窗口最大化异常」的毛病。
     *   · macOS：与 vibrancy 互斥（本项目没用 vibrancy，无碍）。
     */
    transparent: true,
    backgroundColor: '#00000000',
    /*
     * 浮动态的窗口阴影交给系统画（GNOME 合成器 / Windows DWM / macOS），最大化时自动收。
     * 旧方案是渲染层自绘：窗口四周缩进 10px 透明区画 box-shadow —— Wayland 的缩放热区
     * 只在窗口矩形边缘，缩进让「贴边贴不满、UI 边缘拖不动缩放」两者无解（2026-11-24 撤）。
     * 现在 CSS 里窗口矩形 = 可见面（base.css 的 .win），阴影只有系统这一层。
     */
    hasShadow: true,
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.cjs'),
      // ★ 三道必须同时成立：隔离上下文 + 开沙箱 + 关 Node 集成。
      //   preload 因此在 CJS 下产出（sandbox 环境不支持 ESM preload）。
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      // ★ 扩展页用 <webview> 装载。为什么不是 <iframe>：iframe 跨源，宿主没有任何 API
      //   能单独静音它、也不知道它在不在出声（那是「静音」右键项与「播放中」角标的
      //   全部依据）。webview 的 guest 有 setAudioMuted 与 media-started-playing。
      //   代价是必须配套加固 —— 见下面的 will-attach-webview 与 main/index.ts。
      webviewTag: true,
      spellcheck: false
    }
  })

  if (saved.maximized) window.maximize()

  /*
   * 首帧画好再显示，避免看到「白底 → 深色」的闪一下。
   *
   * ★ 但 ready-to-show 在部分组合下永远不来：XWayland（SONGLOFT_OZONE=x11）
   *   的软件位图呈现器拿不到窗口属性时就是这样 —— 进程活着、渲染进程也起来了，
   *   窗口却一直 show:false，看起来就是「启动不了」。加一道兜底，到点强制显示。
   */
  const showFallback = setTimeout(() => {
    if (!window.isDestroyed() && !window.isVisible()) window.show()
  }, 1500)
  window.once('ready-to-show', () => {
    clearTimeout(showFallback)
    window.show()
  })
  window.once('closed', () => clearTimeout(showFallback))

  // ── 导航围栏 ───────────────────────────────────────────────────────────
  // 任何试图把自家窗口导航到外部地址的行为都被拦下，改用系统浏览器打开。
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })

  /**
   * ★ 扩展页（webview guest）的附加加固。
   *
   * webviewTag 一开，guest 的 webPreferences 就可以由**页面自己**在元素上声明
   * （`webpreferences="nodeIntegration=yes"` 这类）—— 等于把「要不要 Node、
   * 要不要 preload」交给了渲染层。所以这里一律覆写成我们认可的那一套：
   * 不要 preload、不要 Node、开沙箱与上下文隔离。这是 Electron 官方对 webview 的
   * 硬性要求，少做一步就等于把系统能力交给第三方插件页。
   *
   * 顺带把非 http(s) 的挂载挡掉：插件页永远是后端上的 http(s) 资源。
   *
   * ⚠ `allowpopups` **不在这里覆写**（它是元素属性、不在 webPreferences 里）。渲染层会显式
   *   声明它 —— 少了它，插件页里的 `<a target="_blank">` 与 `window.open` 会在 guest 层被
   *   丢弃，主进程那个「deny + 系统浏览器」的 handler 连触发机会都没有（表现为链接点了没
   *   反应）。放开它不等于放任开窗：真正的处置在 main/index.ts 的 hardenPluginSession。
   */
  window.webContents.on('will-attach-webview', (event, webPreferences, params) => {
    if (!/^https?:/i.test(params.src)) {
      event.preventDefault()
      return
    }
    delete webPreferences.preload
    webPreferences.nodeIntegration = false
    webPreferences.contextIsolation = true
    webPreferences.sandbox = true
    webPreferences.webSecurity = true
  })

  window.webContents.on('will-navigate', (event, url) => {
    const isDev = DEV_SERVER_URL && url.startsWith(DEV_SERVER_URL)
    if (isDev || url.startsWith('file://')) return
    event.preventDefault()
    if (/^https?:/i.test(url)) void shell.openExternal(url)
  })

  // 拒绝一切权限请求（麦克风/摄像头/通知/地理位置……播放器一个都不需要）
  window.webContents.session.setPermissionRequestHandler((_wc, _permission, callback) =>
    callback(false)
  )

  // ── 窗口状态同步给渲染层（自绘标题栏要知道什么时候显示「还原」图标）──────
  const emitState = (): void => {
    if (window.isDestroyed()) return
    const state: WindowState = {
      maximized: window.isMaximized(),
      fullscreen: window.isFullScreen(),
      focused: window.isFocused()
    }
    window.webContents.send(IPC.onWindowState, state)
  }
  // 逐个注册而不用「遍历事件名数组」：BrowserWindow.on 是每个事件一个重载，
  // 传联合类型的事件名会匹配不上任何单个重载（TS2769）。
  window.on('maximize', emitState)
  window.on('unmaximize', emitState)
  window.on('enter-full-screen', emitState)
  window.on('leave-full-screen', emitState)
  window.on('focus', emitState)
  window.on('blur', emitState)
  window.webContents.on('did-finish-load', emitState)

  // ── 位置尺寸记忆（防抖：拖动窗口期间不该狂写盘）────────────────────────
  /*
   * ★ 登录页锁定期的窗口是固定的 1024×680，那不是「用户的主窗口尺寸」：
   *   此刻 getSize / getPosition 拿到的是登录页那份，存下去下次启动就会以
   *   登录页尺寸开场。所以一律先问 getWindowLoginBounds —— 锁着就存进登录页
   *   之前那一份（重复写同一个值，无副作用）。
   */
  let saveTimer: NodeJS.Timeout | null = null
  const scheduleSave = (): void => {
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = setTimeout(() => {
      if (window.isDestroyed()) return
      /* 迷你形态的 300×48 不是主窗口自己的几何，落盘会让重启后以迷你条尺寸开场 */
      if (getWindowForm(window) !== 'main') return
      const locked = getWindowLoginBounds(window)
      if (locked) {
        store.saveWindowBounds(locked)
        return
      }
      const maximized = window.isMaximized()
      if (!maximized && !window.isFullScreen()) {
        const [width, height] = window.getSize()
        const [x, y] = window.getPosition()
        store.saveWindowBounds({ width, height, x, y, maximized })
      } else {
        store.saveWindowBounds({ maximized })
      }
    }, 400)
  }
  window.on('resize', scheduleSave)
  window.on('move', scheduleSave)
  window.on('maximize', scheduleSave)
  window.on('unmaximize', scheduleSave)
  window.on('close', () => {
    if (saveTimer) clearTimeout(saveTimer)
    scheduleSave()
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = null
    if (!window.isDestroyed() && getWindowForm(window) === 'main') {
      const locked = getWindowLoginBounds(window)
      if (locked) {
        store.saveWindowBounds(locked)
        return
      }
      const maximized = window.isMaximized()
      const [width, height] = window.getSize()
      const [x, y] = window.getPosition()
      store.saveWindowBounds(maximized ? { maximized } : { width, height, x, y, maximized })
    }
  })

  // ── 加载页面 ───────────────────────────────────────────────────────────
  /*
   * `?form=mini` 只告诉渲染层这一窗首帧该画哪一套界面；hash 仍留给窗口角色（歌词窗），
   * 两者互不干扰。主形态不带参数，保持原有 URL 不变。
   */
  const query = initialForm === 'mini' ? { form: 'mini' } : undefined
  if (DEV_SERVER_URL) {
    const url = new URL(DEV_SERVER_URL)
    if (query) url.searchParams.set('form', query.form)
    void window.loadURL(url.toString())
  } else {
    void window.loadFile(join(__dirname, '../renderer/index.html'), query ? { query } : undefined)
  }

  // 开发态下把 DevTools 的快捷键留给用户，但不要自动打开
  if (!app.isPackaged && process.env.SONGLOFT_DEVTOOLS === '1') {
    window.webContents.openDevTools({ mode: 'detach' })
  }

  return window
}
