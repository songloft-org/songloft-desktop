/**
 * JS 插件（扩展）的数据模型与排序规则。
 *
 * 插件本体装在**后端**（QuickJS 沙箱 + 磁盘目录），桌面端只是遥控器：列表 / 安装 /
 * 启用 / 卸载都走 HTTP，本地不存插件二进制。「谁出现在导航栏、谁排在前面」同样是
 * 服务端的设置项（`/settings/tab-config` 的 `plugin_tabs`、`/settings/plugin-order`），
 * 本文件只做模型与纯规则，不持有任何状态。
 *
 * 与 shared/lyric.ts 同规格：纯代码、无副作用、不 import electron。所以两侧都能用，
 * 也能直接单测（见 plugin.test.ts）。
 */

/**
 * 后端 `status` 三态。
 *
 * `error` 不是「插件坏了」，而是「后端正在指数退避自愈」—— 界面不该把它当失败处理，
 * 但按上游语义它确实不出现在入口位上（见 isDisplayable）。
 */
export type PluginStatus = 'active' | 'inactive' | 'error'

/**
 * 扩展页专用的 session partition。
 *
 * ★ 必须**独立于 defaultSession**。主进程会给 defaultSession 挂
 *   `webRequest.onHeadersReceived` 注入应用自己的 CSP（那是**改写整个会话**的），
 *   而扩展页的 HTML 也是从这台服务器上取回来的 —— 不隔离的话，插件页会被套上
 *   `script-src 'self'` 这类宿主限制，表现是插件莫名其妙地坏掉，且没有任何报错。
 *
 * `persist:` 前缀让它落盘：插件页靠 localStorage 记住后端注入的 access_token，
 * 内存会话会在窗口重开时把它丢掉。
 */
export const PLUGIN_PARTITION = 'persist:songloft-extensions'

/**
 * 后端 `GET /api/v1/jsplugins` 里单条插件的原始形状。
 *
 * 字段名是 snake_case，与 models.JSPlugin 的 json tag 一一对应。刻意留着这份「线格式」
 * 类型：转换集中在一个函数里，字段名只在这里出现一次，将来后端加字段不会散落到各处。
 */
export interface PluginWire {
  id?: number | string | null
  name?: string | null
  version?: string | null
  description?: string | null
  author?: string | null
  homepage?: string | null
  license?: string | null
  entry_path?: string | null
  main?: string | null
  min_host_version?: string | null
  permissions?: string[] | null
  icon?: string | null
  update_url?: string | null
  download_url?: string | null
  render_engine?: string | null
  status?: string | null
  zip_hash?: string | null
  entry_hash?: string | null
  file_path?: string | null
  created_at?: string | null
  updated_at?: string | null
}

/** 渲染层使用的插件模型（camelCase） */
export interface JSPlugin {
  id: number
  name: string
  version: string
  description: string
  author: string
  homepage: string
  license: string
  /** 路由前缀，如 `myplugin`。排序键就是它（不是 id） */
  entryPath: string
  main: string
  minHostVersion: string
  permissions: string[]
  /**
   * 相对插件 `static/` 目录的图标文件名。
   *
   * 后端在返回列表时已经把 manifest 里声明的名字解析成**磁盘上真实存在**的那个
   * （带 content hash 指纹的也认），所以这里拿到的是可直接拼 URL 的名字；空串表示没有。
   *
   * ★ 只有**列表 / 详情**（`GET /jsplugins`、`GET /jsplugins/{id}`）保证是解析过的：
   *   启用 / 停用（以及更新）的响应里是数据库里那份**原始**值。改动插件对象时别拿它
   *   覆盖本机这份，否则图标会退回兜底图 —— 收口处见 `state/usePlugins.setEnabled`。
   */
  icon: string
  updateUrl: string
  downloadUrl: string
  /** 渲染引擎：`webview` / `lynx` / 空串（跟随宿主默认） */
  renderEngine: string
  status: PluginStatus
  filePath: string
  createdAt: string
  updatedAt: string
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function toStatus(value: unknown): PluginStatus {
  return value === 'active' || value === 'error' ? value : 'inactive'
}

function toId(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

/** 线格式 → 渲染层模型。所有「可能缺字段」的处理只在这里做一次 */
export function toPlugin(wire: PluginWire): JSPlugin {
  return {
    id: toId(wire.id),
    name: text(wire.name),
    version: text(wire.version),
    description: text(wire.description),
    author: text(wire.author),
    homepage: text(wire.homepage),
    license: text(wire.license),
    entryPath: text(wire.entry_path),
    main: text(wire.main),
    minHostVersion: text(wire.min_host_version),
    permissions: Array.isArray(wire.permissions) ? wire.permissions.filter(Boolean) : [],
    icon: text(wire.icon),
    updateUrl: text(wire.update_url),
    downloadUrl: text(wire.download_url),
    renderEngine: text(wire.render_engine),
    status: toStatus(wire.status),
    filePath: text(wire.file_path),
    createdAt: text(wire.created_at),
    updatedAt: text(wire.updated_at)
  }
}

/** 列表接口可能整体缺 `plugins`，统一在这里兜底，调用方不必写 `?? []` */
export function toPluginList(wires: PluginWire[] | null | undefined): JSPlugin[] {
  return (wires ?? []).map(toPlugin)
}

/** 展示名。后端允许 name 为空，这时退回 entryPath，再不行才是 id */
export function pluginDisplayName(plugin: JSPlugin): string {
  return plugin.name || plugin.entryPath || `插件 #${plugin.id}`
}

/**
 * 是否出现在扩展入口位上。
 *
 * 与上游 ActiveDestinations.compute 的过滤条件一致：**启用**且**有 entryPath**。
 * 停用与 error 都不出现（停用是用户的选择；error 是后端正在自愈，此时入口点进去
 * 也是 503）。它们仍然留在扩展管理页里，用户能看见并处理。
 */
export function isDisplayable(plugin: JSPlugin): boolean {
  return plugin.status === 'active' && plugin.entryPath.length > 0
}

/**
 * 插件是否声明了 Lynx 渲染引擎。
 *
 * ★ 这里只认后端下发的 `render_engine === 'lynx'`，不猜文件：插件包里有没有
 *   `main.web.bundle` 是构建期的事，宿主没有清单以外的可靠判据。
 *
 * Electron 是「非 Lynx 客户端」：它不加载 `.lynx.bundle`，而是打开插件自带的
 * WebView 回退页（`static/index.html`），由后端注入的 web-core 渲染 `.web.bundle`。
 * 宿主侧据此标记画布并启用与原 renderer 对齐的桥接（见 renderer/lib/plugin-host-bridge）。
 */
export function isLynxPlugin(plugin: JSPlugin): boolean {
  return plugin.renderEngine === 'lynx'
}

/**
 * 这一条插件「进不去」的原因。
 *
 * 只对进不去的说；能进的那一档由 pluginTipText 说另一句。
 *
 * ★ 分三种说法而不是一律「暂不可用」：这三种的**下一步**完全不同 —— 停用的去按开关、
 * 运行异常的等后端自愈、没有入口的是这个包本身的问题。含糊过去，用户会拿着同一种办法
 * 去试一件根本不成立的事。
 */
export function pluginBlockedReason(plugin: JSPlugin): string {
  if (plugin.status === 'error') return '运行异常，暂时打不开（后端在重试）'
  if (plugin.status !== 'active') return '已停用，启用后就能打开'
  return '这个扩展没有页面入口'
}

/**
 * 悬停插件管理页里那一行时给人的**一整份**信息（多行文本，一行一个字段）。
 *
 * 为什么要有它：那一行是列表，名字与描述都可能被截断（描述最多两行），光看行里认不全。
 * 于是把「这一行装不下的」和「这一行压根没显示的」一起交代掉。
 *
 * ★ 返回纯文本而不是 JSX：提示层是**字符串**属性驱动的（见 components/Tooltip.tsx 的
 *   data-tip），只认文本。多行靠 `\n`，样式那边用 white-space: pre-line 保留换行。
 * ★ 空字段整行不出现，不留「作者 」这种半截；顺序固定，便于扫读时形成肌肉记忆。
 */
export function pluginTipText(plugin: JSPlugin): string {
  const version = plugin.version ? `v${plugin.version}` : ''
  const credit = [
    plugin.author ? `作者 ${plugin.author}` : '',
    plugin.license ? `许可 ${plugin.license}` : ''
  ]
    .filter(Boolean)
    .join(' · ')

  const lines = [
    [pluginDisplayName(plugin), version].filter(Boolean).join(' · '),
    credit,
    isDisplayable(plugin) ? '点名字进它的页面' : pluginBlockedReason(plugin),
    plugin.description,
    plugin.homepage ? `主页 ${plugin.homepage}` : ''
  ]
  return lines.filter(Boolean).join('\n')
}

/**
 * 按持久化的 entryPath 顺序重排。
 *
 * 四条语义照搬上游 plugin_order.dart（后端 `plugin_order` 存的正是这份列表）：
 *   1. `order` 为空 → 原样返回（等价于沿用后端给出的默认顺序）；
 *   2. 排序键是 **entryPath**，不是 id；
 *   3. `order` 里已不存在的 entryPath 跳过（卸载竞态兜底），重复的只取首个匹配；
 *   4. 未列入 `order` 的插件按原相对顺序追加到末尾 —— **新装插件默认落尾**。
 *
 * 返回新数组、不改入参：它是给 React 当派生值用的，原地排序会让 memo 失效。
 */
export function applyPluginOrder(plugins: JSPlugin[], order: string[]): JSPlugin[] {
  if (order.length === 0) return [...plugins]

  const byEntry = new Map<string, JSPlugin>()
  for (const plugin of plugins) {
    if (!plugin.entryPath) continue
    if (!byEntry.has(plugin.entryPath)) byEntry.set(plugin.entryPath, plugin)
  }

  const result: JSPlugin[] = []
  const used = new Set<string>()
  for (const entry of order) {
    if (used.has(entry)) continue
    const plugin = byEntry.get(entry)
    if (!plugin) continue
    result.push(plugin)
    used.add(entry)
  }

  for (const plugin of plugins) {
    if (!plugin.entryPath || used.has(plugin.entryPath)) continue
    result.push(plugin)
    used.add(plugin.entryPath)
  }

  return result
}

/** 把一份插件列表收敛成排序用的 entryPath 序列（写回 plugin-order 时用） */
export function entryPathsOf(plugins: JSPlugin[]): string[] {
  return plugins.map((plugin) => plugin.entryPath).filter(Boolean)
}

/** 图标在后端上的相对路径（相对服务器根）。静态路由无需认证，故不带 token */
export function pluginIconPath(plugin: JSPlugin): string {
  if (!plugin.icon || !plugin.entryPath) return ''
  return `/api/v1/jsplugin/${plugin.entryPath}/static/${plugin.icon}`
}

/**
 * 没有图标时按名字派生的兜底色相（0–359）。
 *
 * 用名字而不是 id：卸载重装、或者两台设备上同一个插件，颜色应当一致。
 */
export function pluginFallbackHue(seed: string): number {
  let hash = 0
  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash * 31 + seed.charCodeAt(index)) % 360
  }
  return hash
}

/* ─────────────────── 导航栏 Tab 配置（服务端 tab_config）─────────────────── */

/**
 * `plugin_tabs` 里的单条：**出现在导航栏 = 这一条存在**。
 *
 * 字段名与后端 `pluginTabEntry` 一一对应（camelCase 那份才是渲染层用的）。
 * `name` 是服务端要求非空的展示名快照 —— 它不作为界面文案源（那边用插件列表里的
 * 最新名字），只在写回时按后端要求带上一份。
 */
export interface PluginTabEntry {
  pluginId: number
  entryPath: string
  name: string
}

/**
 * 导航栏 Tab 配置（服务端 `/settings/tab-config`）。
 *
 * ★ `showLibrary` / `showPlaylists` 桌面端**不展示也不拥有**：本仓库没有底部导航栏，
 *   这两项属于 Flutter / Web 端。写回时必须原样带回（服务端是整份覆盖写），
 *   所以它们只在这里做「透明传递」。
 * ★ 与上游一致：`pluginTabs` 为空 = 所有插件都不进导航栏 —— 不是「全部显示」。
 *   停用插件的条目**保留**（不占名额，重新启用后自动恢复）。
 */
export interface PluginTabConfig {
  showLibrary: boolean
  showPlaylists: boolean
  pluginTabs: PluginTabEntry[]
}

/** 线格式（snake_case）。可能缺字段，转换集中在 toPluginTabConfig */
export interface PluginTabConfigWire {
  show_library?: boolean | null
  show_playlists?: boolean | null
  plugin_tabs?:
    | {
        plugin_id?: number | string | null
        entry_path?: string | null
        name?: string | null
      }[]
    | null
}

/** 服务端 `maxOptionalTabs`：可选入口（曲库 + 已启用插件）的上限，首页与设置不占名额 */
export const MAX_OPTIONAL_TABS = 10

/** 未配置时的形状（与服务端 defaultTabConfig 一致：曲库显示、没有插件 Tab） */
export function defaultPluginTabConfig(): PluginTabConfig {
  return { showLibrary: true, showPlaylists: true, pluginTabs: [] }
}

/**
 * 线格式 → 模型。
 *
 * 与 toPlugin 同口径：所有「可能缺字段 / 坏形状」的处理只在这里做一次。服务端保存时
 * 已经校验过 `entry_path` / `name` 非空且不重复，但配置是用户能改的 JSON —— 这一层
 * 仍然逐条剔掉空路径与重复项（重复会让 switch 的 state 与计数对不上）。
 */
export function toPluginTabConfig(wire: PluginTabConfigWire | null | undefined): PluginTabConfig {
  const raw = Array.isArray(wire?.plugin_tabs) ? wire.plugin_tabs : []
  const seen = new Set<string>()
  const pluginTabs: PluginTabEntry[] = []
  for (const item of raw) {
    const entryPath = text(item?.entry_path)
    if (!entryPath || seen.has(entryPath)) continue
    seen.add(entryPath)
    pluginTabs.push({
      pluginId: toId(item?.plugin_id),
      entryPath,
      // 名字缺失时退回 entryPath：写回时后端要求非空，界面上也总得有个能读的东西
      name: text(item?.name) || entryPath
    })
  }
  return {
    showLibrary: wire?.show_library !== false,
    showPlaylists: wire?.show_playlists !== false,
    pluginTabs
  }
}

/** 模型 → 线格式（PUT 整份配置时用；`show_library` / `show_playlists` 原样带回） */
export function toPluginTabConfigWire(config: PluginTabConfig): PluginTabConfigWire {
  return {
    show_library: config.showLibrary,
    show_playlists: config.showPlaylists,
    plugin_tabs: config.pluginTabs.map((entry) => ({
      plugin_id: entry.pluginId,
      entry_path: entry.entryPath,
      name: entry.name
    }))
  }
}

/** 出现在导航栏的插件 entryPath 集合（界面按它决定 tab / 开关的显隐） */
export function tabVisiblePaths(config: PluginTabConfig | null): Set<string> {
  if (!config) return new Set()
  return new Set(config.pluginTabs.map((entry) => entry.entryPath))
}

/** 这一个插件是否显示在导航栏（未加载配置时一律 false，避免先亮后收） */
export function isTabVisible(config: PluginTabConfig | null, entryPath: string): boolean {
  if (!config || !entryPath) return false
  return config.pluginTabs.some((entry) => entry.entryPath === entryPath)
}

/**
 * 增 / 删某一个插件的条目，**只动这一条**。
 *
 * 保留其它条目（含已停用插件的、以及它们的先后位置）—— 服务端是整份覆盖写，
 * 拿一份只含当前插件的列表去覆盖，会把别处的选择与顺序一起抹掉。
 * 没有 entryPath 的插件不参与（它的页面压根拼不出地址）。
 */
export function withTabEntry(
  config: PluginTabConfig,
  plugin: JSPlugin,
  shown: boolean
): PluginTabConfig {
  const entryPath = plugin.entryPath
  if (!entryPath) return config
  const exists = config.pluginTabs.some((entry) => entry.entryPath === entryPath)
  if (!shown) {
    // 不在里面就原样返回同一份（别为了「删一个不存在的东西」造新对象，memo 会白失效）
    if (!exists) return config
    return {
      ...config,
      pluginTabs: config.pluginTabs.filter((entry) => entry.entryPath !== entryPath)
    }
  }
  // 已经在里面就原样返回（保持顺序，不做「先删后加」把它挪到末尾）
  if (exists) return config
  return {
    ...config,
    pluginTabs: [
      ...config.pluginTabs,
      { pluginId: plugin.id, entryPath, name: pluginDisplayName(plugin) }
    ]
  }
}

/**
 * 已占用的可选名额：曲库（`showLibrary`）+ 处于 **active** 的插件条目。
 *
 * 与服务端 `maxOptionalTabs` 的计数口径完全一致：孤儿条目与停用插件的条目不占名额
 * （服务端保存时也会清掉孤儿、跳过停用）。前端算这一份只是为了「满了就置灰」，
 * 真正的裁决仍在服务端。
 */
export function tabSlotsUsed(config: PluginTabConfig, plugins: JSPlugin[]): number {
  const active = new Set(plugins.filter(isDisplayable).map((plugin) => plugin.entryPath))
  const used = config.pluginTabs.filter((entry) => active.has(entry.entryPath)).length
  return used + (config.showLibrary ? 1 : 0)
}

/** 可选名额是否已满（满了就别让用户再点 —— 点了只会吃服务端 400） */
export function tabSlotsFull(config: PluginTabConfig, plugins: JSPlugin[]): boolean {
  return tabSlotsUsed(config, plugins) >= MAX_OPTIONAL_TABS
}

export interface PluginPageContext {
  /** 服务器地址，不带 `/api/v1` */
  baseUrl: string
  accessToken: string
  theme?: 'dark' | 'light'
  /**
   * 告诉插件页「你是被嵌在宿主里的」。
   *
   * 默认开：后端注入的 SDK 据此调整布局（隐藏自己的标题栏等）。这是它唯一能分辨
   * 「独立打开」与「嵌在播放器里」的途径 —— 两种形态的 URL 其余部分完全相同。
   */
  embed?: boolean
}

/**
 * 插件页地址，交给 `<webview>` 装载。
 *
 * token 走查询参数：webview 的初次导航发不了自定义头（与封面/音频同一套限制）。
 * 后端注入的 auth-bridge 会把它写进 localStorage 并顺手清掉 URL 里的痕迹。
 */
export function pluginPageUrl(plugin: JSPlugin, ctx: PluginPageContext): string {
  if (!plugin.entryPath) return ''
  const base = ctx.baseUrl.replace(/\/+$/, '')
  const params = new URLSearchParams()
  if (ctx.accessToken) params.set('access_token', ctx.accessToken)
  if (ctx.theme) params.set('theme', ctx.theme)
  if (ctx.embed !== false) params.set('embed', '1')
  const query = params.toString()
  return `${base}/api/v1/jsplugin/${plugin.entryPath}${query ? `?${query}` : ''}`
}
