import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  isLynxPlugin,
  isTabVisible,
  PLUGIN_PARTITION,
  pluginPageUrl,
  tabSlotsFull,
  tabVisiblePaths,
  type JSPlugin
} from '@shared/plugin'
import type { Song } from '@shared/types'
import type { ApiClient } from '@/api/client'
import { SONG_BATCH_LIMIT, getGithubProxy, getSongsBatch } from '@/api/endpoints'
import { clientVersion } from '@/lib/app-version'
import {
  authTokenScript,
  handlePluginHostCall,
  pluginPlayerState,
  type PluginHostContext,
  type PluginHostRequest
} from '@/lib/plugin-host-bridge'
import {
  registerExtensionView,
  reportExtensionMedia,
  syncExtensionFocus,
  unregisterExtensionView
} from '@/state/audio-focus'
import { usePlayer } from '@/state/usePlayer'
import { ExtensionsPane, type ExtView } from './ExtensionsPane'
import type { InstalledExt } from '@/lib/extensions'
import type { PluginUpdateInfo } from '@/lib/plugin-updates'
import { pluginToInstalledExt } from '@/lib/plugin-view'
import { togglePlugin } from '@/lib/plugin-actions'
import {
  useDisplayablePlugins,
  useExtensionRuntime,
  useOrderedPlugins,
  usePlugins
} from '@/state/usePlugins'
import { useAuth } from '@/state/useAuth'
import { useSettings } from '@/state/useSettings'
import { usePluginUpdates } from '@/state/usePluginUpdates'
import { toast } from '@/state/useToasts'
import {
  checkPluginUpdate,
  cleanupPluginStorage,
  installFromRegistry,
  updatePlugin,
  uploadPlugin
} from '@/api/plugins'
import { BrandLockup } from './ui/BrandLockup'
import { Icon } from './ui/Icon'
import { ExtIcon } from './ui/ExtIcon'
import { Tooltip } from './ui/Tooltip'
import { WindowControls } from './ui/WindowControls'
import { ServerCompatBanner } from './ServerCompatBanner'

/** 标题栏扩展 tab：API 图标（无图退 tone 字母头像）+ 名称；active 用 accent-soft 底 */
const NAV_TAB =
  '[&.active]:bg-accent-soft [&.active]:text-accent [&.active]:font-semibold [&:hover:not(.active)]:bg-surface-2 [&:hover:not(.active)]:text-ink flex flex-none items-center gap-1.5 h-7 whitespace-nowrap px-2 rounded-md text-ui text-ink-2 transition-all duration-150'

/** 折叠菜单里的扩展行：图标 + 名称（沿用原 plug-row 的间距语言） */
const MENU_ROW =
  '[&.active]:bg-accent-soft [&.active]:text-accent [&.active]:font-semibold items-center flex gap-2 text-ui text-ink-2 px-1.5 py-[7px] rounded-md hover:bg-surface-2 hover:text-ink transition-colors duration-150 w-full text-left'

/** 扩展侧栏导航项：与音乐模式 Sidebar 的 NAV 同款（accent-soft active + 同款 hover） */
const SIDE_NAV =
  '[&.active]:bg-accent-soft [&.active]:text-accent [&.active]:font-semibold [&:hover:not(.active)]:bg-[rgba(127,119,221,.07)] [&:hover:not(.active)]:text-ink [&_.icon]:h-[15px] [&_.icon]:w-[15px] cursor-pointer items-center text-ink-2 flex duration-150 flex-none text-ui gap-[9px] px-[9px] py-[7px] rounded-md transition-all'

/** 侧栏状态点：运行中绿 / 异常红 / 停用灰（取主题 token，换肤跟随） */
const DOT_CLS: Record<InstalledExt['status'], string> = {
  active: 'bg-[#3F9E80]',
  error: 'bg-danger',
  disabled: 'bg-ink-3'
}

/** tab 带内相邻 tab 的间距（与容器 gap-1 一致，量测累加用） */
const TAB_GAP = 4
/** tab 带右缘呼吸空隙：最后一个可见 tab 不顶着 overflow 按钮的边界 */
const TAB_EDGE_PAD = 8

const STATUS_TIP: Record<InstalledExt['status'], string> = {
  active: '运行中',
  error: '运行异常',
  disabled: '已停用'
}

/** 宿主桥：guest → 宿主只走 console 通道（preload 被主进程移除，见 windows.ts） */
const HOST_CALL_MARKER = '__SONGLOFT_PLUGIN_HOST_CALL__'

/**
 * 注入 guest 的桥接脚本。
 *
 * ★ 只读地包一层 `window.postMessage`：Lynx 回退页的 shim 把 hostCall 发到
 *   `window.parent.postMessage`，而 webview 的 guest 是顶层文档（parent === window），
 *   所以在这里就能截到，再借 console 送回宿主。
 * ★ 回程**不用** postMessage：shim 只收来自 iframe parent 的消息（它判了 event.source），
 *   guest 自己发的会被丢掉。直接对 `<lynx-view>` 调 `sendGlobalEvent` 才送得进去。
 * ★ `<lynx-view>` 由 web-core 异步创建；先排队，等元素出现再 flush，超时就丢弃，
 *   不让一个没渲染成功的插件把队列一直挂着。
 */
const BRIDGE_SCRIPT = `(() => {
  if (window.__songloftHostBridge) return
  var original = window.postMessage.bind(window)
  window.postMessage = function (message, targetOrigin, transfer) {
    if (message && typeof message === 'object' && message.type === 'songloft-host-call') {
      try { console.log('${HOST_CALL_MARKER}' + JSON.stringify(message)) } catch (_) {}
    }
    return original(message, targetOrigin, transfer)
  }
  var pending = []
  var timer = null
  var view = function () { return document.getElementById('plugin-view') }
  function enqueue(fn) {
    pending.push(fn)
    if (timer) return
    timer = setInterval(function () {
      var lv = view()
      if (!lv) return
      clearInterval(timer); timer = null
      for (var i = 0; i < pending.length; i++) {
        try { pending[i](lv) } catch (_) {}
      }
      pending = []
    }, 120)
    setTimeout(function () {
      if (timer) { clearInterval(timer); timer = null; pending = [] }
    }, 10000)
  }
  window.__songloftHostBridge = {
    push: function (event, data) {
      enqueue(function (lv) {
        lv.sendGlobalEvent('SongloftPluginBridge.push', [{ event: event, data: JSON.stringify(data) }])
      })
    },
    reply: function (callId, result) {
      enqueue(function (lv) {
        lv.sendGlobalEvent('SongloftPluginBridge.hostReply', [{ callId: callId, result: JSON.stringify(result) }])
      })
    },
    theme: function (theme) {
      enqueue(function (lv) {
        lv.globalProps = Object.assign({}, lv.globalProps || {}, { theme: theme })
      })
    }
  }
})()`

type WebviewEl = HTMLElement & {
  executeJavaScript?: (script: string) => Promise<unknown>
  isLoading?: () => boolean
  /** Electron webview 元素方法：静音这一格 guest（不动播放状态，也不卸载页面） */
  setAudioMuted?: (muted: boolean) => void
}

/** 宿主桥的依赖接真 store：播放器取当前快照，歌曲按 id 从后端补 */
const pluginHostContext: PluginHostContext = {
  getPlayer: () => usePlayer.getState(),
  resolveSongs: async (ids) => {
    const client = useAuth.getState().client
    if (!client) return []
    /*
     * 后端 v2.13.16 起有按 ID 批量取歌的接口：一次请求代替 N 次，缺失的 ID（已删除）
     * 后端直接不给键。按调用方给的 ID 顺序取回，保持原序；单批上限 200，超出分批串行。
     */
    const rows: Song[] = []
    for (let from = 0; from < ids.length; from += SONG_BATCH_LIMIT) {
      const slice = ids.slice(from, from + SONG_BATCH_LIMIT)
      const found = await getSongsBatch(client, slice).catch(() => new Map<number, Song>())
      for (const id of slice) {
        const song = found.get(id)
        if (song) rows.push(song)
      }
    }
    return rows
  },
  // getter：context 是模块级常量，启动时 app.info() 还没回来，调用时要读到最新缓存值
  get version() {
    return clientVersion() ?? undefined
  }
}

/** 状态变更的节流键：与原 renderer 同款，不含 currentTime（进度有专门的订阅） */
function playerSignature(state: ReturnType<typeof usePlayer.getState>): string {
  const song = state.currentSong()
  return [state.cursor, state.playing, song?.id ?? '', state.playMode, state.queue.length].join('|')
}

const runScript = (view: WebviewEl | null, script: string) => {
  const promise = view?.executeJavaScript?.(script)
  void promise?.catch(() => {})
}

const pushPlayerState = (view: WebviewEl | null) => {
  const json = JSON.stringify(pluginPlayerState(usePlayer.getState()))
  runScript(view, `window.__songloftHostBridge?.push('playerState', ${JSON.stringify(json)})`)
}

const pushTheme = (view: WebviewEl | null) => {
  const theme = document.documentElement.dataset.mode === 'dark' ? 'dark' : 'light'
  runScript(view, `window.__songloftHostBridge?.theme(${JSON.stringify(theme)})`)
}

/** tab 显示优先级：常驻(0) > 运行中(1)。数值越小越靠前，空间不足时从队尾
 *  （低优先级）开始收纳进折叠菜单。停用 / 异常在进 tab 前就已被过滤掉 */
const navRank = (e: InstalledExt) => (e.pinned ? 0 : e.status === 'active' ? 1 : 2)

/**
 * 插件页容器：真页面由后端注入，宿主只负责开一个独立分区的 <webview>。
 *
 * ★ 分区必须是 PLUGIN_PARTITION：插件页的脚本、static 和后端公共运行时都落在那一格
 *   Chromium 会话缓存里；用默认会话会把第三方代码和封面/接口混在一起，升级时也清不干净。
 * ★ src 把 token 与主题拼在查询串上（webview 首次导航发不了自定义头，见 pluginPageUrl）；
 *   token 从 store 镜像订阅，刷新后 URL 跟着变、webview 用 key 整体重建。
 * ★ e2e 靠 `.plugin-view-overlay[data-state]` 判断「挂上了但一直转圈」：加载完成必须撤掉蒙层。
 * ★ `renderEngine=lynx` 的插件也走这个 webview：Electron 是「非 Lynx 客户端」，打开的是
 *   插件自带的 WebView 回退页（web-core + main.web.bundle），不是桌面端的 Lynx 运行时。
 *   `data-render-engine` 把这一分流留在 DOM 上，便于区分两种回退页。
 */
function PluginWebView({ plugin }: { plugin: JSPlugin }) {
  const accessToken = useAuth((state) => state.accessToken)
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  const viewRef = useRef<HTMLElement | null>(null)
  const runtime = useExtensionRuntime(plugin.entryPath)
  /**
   * 插件页 URL：**只在挂载那一次算**（useState 初值）。
   *
   * ★ `<webview src>` 的属性一变就会导航 —— 跟 `key` 变是同一件事，都是把页面推倒重来。
   *   从前它写在 `useMemo` 里、依赖 `theme` / `accessToken`：换一次明暗、token 到期刷新
   *   一次，用户正在用的扩展就白屏重载一次（插件页 HTML 是 no-cache，每次都是真冷启动）。
   *   这两条现在各有自己的「不重载」通道：
   *     · 主题 → 既有桥接推送（pushTheme + globalProps.theme，见下面的 MutationObserver）
   *     · token → authTokenScript 注入 localStorage（见 lib/plugin-host-bridge）
   *
   * ★ 「要不要换页」由调用处给的 key 决定（插件 / 版本 / 服务器），不是这里的依赖数组。
   *   用 useState 而非 useMemo 还挡住另一种意外：列表刷新时 `plugin` 会换引用，
   *   useMemo 会重算并把「当时最新的 token」拼进 URL —— 那同样是偷偷重载一次。
   *
   * ★ theme / token 只做首帧初值：URL 里的 token 会被后端 auth-bridge 读进 localStorage
   *   后自己清掉，之后以注入为准。
   */
  const [src] = useState(() => {
    const { baseUrl, accessToken: initialToken } = useAuth.getState()
    const theme = document.documentElement.dataset.mode === 'dark' ? 'dark' : 'light'
    const url = pluginPageUrl(plugin, { baseUrl: baseUrl ?? '', accessToken: initialToken, theme })
    if (!url) return ''
    /*
     * 插件换了包就换一个 URL：主进程收到列表签名变化后会清插件会话缓存，但那是异步的；
     * 带上版本/更新时间后，即使清缓存稍慢一步，这一跳也不会命中旧 bundle。
     */
    const stamp = `${plugin.id}:${plugin.version}:${plugin.updatedAt ?? ''}`
    return `${url}${url.includes('?') ? '&' : '?'}v=${encodeURIComponent(stamp)}`
  })
  // 渲染模式只由后端声明决定；空串按普通 webview 处理（与 shared/plugin 的判定同源）
  const renderEngine = isLynxPlugin(plugin) ? 'lynx' : 'webview'

  useEffect(() => {
    setState('loading')
  }, [src, attempt])

  useEffect(() => {
    const element = viewRef.current
    if (!element || !src) return
    const view = element as WebviewEl
    const ready = () => runScript(view, BRIDGE_SCRIPT)
    const done = () => {
      setState('ready')
      ready()
      pushTheme(view)
      /*
       * 页面就绪时 store 里的 token 可能已经比 URL 上那份新（加载期间刷新过）：
       * 补一次最新值，别让插件用着挂载瞬间的旧 token 去发第一批请求。
       */
      const tokenScript = authTokenScript(useAuth.getState().accessToken)
      if (tokenScript) runScript(view, tokenScript)
      pushPlayerState(view)
      /*
       * ★ 相位对齐：音乐正在放的时候新打开一个扩展，页面首帧只会看到一份 playerState，
       *   不会自己知道该让路 —— 少了这一下，扩展一加载就会和音乐一起响（见 state/audio-focus）。
       */
      syncExtensionFocus(plugin.entryPath)
    }
    /*
     * 扩展页的媒体起停（guest 级事件，与扩展自己怎么写页面无关）：
     *   · 起播 → 记进运行时状态，并告诉焦点分发「扩展开始出声了」（音乐在放就由它让路）；
     *   · 暂停/放完 → 只登记状态。**不**据此恢复音乐：后起者胜，没有「扩展停了自动续播」这回事。
     */
    const onMediaStart = () => {
      usePlugins.getState().setRuntime(plugin.entryPath, { playing: true })
      reportExtensionMedia(true)
    }
    const onMediaPause = () => {
      usePlugins.getState().setRuntime(plugin.entryPath, { playing: false })
      reportExtensionMedia(false)
    }
    const fail = (event: Event) => {
      // -3 = ERR_ABORTED：换页/重登导致的导航取消，不是真的失败
      if ((event as Event & { errorCode?: number }).errorCode === -3) return
      setState('error')
    }
    const gone = () => setState('error')
    const onConsole = (event: Event) => {
      const message = (event as Event & { message?: string }).message ?? ''
      if (!message.startsWith(HOST_CALL_MARKER)) return
      let req: PluginHostRequest
      try {
        req = JSON.parse(message.slice(HOST_CALL_MARKER.length)) as PluginHostRequest
      } catch {
        return
      }
      void handlePluginHostCall(req, pluginHostContext).then((reply) => {
        const callId = JSON.stringify(req.id ?? null)
        const result = JSON.stringify(JSON.stringify(reply))
        runScript(view, `window.__songloftHostBridge?.reply(${callId}, ${result})`)
      })
    }
    // 先登记元素，焦点分发才能在相位变化时找到它（推送时机在 dom-ready 之后，见 done）
    registerExtensionView(plugin.entryPath, view)
    view.addEventListener('dom-ready', ready)
    view.addEventListener('did-finish-load', done)
    view.addEventListener('did-fail-load', fail)
    view.addEventListener('render-process-gone', gone)
    view.addEventListener('console-message', onConsole)
    view.addEventListener('media-started-playing', onMediaStart)
    view.addEventListener('media-paused', onMediaPause)
    // 极快返回时事件可能早于 effect 挂上：兜底查一次（只把 loading 翻成 ready）
    const timer = window.setTimeout(() => {
      if (view.isLoading?.() === false) setState((prev) => (prev === 'loading' ? 'ready' : prev))
    }, 600)
    return () => {
      window.clearTimeout(timer)
      view.removeEventListener('dom-ready', ready)
      view.removeEventListener('did-finish-load', done)
      view.removeEventListener('did-fail-load', fail)
      view.removeEventListener('render-process-gone', gone)
      view.removeEventListener('console-message', onConsole)
      view.removeEventListener('media-started-playing', onMediaStart)
      view.removeEventListener('media-paused', onMediaPause)
      /*
       * 注销 + 清运行时：切扩展 / 关掉这个页面之后，那个 webview 就没了，
       * 「它还在不在出声」这件事没有意义了。留着会在扩展侧栏留下一个假的「播放中」。
       */
      unregisterExtensionView(plugin.entryPath)
      usePlugins.getState().clearRuntime(plugin.entryPath)
    }
    // plugin.entryPath 在组件生命周期里恒定（调用处的 key 保证换插件必然重挂），
    // 列进依赖只是为了让 lint 看得见「这里用的是谁的 entryPath」。
  }, [src, attempt, plugin.entryPath])

  /*
   * token 刷新走注入、不走重载：auth-bridge 写入的那个 localStorage 键就是插件 SDK 的
   * token 源，每次请求都重读（见 lib/plugin-host-bridge 的 authTokenScript）。只在页面
   * 就绪后注入 —— 加载中 executeJavaScript 会静默失败，而 done() 那边已经补过一次。
   */
  useEffect(() => {
    if (state !== 'ready') return
    const script = authTokenScript(accessToken)
    if (script) runScript(viewRef.current as WebviewEl | null, script)
  }, [state, accessToken])

  /*
   * 手动静音：静的是这一格 guest（不动播放状态，也不卸载页面）。
   * webview 重建后新元素默认不静音，所以 state 进 ready 时也要重新落一次。
   *
   * ★ 必须等 `ready` 才调：`setAudioMuted` 内部要取 webContentsId，而 guest 在
   *   `dom-ready` 之前还没 attach —— 提前调用会**抛异常**（不是静默失败），
   *   整个扩展面会因此被 React 卸载掉（实测：点开扩展页直接白屏）。
   *   try/catch 是给 attach 与 state 之间的最后一段窗口兜底。
   */
  useEffect(() => {
    if (state !== 'ready') return
    const view = viewRef.current as WebviewEl | null
    if (!view?.setAudioMuted) return
    try {
      view.setAudioMuted(runtime.muted)
    } catch {
      /* guest 尚未 attach 完：下一次进 ready 会重新落 */
    }
  }, [runtime.muted, state])

  // 播放状态变化才推，进度不进签名（原 renderer 同款节流）
  useEffect(() => {
    let previous = playerSignature(usePlayer.getState())
    return usePlayer.subscribe((next) => {
      const signature = playerSignature(next)
      if (signature === previous) return
      previous = signature
      pushPlayerState(viewRef.current as WebviewEl | null)
    })
  }, [])

  // 主题变化走 DOM 属性（换肤改的是 documentElement 上的 data-mode）
  useEffect(() => {
    const observer = new MutationObserver(() => pushTheme(viewRef.current as WebviewEl | null))
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-mode'] })
    return () => observer.disconnect()
  }, [])

  // 铺满整个内容区：不带圆角/边框（圆角会在四角露出底色，看起来像残留 padding）
  const shell = 'bg-surface relative h-full min-h-[430px] overflow-hidden'
  if (!src) {
    return (
      <div className={shell} data-render-engine={renderEngine}>
        <div
          className="plugin-view-overlay absolute inset-0 grid place-items-center"
          data-state="error"
        >
          <div className="text-ink-3 text-ui">此插件没有可打开的页面</div>
        </div>
      </div>
    )
  }

  return (
    <div className={shell}>
      {/* allowpopups 必须落成 **attribute**：Electron 的 webview 在 attach 时读属性，
          而 React 19 对 custom element 的布尔 prop 走 property 赋值，DOM 上不留痕迹。
          传字符串（非空即开）才真正生效。 */}
      <webview
        key={`${src}#${attempt}`}
        ref={viewRef}
        src={src}
        partition={PLUGIN_PARTITION}
        // allowpopups 必须落成 **attribute**：Electron 的 webview 在 attach 时读属性，
        // 而 React 19 对这个布尔 prop 走 property 赋值，DOM 上不留痕迹（探针实测）。
        // 传字符串再断回 boolean：运行时是字符串，React 才会把它渲染成属性。
        allowpopups={'true' as unknown as boolean}
        data-render-engine={renderEngine}
        className="h-full w-full"
      />
      {state !== 'ready' ? (
        <div
          className="plugin-view-overlay bg-surface-2 absolute inset-0 grid place-items-center"
          data-state={state}
        >
          {state === 'loading' ? (
            <div className="text-ink-3 flex flex-col items-center gap-2 text-ui">
              <span className="border-line border-t-accent h-5 w-5 animate-spin rounded-full border-2" />
              正在加载插件页面…
            </div>
          ) : (
            <div className="text-ink-3 flex flex-col items-center gap-2 text-ui">
              <div>插件页面加载失败</div>
              <button className="ext-btn" onClick={() => setAttempt((n) => n + 1)}>
                重试
              </button>
            </div>
          )}
        </div>
      ) : null}
    </div>
  )
}

/**
 * 侧栏 / 标题栏那一颗状态点。
 *
 * ★ 单独一个组件，是为了「每行只订阅自己那一条运行时状态」：在 map 里直接调 hook 违反
 *   规则，而把整份 runtime 读进 ExtendedMode 又会让任意一次起停都重渲染整个外壳。
 * ★ 有声 / 静音时换成音量图标。这里只做**指示**、不做开关：侧栏行本身是 <button>，
 *   往里再塞一个按钮既非法，点静音也会顺手把页面打开 —— 开关在扩展管理页的行内。
 */
function ExtStatusDot({
  status,
  entryPath
}: {
  status: InstalledExt['status']
  entryPath: string
}) {
  const runtime = useExtensionRuntime(entryPath)
  if (runtime.muted) {
    return (
      <Tooltip content="已静音">
        <Icon name="i-volume-x" className="text-ink-3 h-[13px] w-[13px] flex-none" />
      </Tooltip>
    )
  }
  if (runtime.playing) {
    return (
      <Tooltip content="正在出声">
        <Icon name="i-volume" className="text-accent h-[13px] w-[13px] flex-none" />
      </Tooltip>
    )
  }
  return <span className={`${DOT_CLS[status]} h-[5px] w-[5px] flex-none rounded-full`}></span>
}

export function ExtendedMode({
  active = false,
  onGotoNormal,
  view,
  onView
}: {
  /** 扩展面当前是否可见：只有可见时才拉插件列表（登录前/音乐模式不发请求） */
  active?: boolean
  onGotoNormal?: () => void
  /** 扩展页视图记忆：由调用方持有，跨屏切换后仍落在上次打开的管理/商店 */
  view?: ExtView
  onView?: (v: ExtView) => void
}) {
  // 溢出菜单默认收起：点 ⋯ 展开
  const [menuOpen, setMenuOpen] = useState(false)
  // 当前页：'manage' = 扩展管理/商店，其余 = 已装扩展 id（画布由它提供）
  const [sel, setSel] = useState<'manage' | string>('manage')
  /*
   * 画布上**还挂着**的那一个插件（与 sel 分开）。
   *
   * sel 回答「现在在看哪一页」，可能是管理页；这一位回答「画布上挂着谁」。去管理页时
   * 刻意不清空 —— 回来只切显隐，不重新加载（扩展页 HTML 是 no-cache，重建就是一次冷启动）。
   * 只有插件被停用 / 卸载 / 换成别的扩展时才换人。
   */
  const [mountedId, setMountedId] = useState<string | null>(null)
  // 选中来源：侧栏点 = 管理页内预览（留侧栏，画布只在右侧）；标题栏 tab / 折叠菜单点 = 插件
  // 独立页（收起侧栏，画布占满标题栏下方全部区域）。管理页恒留侧栏，不受来源影响
  const [selFrom, setSelFrom] = useState<'manage' | 'sidebar' | 'topbar'>('manage')
  const showSidebar = sel === 'manage' || selFrom === 'sidebar'
  // 标题栏 active 跟随「来源」而非 sel：侧栏点扩展只是管理页内预览，管理 tab 保持高亮；
  // 只有标题栏 tab / 折叠菜单选中，才把高亮让给对应扩展 tab
  const manageTabActive = sel === 'manage' || selFrom === 'sidebar'
  const extTabActive = (id: string) => selFrom === 'topbar' && sel === id
  const selectExt = (id: string, from: 'sidebar' | 'topbar') => {
    setSel(id)
    setSelFrom(from)
    setMountedId(id)
  }
  const selectManage = () => {
    setSel('manage')
    setSelFrom('manage')
    onView?.('manage')
  }
  // ── 已装扩展：唯一事实源是 usePlugins（/jsplugins + plugin-order + keep-alive +
  // tab-config）。这里只派生 UI 需要的三份东西：导航栏显示集、更新检查结果、适配后的展示行。
  const plugins = useOrderedPlugins()
  // 侧栏 / 标题栏 / 更多菜单的可展示子集：停用与运行异常没有可打开的页面，
  // 不进入口位（isDisplayable 口径与上游 ActiveDestinations 一致）
  const displayable = useDisplayablePlugins()
  const keepAlive = usePlugins((s) => s.keepAlive)
  const storeLoading = usePlugins((s) => s.loading)
  const storeError = usePlugins((s) => s.error)
  // 导航栏显示偏好是**服务端设置**（tab_config 的 plugin_tabs，「出现即显示」），
  // 与 Flutter / Web 端共享同一份；未加载完成时一律不显示，避免先亮后收闪一下。
  const tabConfig = usePlugins((s) => s.tabConfig)
  const visiblePaths = useMemo(() => tabVisiblePaths(tabConfig), [tabConfig])
  // 更新事实与商店共用一份：管理页只订阅它，不再自己存一份局部 state
  const updates = usePluginUpdates((s) => s.updates)
  const updatesLoading = usePluginUpdates((s) => s.loading)
  const updatesLoadedFor = usePluginUpdates((s) => s.loadedFor)
  const patchSettings = useSettings((s) => s.patch)
  const client = useAuth((s) => s.client)
  const baseUrl = useAuth((s) => s.baseUrl)
  const authStatus = useAuth((s) => s.status)
  // GitHub 加速代理存在服务端而不是设置里：与商店页同一口径现读一次
  const [githubProxy, setGithubProxy] = useState('')
  // 插件列表是按**服务器**加载的：记住已经拉到哪一台，同一台不重复拉
  // （从前每次切到扩展面都会并发打三个接口）。换服务器时 baseUrl 变 → 自动重拉。
  const loadedFor = usePlugins((s) => s.loadedFor)
  const loading = storeLoading || (authStatus === 'booting' && active)
  const error = authStatus === 'unauthenticated' && !client ? '尚未连接服务器' : storeError

  useEffect(() => {
    if (!client) {
      setGithubProxy('')
      return
    }
    let alive = true
    getGithubProxy(client)
      .then((proxy) => {
        if (alive) setGithubProxy(proxy)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [client])

  const load = useCallback(async () => {
    if (!useAuth.getState().client) return
    try {
      await usePlugins.getState().load()
    } catch {
      // store 已保存 error，界面据此渲染重试入口
    }
  }, [])
  useEffect(() => {
    if (active && client && loadedFor !== (baseUrl ?? '')) void load()
  }, [active, client, baseUrl, loadedFor, load])

  // 进入扩展面后主动扫一次订阅源：社区源插件包里没有 updateUrl，单插件检查永远查不到，
  // 只有注册表自带的 has_update 能发现它们。后端有 5 分钟缓存，同一台服务器不重复扫；
  // 列表本身还没就绪时不发（那时拿不到已装插件去对号）。
  useEffect(() => {
    if (!active || !client || !loadedFor || loadedFor !== (baseUrl ?? '')) return
    if (updatesLoadedFor === (baseUrl ?? '') || updatesLoading) return
    void usePluginUpdates.getState().refreshRegistryUpdates(client, usePlugins.getState().plugins, {
      githubProxy
    })
  }, [active, client, baseUrl, loadedFor, updatesLoadedFor, updatesLoading, githubProxy])

  const toExt = useCallback(
    (p: JSPlugin): InstalledExt =>
      pluginToInstalledExt(p, {
        pinned: keepAlive.includes(p.entryPath),
        showInNav: visiblePaths.has(p.entryPath),
        update: updates[p.id]?.version
      }),
    [keepAlive, visiblePaths, updates]
  )
  // 管理页用全量（停用项留在那里才能重新启用）；入口位只用可展示的那一份
  const exts = useMemo(() => plugins.map(toExt), [plugins, toExt])
  const navExts = useMemo(() => displayable.map(toExt), [displayable, toExt])
  // 导航栏可选入口是否已满（曲库 + active 插件 ≤ 10，与服务端 tab-config 同一口径）：
  // 满了且当前未显示的开关置灰 —— 不置灰的话用户点了才吃 400
  const navFull = useMemo(
    () => (tabConfig ? tabSlotsFull(tabConfig, plugins) : false),
    [tabConfig, plugins]
  )

  const pluginById = (id: string) => plugins.find((p) => String(p.id) === id) ?? null
  // 已选中的扩展后来被停用：退回管理页，别让停用插件的页面继续挂在画布上
  const disabledIds = useMemo(
    () => new Set(plugins.filter((p) => p.status === 'inactive').map((p) => String(p.id))),
    [plugins]
  )
  useEffect(() => {
    if (sel !== 'manage' && disabledIds.has(sel)) {
      setSel('manage')
      setSelFrom('manage')
    }
  }, [sel, disabledIds])
  // 画布只服务真插件：mountedId 可能指向已被卸载的那一项（列表没同步刷新），此时给兜底提示
  const mountedPlugin = mountedId ? pluginById(mountedId) : null
  // 挂着的那一个变得不可用了（停用 / 运行异常 / 卸载）：卸掉画布，
  // 别让一个已经进不去的页面继续留在后台（它还在跑 JS，甚至还在出声）
  useEffect(() => {
    if (!mountedId) return
    const plugin = plugins.find((item) => String(item.id) === mountedId)
    if (!plugin || plugin.status !== 'active') setMountedId(null)
  }, [mountedId, plugins])
  const onToggle = (id: string, enabled: boolean) => {
    const p = pluginById(id)
    if (p) togglePlugin(p, enabled)
  }
  const onToggleNav = (id: string) => {
    const p = pluginById(id)
    if (!p) return
    void usePlugins
      .getState()
      .setTabVisible(p, !isTabVisible(tabConfig, p.entryPath))
      .catch((e: unknown) =>
        toast('导航栏设置保存失败', 'error', e instanceof Error ? e.message : undefined)
      )
  }
  const onTogglePin = (id: string) => {
    const p = pluginById(id)
    if (!p) return
    void usePlugins
      .getState()
      .setKeepAlive(p.entryPath, !keepAlive.includes(p.entryPath))
      .catch((e: unknown) =>
        toast('常驻设置失败', 'error', e instanceof Error ? e.message : undefined)
      )
  }
  const onMove = (from: number, to: number) => {
    const next = plugins.map((p) => p.entryPath)
    const [moved] = next.splice(from, 1)
    if (!moved) return
    next.splice(to, 0, moved)
    void usePlugins
      .getState()
      .setOrder(next)
      .catch((e: unknown) =>
        toast('排序保存失败', 'error', e instanceof Error ? e.message : undefined)
      )
  }
  /**
   * 按更新来源分派升级。
   *
   * ★ 社区源 / GitHub 发现必须走 /jsplugins/registry/install：后端在 entry_path + 身份
   *   一致时自动走更新并热重载；插件自带 updateUrl 才用原生 /jsplugins/{id}/update。
   */
  const installUpdate = async (
    api: ApiClient,
    p: JSPlugin,
    info: PluginUpdateInfo | undefined
  ): Promise<string> => {
    if (!info || info.source === 'self') {
      const updated = await updatePlugin(api, p.id)
      usePlugins.getState().applyUpdated(updated)
      return updated.version
    }
    const res = await installFromRegistry(api, {
      downloadUrl: info.downloadUrl ?? '',
      sourceUrl: info.sourceUrl ?? '',
      githubProxy: info.source === 'github' ? (info.githubProxy ?? githubProxy) : undefined
    })
    if (res.failed > 0 || res.success === 0) {
      throw new Error(res.message || res.results[0]?.error || '安装失败')
    }
    if (info.source === 'github' && info.githubRepoId != null) {
      await patchSettings({
        githubInstalls: {
          ...useSettings.getState().settings.githubInstalls,
          [p.entryPath]: { repositoryId: info.githubRepoId, version: info.version }
        }
      })
    }
    // 从商店通道装进来的版本先让 store 刷新，详情/入口上的版本号才不会停在旧值
    await load()
    return info.version
  }

  const onCheckUpdate = (id: string) => {
    const p = pluginById(id)
    const api = useAuth.getState().client
    if (!p || !api) return
    const check = async () => {
      if (p.updateUrl) {
        const res = await checkPluginUpdate(api, p.id)
        if (res.hasUpdate) {
          // applySelfUpdate 以本机版本复核远端版本：后端说有更新但版本对不上时不入表，
          // 文案落回「已是最新版」，不能弹「有新版 v(与本机相同的版本号)」。
          const applied = usePluginUpdates
            .getState()
            .applySelfUpdate(p.id, res.remoteVersion, p.version)
          toast(applied ? `「${p.name}」有新版 v${res.remoteVersion}` : `「${p.name}」已是最新版`)
        } else {
          toast(`「${p.name}」已是最新版`)
        }
        return
      }
      // 社区源 / GitHub 发现的包里通常没有 updateUrl：注册表按版本号比较的 has_update
      // 才是权威判据（与商店同一份数据）
      await usePluginUpdates
        .getState()
        .refreshRegistryUpdates(api, usePlugins.getState().plugins, { force: true, githubProxy })
      const info = usePluginUpdates.getState().updates[p.id]
      if (info) toast(`「${p.name}」有新版 v${info.version}`)
      else toast(`「${p.name}」已是最新版`)
    }
    void check().catch((e: unknown) =>
      toast('检查更新失败', 'error', e instanceof Error ? e.message : undefined)
    )
  }

  const onUpdate = (id: string) => {
    const p = pluginById(id)
    const api = useAuth.getState().client
    if (!p || !api) return
    const info = usePluginUpdates.getState().updates[p.id]
    void installUpdate(api, p, info)
      .then((version) => {
        usePluginUpdates.getState().clearUpdate(p.id)
        toast(`「${p.name}」已更新至 v${version}`, 'success')
      })
      .catch((e: unknown) => toast('更新失败', 'error', e instanceof Error ? e.message : undefined))
  }

  const onUpdateAll = () => {
    const api = useAuth.getState().client
    if (!api) return
    const pending = Object.entries(usePluginUpdates.getState().updates)
    if (!pending.length) return
    const run = async () => {
      let done = 0
      // 串行安装：会写磁盘与插件目录，并发容易互相踩
      for (const [key, info] of pending) {
        const p = pluginById(key)
        if (!p) continue
        await installUpdate(api, p, info)
        usePluginUpdates.getState().clearUpdate(p.id)
        done += 1
      }
      toast(`已更新 ${done} 个扩展`, 'success')
    }
    void run().catch((e: unknown) =>
      toast('批量更新失败', 'error', e instanceof Error ? e.message : undefined)
    )
  }
  const onUninstall = (id: string) => {
    const p = pluginById(id)
    if (!p) return
    // 确认已在 ExtensionsManage 里问过，这里直接执行（plugin-actions.uninstallPlugin
    // 自带一次确认，不能再用，否则用户被问两遍）
    void usePlugins
      .getState()
      .remove(p.id)
      .then(
        () => toast(`已卸载「${p.name}」`, 'success'),
        (e: unknown) => toast('卸载失败', 'error', e instanceof Error ? e.message : undefined)
      )
  }
  const onUpload = (file: File) => {
    const api = useAuth.getState().client
    if (!api) return
    void uploadPlugin(api, file)
      .then((res) => {
        if (res.success > 0) toast(`已安装 ${res.success} 个扩展包`, 'success')
        if (res.failed > 0)
          toast(
            `${res.failed} 个扩展包安装失败`,
            'error',
            res.results.find((r) => !r.success)?.error
          )
        return load()
      })
      .catch((e: unknown) => toast('上传失败', 'error', e instanceof Error ? e.message : undefined))
  }
  const onCleanup = () => {
    const api = useAuth.getState().client
    if (!api) return
    void cleanupPluginStorage(api)
      .then((res) => toast(res.message || `已清理 ${res.cleaned} 个残留`, 'success'))
      .catch((e: unknown) => toast('清理失败', 'error', e instanceof Error ? e.message : undefined))
  }

  // 标题栏能放下几个 tab：null = 尚未量测（layout effect 里量，首帧不闪）；
  // tab 全量渲染、超出 fitCount 的只 visibility 藏显——宽度不随 fitCount 变化，量测不震荡
  const [fitCount, setFitCount] = useState<number | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const tabsRef = useRef<HTMLDivElement | null>(null)
  const ovBtnRef = useRef<HTMLButtonElement | null>(null)

  // tab 候选：只有「启用（非禁用/非异常）」且「显示在导航栏」打开（= 在服务端
  // tab-config 的 plugin_tabs 里）的才进标题栏。按 navRank 排优先级，同级保持已装顺序
  // （sort 稳定）。★ 顺序刻意不取 plugin_tabs 的条目顺序：标题栏排序已在 plugin-order
  // 里由用户拖出来，两套顺序源迟早对不上 —— 这是与上游（底部导航按配置顺序）有意的差异
  const tabExts = useMemo(
    () =>
      navExts
        .filter((e) => e.status === 'active' && e.showInNav !== false)
        .sort((a, b) => navRank(a) - navRank(b)),
    [navExts]
  )
  const visibleIds = useMemo(
    () => new Set((fitCount == null ? tabExts : tabExts.slice(0, fitCount)).map((e) => e.id)),
    [tabExts, fitCount]
  )
  // 折叠菜单的扩展区：没勾「显示在导航栏」的 + 勾了但标题栏放不下的，同样按 navRank 排
  const menuExts = useMemo(
    () => navExts.filter((e) => !visibleIds.has(e.id)).sort((a, b) => navRank(a) - navRank(b)),
    [navExts, visibleIds]
  )

  /** 量 tab 带能放几个：容器可用宽逐个累加 tab 宽 + 间距，第一个塞不下的开始全部收纳。
   *  只 break 不跳选——低优先级 tab 不能插队到高优先级前面（收纳顺序跟随显示优先级） */
  const measureFit = useCallback(() => {
    const wrap = tabsRef.current
    if (!wrap) return
    const tabs = Array.from(wrap.querySelectorAll<HTMLElement>('[data-tab]'))
    if (tabs.length === 0) {
      setFitCount(0)
      return
    }
    const avail = wrap.clientWidth - TAB_EDGE_PAD
    let sum = 0
    let n = 0
    for (const t of tabs) {
      const w = t.offsetWidth + (n > 0 ? TAB_GAP : 0)
      if (sum + w > avail) break
      sum += w
      n += 1
    }
    setFitCount(n)
  }, [])

  // tab 带尺寸变化（窗体缩放）或候选集变化（开关「显示在导航栏」）都重测；
  // useLayoutEffect 保证量测发生在首帧绘制前，看不到超宽的中间态
  useLayoutEffect(() => {
    measureFit()
    const wrap = tabsRef.current
    if (!wrap || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measureFit)
    ro.observe(wrap)
    return () => ro.disconnect()
  }, [measureFit, tabExts])

  const fitOverflowMenu = useCallback(() => {
    const menu = menuRef.current
    if (!menu) return
    const win = menu.closest('.win') as HTMLElement | null
    if (!win) return
    const h = win.getBoundingClientRect().height
    if (h) menu.style.maxHeight = Math.round(h * 0.8) + 'px'
  }, [])

  useEffect(() => {
    fitOverflowMenu()
    window.addEventListener('resize', fitOverflowMenu)
    return () => window.removeEventListener('resize', fitOverflowMenu)
  }, [fitOverflowMenu])

  const toggleMenu = () => {
    fitOverflowMenu()
    setMenuOpen((v) => !v)
  }

  // 菜单开着时点其它任意区域就收回：pointerdown 捕获阶段监听。落点在菜单内交给
  // 菜单项自己的 onClick；在 ⋯ 按钮上则跳过——按钮 click 自己 toggle，避免二次翻转。
  //
  // ★ 点到 <webview> 里的那一击，document 收不到 pointerdown（guest 在独立进程）。
  //   实测（Electron 44 + CDP 真实鼠标事件）：宿主文档只能收到 <webview> 的 focus
  //   （不冒泡，必须捕获阶段才接得住）与 window 的 blur。guest 被点中时两条都会来，
  //   所以都拿来当「点了别处」的信号——否则菜单悬在插件页上方，点页面关不掉它。
  //   window blur 顺带覆盖「切去别的应用窗口」，也是外点应有之义。
  useEffect(() => {
    if (!menuOpen) return
    const onDocDown = (ev: PointerEvent) => {
      const t = ev.target as Node
      if (menuRef.current?.contains(t)) return
      if (ovBtnRef.current?.contains(t)) return
      setMenuOpen(false)
    }
    const onDocFocus = (ev: FocusEvent) => {
      if ((ev.target as HTMLElement)?.tagName === 'WEBVIEW') setMenuOpen(false)
    }
    const onWinBlur = () => setMenuOpen(false)
    document.addEventListener('pointerdown', onDocDown, true)
    document.addEventListener('focus', onDocFocus, true)
    window.addEventListener('blur', onWinBlur)
    return () => {
      document.removeEventListener('pointerdown', onDocDown, true)
      document.removeEventListener('focus', onDocFocus, true)
      window.removeEventListener('blur', onWinBlur)
    }
  }, [menuOpen])

  return (
    // ★ 原型这里自己画的是整张 .win 卡片（设计稿里一屏一个窗体）；
    //   真实应用外面已经有一层 .win，所以只留「铺满内容面」的职责。
    <div className="bg-surface flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="win-topbar titlebar items-center bg-surface border-line border-b flex gap-3.5 h-11 relative px-3.5 py-0">
        {/* 锁形与 segment 都是顶栏 flex 行的直接子元素（别再套一层 flex，
            原因见 ui/BrandLockup.tsx：包裹层的小数高度会让 LOGO 少 1px） */}
        <BrandLockup />
        {/* 形态切换：标题栏左侧 */}
        <div className="segment [&_button.active]:bg-surface [&_button.active]:text-accent [&_button.active]:font-semibold [&_button.active]:shadow-[0_1px_3px_rgba(0,0,0,.08)] [&_button:not(.active):hover]:text-accent [&_button]:text-ink-3 [&_button]:text-ui [&_button]:px-2.5 [&_button]:py-[3px] [&_button]:rounded-ctl [&_button]:whitespace-nowrap flex-none items-center bg-surface-2 border-line border-solid border flex gap-0.5 p-0.5 rounded-ctl">
          <button onClick={() => onGotoNormal?.()}>← 音乐</button>
          <button className="active">扩展</button>
        </div>
        {/* 扩展管理入口 + 扩展 tab 带：同组呈现（gap-1），紧跟 segment 右侧。
            管理入口用与其他扩展 tab 同款的 NAV_TAB（18px 图标盒 + 名称）；
            不挂 data-tab，不参与溢出收纳量测，始终可见 */}
        <div className="flex min-w-0 flex-1 items-center gap-1">
          <Tooltip content="扩展管理">
            <button
              className={`${NAV_TAB}${manageTabActive ? ' active' : ''}`}
              aria-label="扩展管理"
              onClick={() => {
                setMenuOpen(false)
                selectManage()
              }}
            >
              <span className="bg-surface-2 flex-none grid h-[18px] w-[18px] place-items-center rounded-ctl text-ink-2">
                <Icon name="i-puzzle" className="h-[18px] w-[18px]" />
              </span>
              <span className="truncate">扩展管理</span>
            </button>
          </Tooltip>
          {/* 扩展 tab 带：勾了「显示在导航栏」的扩展直接进标题栏（含图标），按
              常驻 > 运行中 > 异常/停用排优先级；放不下的从队尾整体收进右侧折叠菜单。
              tab 全量渲染、超出 fitCount 的只 visibility 藏显——布局宽度不随 fitCount
              变化，ResizeObserver 重测不会震荡 */}
          <div
            ref={tabsRef}
            className="tab-strip flex min-w-0 flex-1 items-center gap-1 overflow-hidden"
          >
            {tabExts.map((e, i) => (
              <Tooltip key={e.id} content={`${e.name} · v${e.version} · ${STATUS_TIP[e.status]}`}>
                <button
                  data-tab
                  className={`${NAV_TAB}${extTabActive(e.id) ? ' active' : ''}`}
                  style={fitCount != null && i >= fitCount ? { visibility: 'hidden' } : undefined}
                  onClick={() => selectExt(e.id, 'topbar')}
                >
                  <ExtIcon icon={e.icon} source="installed" name={e.name} tone={e.tone} size={18} />
                  <span className="truncate">{e.name}</span>
                </button>
              </Tooltip>
            ))}
          </div>
        </div>
        {/* 更多按钮：ghost 三横（i-menu），无底无边框；规格沿用音乐模式 icon 钮
            （26×26、rounded-md、15px 图标、hover surface-2 + ink），间距吃顶栏原生 gap-3.5 */}
        <div className="overflow-wrap relative">
          <Tooltip content="更多扩展">
            <button
              ref={ovBtnRef}
              className="overflow-btn flex h-6.5 w-6.5 items-center justify-center rounded-md text-ink-2 hover:bg-surface-2 hover:text-ink"
              onClick={(e) => {
                e.stopPropagation()
                toggleMenu()
              }}
            >
              <Icon name="i-menu" className="h-[15px] w-[15px]" />
            </button>
          </Tooltip>
          {/* 折叠菜单：只收标题栏放不下的扩展（图标 + 名称）；扩展管理入口已提升为
              segment 右侧的独立图标按钮 */}
          <div
            ref={menuRef}
            className="overflow-menu bg-surface border-line border-solid border flex flex-col p-2.5 absolute rounded-menu right-0 shadow-[var(--shadow)] top-8.5 w-[250px] z-20"
            style={{ display: menuOpen ? undefined : 'none' }}
          >
            <div className="plug-list flex flex-1 flex-col gap-0.5 min-h-0 overflow-x-hidden overflow-y-auto [&::-webkit-scrollbar-button]:hidden [&::-webkit-scrollbar-button]:h-0 [&::-webkit-scrollbar-button]:w-0 [&::-webkit-scrollbar-thumb]:bg-line [&::-webkit-scrollbar-thumb]:rounded-ctl [&::-webkit-scrollbar]:w-[5px]">
              {menuExts.map((e) => (
                <Tooltip key={e.id} content={`${e.name} · v${e.version} · ${STATUS_TIP[e.status]}`}>
                  <button
                    className={`${MENU_ROW}${extTabActive(e.id) ? ' active' : ''}`}
                    onClick={() => {
                      setMenuOpen(false)
                      selectExt(e.id, 'topbar')
                    }}
                  >
                    <ExtIcon
                      icon={e.icon}
                      source="installed"
                      name={e.name}
                      tone={e.tone}
                      size={18}
                    />
                    <span className="min-w-0 flex-1 truncate">{e.name}</span>
                  </button>
                </Tooltip>
              ))}
              {menuExts.length === 0 ? (
                <div className="text-ink-3 px-1.5 py-2 text-label">扩展都已显示在标题栏</div>
              ) : null}
            </div>
          </div>
        </div>
        {/* 扩展模式：搜索栏 / 换肤 / 设置 / 迷你播放器均不显示，顶栏只留扩展 tab 带 + 窗口按钮 */}
        <WindowControls />
      </div>
      <ServerCompatBanner />
      {/* 内容主体：侧栏沿用音乐模式 Sidebar 规格（150px / surface-2 / 右描边），随来源显隐——
          管理页恒显示；标题栏 tab / 折叠菜单选中插件时收起，画布占满标题栏下方全部区域；
          侧栏选中时保留，画布只在右侧。标题栏 tab 与侧栏共用 exts 受控数据。
          高度与音乐模式窗体对齐：音乐 = 顶栏 44 + 内容 430 + 播放条 57（ctrl-row 56 +
          border-t 1）= 531；扩展模式没有播放条，430 + 57 并入内容区（487），不跳变 */}
      <div className="flex min-h-0 flex-1">
        {showSidebar ? (
          <aside className="ext-sidebar bg-surface-2 border-line border-r flex flex-none flex-col gap-0.5 overflow-hidden pb-2.5 pt-3 px-2.5 w-[150px]">
            <button
              className={`nav-item ${SIDE_NAV}${sel === 'manage' ? ' active' : ''}`}
              data-ext-pane="manage"
              onClick={selectManage}
            >
              <Icon name="i-puzzle" />
              扩展管理
            </button>
            <div className="bg-line flex-none h-[1px] mb-0 mt-2 mx-[9px]"></div>
            <div className="side-group items-center text-ink-3 flex flex-none text-label gap-1.5 justify-between tracking-[.5px] pb-[5px] pl-[9px] pr-1 pt-[11px]">
              <span>可打开扩展</span>
              <span className="text-ink-3 opacity-70">{navExts.length}</span>
            </div>
            <div className="side-list [&::-webkit-scrollbar-button]:hidden [&::-webkit-scrollbar-button]:h-0 [&::-webkit-scrollbar-button]:w-0 [&::-webkit-scrollbar-thumb]:bg-clip-padding-box [&::-webkit-scrollbar-thumb]:bg-transparent [&::-webkit-scrollbar-thumb]:border-transparent [&::-webkit-scrollbar-thumb]:border-solid [&::-webkit-scrollbar-thumb]:border-0.5 [&::-webkit-scrollbar-thumb]:duration-200 [&::-webkit-scrollbar-thumb]:rounded [&::-webkit-scrollbar-thumb]:transition-[background] [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar]:w-[7px] flex flex-1 flex-col gap-0.5 hover:[&::-webkit-scrollbar-thumb]:bg-[rgba(120,115,140,.34)] hover:[&::-webkit-scrollbar-track]:bg-[rgba(120,115,140,.08)] -mr-2.5 min-h-0 overflow-x-hidden overflow-y-auto pr-0 [scrollbar-color:transparent_transparent] [scrollbar-width:thin]">
              {navExts.map((e) => (
                <Tooltip key={e.id} content={`${e.name} · v${e.version} · ${STATUS_TIP[e.status]}`}>
                  <button
                    className={`nav-item ${SIDE_NAV} w-full text-left${sel === e.id ? ' active' : ''}`}
                    data-ext-pane={e.id}
                    onClick={() => selectExt(e.id, 'sidebar')}
                  >
                    <ExtIcon
                      icon={e.icon}
                      source="installed"
                      name={e.name}
                      tone={e.tone}
                      size={18}
                    />
                    <span className="min-w-0 flex-1 truncate">{e.name}</span>
                    <ExtStatusDot status={e.status} entryPath={e.entryPath} />
                  </button>
                </Tooltip>
              ))}
            </div>
          </aside>
        ) : null}
        {/*
          ★ 管理页与画布**两块都常驻**，只换显隐（同原生面 7 个页面槽的做法）。
            从前这里是三元条件渲染，点一下「扩展管理」就把 <webview> 卸载掉 —— 扩展页 HTML
            是 no-cache，再点回来就是一次完整冷启动（后端 QuickJS 懒加载 100–500ms + Lynx
            web-core 异步创建）。现在切回去只是 display 切换，页面状态、滚动位置全在。
          ★ 隐藏一方必须带 `data-hidden="true"`（.page-keep 那条 display:none）与 `inert`：
            e2e 的 vis() 只认这两个判据（不认 display:none），否则 pluginWebviews 会数出两个。
        */}
        <div
          className="page-keep flex min-w-0 flex-1 flex-col overflow-hidden px-4 pb-[6px]"
          data-hidden={sel !== 'manage' ? 'true' : undefined}
          inert={sel !== 'manage'}
        >
          <ExtensionsPane
            view={view ?? 'manage'}
            onView={onView ?? (() => {})}
            exts={exts}
            loading={loading}
            error={error}
            navFull={navFull}
            onToggle={onToggle}
            onToggleNav={onToggleNav}
            onTogglePin={onTogglePin}
            onMove={onMove}
            onCheckUpdate={onCheckUpdate}
            onUpdate={onUpdate}
            onUpdateAll={onUpdateAll}
            onUninstall={onUninstall}
            onUpload={onUpload}
            onRefresh={() => {
              void load().then(() => {
                const api = useAuth.getState().client
                if (api) {
                  void usePluginUpdates
                    .getState()
                    .refreshRegistryUpdates(api, usePlugins.getState().plugins, {
                      force: true,
                      githubProxy
                    })
                }
              })
            }}
            onCleanup={onCleanup}
          />
        </div>
        <div
          className="page-keep min-w-0 flex-1"
          data-hidden={sel === 'manage' ? 'true' : undefined}
          inert={sel === 'manage'}
          style={{
            // 插件页铺满整个内容区，不额外留 padding；只有「插件不可用」的空态才留边距
            padding: mountedPlugin ? 0 : '18px 18px 20px',
            background: 'var(--color-surface-2)'
          }}
        >
          {mountedPlugin ? (
            /*
             * key = 真正决定「要不要换页」的四样：换插件、插件升版、换服务器。
             * 主题与 token 不在这里 —— 它们各自走推送 / 注入，见 PluginWebView 里的说明。
             */
            <PluginWebView
              key={`${mountedPlugin.entryPath}|${mountedPlugin.version}|${mountedPlugin.updatedAt ?? ''}|${baseUrl ?? ''}`}
              plugin={mountedPlugin}
            />
          ) : (
            <div className="border-line text-ink-3 grid h-full min-h-[430px] place-items-center rounded-lg border border-dashed text-ui">
              插件不可用，请回扩展管理重新安装
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
