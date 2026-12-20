# AGENTS.md

面向 AI 编码代理（以及第一次接手的人）的项目说明。目标是让你**不必先读完全部源码**就能
改对地方、跑对命令、避开已经踩过的坑。

> 人类读者请看 [`README.md`](README.md)；换栈的技术选型论证见
> [`docs/electron-migration-evaluation.md`](docs/electron-migration-evaluation.md)。

---

## 1. 这是什么

Songloft 音乐播放器的 **Electron 桌面客户端**。

* 上游原项目 [`songloft-org/songloft-player`](https://github.com/songloft-org/songloft-player)
  是 Flutter 客户端 + 自建 Go 后端。**本仓库只重写客户端，且只做 Windows / macOS / Linux 桌面**，
  不含移动端、Web 端，也**不含后端**。
* 后端协议、接口语义、曲库模型**完全沿用上游**，不做私有扩展。
* 本仓库地址：<https://github.com/songloft-org/songloft-desktop>

本地联调需要另外跑一个 Songloft 后端（默认 `http://localhost:58091`，默认管理员 `admin` / `admin`）。
没有会话时应用照常打开、不会崩：默认落在**免登录**的曲库「本地」那一份（只听本机磁盘上的文件），
要连服务器就点侧栏那颗「连接服务器」—— 登录页是按需进去的一个目的地，左上角那颗返回能退出来。

---

## 2. 技术栈

| 层 | 选型 | 版本在哪 |
|---|---|---|
| 运行时 | Node.js | `engines.node` |
| 包管理 | pnpm | `packageManager`（已锁） |
| 容器 | Electron | `devDependencies.electron` |
| 构建 | electron-vite / vite | `devDependencies` 同名两项 |
| 界面 | React + TypeScript | `devDependencies` 同名两项 |
| 状态 | zustand | `dependencies.zustand` |
| 音频 | hls.js（**只给电台 HLS 用，动态加载**） | `dependencies['hls.js']` |
| 样式 | Tailwind CSS 4 + `@tailwindcss/vite`（只接渲染层） | `devDependencies` 同名两项 |
| 组件 | `@headlessui/react`（换肤面板那几颗控件用） | `dependencies['@headlessui/react']` |
| 测试 | vitest | `devDependencies.vitest` |
| 打包 | electron-builder | `devDependencies['electron-builder']` |
| 规范 | ESLint（flat config）/ Prettier | `devDependencies` 同名两项 |

★ 这里**刻意不写死版本号**：这张表每升一次依赖就漂一次（曾整表落后两个 minor，Electron 那
一格还停在旧大版本上）。要查具体版本看 `package.json`；要判断「某个 API 能不能用」，以实际
装的那一份（`pnpm why <pkg>`）为准。

**运行期依赖只有六个**：`zustand`、`hls.js`、`@headlessui/react`、`clsx`、`tailwind-merge`
与 `music-metadata` —— 其余全在 `devDependencies`。`clsx` / `tailwind-merge` 是 `lib/cn.ts`
（唯一的类名合并出口）的底座，别在组件里另起一套字符串拼接。
hls.js 只为「Chromium 桌面版不支持 `<audio>` 直接播 HLS」而存在（见 §5.3），
且走**动态 import**：普通歌曲一个字节都不加载它。
`music-metadata` 只在主进程用（读本地音频的内嵌标签/封面/歌词，见 `main/local-metadata.ts`），
渲染层一个字节都不加载它。加新依赖前先问自己能不能不加。

> **2026-11-23：渲染层按 `~/Code/tmp/songloft-ui-react` 的设计稿整体重建过一遍。**
> 旧渲染层（117 文件 / 38.2k 行）已移出仓库，备份在项目的 `.Trash-0/renderer-ui2-20261123/`
> （只供翻阅，不要从这里 import 任何东西）。
>
> 现在这套渲染层的事实：
> * 样式是 **Tailwind 4 原子类 + `styles/theme.css` 的 token 层**（六皮肤 × 明暗）。
>   没有旧的 `components.css`；要改观感先改 token，而不是在组件里堆任意值。
> * 外壳是「标题栏 / 两个内容面（原生 + 扩展）/ 播放条」；原生面里 **9 个页面槽**常驻，
>   只换 `display`（`.page-keep[data-hidden='true']`）—— 页面组件不许自己读路由，参数由页面槽传。
> * 逻辑层（`api/`、`state/`、`lib/`）沿用旧实现的行为语义，播放核心仍是
>   模块级单例媒体元素，`usePlayer` 是唯一出口（无镜像分流）。
> * **e2e 已按当前 DOM 重写**（10 个场景；步数随场景增删而变，以 `docs/e2e.md` 与
>   `report/summary.md` 为准）：语义锚点 + 内容断言 + JUnit/摘要报告，
>   说明见 [`docs/e2e.md`](docs/e2e.md)。改界面时同步改 `scripts/e2e/lib/dom.mjs` 的锚点，
>   不要退回视觉类名。
> * **严格 1:1**：原型里没有的页面一律不实现，只汇报。当前按此撤掉的只有**命令面板**；
>   登录页、搜索结果页、本机磁盘文件页、DLNA 投送对话框、待安装更新提示都已回归（各有
>   组件与入口），别按这条再把它们当成「已撤」。
> * 尚未搬回旧版的能力：歌曲拖拽排序、曲库分面侧栏、加入歌单对话框（右键菜单里那颗
>   现在只弹一句「选择要加入的歌单…」）。加这些之前先确认原型里有没有；原型没有的，不要加。

### 2.1 样式的四层分工（改界面前必读 `docs/styling.md`）

| 层 | 在哪 | 只许放什么 |
|---|---|---|
| L0 令牌 | `styles/theme.css` 的 `@theme` | 值：8 档字号、4 档圆角、3 档阴影、颜色 |
| L1 语义类 | 同文件 `@layer components`（压不过 utilities 的放 `@layer utilities`） | 规则，含「子元素长什么样」 |
| L2 原语 | `components/ui/*`（如 `Button.tsx`） | 结构：variant/size → 语义类的翻译 |
| L3 布局 | 页面里的原子类 | flex/grid/gap 这类一次性编排，单串 ≤12 个原子 |

三条硬规则：

* **任意值不再是自由选项**：字号 / 圆角 / 阴影先查令牌表（`docs/styling.md` §4），
  找不到再加一档，不许在 JSX 里写 `text-[10px]`。
* **子元素样式写在 CSS 选择器里**，不写在 JSX 的父类串上（`[&_.icon]:h-3` 这类）。
* **`@layer utilities` 压过 `@layer components`（层序优先于特异性）**：按钮内图标尺寸、
  `.pl.hid` 这类必须压过 utilities 的规则要落在 utilities 层。

`pnpm run lint:class` 是这两条的机器裁决（计数基线 `scripts/classnames-baseline.json`，
只减不增，已串进 `pnpm run check`）。改完界面用 `pnpm run shots:diff` 逐页比对截图。

---

## 3. 命令

```bash
pnpm install              # postinstall 会拉 Electron 二进制
pnpm dev                  # 开发（渲染层 HMR）

pnpm run check            # ★ 提交前必跑：typecheck + lint + lint:class + format:check + test
                          #   （git commit 会自动对暂存文件跑 prettier / eslint / lint:class，
                          #    钩子在 .githooks/pre-commit，由 prepare 脚本设置 core.hooksPath）
pnpm run build            # 产出 out/（main + preload + renderer）
pnpm run e2e              # 全量巡检：10 个场景（先 build；报告在 .e2e/report/）
pnpm run e2e:smoke        # 打包产物启动冒烟（先 pack:linux；解包 tar.gz 在 Xvfb 里起一次）
pnpm run perf             # 性能基线（先 build；报告在 .perf/，指标含义见 scripts/perf/README.md）
pnpm run shots            # 把巡检截图整理成文档用图（docs/screenshots + docs/e2e-walkthrough.png）
pnpm run shots:baseline   # ★ 重建视觉基线：按语义定位走主要界面，图存 .e2e-baseline/
pnpm run shots:diff       # ★ 逐页比对基线（TOL 默认 0.5%；差异图落 .e2e-diff/<时间戳>/）
pnpm run pack:linux       # 打 deb / AppImage / tar.gz 到 release/
pnpm run pack:win         # 打 NSIS 安装包与免安装 zip（要在 Windows 上跑；Linux/macOS 上跑不动）
pnpm run pack:mac         # 打 dmg / zip（要在 macOS 上跑）
pnpm run verify:package   # 校验打包产物的桌面集成项（只覆盖 Linux 产物）
pnpm run icons            # 由 build/icon.svg 生成全套图标 + 托盘图
pnpm run desktop:install  # 把本应用注册到当前用户桌面目录（GNOME 任务栏图标要它，见 §8.11）
pnpm run desktop:uninstall

pnpm run release          # ★ 发版：升版本 + 提交 + 打 v* 标签 + 推送，之后由 CI 三平台发布
```

★ **Agent / 沙箱环境（`$HOME` 只读）里 pnpm 会整体失败**：项目用 `packageManager` 锁定 pnpm
版本，pnpm 要把它装进 engine store（`~/.local/share/pnpm`），只读时拿不到 store 锁直接报
`ERR_PNPM_STORE_DIR_OPEN_OPERATION_LOCK`，连 `pnpm exec` 都起不来（pre-commit 钩子因此被拦）。
跑 `git commit`（带钩子）/ `pnpm exec` / `pnpm run check` 时加前缀
`npm_config_manage_package_manager_versions=false`，pnpm 就不再碰那个只读目录、直接用自己跑。
**`pnpm install` 不用它**——装依赖仍走 `packageManager` 锁定的版本，lockfile 兼容性靠它保证。

| 想改的东西 | 至少跑这些 |
|---|---|
| `src/shared/` 的纯函数 | `pnpm run check` |
| 渲染层组件 / 页面 | `pnpm run check` + `pnpm run shots:diff`（纯重构要求 ≤0.5%） |
| 主进程、preload、IPC | `pnpm run check` + `pnpm run e2e` |
| `package.json` / `electron-builder.yml` / `build/` | 上面全部 + `pnpm run pack:linux` + `pnpm run verify:package` |
| `.github/workflows/` | 上面全部；`release.yml` 只能在真实 runner 上验证（见下） |

### 3.1 发版

`pnpm run release`（[bumpp](https://github.com/antfu-collective/bumpp)，配置见 `bump.config.ts`）
一步做四件事：**升 `package.json` 版本 → 提交 → 打 `v<版本>` 标签 → 推送**。
推送标签即触发 `.github/workflows/release.yml`：

| job | 做什么 |
|---|---|
| `preflight` | 先校验「标签 ↔ `package.json` 版本」一致（不一致就失败，不进入构建），再跑一遍 `pnpm run check` |
| `build` | **三平台并行**构建：`pack:linux` / `pack:win` / `pack:mac`，各自 `--publish never`，只把产物放进 `release/` 再作为 artifact 上传 |
| `release` | 三份都成功后汇总：`get-tags.sh` 查出前一个版本标签 → `generate-changelog.sh` 从提交历史按 `feat` / `fix` / … 分类生成发布说明 → 断言 deb / AppImage / tar.gz / exe / dmg / Windows 免安装 zip 一样不缺，且**文件名都合统一命名式** → 创建 Release 并上传（含 `SHA256SUMS.txt`）→ 最后再断言发布说明与资产都在 |

为什么要「先全部构建成功、再统一上传」：任何一个平台失败时都不该留下半份已发布的 Release
（已发布的 Release 收不回，用户可能已经下载）。

⚠️ **Windows / macOS 的构建只有 CI 能真正验证**，本地 Linux 只能跑通 `pack:linux` 那一条。
所以改了 `electron-builder.yml` 的 `win` / `mac` / `nsis` 段之后，别只跑 `pnpm run check`
就算完事 —— 要么推一个 tag，要么在 Actions 里手动触发 release 工作流（`workflow_dispatch`）。

⚠️ macOS 产物目前**未签名**（CI 里没有证书，`CSC_IDENTITY_AUTO_DISCOVERY=false`）。
用户首次打开会被 Gatekeeper 拦下；要正式分发得补签名与公证，见 `electron-builder.yml` 的 `mac` 段。


---

## 4. 目录职责

> 下面是**当前**的目录（2026-11-30 核对过一遍）。
> ⚠️ 重建前那两层 `pages/` 与 `hooks/` **已经不存在**：页面本体在 `components/` 里
> （曲库那四份内容都在 `MusicPanes.tsx`），hook 分散在 `state/` 与 `lib/use-*.ts`。
> `state/` 是「谁拥有事实」（auth / settings / ui / playlists / player / local-files…），
> `components/ui/` 是纯展示原语，`lib/` 是能单测的纯逻辑（测试与实现同目录）。
> 阅读顺序建议：`src/main.tsx` → `App.tsx`（外壳与启动编排）→ `state/useUi.ts`（路由与
> 内容面）→ `components/MusicPanes.tsx`（曲库四份内容）→ `state/player-core.ts`（播放核心）。

```
src/
├─ main/          Electron 主进程（Node 环境，唯一持有系统权限的地方）
│  ├─ index.ts        生命周期、窗口创建、安全策略与 CSP、setDesktopName、userData 覆盖
│  ├─ windows.ts      BrowserWindow 构造 + 初始形态查询参数（见 §8.17）
│  ├─ app-icon.ts     窗口图标定位（只对 X11 / Windows / macOS 生效；Wayland 见 §8.11）
│  ├─ media-keys.ts   媒体键（globalShortcut 兜底；优先走 Media Session 自动映射）
│  ├─ store.ts        本地持久化：设置 / 凭据 / 服务器列表（JSON，落在 userData）
│  ├─ cache.ts        本机磁盘缓存（Chromium 会话缓存）的占用 / 清理 / 启动上限
│  ├─ files.ts        导出 / 导入的文本文件对话框（读入限 32MB）
│  ├─ probe.ts        后端探测（本地 Blob 解码，避免为它关掉 webSecurity）
│  ├─ local-files.ts  本地文件的收件口：启动参数 / macOS open-file / 文件对话框（排队 + 摇铃）
│  ├─ media-protocol.ts 两条自定义协议的声明 + 本地文件的媒体协议 songloft-media://
│  │                   （按 Range 读字节；见 §8.16、§8.25）
│  ├─ hls-relay.ts    外链 HLS 的中继协议 songloft-hls://（主进程代取，绕开 CORS；见 §8.25）
│  ├─ github-discovery.ts 「GitHub 发现」的请求与逐仓库核对（缓存 / 限流 / Token；见 §8.12）
│  ├─ release.ts      客户端更新：查 GitHub release，挑出本机该下的那份安装包（见 §8.21）
│  ├─ proxy.ts        「服务器配的那个代理，本机能不能用」：解析 + TCP 探活
│  ├─ net-path.ts     主进程出网：加速前缀 + Session 代理；配置那条不通就落直连
│  ├─ update-download.ts 安装包下载（进度 / 取消 / 落盘 / 校验），装交给系统（见 §8.21）
│  ├─ pending-update.ts 「下次启动时提示安装」那一条：记录校验 + 打开安装程序（见 §8.21）
│  ├─ dlna.ts         投送（SSDP 发现 + SOAP，纯逻辑在 shared/dlna.ts）
│  ├─ render-cache.ts 渲染缓存失效的落地：按 shared/render-cache 算出的目标清会话
│  ├─ trusted-frame.ts 「这条 IPC 是不是本应用自己的页面发来的」——纯函数，有单测
│  ├─ subtitle-window.ts 桌面歌词窗（独立窗口，纯显示）
│  ├─ window-form.ts  主窗口 ↔ 迷你条的形态切换与置顶链
│  ├─ tray.ts         托盘图标与菜单
│  └─ app-menu.ts     应用菜单（窗口无边框、看不到菜单栏，但它提供全局加速键）
├─ preload/        contextBridge 白名单 —— 渲染层唯一的对外通道（window.songloft）
├─ shared/         两侧共用的**纯代码**，无副作用、可直接单测
│  ├─ types.ts        后端数据模型（Song / Playlist / Facet…）
│  ├─ ipc.ts          IPC 频道常量 + 跨进程传输的类型 + 默认设置
│  ├─ bridge.ts       window.songloft 的接口定义（白名单的唯一事实源）
│  ├─ bridge-types.ts 桥接层的小类型
│  ├─ lyric.ts        歌词四路合并 + 解析 + 当前行/逐字定位
│  ├─ plugin.ts       JS 插件模型 / 排序纯函数 / 扩展页 URL 拼接 / PLUGIN_PARTITION
│  ├─ local-file.ts   本地文件播放：路径 ↔ 可播放地址 ↔ Song 的换算 + Range 解析（§8.16）
│  ├─ hls-relay.ts    HLS 中继：上游地址 ↔ songloft-hls:// 的编码 + m3u8 里的 URI 改写（§8.25）
│  ├─ data.ts         两份数据快照是否等价（页面切回时的**静默刷新**靠它判断「要不要动界面」）
│  ├─ metadata.ts     元数据缺口判定 / 「只补缺失」的合并 / 封面与标题的降级口径
│  ├─ github-discovery.ts 「GitHub 发现」的纯逻辑：清单 / Release 校验、搜索语句、卡片状态（§8.12）
│  ├─ update.ts       客户端更新：从 release 资产里挑「本机该下的那一份」（§8.21）
│  ├─ window-role.ts  「这个渲染进程是哪种窗口」的契约（main / subtitle，见 §8.17）
│  ├─ dlna.ts         投送：设备 / SOAP 动作 / 状态机的纯逻辑（§8.20）
│  ├─ render-cache.ts 渲染缓存该不该失效（客户端 / 后端 / 插件三个版本，§8.21 相邻）
│  ├─ playlist.ts     内置歌单 / 用户歌单的判定与标签
│  ├─ user-data.ts    userData 目录的选择（免安装版 / 覆盖变量 / 系统默认）
│  ├─ version.ts      版本号比较（认不出来的写法一律判「不比它新」，宁可少提示一次更新）
│  └─ links.ts        对外 URL 常量（本仓库 / 上游）
└─ renderer/       React 19 + zustand（`index.html` 一个入口，hash 决定窗口角色，见 §8.17）
   ├─ src/main.tsx    挂载：data-subtitle、拖放与右键的兜底、会话与设置两条启动线
   ├─ src/App.tsx     主窗口外壳（两个内容面 + 页面槽 + 播放条 + 迷你形态）+ 启动编排
   ├─ src/SubtitleApp.tsx 歌词窗（`#subtitle`）的根
   ├─ api/           client.ts（fetch 封装 / 401 单飞刷新 / 302 后的真实 origin）/
   │                 endpoints.ts（端点清单，来自上游 Flutter 实现）/
   │                 plugins.ts（JS 插件：列表 / 启停 / 卸载 / 顺序 / 商店）
   ├─ state/         「谁拥有事实」——每个 store 一个文件：
   │                 player-core（**播放核心**：音频 / 队列 / 歌词 / 音轨 —— 与窗口形态无关）/
   │                 playback-policy（起播时限 / 换源退避 / 阈值：纯函数，有单测）/
   │                 queue-ops（队列增删改：纯函数，有单测）/ play-order（按模式重建 order，
   │                 随机 = 洗牌 + 当前曲留队首；★ 任何重建 order 的地方都必须走它）/
   │                 hls-source（电台 HLS 的播放通道：hls.js 动态加载 + 失败分类 +
   │                 没 CORS 的源改走主进程中继，见 §5.3、§8.25）/
   │                 audio-focus（音乐 ↔ 扩展页的音频焦点：后起者胜，见 §8.26）+
   │                 audio-focus-policy（相位机：纯函数，有单测）/
   │                 usePlayer（真播放器的唯一出口，见 §8.17）/
   │                 local-lyrics（本地歌词文本的中转站：元数据写入、播放器读取）/
   │                 media-commands（托盘 / 媒体键的命令 —— 主窗口这一份）/
   │                 useAuth / useSettings / useSettingsPane / useUi / usePlaylists / useToasts /
   │                 useLocalFiles（本地文件的收件箱，免登录也能用，见 §8.16）/
   │                 usePlugins / useLibrary（曲库版本号 + 后台任务守望）/ useClientUpdate /
   │                 usePaneView / useSearch / useGithubDiscovery / useConfirm /
   │                 usePlaylistCreate / useSurfaceClose / song-metadata / song-prefetch /
   │                 dlna（投送）/ render-cache（缓存失效上报）
   ├─ components/    页面与外壳（**没有 `pages/` 这一层**，页面本体就在这儿）：
   │                 WinTopBar / Sidebar / PlayerBar / PlayerProgress / QueuePanel /
   │                 MusicPanes（曲库 / 收藏 / 歌单 / 最近播放四个 pane 都在这个文件里）/
   │                 LibraryCore（列表外壳，表尾三态：还在加载 / 「加载更多」/ 已经到底）/
   │                 LibraryViews（文件夹树 + 分面浏览）/ PlaylistDetail / SearchPane /
   │                 ArtistPage / AlbumPage（歌曲右键「查看歌手 / 查看专辑」的落点，
   │                 共用 EntityPageParts 的头部与 useEntitySongs 数据源；操作区在右上
   │                 （刷新在左、播放全部最右），列表上方 EntityToolbar 左侧给「歌曲 / 曲目 N 首」、
   │                 右侧管排序（音轨顺序为默认）与列表 / 缩略图视图；专辑横带无滚动条，
   │                 EntityAlbumBand 提供鼠标拖拽与按屏分页点（lib/carousel 算页、lib/use-drag-scroll 拖）/
   │                 SongMenu（新页面复用的歌曲右键菜单；rmenu 只管定位与键盘）/
   │                 SettingsPanel / LoginPage / HomePane / BigScreen（满窗播放）/
   │                 VideoStage（视频画面：把播放核心那颗 <video> 搬进满窗 + 叠当前歌词行）/
   │                 MiniPlayer（迷你条）/ MiniForm（迷你形态的整块内容）/ LyricRow /
   │                 ManualLyricSearch（大屏歌词区的「手动搜索歌词」弹窗）/
   │                 SelectionBar（多选操作条：手上有歌就先播 / 先入队，
   │                 全选模式下余下的由 loadAll 在后台补齐后接在队尾 —— 播放不等整份列表就位。
   │                 ★ 全选的 id 在路上时各页用**空数组哨兵**乐观置位 selectAllIds，
   │                 此刻操作条就得按全选口径行动，否则「提示已全选 → 立刻点播放」
   │                 会被当成行选中只播已加载的那一页且永不补齐。
   │                 ★ 四个消费方：曲库 / 歌单详情 / 我的收藏 / 最近播放。选中语义只有一份
   │                 （`lib/row-select.ts` 的 explorerSelect）。缩略图卡：左上角选择框 = Ctrl+点击，
   │                 单击是选中，双击与封面中央的播放钮才起播（播放钮不改选中集））/
   │                 ExtendedMode（扩展主框架：自绘顶栏 + 侧栏 + 更多菜单 + webview 画布）/
   │                 ExtensionsManage / ExtensionsPane / ExtensionsStore / ExtDetailModal /
   │                 RegistrySourcesModal / DlnaDialog / PendingUpdateModal / ConfirmDialog /
   │                 rmenu.ts（行级菜单的定位 / 开合 / 键盘导航 —— 纯工具，不是组件）
   │  （曲库一页四份内容：服务器的曲库（按标签）/ 服务器的文件夹（按目录）/ 电台
   │    （`type=radio`）/ 本机磁盘上的音频文件（唯一不需要登录的那一份，见 §8.16）。
   │    看哪一份由页头那颗「本地 / 电台 / 服务器」切换决定；「服务器」内部那两种看法
   │    （曲库 / 文件夹）是工具条右端的一对图标钮。）
   ├─ components/ui/ 纯展示原语：Button / Icon / ExtIcon / Cover / CoverImg / Select / Slider /
   │                 Tooltip / ToastHost / StatRow / PlaylistMetaModal / win-host（弹层定位）/
   │                 BrandLockup（顶栏品牌锁形，两个顶栏共用）/ WindowControls（顶栏三颗窗口钮）
   ├─ lib/           纯逻辑（能单测的都在这里，测试与实现同目录 `*.test.ts`）：
   │                 url（资源 URL 拼接）/ color / accent / format / cn（唯一的类名合并出口）/
   │                 responsive（断点判定）/ keyboard（isTypingTarget）/ stale / concurrency /
   │                 row-window（长列表的渲染窗口）/ row-select / row-sort / row-visibility /
   │                 song-row（后端 Song → 界面行）/ dataset / data / grad-of /
   │                 infinite.tsx（useInfinite / useInfiniteRemote：分页 + 拖拽冻结 + loadAll）/
   │                 play-all / reorder / dnd / scroll / scrollbar-hover /
   │                 window-role（「我在哪个窗口里」+「我是不是宿主」，见 §8.17）/
   │                 route（路由 → 页面槽 / 侧栏高亮 / lastPane 的映射）/
   │                 entity（专辑归组 / 音轨号降级排序 / 时长与截断文案，有单测）+
   │                 use-entity-songs（歌手页 / 专辑页：服务器单次查询或本机文件过滤）/
   │                 shortcuts（全局快捷键的判定）+ use-global-shortcuts（安装点）/
   │                 settings / recent / update-background /
   │                 use-dismiss-on-outside / use-free-drag / use-select-all-shortcut /
   │                 extensions / ext-icon / plugin-actions（停用 / 卸载，带副作用）/
   │                 plugin-host-bridge / plugin-view / github-view / wbui（原型类名常量）/
   │                 lyric-scrub
   └─ styles/        theme.css（令牌 + 六皮肤 × 明暗）/ base.css（外壳布局）
```

★ **标题栏以下是「一个可替换的内容面」**，两种形态由 `useUi.surface` 切换
（见 `App.tsx` 里并排的那两个 `.surface` 容器）：

| surface | 内容 | 谁在这儿 |
|---|---|---|
| `native` | 侧栏 + 工具条 + 主区 + 抽屉 + 播放条 | `App.tsx` 的 `pane`（`PaneId`，`lib/data.ts`）：首页 / 曲库 / 歌单 / 我的收藏 / 最近 / 搜索 / 设置 |
| `extensions` | 扩展主框架：左扩展侧栏 + 右内容面 | `ExtendedMode` 的 `view`（`ExtView`：管理 / 商店 / 某个扩展；商店是管理下面的一层，从那一页右上的按钮进），见 §8.12 |

**两面都挂在 DOM 里，只把不走的那一面藏起来**（`.surface[data-hidden]`）。两条容易做错：

* **藏法必须是 `display: none`**（`.surface[data-hidden='true']`，见 `styles/base.css`）：
  只靠 `z-index` / `pointer-events` 沉到下面不够 —— Chromium 收集拖拽区域时不看这两者，
  隐藏面里的 drag 声明照样生效，会和活动面抢同一块矩形；`display:none` 的元素不进 layout
  tree，才真正不贡献区域。隐藏面另有一整条 `-webkit-app-region: no-drag` 兜底。
* **两面各留各的状态**：原生面停在哪个页面、扩展面在商店的第几页 / 正在看哪个扩展，互不
  覆盖。标题栏那两个入口的主点击走 `showSurface`（只换面、不动任何一面的内容）。

**原生面内部同样是「挂着，只藏不走」**：`state/useUi.ts` 的 `nativeRoute` 是**唯一路由**，
`navigate(route)` 写路由并把上一页压进 `history`（上限 40），`back()` 就是 Alt+← 的实现。
`App.tsx` 按「页面槽」挂载：`lib/route.ts` 的 `slotOf(route)` 把 13 条路由并成 9 个
`.page-keep` 容器 + `data-hidden`（首次访问才挂、之后不卸）。于是切页只换「显示哪一槽」，
页面里的筛选条件 / 排序方式 / 视图模式 / 滚动位置都还是离开时的样子（滚动因此交给每个槽
自己的 `.page-keep`，共用一个滚动容器会把上一页的 `scrollTop` 带过去）。
`.page-keep[data-hidden='true']` 与 `.surface[data-hidden='true']` 一样是 `display:none`：
不参与布局，隐藏期间无限滚动的 IO 哨兵也不会误触发。

| 原生路由 | 落点 |
|---|---|
| `home` / `playlists` / `playlist{id}` / `favorites` / `recent` / `search` / `settings` | 各一槽 |
| `library` / `folders{path}` / `radio` / `local` | **同一个槽**（一个 `LibraryPane` 实例） |

四条曲库路由共用一槽是刻意的：一个实例的筛选 / 排序 / 已加载分页在来源之间共享，
拆四槽会让四份实例各拉一遍服务器曲库。换来源 = `navigate({name:'radio'…})`，
进下一级目录 = `navigate({name:'folders', path:'/music/陈屿'})` —— 所以 Alt+← 天生能逐级退回，
页面自己不用再记路径栈。三条容易做错：

* **页面组件不许自己读「当前路由」**：常驻之后，不活跃的那份实例读到的已经属于别人了，
  会当场变脸。参数一律由外层经 props 传进去（`LibraryPane` 收 `route`、`PlaylistsPane`
  收 `detailId`），动作可以收 `useUi(s => s.navigate)`。
* **非活跃槽要用「该槽最后一条路由」渲染**（`App.tsx` 的 `lastLibraryRoute` /
  `lastPlaylistsRoute`）：共用一份当前 route 的话，歌单详情 / 目录参数会被别的页覆盖。
* **落点与免登录守卫在 `lib/route.ts`**（`guestFallback` / `restorableOf` / `routeOfRestorable`）：
  免登录时读后端的页面一律让回 `local`，`lastPane` 仍只落五个值（曲库四种内容都记 `library`）。
  `state/useUi.ts` 的 `history` 只在 `navigate` 里压；启动落点用 `setNativeRoute`（不进历史）。

代价是数据的新鲜度不再由「重新挂载」自动保证，改由那三个数据 hook 自己盯（见 §5.8）。

⚠️ **E2E 的可见性过滤是全局的**：两面都在 DOM 里，而扩展面里也有一个用同一套 class 的侧栏。
`scripts/e2e/lib/dom.mjs` 的 `vis()` 同时排除 `[data-hidden="true"]` 与 `[inert]` 子树 ——
不经过它直接 `querySelectorAll` 就会拿原生面那个侧栏的中心去量扩展面的图标，得到一个恒定的
几十 px（断言「红了」，其实什么都没测到）。

⚠️ **同一个理由，页面槽常驻之后巡检的选择器一律走注入的 `window.__t` 助手**（内部是
`lib/dom.mjs` 的 `vis()`）：它把范围收回「不在 `[data-hidden]` 子树里」的那一份。
直接用 `document.querySelectorAll` 会把藏在别的页里的 `.song-row` / `.card` / `.chip`
一起数进来 —— 计数翻倍，而断言看着还"挺像那么回事"。

扩展面里**没有播放条**（宿主播放不会因此中断：音频是模块级对象、不挂在 DOM 上，见
`state/usePlayer` 的 `audio`），此时控制播放只能靠媒体键 / 托盘 / MPRIS。

**看播放器还有另外两个姿势**，都不属于 `surface`，也别往路由里塞（路由是"去哪一页"，
它们只是换个姿势看同一个播放器 —— 混进历史会让「返回上一页」退回到"收起满窗播放"这种中间态）：

* **满窗播放**（`useUi.fullPlayer`，`components/BigScreen.tsx`）：底栏那颗封面点一下，
  标题栏以下整块换成大封面 + 歌曲信息 + 歌词 + 控制条，收起钮 / Esc 出去。
  它是**原生面里的一个浮层**（`z-index: 35` —— 压在播放条之上、标题栏之下，标题栏是无边框
  窗口唯一常驻的拖拽区与关闭入口，不能被它吃掉），但上边界要**伸到标题栏底下**
  （`top: -titlebar-h`，内容靠 `padding-top` 让开），标题栏再由 `.shell[data-fullplayer]`
  换成透明底 —— 满窗播放时这两块要的是**同一张**底色，各画一份「看着差不多」的糊封面
  在接缝处一定对不上。切去扩展面时它跟着一起被藏，切回来原样还在；
  底下的页面一直挂着没被卸载，收起后仍是离开时那一页。
* **迷你播放器**（底栏那颗按钮，`components/MiniPlayer.tsx`）：**同一个 BrowserWindow** 缩成
  条块（`useUi.windowForm === 'mini'`，窗口几何见 `main/window-form.ts`）—— 主窗口的 React 树
  不卸载，只是主形态那一层被 `data-hidden` 藏起来，所以切回来还是离开时那一页。
  ★ 双击音频文件起的那一趟也是这个主窗口：主进程给它 `?form=mini`，首帧直接渲染迷你形态，
  点恢复按钮 `setWindowForm('main')` 切回完整界面。**没有**第二个播放器窗口、也没有快照桥。
  ★ 历史上曾有独立迷你窗（`#mini-host`）与跟随者（`#mini`）：都已删除。别再加回来 ——
  那是第二份播放状态，迟早与真播放器漂移。
  播放的核心（`state/player-core.ts`：音频 / 队列 / 歌词 / 音轨 / 音量）因此**不知道自己在哪个
  窗口里**，`state/usePlayer.ts` 就是它**唯一的出口**（不再按窗口角色分流）。
  于是 `QueuePanel` 这类组件读的都是同一个 `usePlayer`，一个分支都不必分。

新加播放相关的界面时照着这条走：读同一个 `usePlayer`、复用 `PlayerProgress`（"拖动期间只动
本地 scrub、松手才 seek"只有那一份）与满窗播放里的歌词区（`components/BigScreen.tsx`，纯定位
逻辑在 `lib/lyric-scrub`），别复制一份状态出去 —— 也**别在组件里读「当前是哪个窗口」**：
那是 `usePlayer` 与 `lib/window-role` 的事。

---

## 5. 架构与数据流

1. **渲染层是「不可信的」**，所有系统能力经 `preload` 白名单（`window.songloft`）转出，
   注册在 `src/shared/bridge.ts`，实现在 `src/preload/index.ts`，由 `ipcRenderer.invoke` 落到主进程。
2. **IPC 频道名一律用 `IPC` 常量**（`@shared/ipc`），不要写字符串字面量 —— 先加常量再接线。
3. **播放**走 `HTMLAudioElement` + **Media Session API**。Chromium 会把它自动映射成 Linux 的
   MPRIS / Windows 的 SMTC / macOS 的 Now Playing，**不需要**为每个平台写原生桥。
   键盘媒体键另走 `globalShortcut` 兜底。
   ★ 这套是**装出来的**，不是白来的：`installMediaSessionHandlers`（动作）、
   `installNowPlayingSync`（托盘快照）与 `installMediaCommands`（托盘 / 媒体键命令的落点）
   都在 `App.tsx` 的启动编排里各调一次 —— 播放器只有一个宿主窗口，双击文件起的那一趟也挂
   同一个 `App`。这三条漏了不会报错，症状是「MPRIS / 托盘里按播放，一点反应都没有」。
   **唯一例外是 HLS 电台**：Chromium 桌面版不支持 `<audio src="…m3u8">`（只有 Android
   Chrome / Safari 自带解析），而后端对 HLS 电台返回的恰好是 `/songs/{id}/play.m3u8`。
   于是 `state/hls-source.ts` 用 hls.js（MSE）接管这一路，`.m3u8` 之外一条都不碰；
   它走不通时（没有 MSE / 跨域 / 编码不受支持）换源链会请服务端转一条 mp3 裸流
   （`radio_transcode=mp3`，地址要去掉 `.m3u8` 后缀 —— Chromium 按后缀判协议，见 `lib/url`）。
   **没有 CORS 的源由主进程代取**（`songloft-hls://` 中继，见 §8.25）：hls.js 只是在
   `loadSource` 时换了个地址，读到的每一份列表都已改写回中继地址。视频与**外链** HLS 一律
   走它；后端自己的 `/songs/{id}/play…` 直连（那份响应本来就带放行头）。
   **视频（`is_video`）不是第二条管线**：那颗媒体元素本身就是 `<video>`，视频只决定
   「要不要把画面摆到界面上」（满窗播放挂载 `components/VideoStage.tsx` 时把元素 append
   进 `.video-stage`，卸载时由 `parkMediaElement()` 挪回离屏容器），
   URL 上只多一个 `media=video`（见 §8.24）。
4. **媒体地址带 `access_token` 查询参数**（`lib/url.ts`）：封面/音频是交给 `img` / `audio` 直接请求的，
   走不了带 `Authorization` 头的 fetch 封装。
5. **封面取主色由主进程代取字节**（`cover:extract`）：渲染层直接读跨域 `canvas` 会污染画布。
6. **持久化只在主进程**（`store.ts`）：设置（本地偏好）/ 凭据（token）/ 服务器列表。
   渲染层启动时拉一次，之后靠 IPC 读写。
7. **曲库数据的各处副本靠一个「版本号」收敛**（`state/useLibrary`）：歌单与收藏在
   `usePlaylists` 里，曲库 / 搜索 / 歌单详情 / 文件夹 / 首页的列表则在各自 hook 的本地 state 里。
   而「扫描曲库」（含强制扫描）与「刷新元数据」是**服务端的后台任务**，客户端没有推送通道 ——
   任务一结束就把 `useLibrary.revision` +1：各页在自己的 effect 里盯它重取
   （`MusicPanes` 的 `refreshServer`、列表的 `resetKey` 带上 `revision`），store 级的副本由
   `invalidate()` 重载。守望（`watchTasks()`）进应用查一次、在跑就轮询到停，
   **不依赖设置页是否挂在界面上**（刷新元数据动辄几分钟，用户多半已经走了）。
   8. **切换页面时自动刷新，但只在数据真的变了才动界面**：页面槽是常驻的（见 §4 那段），
   所以「切回来」不再有重新挂载这一次机会 —— 重取由 `lib/stale.ts` 的 `useStaleReload`
   按 TTL 触发（页面必须处在可见的那一槽才真的发请求），到货后用 `shared/data.ts` 的
   `sameData` 与手头这份比：**一样就一个字都不改**（不显示加载态、不重设列表、不动滚动位置），
   不一样才更新（退回第一页 —— 与手动点「刷新」同一条路径）。
   手动刷新、筛选条件变化、`revision` 变化照旧走「明着加载」。

---

## 6. 硬性约定

* **渲染层不得** `import electron` / `node:fs` / `node:child_process` —— ESLint
  `no-restricted-imports` 会拦。需要新能力就「加 IPC 常量 → preload 白名单 → 渲染层调 `window.songloft`」。
* **`shared/` 只放纯代码**：无副作用、不读全局、不 import electron。这样它既能被两侧复用，又能直接单测。
* **代码风格**：Prettier 说了算（`printWidth: 100`、无分号、单引号）。`pnpm run format` 一键修。
  源码文件**不允许**超出 `printWidth` —— `format:check` 挂在 `check` 里，超了会红。
* **注释与文档用中文**，且解释「**为什么**」而不是复述代码。
* 优先用约束把错误变成不可能（类型、常量、断言脚本），而不是靠注释提醒。
* 遵循 DRY：同一个值出现第二处时，提取到 `shared/`（例如 `shared/links.ts` 的两个 URL）。
* **不要为了通过 lint 而写 `eslint-disable`**：先判断规则是不是在指出真问题。

---

## 7. 验证方式（各自能抓到什么）

| 手段 | 能抓到 |
|---|---|
| `pnpm run check` | 类型错误、lint、格式、`shared/` 纯函数的行为（单测） |
| `pnpm run e2e` | **界面真的渲染成了什么**：真实点击 + DOM 断言 + 截图 |
| `pnpm run verify:package` | **打包产物里的桌面集成**是否正确（解包 deb / AppImage / tar.gz 后断言） |

**为什么必须有 E2E 而不只是截图**：截图看着正常、实际少几行的缺陷是真实发生过的
（见下节「歌词丢行」）。E2E 的断言用**内容**而不只是计数 —— 例如流派分面的卡片数与歌手分面
同为 5，只数个数区分不出「有没有点中 chip」，所以断言的是卡片的**文字**变成流派名。

`scripts/e2e/` 的结构：

| 文件 | 职责 |
|---|---|
| `run.sh` | 起 mock + Xvfb + Electron；端口预检；`setsid` 进程组收尾 |
| `server.mjs` | 确定性 mock 后端（43 首 / 3 歌单 / 3 插件 / 4 商店条目…） |
| `drive.mjs` | 编排器：连 CDP → 按场景跑 → 写报告 → 用退出码表达结论 |
| `lib/cdp.mjs` | CDP 连接、事件缓冲（console / 异常 / 网络）、截图 |
| `lib/dom.mjs` | 注入 `window.__t`：可见性过滤 + 语义锚点 + `counts()` 统计 |
| `lib/assert.mjs` | 断言 DSL（exactly / containsAll / equals / matches…） |
| `lib/runner.mjs` | 步骤执行：动作校验、期望轮询、失败现场 |
| `lib/report.mjs` | JUnit XML + 中文摘要 + GitHub 注解 |
| `scenarios/*.mjs` | 10 组用户流程（`_prelude.mjs` 是共用前置） |
| `install-deps.sh` | CI 系统依赖（探测 `libasound2` / `libasound2t64`） |
| `smoke-packaged.sh` / `.mjs` | Linux 打包产物的启动冒烟 |
| `shots.sh` / `shots-baseline.mjs` | 文档用图与视觉基线 |

产物落在 `.e2e/`（已 gitignore）：`shots/`（每步一张）、`failures/`（失败现场）、
`report/summary.md` + `report/junit.xml`、`app.log` / `mock.log`。

一次巡检 **10 个场景**，覆盖：外壳与启动 / 曲库（分页到底、类型与分面筛选、文件夹逐级进入、
服务器 / 电台 / 本地来回切）/ 歌单 / 最近 / 收藏 / 搜索（含空态）/ 多选与右键菜单 /
播放（队列与满窗歌词、迷你形态）/ 设置八个分区与两个更新弹窗 / 扩展面（管理、商店、订阅源、
扩展页 webview）/ 退出登录与重新登录。判定标准、锚点契约与排障手册见
[`docs/e2e.md`](docs/e2e.md)。

⚠️ **迷你形态与主界面共用同一个 BrowserWindow**（`.form-main` / `.form-mini`），不再是
第二个 CDP target；双击文件起的那一趟只是首帧停在迷你形态，e2e 断言改用形态而不是窗口数。

`pnpm run shots` 从这些截图生成**文档引用**的两份东西，`README.md` 与 `docs/development.md`
引的就是它们（都是生成物，改界面后重跑，别手工截图替换）：

| 产物 | 用途 |
|---|---|
| `docs/screenshots/*.png` | 主要界面单张图（1440 宽折到 1080），嵌进 README |
| `docs/e2e-walkthrough.png` | 全部巡检状态的覆盖图，一格一步带步骤名 —— 用于一屏扫出「哪一格是空的」 |

截图一律是**浅色主题**：`fixtures/config.json` 里把 `theme` 写成了 `light`（`system` 在无桌面
偏好的 Xvfb 里本来也解析成浅色，写死只是为了避免随环境漂）。断言与主题无关，想换深色改这一项。

⚠️ 断言口径：`settingText` / `modalText` 取的是**整段字符串**；`containsAll` 现在对数组与
字符串一视同仁（`lib/assert.mjs`）。新增断言前先读 `docs/e2e.md` §5 的锚点契约 ——
`rows` 只是渲染出来的行，总数看 `.vh-sub`；长列表与文件夹树要先 `LOAD_ALL`。

---

## 8. 雷区（都已踩过，改之前先读）

### 8.1 桌面身份：`.desktop` 文件名 = 身份 + `.desktop`，且身份**别以 `.desktop` 结尾**

Electron 的权威口径：`app.setDesktopName(name)` 的 `name` 去掉结尾那层 `.desktop` 才是
**应用身份**（Wayland 的 `app_id` / X11 的 `WM_CLASS`）。GNOME / Dock 就是拿这个身份去找同名
`.desktop` 条目，并据此把窗口与已固定的启动器图标合并。

本项目身份 = `io.github.edwinhuish.songloft-desktop`，四处取值：

| 位置 | 值 |
|---|---|
| `package.json` → `desktopName` | `io.github.edwinhuish.songloft-desktop` |
| `src/main/index.ts` → `app.setDesktopName()` | `io.github.edwinhuish.songloft-desktop` |
| `electron-builder.yml` → `appId` / `StartupWMClass` | `io.github.edwinhuish.songloft-desktop` |
| 安装后的 `.desktop` 文件名 | `io.github.edwinhuish.songloft-desktop.desktop` |

⚠️ **身份刻意不以 `.desktop` 结尾。** electron-builder 的算术是固定的
（`getDesktopFileName()` 削掉一层 `.desktop`、`FpmTarget` 拼装时再补一层）。若身份**自己也以
`.desktop` 结尾**（本仓库历史取值 `com.songloft.desktop` 正好踩中），「文件名 → 身份」会多削
一层，只能靠「多写一层后缀」抵消 —— 而 `com.songloft.desktop` 与
`com.songloft.desktop.desktop` **视觉上"都以 `.desktop` 结尾"**、`StartupWMClass` 也都对、
构建更不报错。改用反域名形态后这类歧义不复存在，**别再改回去**。

**症状是静默的，而且不只是外观**：GNOME 50 起 `xdg-desktop-portal` 会拿这个身份换门户授权，
对不上时 `globalShortcut` 被直接拒绝（`org.freedesktop.portal.Error.NotAllowed`）
**且错误不冒到应用层**（Electron #52218）—— 本项目的媒体键兜底正走这条路。

**改上面四处中的任何一处，必须同时改其余几处，并重跑 `pnpm run verify:package`。**

### 8.2 `ELECTRON_RUN_AS_NODE=1` 会让 Electron 退化成纯 Node

部分 agent / CI 的 shell 会导出它，症状是主进程一启动就崩（或 `electron.app === undefined`）。
跑脚本或调试时：`env -u ELECTRON_RUN_AS_NODE -u NODE_OPTIONS`。

### 8.3 AppImage 的 AppArmor profile 要单独带

deb 那份由 electron-builder 内建生成并自动安装；**AppImage 没有安装步骤**，必须靠
`extraResources` 带上，否则 Ubuntu 24.04+ 上双击没反应（终端里却能跑）。

### 8.4 `build/` 不进包

`buildResources` 不参与打包。运行期要读的文件（如托盘图）必须写进 `extraResources`。

### 8.5 图标渲染会静默丢渐变

ImageMagick 渲 SVG 可能整体渲成黑白**且退出码为 0**。`scripts/make-icons.sh` 因此改成
用 Chrome 渲染，并在渲染后用**色相直方图**断言至少 3 个色相族（另有灰度图反向验证，确保断言本身有效）。

### 8.6 歌词「四路合并」的静默丢行

后端可能同时给 `lyric` / `tlyric` / `rlyric` / `lxlyric`。**主歌词（`lyric`）定义行集**，
逐字歌词（`lxlyric`）只**挂靠**到对应行上。历史缺陷是 `base = wordSource ?? main` ——
一旦有逐字歌词就整份换掉主歌词，于是逐字源没覆盖的行被**整行丢弃**，
表现为「歌词莫名其妙少几句」且无任何报错。回归用例在 `src/shared/lyric.test.ts`。

### 8.7 时间戳对齐要用容差最近邻，不要分桶

上游/后端对同一句的时间戳可能有 ±ms 级写法差异。按固定宽度分桶（`Math.round(t * 50)`）
会让 `12.000` 与 `12.010` 落进相邻两桶而漏配。现在用单调游标 + 容差内最近邻
（`ALIGN_TOLERANCE = 0.04`）。

### 8.8 CSP 只在打包态注入

开发态要连 HMR 的 websocket 与 react-refresh 的内联脚本，套上 CSP 会直接打断热更新。

### 8.9 `sandbox: true` 决定了 preload 必须是 CJS

沙箱环境不支持 ESM preload，`electron.vite.config.ts` 里因此把 preload 的产物固定成 `.cjs`。

### 8.10 写校验脚本时的三类「假结果」

`scripts/verify-package.sh` 的注释里记了三条（都对它自己踩过）：

1. **别用 `X="$(函数)"` 从「会打印报告的函数」里取值** —— 报告函数既 `echo` ✓/✗ 又要回传值，
   命令替换会把**整份报告**当成返回值，断言于是永远失败。多返回值走全局变量。
2. **`set -o pipefail` + `grep -q` 会 SIGPIPE 假阴性** —— `tar -tzf x | grep -q y` 明明命中却判失败。
   先把输出落成变量，再单独 grep。
3. **路径含空格就别按空白切列** —— productName 是 `Songloft Desktop`，落地成 `/opt/Songloft Desktop/…`，
   `awk '{print $1}'` 会截断。

### 8.11 任务栏图标：Wayland 下只能靠**宿主上**的 `.desktop`，窗口 icon 传不出去

GNOME / Wayland 画任务栏（Dock / Alt-Tab）图标**不看窗口**：`xdg_toplevel` 协议里没有图标字段，
合成器至今也没提供 `xdg-toplevel-icon-v1`（本机 `WAYLAND_DEBUG=1` 抓到的全局列表里就没有它），
所以 `BrowserWindow({ icon })`（落到 X11 的 `_NET_WM_ICON`）只在 X11 / Windows / macOS 生效。
GNOME 认图标只有一条链，**任何一环断掉都只是画一个占位齿轮，没有任何报错**：

```
窗口上报的 app_id（= app.setDesktopName() 的入参 = package.json 的 desktopName）
  → 宿主上 $XDG_DATA_DIRS/applications/<app_id>.desktop（以及 ~/.local/share 那份）
  → 条目里的 Icon=（图标名）交给图标主题解析
```

关键是「宿主上」：gnome-shell 进程的 `XDG_DATA_DIRS` 是登录时就定下的（flatpak 导出目录 +
`/usr/local/share` + `/usr/share` + snapd），**不含任何 AppImage 挂载点**，而挂载点
（`/tmp/.mount_*`）在应用退出后还会消失。所以「双击即用」的 AppImage / tar.gz / 开发态在
GNOME 上必然只剩齿轮 —— 这是 GNOME 的已知限制（KDE 宽容是因为 KWin 会回退到窗口自己报的
图标，GNOME 不会）。`.deb` 例外：electron-builder 会装系统级条目 + hicolor 图标。

于是本仓库的策略是「**产物自身合规 + 显式集成**」，刻意**不在运行时偷偷往 `$HOME` 写文件**：

* `linux.icon` 指 `build/icons`（**目录**，16…512）而不是单张母版。electron-builder 会把目录里
  每个文件按它自声明的尺寸投进 `usr/share/icons/hicolor/<size>/apps/`；给单张 1024×1024 时
  产物里只会出现 `hicolor/1024x1024/` 这一个目录，而 hicolor 的 `index.theme` **没有声明**
  1024x1024 —— 「`Icon=` → 图标文件」这一步就会静默查不到（桌面集成工具照搬这套目录结构，
  一样查不到；1.0.0 的 AppImage 正是这个毛病）。`scripts/verify-package.sh` 的
  `check_icon_link` 同时断言「`Icon=` 有同名文件」和「落在被声明过的尺寸目录里」。
* 想让**开发态**或某个 AppImage 真的显示图标，跑显式命令 `pnpm run desktop:install`
  （`install [启动目标]` / `uninstall`，见 `scripts/desktop-integration.sh`）。它只写
  `$XDG_DATA_HOME/{applications,icons/hicolor/512x512/apps}` 两份文件、把路径打出来，
  不碰 `/usr`、不要 sudo，也不覆盖用户手工维护的条目（认 `X-Songloft-Managed=true` 标记）。

⚠️ 别把 `BrowserWindow` 的 `icon` 当成任务栏图标的解决方案（见 §9）：它解决的是另外三个平台；
Wayland 下缺的永远是宿主上那份 `.desktop`。

### 8.12 扩展（JS 插件）：装在后端，宿主只是遥控器

插件本体（manifest + `static/` + QuickJS 沙箱里的 JS）全在**服务端**，客户端不存任何插件
二进制。本地只存两样轻量配置：**谁出现在扩展侧栏里**（启用与否）与**谁在前**（`plugin-order`，
键是 `entryPath` 而不是 id）。排序纯函数在 `shared/plugin.ts` 的 `applyPluginOrder` ——
四条语义（孤儿条目跳过、重复取首个、未列入的按原顺序落尾、不改入参）来自上游
`plugin_order.dart`，回归用例在 `shared/plugin.test.ts`。

**承载用 `<webview>` 而不是 `<iframe>`**：`<iframe>` 是跨源的，宿主没有任何 API 能单独
静音它、也不知道它在不在出声（`webContents.setAudioMuted` 是整窗口级的，会连播放器一起
静音）。而「右键 → 静音」与「扩展图标上的播放中蒙版」正是要这两件事。给得太少会静默
失效，所以要记住四条配套约束：

1. **独立 session**（`shared/plugin.ts` 的 `PLUGIN_PARTITION`）。`applyCsp()` 是
   `defaultSession.webRequest.onHeadersReceived`，改写的是**整个会话**的响应头 ——
   插件页也在同一个来源上，不隔离就会被套上宿主的 CSP，症状是插件莫名其妙地坏掉、
   **且没有任何报错**。代价是权限拒绝与证书校验要给那份 session 单独配一遍（见
   `main/index.ts` 的 `hardenPluginSession`）。
2. **webviewTag 必须配套加固**：`will-attach-webview` 里把 guest 的 `preload` 删掉、
   `nodeIntegration` 关掉、沙箱与上下文隔离打开。开着 `webviewTag` 而不管它，等于把
   「要不要 Node」交给页面自己声明。
3. **画布只挂一个扩展，但「去管理页」不卸载**（见 `components/ExtendedMode.tsx` 的
   `mountedId` 与 `PluginWebView`）。视觉上永远只有一个槽位；`sel` 回答「现在在看哪一页」，
   `mountedId` 回答「画布上挂着谁」—— 后者在切到管理页 / 商店时刻意保留，回来只换显隐。
   只有**切到另一个扩展 / 插件被停用 / 卸载 / 换服务器**才真正销毁重建。
   ★ 反过来也别做多页保活池：每个 guest 是一个 Chromium 渲染进程，代价按页线性增长。
4. **webview 必须显式给 display 与尺寸**，否则默认 `inline` 把高度塌成 0，表现为「加载了
   却看不见」。
5. **扩展页 URL 只在挂载那一次定型**（`useState` 初值，不是 `useMemo`）。`<webview src>`
   属性一变就会导航 —— 跟 `key` 变是同一件事。决定「要不要换页」的只有调用处给的 key：
   `entryPath | version | updatedAt | baseUrl`。三条更新通道各自独立、都不重载页面：
   切页 / 主题 / token。主题走既有桥接推送（`pushTheme` + `globalProps.theme`），
   token 走 `lib/plugin-host-bridge` 的 `authTokenScript` 注入 `localStorage['songloft-auth']`
   （后端 `common.js` 的 `buildHeaders()` 每次请求都重读它，已核实）。

**扩展是一个「去处」，不是一排页签**：标题栏上只有左上角那一个「扩展」入口（拼图图标 +
文字，右侧还带一颗下拉三角），点主操作把标题栏以下整块换成扩展主框架（`showSurface`：
只换面，所以**上次停在哪一页就还是哪一页**，见 §4 那张表）—— 左是扩展侧栏，右是内容面
（插件管理 / 插件商店 / 某个扩展的 `webview`），三者在右侧那一栏里换，框架本身不动。
那颗下拉三角是「不必先进框架再点一次」的那条近路，内容是**插件管理 → 分割线 →
当前已开启的扩展**：扩展项**没有二级菜单**，点一下直接进去。
它刻意只做**跳转**，管理动作一律留在「插件管理」那一栏（那儿有整行位置摆开关和按钮）。
**静音也在那一栏**：`ExtensionsManage` 的 `RuntimeBadge` 只在「正在出声 / 已静音」时出现，
写 `runtime.muted`、由 `PluginWebView` 落成 `webview.setAudioMuted`。侧栏那颗状态点只做
**指示**（有声 = `i-volume`、静音 = `i-volume-x`），不做开关 —— 侧栏行本身已是 `<button>`。

★ **插件商店是插件管理下面的一层**，侧栏与那颗下拉里都**不**单列它：入口是插件管理页
右上角那颗「插件商店」，原路返回是同位置的「插件管理」（侧栏里那条也行 —— 侧栏被设成
`hidden` 时前者是唯一退路，所以商店页头必须留着它）。于是 `pane === 'store'` 时侧栏那条
插件管理也亮着：商店属于这一节，而不是「什么都没选中」。两栏并排摆着的时候，用户得先在
「逛」和「管」之间做一次没有必要的选择。

侧栏段落固定：**顶部一条固定入口**（插件管理）、**中间一列已安装扩展**（可滚动）、
**右下角那颗「收起 / 展开」**。三条容易做错的地方：

* **侧栏复用主导航那一套 class**（`.sidebar` / `.nav-item` / `.sidebar-playlists` /
  `.sidebar-toggle`）：折叠时的图标居中、文字淡出、左侧强调条、滚动区让位都是现成的，另写一套
  必然与那边慢慢漂开 —— 两个侧栏宽度相同、折叠动效相同，本来就是一回事。列宽也共用
  `--sidebar-current` / `--sidebar-w` 那套令牌（`.ext-frame` 与 `.shell-body` 是同一套算术）。
* **收起/展开那颗按钮是贴在右下角右边缘上的一条窄条**（`.sidebar-toggle`：绝对定位、
  `right: 0`、13×26、**无底色**、颜色走 `--accent`）。它原来是一条占满整宽、带文字的底行，
  两条侧栏各吃掉 39px 高，而那里只剩这一个动作。两条随之而来的约束：**列表容器要留 34px
  底部空档**（无底色就压不住文字，只能让最后一行整个让开，否则歌单条数会与图标叠在一起）；
  **hover 不能靠底色**（.icon-btn 那条 hover 底色要在这儿压掉），改成与 `--text-1` 混一档
  提高对比度 —— 暗色主题下变亮、浅色主题下变暗，两边都是「更清楚」。
  没有可见文字 → 提示与 `aria-label` 任何时候都要挂。
* **中间那一列只列 `isDisplayable` 的**（启用且有 `entryPath`）：停用与「运行异常」的没有可
  打开的页面，列出来也点不动。它们在插件管理页里照样看得到、处理得了。
* **侧栏形态是设置项**（`settings.extensionSidebarState`：`expanded` / `collapsed` / `hidden`，
  与主侧栏那份分开存 —— 两者宽度、用途都不同），不进 `useUi`：这个框架没有「窗口太窄就自动
  收起」那一套。★ **一个设置既是「默认」也是「当前」**：右下角那颗按钮只在前两档之间切，
  三档的显式选择器在插件管理页顶部 —— 别再加一份「默认值」与「临时值」，那两份迟早对不上。
  `hidden` 时 `<nav>` **整个不渲染**（不是宽度给 0：那样 border-right 会留一道没用的竖线），
  于是那颗收起按钮也随它一起没了 —— 插件管理页那个选择器是唯一能改回来的地方
  （所以界面上把这句话写了出来）。

★ **`PluginWebView` 在框架里常驻**（哪怕当前显示的是插件管理 / 商店，只是 `display: none`
藏起来）。框架把它整块卸掉等于：用户点一下「插件管理」，正在放的歌就断了，回来还要重走一次
冷启动（插件页 HTML 是 `no-cache`，后端 QuickJS 冷启动 100–500ms）。两条实现约束：

* 管理页与画布是**两个并列的 `.page-keep` 容器**，非活动一方带 `data-hidden="true"` + `inert`。
  不能只写 `display:none`：e2e 的 `vis()` 只认这两个判据（见 §4 那条警告），否则
  `pluginWebviews` 会把藏起来那个也数进去。
* 画布背后继续出声是**刻意**的（切走不销毁）。所以管理页行内必须有 `RuntimeBadge`
  的「播放中 / 已静音」与静音开关 —— 否则用户根本不知道声音从哪来。

**标题栏现在很朴素**（`components/WinTopBar.tsx`，2026-11-30 核对）：左端 logo + 一枚
「音乐 / 扩展 →」分段切换，中段搜索框（窄窗收成一颗图标，容器查询驱动），右端设置 / 迷你 /
窗口控制三组按钮。**没有拆分按钮、也没有下拉菜单** —— 早先文档里那套「两颗拆分按钮 +
`anchor` / `aria-expanded`」说的是重建前的设计稿，随它一起消失的还有 `ContextMenuHost` 与
`html[data-menu]`。

菜单只剩行级一种：`components/rmenu.ts` 的 `useRmenu`（曲库、歌单详情、队列行、`SongMenu`，
以及扩展管理页行尾的「更多操作」/右键菜单共用）。容易做错的：

* **收起条件要成对摘掉**：外点（document 的 click / contextmenu）、Esc、滚动（捕获阶段）、
  窗口缩放，四条缺一条就很难用；加与摘都必须用**具名函数** —— 内联箭头在 cleanup 里摘不掉，
  而这四条曾经每换一次菜单目标就多挂一份。
* **定位只在 `placeRmenu` 里算，别在 CSS 里锚方向**：它负责「下方放不下翻上方、右侧塞不下
  翻左、四周夹 8px」，菜单类只留观感（`.rmenu` 与 `.ext-menu` 都是 `position: fixed`）。
  扩展管理页曾经把 `.ext-menu` 写成 `position:absolute; top:calc(100% - 4px)` 贴在行下方，
  结果最后一行（最外层 `.ext-scroll` 是 `overflow-y:auto`）的菜单落到可视区之外 —— 看不到
  也点不到。fixed 是必须的：绝对定位既翻不了方向，也会被滚动容器裁掉。
* **豁免选择器是菜单锚点的语义**：`closeSel` 让「再点一次锚点」由组件自己 toggle（不被
  document 的 click 先关后开），`ctxSel` 让「右键换到另一行」由组件挪菜单（不被同一次事件里的
  contextmenu 监听抵消）。锚点用 `data-*`（如 `data-ext-more`），不要退回类名。
* **点到 `<webview>` 里的那一击收不到**：guest 在独立进程，click 不进宿主文档，所以
  「点扩展页收起菜单」不能指望 document 监听。
* **管理动作只有一处**：侧栏 / 管理页里要加「停用 / 卸载」入口，走 `lib/plugin-actions`
  而不是另写一份 —— 卸载确认里那句「数据会一并删除」漏一次就是真的丢数据。

标题栏的布局全写在组件里的原子类上，`base.css` 只留一条基线：`.titlebar { -webkit-app-region: drag }`
（里面的 `button` / `input` 由紧随其后的规则让出；空白容器上**不要**再补 drag、也不要铺覆盖层，
调试从这份基线开始）。左组每个成员各自 `flex-none`（**没有包裹层**，见下一条）；中段
`basis-[320px] max-w-[320px] min-w-0`（可收缩）；一条 `.titlebar-gap flex-1 self-stretch` 的
**空叶子 div** 吃掉剩余宽度 —— 拖拽判定只认命中元素自身的矩形，容器（哪怕写了 drag）在部分
平台上不算数，所以这里必须是空 div；右组 `flex-none` 永远贴右缘。任何一项都不许把窗口控制钮
挤出可视区。

★ **两个内容面的顶栏不要各抄一份**。品牌锁形（LOGO + `SONGLOFT`）只在
`components/ui/BrandLockup.tsx`，窗口三颗钮只在 `components/ui/WindowControls.tsx`，
两个顶栏都直接用。锁形返回的是 **Fragment（两个兄弟节点）**，`BrandLockup` 外面
**不许再包一层 flex**：顶栏 `h-11` = 44px 含 1px `border-b`，内容盒 43px（奇数），
20px 的 LOGO 居中偏移是半像素；一包上高度为小数（segment ≈27.4px、字样行高 16.8px）
的中间盒，这个半像素就会在「小数祖先」链上被取整到另一侧，切「音乐 / 扩展」时
LOGO 单独跳 1px、和同行字样不再同心（2026-12-01 修的就是这个）。同理，窗口钮外面
多包一层也会让图标错一格。

**两种插件图标的 URL 规则完全不同，别互相套用**：

| 用在哪 | `icon` 字段的形态 | 拼法 |
|---|---|---|
| 已装插件（侧栏 / 下拉 / 管理页） | `static/` 下的**裸文件名** | `/api/v1/jsplugin/{entryPath}/static/{icon}`（该路由**无需认证**，别拼 token） |
| 商店条目（`ExtensionsStore`，图标经 `ui/ExtIcon`） | **`/api/v1/proxy?url=<encoded>`**（服务端替我们从源站取回来，顺手套了 GitHub 代理） | 走 `lib/url.ts` 的 `buildResourceUrl`：拼 `baseUrl` + `access_token` |

商店那条**不是** http(s) 开头的，`/api/v1/proxy` 也需要 token（见 middleware/auth.go 的
query 回退分支）—— 按「像不像外链」判断会让整店退成首字母兜底图。上游 Flutter 端在同一处
栽过（他们用 `endsWith('.svg')` 判断，而 `/api/v1/proxy` 结尾没有 `.svg`）。

**订阅源**（`api/plugins.ts` 的 `getPluginRegistries` / `updatePluginRegistries`）：后端只有
「整表读 / 整表写」两个口子（`GET|PUT /settings/plugin-registries`），没有单条增删改，也不是
`/jsplugins/*` 那一家 —— 界面上那个对话框因此是一张**草稿表**，点保存才整份 PUT 回去。
两条语义别弄错：**URL 就是身份**（后端按 URL 匹配条目来源、按 URL 查它自己的 token），所以
改地址等于换一个源、重复地址必须在客户端先拦住；**单源筛选**（`all_sources: false` +
`registry_url`）时后端**不会**去读它存的那份配置，私有源的 token 必须由调用方一起带上 ——
漏了只会得到一句「拉取注册表失败」，完全看不出是缺 token。

**「GitHub 发现」是来源下拉里的第三类东西**（`ExtensionsStore` 的 `GITHUB_DISCOVERY_NAME`）：它
**不是**订阅源 —— 不进 `sources`、不发给 `/jsplugins/registry/*`。选中它之后这一页改由
`state/useGithubDiscovery` 供数。四条容易做错的：

* **搜索是跨来源的，而且在发现那一侧要搜两遍**。搜索框只有一颗，但一份结果来自两处：
  订阅源那一半由后端按 `search:` 过滤，GitHub 那一半由 `useGithubDiscovery` 出。于是
  ① 在「全部订阅源」里带关键词时**也要**问 GitHub（`active: githubCards && client`），
  命中的卡片以「GitHub 社区里还匹配到 N 个」列在订阅源结果下面 —— 否则「搜得到所有可安装的
  插件」只对恰好选中「GitHub 发现」那一格的人成立；② 发现那一侧除了把关键词交给 GitHub
  （按仓库名 / 描述 / README 搜），还要**在本地按插件名 / 入口 / 作者 / owner-repo 再比一遍**
  核对过的卡片（`shared/github-discovery.ts` 的 `matchesDiscoveryKeyword`）—— 卡片上写的是清单
  里的名字（仓库叫 `songloft-plugin-radio`、插件叫「电台时光」），GitHub 那句仓库搜索一个字都
  匹配不上。材料由 hook 里那份 "known" 集合提供，并靠一次「不带关键词的同一页」副查询
  （每种排序一次，清单有 1 小时缓存）保证**没浏览过也能按名字搜到**。副查询不参与统计。

* **每个仓库都要核对，不能把搜索结果的标题直接列出来**。发现 = 一次搜索 + 每仓库两份读取
  （默认分支的 `plugin.json` + 它声明的 release 资产）。列出来的每一条都必须是「点安装就能装
  上」的 —— 否则用户点下去才失败，而失败的原因（作者还没发布）离这个界面很远。判定全在
  `shared/github-discovery.ts`（清单 / Release 校验、版本比较、卡片状态），主进程与界面共用
  同一份，别在组件里另写一套。
* **网络在主进程**（`main/github-discovery.ts`，IPC `github:discover`）：与 `release.ts` 同一条
  理由（渲染层不直连第三方），而且一页就是几十个请求，清单缓存与「Token 过期 / 限流 / 网络」
  的分类只该有一处。失败以 `{ ok: false, reason }` 回来，**不抛异常** —— 跨 IPC 只剩一句
  message，界面没法按原因分派「改 Token / 等一会儿 / 查代理」。
* **Token 存服务端**（`GET|PUT /settings/github-discovery-token`，与私有源 token 同一套语义），
  匿名每小时只有 60 次，一页 20 个仓库就可能用光；配了 Token 的请求**刻意绕过**加速代理并禁
  重定向（前缀式代理会丢掉 `Authorization`，凭据也不该跟着 302 跑）。代理仍是给匿名请求套的
  前缀，两者互斥（见 `api/endpoints.ts` 那两个函数）。
* **安装走同一条 `runInstall`**，只有 `source_url` 为空（GitHub release 是公开的，后端匿名下载）
  与「先确认来源 + 权限」那一步不同。插件包装上之后服务端那份清单多半没有 `download_url`，
  于是 `discoveryInstallState` 会认不出「它就是刚才这个仓库的」—— 所以要记一份
  `githubInstalls`（`entryPath → repoId + version`）。
  ★ 它必须**落在 `AppSettings` 里（持久化）**，不能只是商店页的 `useState`：离开商店页
  （`ExtendedMode` 按 `pane` 重建这一栏）或重启应用之后记录就没了，同一张卡片再进来会立刻
  被 `discoveryInstallState` 判成 `overwrite` —— 界面上就是「入口冲突」，而它警告要替换的
  其实是它自己。判定还守两条：①「同源」只在**本机真有一份占着这个 entryPath** 时才算
  （没有占用者就只是「安装」，顺带收掉过期记录）；② 本机清单里的 `updateUrl` 一旦指着**别的
  仓库**，记录作废（硬证据优先）。安装成功后写记录时顺手把已不在本机的那些清掉。

### 8.13 整窗透明度 = 透明窗口 + 整棵树 opacity，缺一半都只是「变暗」

设置里「窗口透明度」那两张**整窗**滑块（`AppSettings.windowOpacity` / `miniWindowOpacity`：主窗与
迷你窗各自的整窗浓度；同一张卡片下面还有那两块面板的浓度，那两条与这里讲的不是一回事）要真的
透出桌面，必须**两件事同时成立**：

| 一半 | 在哪 | 少了它会怎样 |
|---|---|---|
| 窗口是**透明窗口** | `main/windows.ts` 的 `transparent: true`（恒开） | 界面再淡也只是与窗口那块底色混在一起，看着像「变暗」，桌面透不进来 |
| 整棵界面树带 opacity | `styles/base.css` 里 `body { opacity: var(--window-opacity) }` | 窗口虽有 alpha 通道，可每一层画上去的都是实心的，全被遮住 |

配套的三条：`html` / `body` **不许铺底色**（主形态底色由 `.shell` 画，迷你形态由 `.mini-bar`
画）；这条 opacity 挂在 `body` 而不是 `#root` 上 —— 弹层要么 portal 到 `body`（toast，见
`ui/ToastHost`），要么 portal 到最近的 `.win`（对话框，见 `ui/win-host`），两者都在 `body` 这棵
子树里，所以跟着同一个浓度走；挂在 `#root` 上的话，挂到 `body` 的 toast 就不跟着透了，
一开一关是两个浓度；迷你那一份（`--mini-window-opacity`）由 `html[data-form='mini'] body` 顶掉 ——
两种形态共用同一棵界面树，**靠 `App` 写到 `<html data-form>` 的标记区分**。

★ 它和 `glassIntensity` / `lyricPanelOpacity` / `miniLyricsPanelOpacity` / `miniQueuePanelOpacity`
**不是一类**：那几项调的是「某个面**自己那层底色**」有多厚，而窗口始终是实心的 —— 怎么调都只透出
同一窗口里它下面的一层，桌面永远进不来。播放条 / 迷你条自己的底色浓度因此写死在样式表里，
不是设置项：让「整窗」与「底色」两层都能拧，只会让人说不清是哪一层在变。

> ⚠️ **2026-11-30 核对并处理：上面这批「面色」设置是空转的，已经删掉。**
> 重建后的 `theme.css` / `base.css` 里没有一条规则读 `--glass`、`--mini-*-panel-opacity`、
> `--lyric-panel-opacity`、`--lyric-fg(-alpha)`，全仓库也没有一处 `backdrop-filter`；设置页里
> 同样没有这些滑块（外观那一栏只剩主题模式、皮肤卡、自定义颜色）。所以连同字段一起删了：
> `glassIntensity`、`lyricPanelOpacity`、`lyricFontOpacity`、`lyricFontColor`、`lyricFontSize`、
> `miniLyricFontSize`、`miniLyricsPanelOpacity`、`miniQueuePanelOpacity` —— `AppSettings`、
> `DEFAULT_SETTINGS`、`applyToDocument` 与 `store.ts` 里那条 `miniPanelOpacity` 迁移一并清掉
> （老配置里的旧键留在文件里无害：patch 是合并不删键，也没人再读）。
> 只有 `--window-opacity` / `--mini-window-opacity` 真被消费（`body` 的 opacity）。
> 迷你形态不再有独立的面板高度设置：窗口尺寸由渲染层量出的舞台（`window.miniLayout` 的
> `stage`）直接决定。
> 要再加浓度类外观项，**先让样式表真的读它，再从 `applyToDocument` 写变量** —— 顺序反过来
> 就是这次这种「滑块在、效果没有」的局面。
>
> 保留一条**可迁移的教训**（与具体实现无关）：自定义属性「声明在哪就在哪解析」—— 写在 `:root` 上的
> 派生值拿到的是 `:root` 那一刻的源值，子孙再改那个源变量也影响不到它。要在子孙上按状态挑值，
> 就把「挑」和「由它派生」一起写在**同一个后代选择器**上。

⚠ 透明窗口是**创建时**属性，运行中改不了 —— 所以它恒开、不跟设置开关（否则拧一次滑块就得
重启应用）。代价是窗口一直带 alpha 通道；两个浓度默认都是 100，观感与改动前一致。
⚠ Linux 下要有合成器（GNOME / KDE 默认都有，裸 WM 下退化成实心，不崩）。另外 Chromium 的
`backdrop-filter` **只模糊同一窗口里它下面的内容**，别指望透明窗口能「毛玻璃看穿到桌面」
（那是 macOS vibrancy / Windows backgroundMaterial 那种系统级能力）。扩展页是 `<webview>`，
guest 自己的背景不透明，那块也永远透不出来。

### 8.14 自定义属性只放裸数字，用它的 `calc` 得自己补单位

（这一节原来讲的是 `--glass`：`glassIntensity` 写到 `<html>` 的 `--glass` 上，样式表拿它算
模糊半径与那层底色。那条设置在 2026-11-30 随「空转变量」的清理一起删掉了，见 §8.13；
下面的结论与具体变量无关，任何「百分比 / 长度型自定义属性」都适用。）

规则：源变量只放**裸数字**，单位在使用处补。写成 `8px + 62 * 0.28` 是「长度 + 数字」、
`100% - 62 * 0.7` 是「百分比 - 数字」，两条都非法。

而自定义属性**不校验**：非法值要到「使用处」才退化，`backdrop-filter` / `background` 各自
退回初始值 —— 那一层当场变透明、模糊消失，**控制台一声不响**。（历史形态：样式表声明 `62%`、
useSettings 写裸数字 `62`，两边互相打架。）所以：裸数字只放在源变量上，单位在使用处补。

### 8.15 播放失败：状态落在 store 上，重试是**重新向后端要一次地址**

两条都踩过：

* **不要用 toast 报**。曾经每次失败都 `useToasts.push`，一首歌三条（第 2 次重试 / 第 3 次重试 /
  已跳到下一首）。音源成片失效时 toast 会一屏一屏地堆，把用户真正要看的那句话挤没。
  现在播放核心只把话**写进 store**：`player.status`（进度性 —— 「正在获取音源…」「播放失败，
  正在切换第 2 个音源…」「缓冲中…」）与 `player.error`（结论性 —— 「无法播放：…」「连续 3 首
  歌曲无法播放，终止播放」），措辞统一在 `state/playback-policy.ts`（`loadingText` /
  `describeMediaError`）。
  消费方只有两处，**都是「歌手」那一格**：底栏 `PlayerBar` 的 `.artist` 与满窗播放 `BigScreen`
  的「歌手 · 专辑」元数据行，口径都是 `error ?? status ?? 歌手`；错误用 `text-danger`，
  并挂 `role="alert"` / `role="status"` 让读屏能播报。
  ★ 颜色要挂在**内层 span** 上：`.artist` 自己是靠父级选择器 `[&_.artist]:text-ink-3` 上色的，
  同名工具类压不回去。
  ★ 这条线曾经断过一阵（两个字段只写不读，失败时界面一声不响）—— 改播放路径时别再把状态
  只写进 store。
* **换什么**。客户端**换不了音源**：它只能决定「怎么读同一份音频」（换码率 / 关音量归一化都是
  这一路），而坏的是那个源。找别的源是后端的活（`SourceOrchestrator`：主源 → 插件内自搜 →
  跨插件 fan-out；解析失败还会起后台 `AsyncReassign` 联网换源并回写 `source_data`）。
  所以失败后的动作是**等一小会儿再重新要一次播放地址**（带 `retry=` 参数，绕开浏览器对同一
  URL 的缓存复用），让后端重新解析 / 重新找源。节奏与上限全在 `state/playback-policy.ts`：
  退避 `SOURCE_SWITCH_BACKOFF_MS`（2s → 4s → 6s）、`maxAttemptsFor`（网络源 4 次、本地文件 2 次），
  去向由 `decideAfterFailure` 给出 switch / give-up / stop；落地在 `state/player-core.ts` 的
  `handlePlaybackFailure`。
* 附带一条防呆：整个队列轮一遍都是 0 成功时**停下自动跳过**（`MAX_CONSECUTIVE_FAILURES = 3`，
  计数是 `player-core` 的 `consecutiveFailures`，真出声就归零）——
  否则「后端不可达」会表现为界面自己跳个不停，把错误也一起刷掉。

### 8.16 本地文件即播：必须走自定义协议，且「免登录」是与 `status` 正交的一位

「双击一个音频文件就能放」在桌面端有三个来源，而它们到达的时刻都很随意：启动参数（Windows /
Linux 的文件关联把路径追加在 argv 里）、macOS 的 `open-file` 事件、用户自己从菜单（Ctrl+O）或
「曲库 → 本地」那一半挑的。链路：`main/local-files.ts`（收件口：排队 + 摇铃）→
`IPC.localFilesTakePending`（取走）→
`renderer/state/useLocalFiles`（收件箱 → 队列）→ `main/media-protocol.ts`（把地址读成字节）。

* **播放地址必须是自定义协议 `songloft-media://`，不能是 `file://`。** Chromium 不允许 http(s)
  页面加载 `file://` 子资源，而开发态的页面正是 `http://localhost:5173` —— 写成 `file://`
  的结果是**开发态一首也放不出来、打包态却一切正常**（最坏的一种不一致）。登记要在
  `app ready` **之前**，且必须带 `stream: true`：不加它 Chromium 会把整份响应缓冲完才交给
  `<audio>`（几十 MB 的 FLAC 要等读完才出声）。打包态的 CSP 还要在 `media-src` 里放行这个
  scheme —— 漏掉只在控制台报一句，界面上就是「点了没反应」。
* **`Range` 是主路，不是支线。** Chromium 的媒体栈**第一个请求就带** `Range: bytes=0-`（实测），
  所以协议处理器的 206 分支每次本地播放都会走：`Content-Range` / `Content-Length` 写错，症状是
  「放不出来」或「时长显示不出来」，而**不是**「只有拖进度条才有问题」。区间解析是纯函数
  `shared/local-file.parseByteRange`（有单测）。
* **交付路径是「排队 + 来取」，不能只靠推。** 前两个来源可能早于渲染层就绪（双击文件启动时
  Chromium 还在加载页面），此刻推过去的消息直接消失 —— 用户双击了文件却什么都没发生、也没有
  任何报错。所以主进程排队（`queuePaths`），渲染层开机取一次（`installLocalFileIntake` 里那次
  `takePending`）、之后每次收到摇铃再取；取走即清空，于是「早到晚到都只处理一次」。
  ★ 摇铃直接送主窗口（`sendToRenderer`）：双击文件起的那一趟也挂同一个 `App`（见 §8.17），
  没有第二个宿主窗口要找。
* **「免登录」是独立的一位 `useAuth.guest`，不要往 `AuthStatus` 里再加一档。** status 答的是
  「与服务器现在是什么关系」，「不连服务器、只听本机文件」与它正交 —— 免登录之后照样可以再登录。
  ★ **它是默认形态**（初值 true）：没会话就直接进主界面，登录页**只是一个目的地** ——
  侧栏那颗「连接服务器」、设置里的「切换账号」、退出登录，以及「存着的凭据已失效」
  （`bootstrap` 里那两条，唯一一处会主动把人推到登录页的启动路径）。出口是登录页左上角那颗
  返回（`closeLogin`）。于是「这一帧显示什么」只有一处判断：`App.tsx` 的
  `showLogin = status === 'unauthenticated' && !guest` —— `booting` 不算未登录，启动过程中
  不会闪一下登录页。
  ★ 没会话时**默认落点是曲库的「本地」那一份**：`lib/route.ts` 的 `guestFallback()` 在
  `booting` 结束后把读后端的路由（home / library / folders / radio / playlists / playlist /
  favorites / search）改成 `{name:'local'}`，走 `setNativeRoute` —— 这不是用户走的一步，
  不进历史，所以「返回上一页」不会退到这里。反过来，登录成功那一刻若正停在 local，
  `App` 的 `wasAuthed` 会切回 `{name:'library'}`（与旧实现「登录后来源回服务器」同口径）。
  **恢复队列要等两份 store 都就位**（`App` 的 `bootedRef`）：status 还在 booting 时 client
  必为 null，恢复会静默早退（冷启动「上次队列」丢失就是这么来的）。而首页 / 歌单 / 收藏 /
  搜索在没有会话时读不了任何数据（`requireClient()` 同步抛，抛在 effect 里会掀掉整棵组件树，
  表现是整个窗口一片空白），免登录时别把这几页挂上去。这一条是踩过的。
  ★ 登录页的「已保存的登录」判据是**本机还有没有那台服务器的凭据**，不是 `servers` 里有没有它：
  退出登录只抹凭据、**服务器条目留着**（地址与备注名有用，表单就预填着它）—— 只认 `servers` 的话，
  刚退出的那台会继续挂在那块「点一条就用本机凭据直接进入」下面，点下去却进不去。判据取自
  `servers.accounts()` 的**键集**（见 main/store.ts 的 listAccounts），别改回「只收有账号名的」。
  **播放本身从不问登录状态**：本地文件读磁盘，只有曲库那几页要会话；免登录时侧栏只留
  「曲库 + 最近播放」加一颗「连接服务器」（设置走顶栏齿轮），标题栏下拉与工具栏搜索一并收掉，
  曲库那颗钮的落点是**本地**那一份（页头那颗「本地 / 电台 / 服务器」切换在免登录时不摆出来，
  见 `MusicPanes.tsx` 的 `LibraryPane` 与 `Sidebar.tsx`）—— 其余每一项点进去都是一页
  「尚未登录」，摆着不如不摆。
* **本地文件的 id 是路径散列取负**（`localSongId`）：服务端 id 全是正整数，负数永远撞不上
  （撞上的后果是收藏 / 播放上报落到曲库里另一首歌头上）。所有要走服务端的动作都得让开：
  播放上报与「最近播放」、歌词、多音轨探测、元数据补齐（`song-metadata` 会请服务端跑一次
  **全库**刷新）、收藏（`usePlaylists.setFavorite`）、歌曲右键菜单（`songMenu`）。
  **队列持久化也要按留下的那一份重算游标** —— 直接写 `queue` 里的下标，一旦前面有本地文件
  被筛掉，恢复出来的位置就整体前移（表现是「开机后停在了别的歌上」）。
* 打包侧在 `electron-builder.yml` 的 `fileAssociations`（三平台各一份落地），只列 Chromium
  **真能解码**的格式：认领了却放不出来（wma / ape / dsf 这类）比不认领更糟 —— 用户双击之后只
  得到一句「无法解码」，而系统里那份关联已经被我们抢走了。Linux 那份的 MIME 由 electron-builder
  拼进 `.desktop` 的 `MimeType`，所以 `desktop.entry.MimeType` **不能再显式写**（会被整个覆盖），
  原有的 URL 协议那条挪去了 `linux.mimeTypes`；改完照旧要 `pnpm run pack:linux` +
  `pnpm run verify:package`（后者已断言条目里带 `audio/mpeg`）。
* 这条链**不在 `pnpm run e2e` 里**（e2e 里没有可双击的文件）。要端到端验一遍，最省事的做法是
  把它当启动参数递进去：`SONGLOFT_USER_DATA=$(mktemp -d) electron . --no-sandbox <某个音频文件>`
  —— 应当**只起一个窗口、首帧是迷你形态**（菜单里能切回完整界面），并且直接出声（见 §8.17）；
  不带文件的普通启动照旧是完整主界面。再从菜单 / 「曲库 → 本地」那一半挑文件时走的仍是**主界面**那条路
  （免登录 + 曲库页的「本地」那一半）。

---

### 8.17 双击文件启动：同一个主窗口，首帧是迷你形态

「双击一个音频文件就开始放，默认看见迷你播放器，点一下就能切回完整主界面」——实现只有一条
路径，没有第二个播放器窗口：

| 位置 | 事实 |
|---|---|
| `main/index.ts` 的 `fileLaunch` | 判据 = argv 里有音频文件（Windows / Linux 文件关联），或 macOS `open-file` 赶在 ready **之前**到达。它**只**决定主窗口初始形态，不再决定建哪个窗口 |
| `main/windows.ts` | `createMainWindow(store, initialForm)` 在页面 URL 上带 `?form=mini`（开发态 query / 打包态 `loadFile` 的 `query`） |
| `renderer/lib/window-form.ts` | `initialWindowFormFromSearch()` 把那个参数解析成 `WindowForm`；非法值回 `main` |
| `renderer/state/useUi.ts` | `windowForm` 在 store 初始化时读该参数，首帧就渲染 `form-mini` |
| `main/window-form.ts` | 主进程同步按迷你形态摆窗口几何；点恢复走 `setWindowForm('main')`，全程同一个 BrowserWindow / 渲染进程 |
| `shared/window-role.ts` | 角色只有 `main` 与 `subtitle` 两种，由 hash 决定；`?form` 是形态、不是角色 |

* **`?form=mini` 与 hash 各管一件事**：hash 留给桌面歌词窗（`#subtitle`），查询参数只说
  「这一窗第一帧画哪套界面」。别把它做成第三个角色 —— 那是重新引入第二份播放器状态的入口。
* **这一趟刻意不抢单实例锁**（`const gotTheLock = launchFiles.length > 0 || app.requestSingleInstanceLock()`）：
  双击第二个文件要的是**另起一个以迷你形态启动的实例**，而不是塞给已经在跑的主界面 ——
  「多实例」是需求，不是 bug。普通启动照旧抢锁，「再点一次图标」仍只是把主窗口顶到前面。
  macOS 上系统不会为双击另起进程，而是往已在跑的实例发 `open-file` —— 那一趟走普通会话。
* **播放器只有一个**：所有宿主界面读 `state/usePlayer` → `player-core`，没有镜像层、没有快照桥。
  核心（`state/player-core.ts`）不读任何窗口相关的东西；要用会话时只经 `resourceContext()` 问一句
  「现在拿得到地址和 token 吗」，拿不到就按无会话处理。
* **歌词统一走桌面歌词窗**：主形态、迷你形态、满窗播放的 cc 钮都调 `window.songloft.subtitle.setOpen`，
  打开同一个 `#subtitle`。歌词快照由 `App` 一处从 `usePlayer.lyrics` 算出：服务端歌词经 `getLyric()`，
  本地歌词经 `state/local-lyrics.ts`（元数据到达时写入，再 `reloadLyrics()` 重算）。歌词窗纯显示，
  不持有播放状态；两种来源对它是同一种三行快照。
* **本地播放不许改写在线队列**：`player-core` 的持久化订阅有两道闸门：会话不是 `authenticated`、
  或整队都是本机文件（非空却一首曲库的歌都没有）时直接不写。否则「听了两首本地文件」会把
  `lastQueue` 抹成空，下次登录上次的队列就没了。
* 这一趟**没有会话**：不 bootstrap、不碰凭据、不发业务请求（见 `useAuth` 的 guest 说明）。
  所以迷你条的收藏钮不渲染（调用方不传 `liked/onLike`）；收藏要走后端。
* **多实例 ⇒ 落盘必须现读现改**（`store.ts` 的 `mutate`）：两个实例共享同一个 userData 目录，
  若各持一份启动时的快照、每次整份写回，就会互相抹除 —— 症状是「这边刚存下的队列被那边一次
  毫不相干的写入打回去」，而两次写入之间看不出任何关系。别把它当性能优化删掉。

### 8.18 Windows 免安装（绿色）版靠**一个标记文件**认自己，而安装包必须把这个标记删掉

免安装 zip 版承诺的是「整个文件夹拷走就带走全部配置」—— 那要求用户数据落在 exe 旁边的
`data\` 里，而不是 `%APPDATA%`。判据**不能**是「目录写不写得进去」：NSIS 的默认安装目录
（`%LOCALAPPDATA%\Programs\…`）同样可写。能区分两者的只有 **exe 旁边有没有那个标记文件**
（`portable.txt`；名字与判据在 `src/shared/user-data.ts`）。

于是 `win.extraFiles` 把它放进 appOutDir（`build/portable.txt`，落点就是 exe 旁边，**不是**
`resources/`），而这份配置是**平台级**的：zip 要留着它，NSIS 装完必须删掉它 ——
`electron-builder.yml` 的 `nsis.include: build/installer.nsh` 干的就是这件事（`customInstall`
的插入点在文件拷完之后）。两半是同一件事，缺一个都**静默**走错方向：

| 只动了一半 | 症状 |
|---|---|
| 删掉 `installer.nsh` 里那句 `Delete` | 安装版把配置写进安装目录，卸载 / 换安装目录就把用户数据一起弄丢 |
| 拿掉 `win.extraFiles` | 绿色版退化成「免安装、但配置还在 `%APPDATA%`」，拷到别的机器上配置全没了 |

三档优先级（`SONGLOFT_USER_DATA` > 免安装的 `data\` > 系统默认位置）与「只读介质上要退回系统
默认位置、不能因为目录建不出来就起不来」这条兜底都在 `src/shared/user-data.ts`，单测钉着
（`user-data.test.ts`）。`pnpm run pack:win` 会同时产出 `.exe` 与 `.zip`，两份靠扩展名区分。

### 8.19 `alive` 守卫必须在 effect 挂上时**重新置 true**（否则只在 dev 下无限转圈）

「保存期间用户点了取消，别去动已经卸载的表单」这类守卫常写成
`const alive = useRef(true)` + `useEffect(() => () => { alive.current = false }, [])`。
它在**生产构建里是对的**，但 `main.tsx` 挂着 StrictMode：开发模式下 effect 会被跑成
「挂上 → 卸下 → 再挂上」，只写卸载那一半的话，第二轮之后 `alive.current` **永远是 false**。
后果是整条 `.then` / `.catch` / `.finally` 全部变成空操作 —— 表现为**按钮一直转圈圈、
失败也不报错、成功也不关窗**（`GithubTokenDialog` 就踩过：点保存永远转，关掉再打开看着像没存上）。
改法只有一行：effect 体里先 `alive.current = true`，再返回那半条清理。

★ 这类缺陷**只在 `pnpm dev` 下出现**，`pnpm run e2e` 跑的是 `out/` 里的生产构建，抓不到 ——
遇到「dev 里卡住、打包版正常」的交互，先怀疑 StrictMode 的 effect 双跑。

### 8.20 投送（DLNA）：控制点在**客户端主进程**，服务端不参与

「投送到音箱」整条链路都在本仓库里，别去后端找接口 —— 也没有，`/api/v1/dlna/*` 不存在：

* **上游**：客户端自己 SSDP 发现、自己发 SOAP（`dlna_dart`，989 行）。
* **本端**：同一套思路，落在**主进程**（`src/main/dlna.ts`）+ 纯逻辑（`src/shared/dlna.ts`）。

为什么必须在主进程而不是渲染层：SSDP 要往 `239.255.255.250:1900` 发 **UDP 组播**，
渲染层是浏览器上下文，开不了 socket。主进程就是 Node，`dgram` + `fetch` 够用，
不需要任何原生依赖（运行期依赖共五个，见 §2；其中没有一个是原生模块，hls.js 与投送无关）。

★ 那音箱拉的流从哪来：**就是那条一直存在的播放地址**（`/songs/{id}/play?access_token=…`，
`<audio>` 一直用的同一条）。所以音频地址由**渲染层**用 `buildSongUrl` 拼好再经 IPC 传给主进程 ——
token、码率偏好、要转码的格式都在渲染层，主进程再拼一份必然与真实播放的那条漂移。
主进程只做一件事：如果地址的 host 是 `localhost`，换成**能到那台音箱的那块网卡**的局域网 IP
（`rewriteToLan`，用 UDP connect 让内核选路由，不是猜网卡）。后端在另一台机器时这里原样返回。

★ 前端这边**没有第二个播放器**：投送是 `player-core` 的另一个「输出通道」（`CastBridge`）。
队列、游标、歌词、播放模式、播完自动推进全部照旧走 `step()` → `startSong()`，只有最后
一米换了出口。所以别再写一份「投送专用的队列」—— 那种分叉一定漂移。投送期间本机
`<audio>` 一直暂停（连 `src` 都不设），`playing` 与进度由主进程轮询设备后**推**回来。

★ 两个**真机实测**出来的坑（小爱 S12，192.168.23.110），改动这两处前先读一遍：

| 现象 | 原因 | 修法 |
|---|---|---|
| 投送后一首歌无限循环，永不进入下一首 | 小爱播完**不回 `STOPPED`**，而是跳回第 1 秒继续播 | 位置到末尾也判完成；用 `completionFired` 保证一首只报一次，否则队列每 2 秒被推一次 |
| `ape` / `wma` 这类要转码的歌投送后同样循环 | 后端转码流是 chunked（无 `Content-Length`、不可 Range），设备拿不到总长，当成无限流 | 这是能力边界，不是 bug：这类格式投送确实不可用（本机播放没问题） |

★ 底栏那颗投送钮**只负责打开对话框**，不随「在不在投送」改行为（早先是「投送中再点 = 取消」）。
  框里永远先是「本机播放」一行，下面是搜到的设备，换设备 / 切回本机都在这一个地方点。
  「取消投送」因此不再有单独一颗钮 —— 它等价于「在框里选本机播放」（`state/dlna` 的
  `disconnect`）。别把那颗钮改回按状态分流，也别再给它加 `disabled={!song}`：投送中清空队列
  会让 `song` 变 null，那等于把「切回本机」这条路一起关掉。

★ **当前出口只用一个方式表达：设备列表里置顶且高亮的那一行**（没在投送时是「本机播放」）。
  投送中重新打开框，那台设备排在最前、副标题写明状态（`已选为输出，按播放键才开始投放` /
  `正在由音箱播放`）；别再单独摆一块「当前设备」横幅，也别在「本机播放」上挂提示 ——
  同一件事说两遍，用户反而要判断它们是不是两件事。

★ **「选设备」不等于「投送」**：在对话框里点一台设备时，客户端**一条 SOAP 都不发**，
只记下 `activeDevice`；真正的 `SetAVTransportURI` + `Play` 发生在用户点播放那一刻
（`state/dlna` 的 `startPlayback`）。理由就是上表第一条的同一批设备：它们收到
`SetAVTransportURI` 就自己转 PLAYING，之后的 `Pause` / `Stop` 回 200 但 1~2 秒后
自己又回到 PLAYING —— 客户端按不住。别为了「投送更即时」改成选完就预加载，那等于选完就开始放。

★ 发现是**逐网卡**发组播的，且会跳过 `docker0` / `br-*` / `vboxnet` / `virbr`：
本机常年挂着虚拟网桥，对它们发 M-SEARCH 只是白等一轮超时。设备列表空的时候，
先确认「**这台电脑**所在网段」有没有音箱 —— 界面的空态文案说的就是这件事
（不是「服务器所在网段」，这两件事现在没关系了）。

★ `completed` 是一次性事件：主进程 `emit()` 里取走就清。不这么做的话，
这类会循环的设备每轮轮询都满足「到末尾」，队列会被反复推进。

### 8.21 客户端更新：下载后**下次启动**提示安装，仍不换自己的二进制

「关于与更新」里查 GitHub release → 把本机那份安装包下到应用数据目录下的 `updates/` → **记一份待安装记录**
（`ConfigStore.pendingUpdate`）→ 本次会话里给一颗「立即更新」，下次启动时再问一次「立即安装」。
两个入口都是：拉起**系统安装程序**（NSIS 向导 / 软件中心 / 挂载 dmg）→ 回包 → 退出应用。
**应用不替换自身的二进制**，这是刻意的：AppImage 那套自更新是「先删旧文件、再移新文件」，
NSIS 是静默重跑安装器，任何一步半路失败，用户手上就剩一个跑不起来的东西，而且没有回滚。
装与不装仍由人点 —— 在安装器里取消，当前版本照常运行（我们把文件交给安装器之后就退出了，
没有替换任何东西）。

「下次启动」这一段的四条约定（`main/pending-update.ts` + `components/PendingUpdateModal`）：

* **记录只指向 `updates/` 里的普通文件**。读的时候主进程校验：路径在 `updatesDir()`
  （`app.getPath('userData')/updates`）内、`lstat` 是普通文件（不是符号链接）、大小与下载时
  一致、目标版本仍比 `app.getVersion()` 新。任一条不成立就**当场清掉**（文件被删 / 用户已
  自己升级 / 记录被改），界面当没这回事。
* **自动清理旧包，只留最新的一份**（`main/update-cleanup.ts`）：下载成功后与启动时各清一次，
  按 `downloadedAt` 取最新；待安装那份即使更旧也一并保留。`updates/` 里不在保留集内的普通
  文件（旧版、同版本副本、`.part` 残留）连同 `downloadedUpdates` 记录一起裁掉。全程静默，
  清理失败只留主进程日志；目录外路径、符号链接与子目录一概不碰。
* **「立即更新 / 立即安装」的顺序是「先拉起安装器、再退出自己」**，不能反：安装器是独立
  进程，应用退出不会把它带走；反过来先退出就没人去开它了。退出还要**延后 300ms** —— 那条
  IPC 的 promise 得先回包，否则渲染层会把它当成失败弹红字。
* **只在目标版本确实更新时才落记录**；拉起安装器成功后立刻清记录 —— 装与不装由安装器
  决定，应用不再追问。用户想再装可以回「关于与更新」重新下载。
* **提示与登录态无关**：`PendingUpdateModal` 挂在 App 根部（启动占位 / 登录页也挂），
  记录在启动编排里 `loadPending()` 拉一次，不是后台轮询；免登录（只听本地文件）那一趟也提示。
* **「稍后再说」只关本次提示**：记录仍在主进程里，下次启动还会再问；想彻底不要就去删
  `updates/` 里那个文件（下次启动校验失败会自己清掉记录）。

为什么不用 Electron 内建的 `autoUpdater`：它只支持 macOS（且必须签名）与 Windows 的 Squirrel，
**Linux 完全没有实现** —— 而本仓库的产物是 deb / AppImage / tar.gz / NSIS / dmg，一条都对不上。
`electron-updater` 能覆盖 NSIS + AppImage，但那要走回「自替换」，还要动 CI 上传
`latest*.yml` / `.blockmap`，macOS 还得有证书。

几个已经踩过或容易踩的点：

* **那两项代理是服务端设置**（`/settings/http-proxy`、`/settings/github-proxy`，管的是后端
  访问外链）。客户端借来下载只是顺手：`127.0.0.1:7890` 那种地址在**服务器**上，客户端多半
  连不到。所以 HTTP 代理用之前先探一次 TCP（`main/proxy.ts`，1.5 秒），连不上直接不用；
  GitHub 加速前缀没有可探的端点，改成「先试它、失败再用直连重试一次」。
  ★ 换路**不进界面**，只在主进程日志里记一笔（`[update] …，本次改用直连`，与 `[dlna]` /
  `[tray]` 那些内部告警同一个去处）：服务端的代理在客户端连不上是我方的配置差异，用户既改
  不了也不关心，在更新弹窗里写一行「已改为直连」只会让人以为出了问题。
* **不能用 `net.fetch`**：代理挂在 `Session` 上，而 `net.fetch` 的 init 里没有 session 这一项。
  一律走 `net.request({ session })`（`main/net-path.ts`）。同一个 session 上的代理是全局的，
  所以「配代理 + 发请求 + 等响应头」那一段必须串行（`exclusive`），否则两条请求会串代理。
* **挑安装包按扩展名来，每个平台只留一种**（`shared/update.ts`）：Windows 只认 `.exe`
  （`.zip` 是免安装版）、macOS 只认 `.dmg`（`.zip` 是自动更新的原料）、Linux 按运行形态认
  `.AppImage` 或 `.deb`，`.tar.gz` 一律不挑。**写着别的架构就绝不选**（arm64 的包装到 x64 上
  比「这次装不了」更糟），名字里没写架构的照样收。
* **`net.request` 的响应是个纯 EventEmitter，没有 `pause`**：背压只能靠文件流的缓冲兜住
  （磁盘比网络快一个量级），但**停滞**必须自己看 —— 连接被中间设备挂住时它只会一直等，
  界面上的表现是转圈转到天亮。这里 30 秒没有新数据就判失败。
* **失败那条通路留下的 `.part` 一定删掉**：半份安装包留在下载目录里比没有更糟，用户会以为
  它是完整的。
* **`shell.openPath` / `showItemInFolder` 都不接受渲染层传路径**：只认主进程记下的那一个，
  否则等于给渲染层一个「打开任意文件」的口子。资产地址也只收 https 的 GitHub 域名。
* 下载状态在 `state/useClientUpdate`（zustand）里，而不是弹窗的 `useState`：下载动辄几分钟，
  而弹窗随时会被关掉 —— 状态跟着组件走的话，重新打开就只剩一个「检查更新」按钮。
  进度那条推送装在 `App.tsx` 那个**不带一次性守卫**的 effect 上，
  否则 dev 里 HMR 重新挂载之后进度会停在上一帧。

### 8.22 弹层：`rc-mask` 盖住最近的 `.win`，挂载点由 `useWinHost` 解析

**没有共享的 `Overlay` / `Modal` 组件**（`components/Overlay.tsx` 与 `CommandPalette` 都随
2026-11-23 的重建一起没了）。现在的口径是「一个 `rc-mask` 容器 + `useWinHost` 解析挂载点」，
`components/ConfirmDialog.tsx` 是动作最齐的样板，其它 `*Modal`（`ExtDetailModal` /
`RegistrySourcesModal` / `PendingUpdateModal` / `PlaylistMetaModal` / `DlnaDialog`）照着写：

* **遮罩与面板在同一个容器里**：`rc-mask`（`absolute inset-0 z-40`，底色 + 居中，点它自己关闭），
  面板是它的子节点。`--win-inset` 那圈窗口内边距已经撤了（见 `base.css` 开头那条注释），
  遮罩直接铺满 `.win`。
* **挂载点用 `components/ui/win-host.ts` 的 `useWinHost`**：portal 到**最近的 `.win`**。
  它每次渲染后都重解析，别改成只跑一次 —— 弹窗几乎都是「关闭态返回 null」，空依赖 effect
  拿到的是 null，portal 分支会变成死代码（迷你形态点 DLNA 没反应就是这么来的）。
* **收起三件事**：Esc（自己挂 `document`）、点遮罩、`useCloseOnSurfaceChange`（切内容面时收，
  否则菜单/弹窗会盖在新界面上）。

> ★ 历史（保留是因为这几条结论仍然成立）：曾经有一套 `.overlay / .overlay-mask / .modal`
> 三层**兄弟**骨架，四条理由是 —— ①遮罩不能是面板父级（带 `backdrop-filter` / `opacity` /
> `transform` 的祖先会成为背景根，玻璃糊不到页面，淡入结束时玻璃还会突变）；②定位层不许带
> `overflow` / `opacity` / `transform`（会裁掉或挪走框外阴影）；③遮罩与面板只差 z-index；
> ④遮罩 inset 要让开窗口阴影那圈。现在的实现把面板放回遮罩**里面**了 —— 只要遮罩不带
> `backdrop-filter`、也不用透明度做淡入，就不会踩到 ①；将来谁要给遮罩加玻璃或淡入，
> 先按这四条改回兄弟结构。

### 8.23 缓存失效：三类「更新」各清哪些会话，口径只在 `shared/render-cache.ts`

两个 Chromium 会话各自缓存**远端字节**：`defaultSession`（封面等）与
`persist:songloft-extensions`（插件页 HTML、插件自己的 `static/*`、后端投的公共运行时
`theme.css / components.css / common.js / lynx-plugin-bridge-shim.js / web-core/*`）。

**为什么必须清**：这些 URL 大多不带版本号。真实事故：`lynx-plugin-bridge-shim.js` 被旧服务端
以 `immutable` 缓存了一年，后端升级到「会设 `<lynx-view url>`」的 v2.13.12 之后，客户端拿到的
仍是不会设 url 的旧 shim —— Lynx 插件永久白屏，控制台一句错都没有。

| 触发 | 判定 | 清哪些会话 |
|---|---|---|
| 插件更新 / 安装 / 卸载 | 插件列表签名（`entryPath + id + version + updatedAt + icon`） | 插件会话 |
| 后端更新 | `/version` 的 `version + git_commit + build_type` | 插件会话 |
| 客户端更新 | `app.getVersion()` | 插件会话 + 默认会话 |

六条不要改错的地方：

1. **后端更新不碰默认会话**：那里只有封面（URL 带歌曲 id，升级不变）与接口响应（没有验证器，
   本来就不复用）—— 清它是白花。
2. **客户端更新两边都清**：客户端自己的资源 URL 约定可能变（封面尺寸参数、媒体地址）。
3. **插件会话是共享的**：Electron 没有按 URL 驱逐的 API，所以一次清理会连带那 620KB 运行时
   一起重下 —— 相比「清漏」的代价，这个可以接受。
4. **存储类一律不动**：Local Storage（插件页的 token 注入）、Cookies、IndexedDB、`config.json`
   都不清。判断依据只有一条：**用户会感知到要重做的事，就不是缓存**。
5. **第一次见到某版本号只记录、不清**（新连服务器不该白清一遍），唯一例外见下一条：
   客户端那一档的**第一次运行**也要清一次**插件会话** —— 新装时它是空的（免费），
   从老版本升上来时它可能正压着旧远端代码，而那正是这套机制要治的病。
6. **插件启停不进签名**：它不改变字节，进签名就成了「点一次开关清一次缓存」。

落地：`main/render-cache.ts`（执行 + 记账）、`main/store.ts` 的 `renderCache`（**不进
`AppSettings`**：那份会整份交给渲染层）、`renderer/src/state/render-cache.ts`（只负责把后端版本
与插件签名报上来）。判定是纯函数，单测在 `shared/render-cache.test.ts`。

### 8.24 视频（`is_video`）：画面只能是**那一颗**媒体元素渲染，而且它不能被移出文档

判断只有一条：后端给的 `song.is_video`（曲库扫描时 ffprobe 探到的真实视频轨，排除封面；
电台是添加时手填的声明）。客户端**不探测** MIME、也不看解码出的视频轨 —— 与原版一致。

四条必须守住：

1. **不另起 `<video>`。** 播放核心那颗媒体元素本身就是 `<video>`（`state/player-core` 的
   `audio`，名字没改）。另开一个出画、原音频继续出声，两路时间必然漂 —— 原版 Web 端
   「静音 video + just_audio」踩过，后来改成单元素同时出音出画。
2. **不能把它移出文档。** `<video>` 被 `remove()` 时 Chromium 会**暂停**它（实测：paused=true、
   时间轴不动）。所以「收起满窗」是挪回离屏容器（`.media-holder`，2×2 透明），不是摘掉；
   同一文档内换父节点不影响播放。
3. **URL 只带 `media=video`。** 后端的 `videoIntent` 会清掉 targetFormat / bitrate 并关掉
   track / normalize / seek / speed —— 那些转码链一律 `-vn`，多带一个参数画面就没了
   （见 `lib/url` 的 `mediaVideo`）。视频**不预热**（预热路径不带该参数，只会转出一份没画面的
   缓存），恢复队列时也**不预载**（`preload=auto` 会成片往下拉）。
4. **不做「视频失败退回纯音频」的静默降级。** `radio_transcode=mp3` 那条回落对视频直接关掉
   （它是 `-vn` 的）：观众点开的就是画面，悄悄换成音频比报错更糟。解不开就按换源重试、
   试满如实报错 —— 原版也没有这条回退分支（Web HLS 主控模式失败时音画一起没）。

渲染面只有一处：**满窗播放**。底栏、队列、迷你形态都仍显示封面 ——
原版桌面同样只在播放器路由里出画。视频时整块「左封面右歌词」被画面替换，**没有**
「视频 ↔ 歌词/封面」的切换，歌词只剩叠加字幕 —— 满窗播放自己渲染（`lyricLines`，逐字进度来自
`@shared/lyric` 的 `findWordProgress`，滚动定位在 `lib/lyric-scrub`），与歌词窗
（`SubtitleApp.tsx` 里那份本地 `LyricLine`）读的是同一份 `usePlayer().lyrics` 与同一套译音偏好。
满窗播放的行渲染在 `components/LyricRow.tsx`；歌词窗仍是自己的一份（它的三行版式由字号与
行数算出来，与滚动列表不是一回事）。
`is_video` 为真但流里没有视频轨时就是一块黑底 —— 原版
全屏视频界面的 fallback 也是纯黑，刻意的。

**实现落点**：`components/VideoStage.tsx` 只做「搬元素 + 叠字幕」，画面样式在 `styles/base.css`
的 `.video-stage` / `.video-subtitle`；`BigScreen` 用 `track.video`（`lib/track-of.ts` 从
`song.is_video` 映射）在 `.big-main` 里二选一渲染。切歌到音频 / 收起满窗时组件卸载 →
`parkMediaElement()`，画面停、声音不断。

### 8.25 HLS 中继（`songloft-hls://`）：源站不给 CORS 时由主进程代取

**为什么需要**：hls.js 读播放列表与切片用的是 XHR，源站不回 `Access-Control-Allow-Origin`
就一个字节都读不到（hls.js 只看到 `status 0`）。上游 Flutter 端用 libmpv 按裸连接拉流，
根本没有这一层，所以同一个源在那边能放。**视频源几乎必然踩上**：后端 `?media=video` 对
电台/外链是 302 到源站，最终那份 m3u8 的响应头由源站说了算 —— 这也是「mp4 视频一直正常、
只有 HLS 坏」的原因（`<video src>` 本身不受 CORS 限制）。

**做法**：`shared/hls-relay.ts` 把上游地址编码进 `songloft-hls://r/<base64url>`，主进程
（`main/hls-relay.ts`）用 `net.fetch` 去取，把列表里每条 URI 改写回中继地址，切片字节原样
流回。四件事不能动：

* **按内容分流，不按后缀 / `Content-Type`**：顶层那条地址常常没有后缀（`/play?media=video`），
  有的源站还给 `.m3u8` 发 `application/octet-stream`。判据是响应体是否以 `#EXTM3U` 开头
  （`isPlaylistText`）—— 判错的表现是「列表原样吐回、URI 一条都没改」，症状与没修一样。
* **相对 URI 按重定向之后的最终地址解析**（`response.url`），不是请求前的地址。
* **切片的状态码与 Range 头透传**：hls.js 靠 `206 + Content-Range` 判断分段取址成没成，
  自己编一个 200 会让它以为拿到了整段。
* **中继响应必须自带 CORS 头**（`corsEnabled` 的特权协议在渲染层眼里仍是跨源），
  且打包态的 CSP 要把 `songloft-hls:` 加进 `connect-src` —— 否则开发态正常、打包态全哑。

`registerSchemesAsPrivileged` **整个进程只能调一次**，所以两条自定义协议（`songloft-media` /
`songloft-hls`）都在 `main/media-protocol.ts` 的 `registerMediaSchemes()` 里一起声明。

### 8.26 音频互斥：应用内天然一路，跨「扩展页」才要一层编排

**先说结论，免得白改**：应用内的音乐、视频歌曲、视频电台**本来就只有一个声音源**（§8.24 的
单元素设计），不存在「音乐 vs 视频」两路要互斥。真正会叠音的只有**扩展页**：切回音乐面时
扩展面只是 `display:none`（两个常驻 `.surface`），`<webview>` 不卸载、声音照旧。

**口径是「后起者胜」**（`state/audio-focus-policy` 的三相位机，纯函数、有单测）：

| 事件 | 结果 |
|---|---|
| 扩展页起播（`media-started-playing`） | 音乐在放 → `playerCore.pause()` + 一条 toast「扩展正在播放，已暂停音乐」 |
| 音乐起播（`playerCore.playing` 由假变真） | 向扩展推 `audioFocus: 'music'`，**由扩展自己暂停** |
| 音乐停下 / 让出 | 推 `audioFocus: 'idle'`，扩展可自行恢复 |

四条必须守住的：

1. **客户端不代劳**：**不调用** `webview.setAudioMuted`。整页静音会让扩展「看起来在放、其实
   没声」，扩展也就不知道自己该不该恢复；代价是不理 `audioFocus` 的扩展仍会与音乐同时出声
   —— 这是显式取舍，不是遗漏。要兜底就得回到静音，别在没想清楚前两件事一起做。
2. **先切相位，再暂停音乐**：`pause()` 会立刻引发 `playing: false`，若相位还停在 `music`，
   那条 `music-stop` 会被当成「用户自己暂停」而推 `idle` 给扩展（等于叫它继续放），互斥当场失效。
3. **`plugin` 相位必须无视 `music-stop`**、**`music` 相位必须无视 `plugin-stop`**：这两条分别
   对应「我们刚为它按的暂停」和「它听了通知自己停的」。少了任一条，两边会来回抢。
4. **投送（DLNA）不参与判定**：投送时本机不出声（`castBridge` 分支不给 audio 设 src），
   与扩展不构成争用。所以判据是 `playing && !casting`。

**落点**：`state/audio-focus.ts`（注册表 + 订阅 + 推送）在 `App` 的启动编排里与媒体键同批安装；
`components/ExtendedMode.tsx` 的 `PluginWebView` 接 `media-started-playing` / `media-paused`
并在 `dom-ready` 后调 `syncExtensionFocus()`（音乐在放时新开扩展要补一次通知，否则它会一加载
就自己响）。协议常量与推送脚本在 `lib/plugin-host-bridge.ts` 的 `audioFocusScript`。
**E2E 覆盖不到**（要有真扩展），改动只能靠单测 + 手验两个方向。

---

## 9. 不要做

* 不要只改 `.desktop` 相关的三处之一（见 8.1）。
* 不要把 `build/installer.nsh` 里那句 `Delete` 当成多余代码删掉 —— 它是免安装版与安装版的分界
  （见 8.18），删了会让安装版把用户数据写进安装目录。
* 不要把「窗口 icon」当成任务栏图标的解决方案：Wayland 下它传不出去，缺的永远是宿主上
  那份 `.desktop`（见 8.11）。
* 不要让应用在启动时自行往 `~/.local/share` 之类的用户目录写桌面条目 / 图标：桌面集成走
  `pnpm run desktop:install`（显式命令，§8.11）。
* 不要给渲染层开 Node 能力，也不要为了省事把 `contextIsolation` / `sandbox` 关掉。
* 不要让应用替换自身的二进制（自更新）：安装包下下来之后交给系统安装程序（§8.21）。
  也不要拿 `net.fetch` 发要过代理的请求 —— 它接不了 session，代理只能挂在 `net.request` 上。
* 不要让 `html` / `body` 铺底色，也别以为「给界面加一层 opacity」就够 —— 整窗透明度要
  透明窗口与整棵树 opacity 一起成立（§8.13）。
* 不要在渲染层把 token 拼进请求头去取封面/音频 —— 那两处只能走查询参数。
* 不要给「播放失败」弹 toast：错误要说在播放条那一行（见 8.15），成片失效时 toast 会堆满一屏。
* 不要靠换码率 / 关音量归一化来「换源」：那是换读取方式，换不了源；重新向后端要地址才是（见 8.15）。
* 不要在 DOM 元素上写 `title=` 当提示：那是浏览器自带的黑框，配色不跟主题、出现时机也不受控。
  一律写 `data-tip="…"`，由 `components/ui/Tooltip.tsx` 的全局浮层统一显示（图标按钮仍要留
  `aria-label`，浮层是 `aria-hidden` 的，不承担可访问名）。浮层跟着指针走（起在指针右下方，
  放不下就翻到另一侧，四边再夹进视口），通常**不要**按元素挑方位。唯一例外是贴着窗口底边的
  `locate-current-btn`：它默认会落到播放条上，所以用 `data-tip-place="top-left"` 强制翻到
  指针左上方（见 Tooltip.tsx 的 placeTip）。
* 不要把 `build/` 当运行期资源目录。
* 不要在 `shared/` 里引入副作用或 electron 依赖。
* 不要为了让 `format:check` 通过而给文件加 `prettier-ignore` —— 直接跑 `pnpm run format`。
* 不要提交 `out/` / `release/` / `.e2e/` 与根目录的 `electron.vite.config.*.mjs`
  （后者是 electron-vite 的转译副本，正常会被自动删除，异常残留时已在 `.gitignore` 里）。
* 不要把扩展页装进 `<iframe>`：跨源 iframe 既静音不了、也探不到在不在出声（§8.12）。
* 不要把扩展页的 webview 放进 `defaultSession`：宿主注入的 CSP 会把插件页一起改写（§8.12）。
* 不要在切到插件商店 / 插件管理时卸载 `PluginWebView`：那会把正在出声的扩展一起关掉，
  也就是「点一下插件管理，音乐就断了」（§8.12）。
* 不要在标题栏的扩展下拉里塞管理动作（停用 / 卸载）：那一份菜单只做跳转，管理在「插件管理」
  那一栏；真要再加入口就复用 `lib/plugin-actions`（§8.12）。
* 不要把本地文件的播放地址写成 `file://`：开发态上网页面在 http:// 上，Chromium 会直接拒掉，
  且**一声不响**（见 8.16）。一律走 `localFileUrl()`。
* 不要让「未登录」挡住播放：曲库那几页需要会话，播放与本地文件不需要（见 8.16）。也不要给
  免登录再往 `AuthStatus` 里加一档 —— 它是与 status 正交的一位。
* 不要把没会话的人丢进「首页」那类页面：它们全都读后端，`requireClient()` 是同步抛的，
  抛在 effect 里会掀掉整棵组件树（见 8.16）。没会话的落点是曲库的「本地」那一份。
* 不要只靠 `onPending` 推来接手本地文件：那条通知可能早于渲染层就绪，文件会静默丢掉
  （见 8.16 的「排队 + 来取」）。
* 不要把「送给播放器的那点东西」绕去别的窗口：本地文件的摇铃与托盘 / 媒体键命令都直接送
  主窗口（见 8.17）。
* 不要在渲染层猜「我在哪个窗口」：角色由 URL hash 定（`shared/window-role.ts` +
  `lib/window-role.ts`），形态由 `?form` 定；**播放核心不许依赖两者**（见 8.17）。
* 不要让「本地播放」那两趟（免登录、双击文件启动）改写「上次队列」：那等于用本地播放列表的
  内容覆盖在线播放列表，用户下次登录就发现队列没了（见 8.17）。
* 不要给双击文件启动抢单实例锁 —— 那一路要的就是另起一个迷你形态实例（见 8.17）。

---

## 10. 与上游的能力差异

已对齐：曲库浏览（类型 / 分面 / 排序 / 无限滚动）、歌单增删改与拖拽重排、收藏、最近播放、
文件夹浏览、逐字歌词与点击跳转、桌面歌词窗、手动搜索歌词、播放队列、DLNA 投送、
扫描与重复检测、设置项、含视频的电台 / 歌曲（满窗出画 + 歌词字幕，见 §8.24）。

**视频的硬差异只剩解码器**：上游是 libmpv（什么容器都吃），这里只有 Chromium 那一套 ——
H.264/AAC 的 mp4、webm、HLS 都没问题，mkv/avi/rmvb 与 HEVC 大概率放不出画面
（上游会把「老旧容器」交给后端的 `video-hls` 边转边播，本仓库还没有接那条端点）。
这类源在桌面端会如实报「放不出来」，**不会**静默退回成只听声音。

**无 CORS 的 HLS 已经补上**（§8.25）：hls.js 那一路改由主进程代取，源站不给放行头也能放 ——
这一条覆盖视频源与外链电台。原先「靠服务端 HLS 代理开关兜底」的说法已经过时：那个开关只
对**后端自己的**播放地址有意义（serveRadio 那条路），视频的 `?media=video` 根本不经过它。

**本地文件即播（桌面端独有）**：双击本机的音频文件（或菜单 / 曲库页的「本地」那一半里挑）就开始放，
**不需要登录、也不进曲库** —— 上游只有「后端扫描入库的本地文件」这一条路。装了包之后系统里
「用 Songloft Desktop 打开」也归它（`fileAssociations`，见 §8.16）。
★ 双击文件起的那一趟仍是同一个主窗口，只是首帧以迷你形态启动、可切回完整界面；本地文件
那份播放列表也**不碰**在线播放列表（见 §8.17）。

**JS 插件（扩展）**：已实现「列表 / 启用停用 / 卸载 / 上传 zip / 从商店安装 / 调整顺序 /
批量更新 / 单插件更新（检查 + 下载）/ 常驻运行 / 显示在导航栏 / 清理残留数据」与
「扩展主框架（插件商店 + 插件管理 + 扩展侧栏）」，商店那一栏还能管理订阅源（增删启停 +
私有源 token）并按源筛选。

**「显示在导航栏」是服务端设置**（`GET|PUT /settings/tab-config` 的 `plugin_tabs`，
presence 即显示，与上游 Flutter / Web 端**共享同一份**导航配置）：不在列表里 = 不显示，
**默认空 = 全部不显示**（不做「首次自动 seed 全部插件」的迁移 —— 无法区分「从没配置」
与「用户刻意全关」，还会覆盖其它客户端的选择）。切换必须现读现改整份 PUT，并把
`show_library` / `show_playlists` **原样带回** —— 那两项属于 Flutter / Web，桌面端只是
透明传递，漏掉就会改掉它们的曲库 / 歌单 tab。可选名额上限 10（曲库 + active 插件，
停用与孤儿条目不占名额，服务端保存即自愈清孤儿）；满额时界面把未显示的开关置灰。
标题栏 tab 的**顺序**仍走 `plugin-order` + navRank（常驻 > 运行中），不取 plugin_tabs 的
条目顺序 —— 桌面端的拖拽排序本来就在 plugin-order 里，不引入第二套顺序源。

插件管理页每一行尾部是「⋯」菜单（与上游 Flutter 端的行内 PopupMenuButton 对齐）：
**常驻运行**（`GET|PUT /settings/plugin-keep-alive` 的白名单，形态是 `{plugins:[entryPath…]}` ——
整表覆盖写，所以切换时**必须现读现改**，拿旧列表覆盖会抹掉别处刚加的项；白名单里的插件
跳过空闲卸载，见 jsplugin/health.go 的 checkIdle）、**更新**（先 `GET /{id}/check-update`
再 `POST /{id}/update`，后端装完会顺手重载）、一条分割线、**删除**（`DELETE /{id}`）。与上游的形态差异是**入口位置**：上游把插件
挂在底部导航栏的 Tab 上，本仓库没有底部导航栏，改成标题栏左上角一个入口，点下去把标题栏以下
整块换成扩展主框架（布局与坑见 §8.12）。仍缺一件：商店里标着「有新版本」的条目只能逐个装 ——
「全部更新」调的是后端的批量更新，它只覆盖**声明了远程更新源**（manifest 的 `updateUrl`）的
插件，其余的按 skipped 计。插件的**页面本身**仍由服务端提供（渲染在 webview 里），所以上游那些
插件自带的 UI 一行都不用重写。

未实现（换栈后需重做）：均衡器、无缝播放 / 淡入淡出、
「缓存到本机」（把单曲下载到设备本地离线播放 —— 设置页里那份「本地缓存」是**另一回事**，
它清的是 Chromium 会话缓存）。桌面歌词窗已经实现（§8.17 与 §8.23）。完整的差异表只维护
一份，见 README 的「与上游 Flutter 版的差异」一节。

---

## 11. 相关文档

| 文档 | 什么时候看 |
|---|---|
| [`README.md`](README.md) | 这是什么、有哪些功能、装哪个包、与上游的差异 |
| [`docs/development.md`](docs/development.md) | 人的开发指南：环境、命令、架构与安全模型的结论 |
| [`docs/e2e.md`](docs/e2e.md) | 巡检的判定标准、锚点契约、排障手册（改界面 / 加步骤前必读） |
| [`docs/styling.md`](docs/styling.md) | 样式令牌表、四层分工、`lint:class` 护栏（改界面前必读） |
| [`docs/electron-migration-evaluation.md`](docs/electron-migration-evaluation.md) | 换栈评估报告：历史决策依据，不随版本更新 |
