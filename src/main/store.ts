/**
 * 本地持久化：一份 JSON，落在 app.getPath('userData')。
 *
 * 为什么放主进程而不是 localStorage：
 *   1. 凭据（access/refresh token）不该躺在渲染层的存储里；
 *   2. 多个服务器要各自隔离凭据（walletKey = 规范化后的服务器 URL），
 *      这份映射需要一个稳定、可原子写的地方。
 *
 * 写盘一律「临时文件 + rename」，避免掉电/崩溃留下半截 JSON 把配置读挂。
 * 而每次写盘之前会**从磁盘现读一份**（见 mutate）：应用允许多实例（双击音频文件会另起一个
 * 只有迷你播放器的实例），各自持一份启动时的快照、整份写回的话，两边会互相抹除对方的改动。
 */

import { app } from 'electron'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { mkdir, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import {
  DEFAULT_SETTINGS,
  type AppSettings,
  isRestorablePane,
  normalizePaneViewModes,
  SESSION_QUEUE_LIMIT,
  type ServerCredentialSummary,
  type ServerEntry
} from '@shared/ipc'
import { alignTopLevel, normalizeUiSettings, resetAppSettings } from '@shared/ui-settings'
import { EMPTY_RENDER_CACHE_STATE, type RenderCacheState } from '@shared/render-cache'
import { PLAY_MODES } from '@shared/types'
import type { PendingClientUpdate } from '@shared/update'
import type { StoredCredentials } from '@shared/bridge-types'

export type { StoredCredentials }

export interface WindowBounds {
  x?: number
  y?: number
  width: number
  height: number
  maximized: boolean
}

interface ConfigFile {
  schema: 1
  settings: AppSettings
  servers: ServerEntry[]
  credentials: Record<string, StoredCredentials>
  window: WindowBounds
  /**
   * 上次见到的「客户端 / 后端 / 插件」版本三件套（见 shared/render-cache.ts）。
   *
   * ★ 它不是设置，也不该进 AppSettings：这两者的差别不是审美 —— AppSettings 会经 IPC
   *   整份交给渲染层，而版本记录只有主进程读写，混进去等于把内部簿记也变成「可改的偏好」。
   * ★ 必须落盘：不落盘的话每次启动都会把三件套当成「第一次见到」，于是永远不清缓存 ——
   *   而它要防的正是「旧远端代码跨版本驻留」。
   */
  renderCache: RenderCacheState
  /**
   * 已经下载好、等着在下次启动时提示安装的那一份安装包（见 main/pending-update.ts）。
   *
   * ★ 与 renderCache 同一类：只有主进程读写，**不属于 AppSettings** —— 后者会整份交给
   *   渲染层，而这是一份内部簿记，混进去等于让它变成「可改的偏好」。
   * ★ 必须落盘：从下载完到下次启动之间进程会重启，只放内存就等于没记。
   */
  pendingUpdate: PendingClientUpdate | null
  /**
   * 已经下载过、仍在磁盘上的安装包（目标版本 tag → 下载记录）。
   *
   * ★ 与 pendingUpdate 的分工：后者只记「下次启动要提示安装」的**那一份**（装过就清），
   *   这里记的是**所有**下过的版本 —— 「已下载的版本号不重复下载」靠它判（见
   *   main/update-download.ts 与 index.ts 的 clientUpdateDownload）。
   * ★ 同为内部簿记，不属于 AppSettings：版本与路径只有主进程读写，混进设置等于把它
   *   变成「可改的偏好」。
   */
  downloadedUpdates: Record<string, PendingClientUpdate>
}

/**
 * 主窗口的初始尺寸。
 *
 * 2026-11-23 起从 1440×920 收到 1080×660 —— 与原型设计稿的窗口比例一致；
 * 「能缩到多小」那一档见 main/windows.ts 的 MIN_WIDTH / MIN_HEIGHT。
 */
const DEFAULT_WINDOW: WindowBounds = { width: 1080, height: 660, maximized: false }

/** 上一版的默认尺寸：只用来认出「从来没拖过窗口」的旧记录（见 getWindowBounds） */
const LEGACY_DEFAULT_WINDOW = { width: 1440, height: 920 }

/** 与 Flutter 端 SecureStorageService.walletKey 同义：按服务器 URL 隔离凭据 */
export function walletKeyFor(url: string): string {
  try {
    const u = new URL(url)
    return `${u.protocol}//${u.host}`
  } catch {
    return url.trim().replace(/\/+$/, '')
  }
}

function emptyConfig(): ConfigFile {
  return {
    schema: 1,
    // 走 resetAppSettings 而不是 `{ ...DEFAULT_SETTINGS }`：后者会让 uiSettings 直接
    // 引用模块常量，且拿到的是没归一的形状（缺项 / 旧键都在）
    settings: resetAppSettings(DEFAULT_SETTINGS),
    servers: [],
    credentials: {},
    window: { ...DEFAULT_WINDOW },
    renderCache: { ...EMPTY_RENDER_CACHE_STATE },
    pendingUpdate: null,
    downloadedUpdates: {}
  }
}

/**
 * 待安装记录的形状归一：任何一项对不上就当没记过（返回 null）。
 *
 * ★ 这份 JSON 是用户（以及别的程序）能改的：宁可当成「没有待安装的更新」，也不要拿半截
 *   记录去碰文件系统或 shell —— 那正是这条路里最危险的一步（主进程会按它 openPath）。
 */
function pendingUpdateOf(value: unknown): PendingClientUpdate | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Partial<PendingClientUpdate>
  if (typeof raw.path !== 'string' || !raw.path) return null
  if (typeof raw.version !== 'string' || !raw.version) return null
  if (typeof raw.name !== 'string' || !raw.name) return null
  if (typeof raw.size !== 'number' || !Number.isFinite(raw.size) || raw.size <= 0) return null
  if (typeof raw.downloadedAt !== 'number' || !Number.isFinite(raw.downloadedAt)) return null
  return {
    path: raw.path,
    version: raw.version,
    name: raw.name,
    size: raw.size,
    downloadedAt: raw.downloadedAt
  }
}

/**
 * 已下载安装包的形状归一：键与记录里的版本必须一致，记录本身过一遍 pendingUpdateOf。
 * 对不上的整条当没记过 —— 宁可重下一次，也不要拿坏记录去碰文件系统。
 */
function downloadedUpdatesOf(value: unknown): Record<string, PendingClientUpdate> {
  if (!value || typeof value !== 'object') return {}
  const result: Record<string, PendingClientUpdate> = {}
  for (const [version, item] of Object.entries(value as Record<string, unknown>)) {
    const record = pendingUpdateOf(item)
    if (record && record.version === version) result[version] = record
  }
  return result
}

/** 版本记录里那两张表只要「字符串 → 字符串」，别的形状一律当没写过 */
function stringMap(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object') return {}
  const result: Record<string, string> = {}
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (typeof item === 'string' && item) result[key] = item
  }
  return result
}

/*
 * 归一与顶层镜像对齐都在 `@shared/ui-settings`：同一套「档位 ↔ 实值」规则主进程读盘、
 * 渲染层提交、单测三处共用，避免两边各写一份慢慢漂移（缓存上限默认值就是这么漂的）。
 * 这里保留调用点，不再保留实现。
 */

/** 异步落盘的合并窗口（ms）：这一档之内的多次改动只写一次盘 */
const PERSIST_DELAY_MS = 50

export class ConfigStore {
  private readonly file: string
  private data: ConfigFile
  /** 有改动还没落盘 */
  private dirty = false
  /** 合并写盘的定时器（null = 没有排队中的写） */
  private flushTimer: ReturnType<typeof setTimeout> | null = null
  /** 正在跑的异步写（null = 空闲） */
  private writing: Promise<void> | null = null

  constructor(fileName = 'config.json') {
    this.file = join(app.getPath('userData'), fileName)
    this.data = this.load()
  }

  private load(): ConfigFile {
    try {
      if (!existsSync(this.file)) return emptyConfig()
      const raw = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<ConfigFile>
      // 逐段回退：任何一段坏掉都不该让整个配置失效。
      const persisted: Partial<AppSettings> = raw.settings ?? {}
      const settings = { ...DEFAULT_SETTINGS, ...persisted }
      /*
       * 播放模式少了一档（「顺序播放」，见 shared/types.ts 的 PLAY_MODES）：老配置里存着 'order'
       * 的话得当场换成合法值 —— 否则那一档的图标与文案都取不到（模式键会变成空白按钮），
       * 而用户要一直点到它才会被纠回来。归一放在这一层，而不是让每个消费者各自兜底。
       */
      if (!PLAY_MODES.includes(settings.playMode)) settings.playMode = DEFAULT_SETTINGS.playMode
      /*
       * 「启动时自动检查更新」的开关（boolean）换成了三档的「更新方式」（见 AppSettings.updateMode）：
       * 老配置里明确存着 false 的接成「关闭更新」，true 与缺失都落默认档「仅检查更新」。
       * 旧键留在文件里无害 —— patch 是合并不删键，而没人再读它。
       */
      const legacySettings = persisted as Partial<AppSettings> & { autoCheckUpdate?: boolean }
      if (legacySettings.updateMode === undefined && legacySettings.autoCheckUpdate === false) {
        settings.updateMode = 'off'
      }
      /*
       * 对象型的设置项要**逐项**归一：上面那次展开是浅的，老配置里若只存了半截
       * （这一项此前还带过 `present` / `name` 两个字段），缺的那几档就是 undefined ——
       * 而 `enabled: undefined` 在界面上既不是开也不是关。多出来的旧字段留着无害：没人再读它们。
       */
      settings.githubDiscovery = {
        ...DEFAULT_SETTINGS.githubDiscovery,
        ...persisted.githubDiscovery
      }
      /*
       * 播放进度只留「一个有限的正数秒数」+「一个整数歌曲 id」：配置是用户能改的 JSON，
       * 坏值（字符串 / NaN / 负数 / 离谱的大数）在这一层就归一掉，恢复处不必再判一遍。
       */
      const lastPosition = persisted.lastPosition
      settings.lastPosition =
        typeof lastPosition === 'number' && Number.isFinite(lastPosition) && lastPosition > 0
          ? Math.min(lastPosition, 24 * 3600)
          : 0
      const lastPositionSongId = persisted.lastPositionSongId
      settings.lastPositionSongId =
        typeof lastPositionSongId === 'number' && Number.isInteger(lastPositionSongId)
          ? lastPositionSongId
          : -1
      /*
       * 本机文件队列：只留非空字符串路径，超长截断、下标夹回合法区间。
       * ★ 「文件还在不在、是不是音频」不在这里判 —— 那是启动时主进程的活（它才有 fs，
       *   见 main/index.ts 的 rememberLocalFiles）。这里只保证形状是干净的。
       */
      const rawLocalQueue = persisted.lastLocalQueue
      const localQueue =
        Array.isArray(rawLocalQueue) && rawLocalQueue.every((path) => typeof path === 'string')
          ? rawLocalQueue.filter((path) => path !== '').slice(0, SESSION_QUEUE_LIMIT)
          : []
      settings.lastLocalQueue = localQueue
      const lastLocalQueueIndex = persisted.lastLocalQueueIndex
      settings.lastLocalQueueIndex =
        typeof lastLocalQueueIndex === 'number' &&
        Number.isInteger(lastLocalQueueIndex) &&
        lastLocalQueueIndex >= -1
          ? Math.min(lastLocalQueueIndex, localQueue.length - 1)
          : -1
      // 上次停留的页面：不在白名单里（设置页 / 搜索 / 旧版本写进去的怪值）就当没记过
      settings.lastPane = isRestorablePane(persisted.lastPane) ? persisted.lastPane : null
      /*
       * 各内容页记住的视图（viewModes）同样逐键归一：坏类型整份丢、未知键 / 非法档位
       * 逐键剔（如手改配置把 liked 写成 'fold'）—— 消费端只面对合法值（见 shared/ipc.ts）。
       */
      settings.viewModes = normalizePaneViewModes(persisted.viewModes)
      /*
       * uiSettings 逐项归一（与 patch 那条路同一口径）：旧配置里的 `clientCacheMax`
       * （0–3 档）在这里一次性迁成 `clientCacheLimit`（字节），坏值 / 缺项回落默认。
       * ★ 必须放在 alignTopLevel 之前 —— 顶层镜像从这份归一的产物里取值。
       */
      settings.uiSettings = normalizeUiSettings(settings.uiSettings)
      alignTopLevel(settings)
      return {
        schema: 1,
        settings,
        servers: Array.isArray(raw.servers)
          ? raw.servers.filter((s) => s && typeof s.url === 'string')
          : [],
        credentials: raw.credentials && typeof raw.credentials === 'object' ? raw.credentials : {},
        window: { ...DEFAULT_WINDOW, ...(raw.window ?? {}) },
        renderCache: {
          client: typeof raw.renderCache?.client === 'string' ? raw.renderCache.client : '',
          backend: stringMap(raw.renderCache?.backend),
          plugins: stringMap(raw.renderCache?.plugins)
        },
        pendingUpdate: pendingUpdateOf(raw.pendingUpdate),
        downloadedUpdates: downloadedUpdatesOf(raw.downloadedUpdates)
      }
    } catch (error) {
      console.error('[store] 配置读取失败，回退到默认值', error)
      return emptyConfig()
    }
  }

  /**
   * 落盘：**合并 + 异步**（改动只标脏，50ms 后写一次）。
   *
   * ★ 为什么不再同步写：写入路径里有播放进度（5s 一跳）与队列引用变化（1.5s 合并），
   *   一次 `writeFileSync` + `renameSync` 要在主进程事件循环上序列化并写完整份 JSON。
   *   本机实测单次约 0.5ms，但在机械盘 / 杀软扫描的机器上会放大到几十毫秒 ——
   *   那段时间主进程什么都做不了（IPC、托盘菜单、窗口事件全卡住）。
   * ★ 50ms 合并：拖窗口尺寸、拖音量这类连续动作只落一次盘。
   * ★ 退出走 `flushSync()`：异步写还在路上时进程没了，队列 / 进度就丢了。
   * ★ 临时文件名带 pid：多实例（双击音频另起一个迷你实例）与「异步写在跑、退出又要同步写」
   *   都不会踩同一个 tmp 文件。
   */
  private persist(): void {
    this.dirty = true
    if (this.flushTimer) return
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null
      void this.persistAsync()
    }, PERSIST_DELAY_MS)
  }

  /** 异步写一轮；正在写就等它写完再补（dirty 保持到真正落盘为止） */
  private async persistAsync(): Promise<void> {
    if (!this.dirty) return
    if (this.writing) {
      await this.writing
      return this.persistAsync()
    }
    // 先同步取快照：await 之后 this.data 可能已被下一次 mutate 换掉
    const payload = JSON.stringify(this.data, null, 2)
    this.dirty = false
    const tmp = this.tmpPath()
    this.writing = (async () => {
      try {
        await mkdir(dirname(this.file), { recursive: true })
        await writeFile(tmp, payload, 'utf8')
        await rename(tmp, this.file)
      } catch (error) {
        // 写失败就留着脏标记，下一次用户动作或退出时再试
        this.dirty = true
        console.error('[store] 配置异步落盘失败', error)
      } finally {
        this.writing = null
      }
    })()
    await this.writing
  }

  /**
   * 同步落盘 —— **退出路径专用**（`before-quit` / 握手完成后的 `app.quit()`）。
   *
   * 把还没到点的合并定时器取消掉，直接写这一份。
   */
  flushSync(): void {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer)
      this.flushTimer = null
    }
    if (!this.dirty) return
    this.dirty = false
    try {
      const dir = dirname(this.file)
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      const tmp = this.tmpPath()
      writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8')
      renameSync(tmp, this.file)
    } catch (error) {
      this.dirty = true
      console.error('[store] 配置同步落盘失败', error)
    }
  }

  private tmpPath(): string {
    return `${this.file}.${process.pid}.tmp`
  }

  /**
   * 现读现改：把**磁盘上那一份**读回来、交给 `mutate` 改、再整份写回去。
   *
   * ★ 为什么不是直接改内存里这份（以前就是这么写的）：**应用允许多实例** —— 双击音频文件会
   *   另起一个只有迷你播放器的实例，而各实例共享同一个 userData 目录（见 AGENTS.md 的
   *   「本地文件会话」）。于是「各自持一份启动时的快照 + 整份写回」等于「后写的把先写的抹掉」：
   *   那边刚存下的播放队列 / 音量 / 面板高度，会被这边一次毫不相干的写入打回旧值 ——
   *   症状是「我明明拖高了面板，过一会儿它自己变回去了」，而两次写入之间看不出任何关系。
   *   每次写都从磁盘重读一次，这种互相抹除就不存在了。
   * ★ 代价可以忽略：这些写入都是用户动作（改设置、存凭据、拖窗口）或退出时的收尾，
   *   不是每帧一次；文件本身也只有几 KB。
   * ★ 读回来那一份会**替换**内存里这份，顺带让本进程看到别的实例刚写下的值。
   */
  private mutate(change: (data: ConfigFile) => void): void {
    /*
     * ★ 有未落盘的改动时，基线必须取**内存**这一份。
     *
     * 写盘改成「50ms 合并 + 异步」之后，磁盘在窗口期内是落后的：一次 mutate 刚改完
     * 还没写下去，紧接着的第二次 mutate 若照旧 `load()` 磁盘，就会把前一次改动整个
     * 抹掉。实测症状是「退出登录 → 切换账号」时账号框空了（凭据的 set 被随后一次
     * 无关写入覆盖）。没有脏标记时才从磁盘重读 —— 那时磁盘是最新的，读回来是为了
     * 让本进程看到别的实例刚写下的值。
     */
    const base = this.dirty ? structuredClone(this.data) : this.load()
    change(base)
    this.data = base
    this.persist()
  }

  // ── settings ───────────────────────────────────────────────────────────
  getSettings(): AppSettings {
    return { ...this.data.settings }
  }

  patchSettings(patch: Partial<AppSettings>): AppSettings {
    this.mutate((data) => {
      data.settings = {
        ...data.settings,
        ...patch,
        /*
         * uiSettings 是外观的权威，而 IPC 入参不受类型系统保护（它来自页面）：合并之后
         * 过一遍归一，缺项按现有值补、非法档位整键剔除 —— 与读盘那条路同一口径。
         */
        ...(patch.uiSettings
          ? {
              uiSettings: normalizeUiSettings({ ...data.settings.uiSettings, ...patch.uiSettings })
            }
          : {})
      }
      /*
       * 顶层镜像**每次都对齐**（不再只在 patch 带 uiSettings 时做）：
       * 外观与「档位 ↔ 实值」那 7 项都以 uiSettings 为权威，任何一次合并之后
       * 对账都是幂等的；漏一次就会出现「界面改了、真实模块没跟上」的幽灵值。
       */
      alignTopLevel(data.settings)
    })
    return this.getSettings()
  }

  /**
   * 恢复默认：**选项**回出厂值，会话 / 记录类数据原样保留（见 shared/ui-settings.ts
   * 的 RESET_PRESERVE_KEYS）。
   *
   * ★ 不能写成 `data.settings = { ...DEFAULT_SETTINGS }`：那是整份替换，连播放队列、
   *   最近播放、`githubInstalls`、上次服务器一起清 —— 它们不是设置页的选项，清掉有真实
   *   副作用（商店把自家插件判成入口冲突、最近播放整页空掉）。
   * ★ 服务端那 8 项（归一化 / 自动歌单 / 标题来源 / 扫描间隔 / 指纹 / 写标签 / HLS 代理 /
   *   日志级别）由渲染层在复位成功后推送 —— 主进程不持有 token，这里碰不到。
   */
  resetSettings(): AppSettings {
    this.mutate((data) => {
      data.settings = resetAppSettings(data.settings)
    })
    return this.getSettings()
  }

  // ── servers ────────────────────────────────────────────────────────────
  listServers(): ServerEntry[] {
    return this.data.servers.map((s) => ({ ...s }))
  }

  upsertServer(entry: ServerEntry): ServerEntry[] {
    const key = walletKeyFor(entry.url)
    this.mutate((data) => {
      const rest = data.servers.filter((s) => walletKeyFor(s.url) !== key)
      data.servers = [{ ...entry, url: key }, ...rest]
    })
    return this.listServers()
  }

  removeServer(url: string): ServerEntry[] {
    const key = walletKeyFor(url)
    this.mutate((data) => {
      data.servers = data.servers.filter((s) => walletKeyFor(s.url) !== key)
      delete data.credentials[key]
    })
    return this.listServers()
  }

  // ── credentials ────────────────────────────────────────────────────────
  getCredentials(url: string): StoredCredentials | null {
    return this.data.credentials[walletKeyFor(url)] ?? null
  }

  setCredentials(url: string, creds: Omit<StoredCredentials, 'savedAt'>): void {
    const key = walletKeyFor(url)
    this.mutate((data) => {
      // 合并而不是整条覆盖：token 静默刷新时只带 token 三件套，
      // 覆盖写会把登录时记下的 username 抹掉（界面上的账号名就没了）。
      data.credentials[key] = { ...data.credentials[key], ...creds, savedAt: Date.now() }
    })
  }

  clearCredentials(url: string): void {
    const key = walletKeyFor(url)
    this.mutate((data) => {
      delete data.credentials[key]
    })
  }

  /**
   * 本机存着凭据的服务器 → 那台服务器上登录过的账号名与当时的 TLS 放行设置
   * （walletKey → { username, skipTlsVerify }）。
   *
   * 登录页要在服务器列表里显示三件事：「这台机器上用的是哪个账号」、**哪些服务器还有凭据**
   * （没有的那几台不该算「已保存的登录」），以及选中它时把「允许无效 TLS 证书」还原成
   * 当时的值。但渲染层不该为了这些就把 token 也一起取走 —— 所以单独开一条读路径。
   *
   * ★ 因此**键集本身就是信息**：有键 = 有凭据；username 空 = 有凭据但没记下账号名
   *   （正常情况下不会出现：登录时一定把 username 一起写进来）。别改回「只收有账号名的」——
   *   那样「哪些还有凭据」就无从判断，退出登录后的服务器会继续挂在登录页的「已保存的登录」里。
   * ★ skipTlsVerify 缺省（老版本存下的凭据没有这一项）按 false 归一，读取处不必再判 undefined。
   */
  listAccounts(): Record<string, ServerCredentialSummary> {
    const accounts: Record<string, ServerCredentialSummary> = {}
    for (const [key, creds] of Object.entries(this.data.credentials)) {
      accounts[key] = {
        username: creds.username ?? '',
        skipTlsVerify: creds.skipTlsVerify === true
      }
    }
    return accounts
  }

  // ── 渲染缓存版本记录（见 shared/render-cache.ts）──────────────────────────
  getRenderCacheState(): RenderCacheState {
    return {
      client: this.data.renderCache.client,
      backend: { ...this.data.renderCache.backend },
      plugins: { ...this.data.renderCache.plugins }
    }
  }

  setRenderCacheState(state: RenderCacheState): void {
    this.mutate((data) => {
      data.renderCache = {
        client: state.client,
        backend: { ...state.backend },
        plugins: { ...state.plugins }
      }
    })
  }

  // ── 待安装的客户端更新（见 main/pending-update.ts）────────────────────────
  getPendingUpdate(): PendingClientUpdate | null {
    return this.data.pendingUpdate ? { ...this.data.pendingUpdate } : null
  }

  setPendingUpdate(update: PendingClientUpdate | null): void {
    this.mutate((data) => {
      data.pendingUpdate = update ? { ...update } : null
    })
  }

  // ── 已下载过的安装包（同版本去重，见 main/update-download.ts）──────────────
  getDownloadedUpdate(version: string): PendingClientUpdate | null {
    const record = this.data.downloadedUpdates[version]
    return record ? { ...record } : null
  }

  setDownloadedUpdate(update: PendingClientUpdate): void {
    this.mutate((data) => {
      data.downloadedUpdates[update.version] = { ...update }
    })
  }

  /** 枚举所有已下载记录（供主进程清理旧安装包，见 main/update-cleanup.ts） */
  listDownloadedUpdates(): PendingClientUpdate[] {
    return Object.values(this.data.downloadedUpdates).map((record) => ({ ...record }))
  }

  /** 一次批量裁掉若干版本的记录；版本不存在时静默跳过 */
  removeDownloadedUpdates(versions: readonly string[]): void {
    if (versions.length === 0) return
    this.mutate((data) => {
      for (const version of versions) delete data.downloadedUpdates[version]
    })
  }

  // ── window ─────────────────────────────────────────────────────────────
  getWindowBounds(): WindowBounds {
    const saved = { ...this.data.window }
    /*
     * 旧默认尺寸的一次性迁移：没拖过窗口的人，盘里存的就是旧默认 1440×920，
     * 它会盖住新的初始尺寸。只在「恰好等于旧默认」时替换 —— 用户自己调过的尺寸一概不动。
     * 不写回盘：窗口按新尺寸建出来之后，关窗时那条 saveWindowBounds 会自然落成新值。
     */
    if (
      saved.width === LEGACY_DEFAULT_WINDOW.width &&
      saved.height === LEGACY_DEFAULT_WINDOW.height
    ) {
      saved.width = DEFAULT_WINDOW.width
      saved.height = DEFAULT_WINDOW.height
    }
    return saved
  }

  saveWindowBounds(bounds: Partial<WindowBounds>): void {
    this.mutate((data) => {
      data.window = { ...data.window, ...bounds }
    })
  }
}
