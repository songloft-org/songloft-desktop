/**
 * preload 暴露给渲染层的白名单接口。
 *
 * 渲染层能做的**全部**跨边界动作就在这里，一个不多。类型放 shared 是为了让
 * preload 的实现和渲染层的调用共用同一份签名 —— 两边各写一份必然漂移。
 */

import type {
  AppInfo,
  AppSettings,
  ClientUpdateCheck,
  ClientUpdateDownloadRequest,
  ClientUpdateDownloadResult,
  ClientUpdateProgress,
  ClientUpdateProxies,
  FileOpenResult,
  FileSaveResult,
  LocalCacheStats,
  MediaCommand,
  MiniWindowLayout,
  RemoteMetaRequest,
  RenderCacheReconcileResult,
  ServerCredentialSummary,
  ServerEntry,
  ServerProbeResult,
  SubtitleLayout,
  SubtitleLyricState,
  SubtitleMenuRoom,
  SubtitleWindowBounds,
  TraySnapshot,
  WindowForm,
  WindowState
} from './ipc'
import type { LocalMeta, OnlineMeta } from './local-file'
import type { StoredCredentials } from './bridge-types'
import type { CastAction, CastRequest, DlnaDevice, DlnaStatus } from './dlna'
import type { GithubDiscoveryRequest, GithubDiscoveryResult } from './github-discovery'
import type { RenderCacheRequest } from './render-cache'
import type { PendingClientUpdate } from './update'

export type { StoredCredentials }

export interface CoverBytes {
  base64: string
  mime: string
}

export interface SongloftBridge {
  settings: {
    get(): Promise<AppSettings>
    patch(patch: Partial<AppSettings>): Promise<AppSettings>
    reset(): Promise<AppSettings>
  }
  credentials: {
    get(url: string): Promise<StoredCredentials | null>
    set(url: string, creds: Omit<StoredCredentials, 'savedAt'>): Promise<void>
    clear(url: string): Promise<void>
  }
  servers: {
    list(): Promise<ServerEntry[]>
    upsert(entry: ServerEntry): Promise<ServerEntry[]>
    remove(url: string): Promise<ServerEntry[]>
    probe(url: string): Promise<ServerProbeResult>
    /**
     * 服务器 URL → 本机还记得的登录信息（账号名 + 当时的 TLS 放行设置）。
     * 键集就是「哪些服务器还有凭据」—— 没登录过的没有这一项。
     */
    accounts(): Promise<Record<string, ServerCredentialSummary>>
  }
  window: {
    /**
     * 这几颗窗口钮一律**作用于调用它自己所在的那个窗口**（主进程按 event.sender 认窗口），
     * 不是「主窗口」：迷你窗那颗关闭只该关掉迷你条，不该把主界面一起收掉
     * （它有「最小化」时同理，那颗钮现在已从界面上撤掉，但这个语义不变）。
     */
    minimize(): Promise<void>
    toggleMaximize(): Promise<boolean>
    close(): Promise<void>
    /**
     * 登录态窗口锁（登录页挂载时 true、离开时 false）：窗口换成固定的 1024×680，
     * 锁死缩放、堵死一切最大化途径（双击 drag 区 / 拖边吸附 / 系统快捷键 / 窗口菜单）；
     * false 时还原进登录页之前那份尺寸。迷你形态的「非最大化」是主进程自己管的
     * （window-form.ts），不经过这条路。
     */
    setLocked(locked: boolean): Promise<void>
    getState(): Promise<WindowState>
    /**
     * 切换窗口形态：`mini` = 同一窗口缩成迷你条，`main` = 还原。
     * 不是开关两个窗口 —— 主窗口与迷你条共用同一个 BrowserWindow。
     */
    setForm(form: WindowForm): Promise<void>
    /** 迷你形态下面板展开 / 高度变化：只调窗口几何 */
    miniLayout(layout: MiniWindowLayout): Promise<void>
    /**
     * 启动后微调一次尺寸再还原。
     *
     * ★ 只为强制 Chromium 重算 draggable region —— 首帧算出的区域有时会把
     *   `no-drag` 的按钮一起算成拖拽区（表现为按钮点不动、拖窗口），
     *   任何一次尺寸变化都会让它重算。
     */
    nudge(): Promise<void>
  }
  /**
   * 桌面歌词窗（独立 BrowserWindow，见 main/subtitle-window.ts）。
   *
   * 它是纯显示窗：不回发任何播放命令，只画主窗口算好的三行歌词。
   */
  subtitle: {
    /** 主窗口：开 / 关歌词窗 */
    setOpen(open: boolean): Promise<void>
    /** 主窗口：歌词窗**此刻**开着没有（接线可能比窗口晚到，能问就别只等推送） */
    isOpen(): Promise<boolean>
    /**
     * 歌词窗：报一下此刻需要的窗口尺寸（字号变化 / 设置面板开合都会变）。
     *
     * `anchor` 决定窗口按哪条边不动地长：`'top'`（默认）向下长，`'bottom'` 向上长。
     * 返回主进程**实际采纳**的矩形 —— 上翻时窗口真的长上去了才让菜单露面。
     */
    layout(layout: SubtitleLayout): Promise<SubtitleWindowBounds | null>
    /** 歌词窗：界面就绪了 —— 主进程据此显示窗口，并请主窗口推一份快照过来 */
    ready(): Promise<void>
    /** 主窗口：推一份歌词快照（主进程转给歌词窗） */
    push(state: SubtitleLyricState): Promise<void>
    /** 歌词窗：关闭自己（标题栏那颗 ×） */
    close(): Promise<void>
    /** 歌词窗：切换置顶，返回切换后的状态 */
    pin(): Promise<boolean>
    /**
     * 歌词窗：设置菜单往哪边开 —— 上 / 下两侧各有多少屏幕空间，以及本平台能不能编程
     * 改窗口位置（见 SubtitleMenuRoom）。Wayland 拖动后是最佳近似（见 IPC 注）。
     */
    menuRoom(): Promise<SubtitleMenuRoom>
    /** 主窗口：歌词窗开没开（按钮高亮、要不要继续推快照都看它） */
    onOpen(handler: (open: boolean) => void): () => void
    /** 歌词窗：收到歌词快照 */
    onState(handler: (state: SubtitleLyricState) => void): () => void
    /** 歌词窗：置顶状态变了（重载后对齐用） */
    onPin(handler: (pinned: boolean) => void): () => void
    /** 歌词窗：拖动状态变了（主进程按窗口 move 事件判定，拖动中标题栏强制常显） */
    onDragging(handler: (dragging: boolean) => void): () => void
    /** 主窗口：歌词窗在要快照，请立刻推一份 */
    onRequest(handler: () => void): () => void
    /** 主窗口：歌词窗里的重试按钮被点了，请重拉一次歌词（reloadLyrics） */
    onRetryLyric(handler: () => void): () => void
    /** 歌词窗：歌词拿不到，请主窗口重拉一次（结果经快照推回来） */
    retryLyric(): Promise<void>
  }
  /**
   * 投送到局域网音箱（DLNA）。
   *
   * ★ 整段都在主进程：SSDP 组播与 SOAP 控制需要 UDP socket / 原生 HTTP，
   *   渲染层做不了。也**没有后端参与** —— 音箱拉的是那条本来就有的播放地址。
   *
   * ★ 状态是主进程**推**过来的（`onState`），不是渲染层轮询：设备状态每 2 秒变一次，
   *   渲染层再去问一遍只会多一层可能不一致的缓存。
   */
  cast: {
    /** 搜索设备；`refresh` 忽略 60 秒缓存 */
    devices(refresh?: boolean): Promise<DlnaDevice[]>
    /** 推一首给设备并开始播放（`url` 由渲染层用 buildSongUrl 拼好，带 token 与转码参数） */
    start(request: CastRequest): Promise<DlnaStatus>
    control(action: CastAction, value?: number): Promise<DlnaStatus>
    /** 读一次状态（渲染层刷新后接回主进程里可能还在跑的投送会话） */
    status(): Promise<DlnaStatus>
    /** 取消投送 */
    stop(): Promise<void>
    /** 投送状态变化（含「这一首播完了」这种一次性事件） */
    onState(handler: (status: DlnaStatus) => void): () => void
  }
  tray: {
    update(snapshot: TraySnapshot): Promise<void>
  }
  shell: {
    openExternal(url: string): Promise<void>
  }
  files: {
    /** 弹保存框把文本写盘；用户取消时 saved 为 false */
    save(suggestedName: string, contents: string): Promise<FileSaveResult>
    /** 弹打开框读文本；取消返回 null */
    open(): Promise<FileOpenResult | null>
  }
  /**
   * 本地文件的入口（播放本地文件不需要登录，所以这条通道与凭据无关）。
   *
   * 路径在主进程里落成绝对路径后才交出来 —— 渲染层不碰文件系统，也不需要知道 cwd。
   */
  localFiles: {
    /** 弹系统文件框挑音频文件（多选）；取消返回空数组 */
    open(): Promise<string[]>
    /** 取走排在主进程里的那批路径（取走即清空） */
    takePending(): Promise<string[]>
    /** 又有本地文件要打开（关联双击、二次启动、菜单）；回调里应当去 takePending() */
    onPending(handler: () => void): () => void
    /**
     * 读内嵌标签/封面/歌词与同名附带文件；无会话也能用，路径受白名单约束。
     * force = 手动刷新：忽略磁盘上的元数据缓存，重新读文件并重新查公共接口。
     */
    metadata(path: string, force?: boolean): Promise<LocalMeta | null>
  }
  /**
   * 公共元数据的远程补全（服务器模式的歌曲缺字段时用）。
   *
   * 主进程代查（渲染层不直连第三方，与 localFiles.metadata 那条共用同一套实现：
   * iTunes / LRCLIB + 落盘缓存）—— 本地文件与服务器歌曲查同一个键时共享缓存。
   */
  metadata: {
    /**
     * 按给定查询键去公共接口补元数据（iTunes / LRCLIB）。
     *
     * 主进程代查（渲染层不直连第三方，与 localFiles.metadata 那条共用同一套实现：
     * 落盘缓存 + 简繁折算 + 版本后缀变体）—— 本地文件与服务器歌曲查同一个键时共享缓存。
     */
    remote(request: RemoteMetaRequest): Promise<OnlineMeta | null>
  }
  cache: {
    /** 本机磁盘缓存（Chromium 的 HTTP 缓存）的占用与**生效中**的上限 */
    stats(): Promise<LocalCacheStats>
    /** 清掉本机缓存并返回清理后的占用 */
    clear(): Promise<LocalCacheStats>
    /**
     * 版本协调：报「后端版本 / 插件列表签名」，与上次记录不同的就由主进程清掉对应会话的缓存。
     *
     * 两项**各自独立**（后端版本在登录后拿到、插件列表在它自己加载完才拿到），可以只报其中一项；
     * 判定规则见 shared/render-cache.ts —— 哪种更新该清哪些会话，那里是唯一的口径。
     */
    reconcile(request: RenderCacheRequest): Promise<RenderCacheReconcileResult>
  }
  app: {
    info(): Promise<AppInfo>
    /**
     * 退出前的落盘请求（主进程 → 渲染层）。
     *
     * 收到后把挂着的写盘（音量 / 队列 / 播放进度）发出去，**等写完**再调 flushDone()。
     * 主进程在收到回执（或 400ms 超时）之前不会真的退出窗口。
     */
    onFlushRequest(handler: () => void): () => void
    /** 上面那条的回执 */
    flushDone(): Promise<void>
    /**
     * 查 GitHub 上有没有新的客户端版本（只查不装）。
     *
     * 两项代理都来自**服务端设置**，老后端没有对应端点时传空串即可。主进程代查是因为渲染层
     * 直连第三方会撞上 CORS 与 `User-Agent` 这两个改不动的限制（见 src/main/release.ts）。
     * 服务端配的代理在本机不一定连得上 —— 主进程会先判定（HTTP 代理探 TCP），用不了就直连，
     * 并把实际走的通路回报在 `route` 里。
     */
    checkClientUpdate(proxies: ClientUpdateProxies): Promise<ClientUpdateCheck>
    /**
     * 把安装包下到本机「下载」目录。
     *
     * **只下载，不替换自身二进制**（理由见 src/main/update-download.ts）：下好之后
     * 「立即更新」把它交给系统安装程序（免安装形态则由用户在所在文件夹里自己动手）；
     * 关掉应用之后那份包由主进程记着，下次启动时经
     * pendingClientUpdate → installPendingClientUpdate 再问一次。进度经 onClientUpdateProgress
     * 推回来 ——
     * 下载不随弹窗开关中断，所以进度必须由订阅方自己收着，而不是由发起方等 promise。
     */
    downloadClientUpdate(request: ClientUpdateDownloadRequest): Promise<ClientUpdateDownloadResult>
    /** 取消正在跑的下载（没在跑时什么也不做） */
    cancelClientUpdate(): Promise<void>
    /** 在文件管理器里定位刚下好的安装包 */
    revealClientUpdate(): Promise<void>
    /**
     * 上次下载好、等着在下次启动时提示安装的那一份；没有就是 null。
     *
     * ★ 主进程读的时候会顺手校验（文件还在、大小没变、目标版本仍比当前新），不可用的记录
     *   当场清掉 —— 这里拿到的就是「真能装的那一份」，界面不必再判断一遍。
     */
    pendingClientUpdate(): Promise<PendingClientUpdate | null>
    /**
     * 打开待安装的安装程序并**退出应用**（「立即更新 / 立即安装」）。
     *
     * ★ 只拉起系统安装程序，不替换自身二进制；退出发生在安装器已经起来之后。
     *   用户在安装器里取消，下次启动的还是旧版本。
     */
    installPendingClientUpdate(): Promise<void>
    /** 下载进度；返回取消订阅函数 */
    onClientUpdateProgress(handler: (progress: ClientUpdateProgress) => void): () => void
  }
  /**
   * 「GitHub 发现」：插件商店里那一份社区来源。
   *
   * 主进程代查（同 app.checkClientUpdate 的理由），并逐仓库核对 `plugin.json` 与它声明的
   * release 资产 —— 结果里的每一条都是**点安装就能装上**的。失败不抛异常，而是回
   * `{ ok: false, reason }`：跨 IPC 只剩一句 message，`reason` 才是界面分派文案的依据。
   */
  github: {
    discover(request: GithubDiscoveryRequest): Promise<GithubDiscoveryResult>
  }
  cover: {
    /** 取封面缩略图字节（base64），供 canvas 取主色 —— 绕开跨域画布污染 */
    bytes(url: string): Promise<CoverBytes | null>
  }
  /** 订阅主进程推送，返回取消订阅函数 */
  on: {
    mediaCommand(handler: (command: MediaCommand) => void): () => void
    windowState(handler: (state: WindowState) => void): () => void
    navigate(handler: (path: string) => void): () => void
    /** 设置被**别的窗口**改了（两个窗口各有一份 settings，见 shared/ipc.ts 那条说明） */
    settingsChanged(handler: (settings: AppSettings) => void): () => void
  }
}
