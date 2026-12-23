# 开发指南

面向**人**的开发说明。

同一份事实的另一种版本是 [`../AGENTS.md`](../AGENTS.md) —— 面向 AI 编码代理，侧重「改哪里、
别踩哪个坑」；那些雷区的**因果推导**（为什么桌面身份不能以 `.desktop` 结尾、图标渲染为什么
会静默丢渐变、歌词为什么会丢行…）只在 AGENTS.md 里，本文只给结论与出处，不重复论证。

功能清单与「与上游 Flutter 版的差异」见 [`../README.md`](../README.md)。

---

## 1. 环境要求

| 项 | 要求 | 说明 |
|---|---|---|
| Node.js | **>= 22.12.0** | 主进程与渲染层都用 ES2023+；端到端巡检依赖全局 `WebSocket` |
| pnpm | 12.x | `package.json` 的 `packageManager` 已锁 `pnpm@12.4.1` |
| Songloft 后端 | 默认 `http://localhost:58091` | 本仓库**不含后端**。默认管理员 `admin` / `admin` |

没会话时应用不会崩：默认进免登录模式（落点是「本地文件」那一页），要连服务器点侧栏那颗
「连接服务器」；后端没起来时登录页会以「服务器连接失败」给出可操作的提示。

> 构建环境若导出 `ELECTRON_RUN_AS_NODE=1`（部分 agent / CI 的 shell 会这么干），Electron 会
> 退化成纯 Node，主进程一启动就崩。本地跑脚本或调试时记得 `env -u ELECTRON_RUN_AS_NODE`。

---

## 2. 快速开始

```bash
pnpm install              # postinstall 会拉 Electron 二进制
pnpm dev                  # 开发（渲染层 HMR）

pnpm run check            # ★ 提交前必跑：typecheck + lint + lint:class + format:check + test
pnpm run build            # 产出 out/（main + preload + renderer）
pnpm run e2e              # 端到端 UI 巡检（起 mock 后端 + 截图 + 断言）
pnpm run shots            # 把巡检截图整理成文档用图（docs/screenshots + 汇总图）
pnpm run pack:linux       # 打 deb / AppImage / tar.gz 到 release/
pnpm run pack:win         # 打 NSIS 安装包（要在 Windows 上跑）
pnpm run pack:mac         # 打 dmg / zip（要在 macOS 上跑）
pnpm run verify:package   # 校验打包产物的桌面集成项（只覆盖 Linux 产物）
pnpm run icons            # 由 build/icon.svg 生成全套图标 + 托盘图
pnpm run audit            # 依赖安全公告（刻意不进 check 的必过路径）
```

### 脚本一览

| 脚本 | 作用 |
|---|---|
| `dev` | electron-vite 开发服务器，渲染层 HMR |
| `build` | 先 `typecheck` 再 `electron-vite build`，产物在 `out/` |
| `typecheck` | 分别检查主进程侧（`tsconfig.node.json`）与渲染层侧（`tsconfig.web.json`） |
| `test` | vitest，覆盖 `src/shared` 与 `src/renderer/src/lib` 里的纯函数 |
| `lint` / `format` | ESLint flat config / Prettier（`format:check` 是不写盘的那一半） |
| `lint:class` | 类名护栏：任意值 / 后代变体 / 语义类重复的计数只减不增（基线 `scripts/classnames-baseline.json`，详见 `styling.md` §6） |
| `audit` | `pnpm audit --audit-level=high`（安全公告会随时新增，不挡构建） |
| `icons` | 从 `build/icon.svg` 渲染全套尺寸 + 托盘图，并断言渐变没丢 |
| `pack:*` | electron-builder 打包，输出到 `release/`（`pack:linux` / `pack:deb` / `pack:appimage`；`pack:win` / `pack:mac` 要在对应平台上跑） |
| `verify:package` | 校验 `.desktop` 文件名、`StartupWMClass`、AppArmor profile、托盘资源等 |
| `desktop:install` / `desktop:uninstall` | 把本应用（或某个 AppImage）注册 / 注销到当前用户桌面目录 —— 为什么需要它见 `README.md` 的「任务栏图标」一节 |
| `release` | `bumpp`：升版本 → 提交 → 打 `v*` 标签 → 推送，之后由 CI 三平台发布 |
| `e2e` | 端到端巡检，见第 7 节 |
| `e2e:smoke` | 打包产物启动冒烟（先 `pnpm run pack:linux`） |
| `shots` | 把 `.e2e/shots` 里的巡检截图整理成 `docs/screenshots/` 与覆盖图（详见第 7 节） |
| `shots:baseline` / `shots:diff` | 重建 / 比对视觉基线（`.e2e-baseline/` 不入库，换机器要重建；详见 `styling.md` §6） |

---

## 3. 目录结构

四层职责。**每个文件的用途只维护一份**，在 [`../AGENTS.md`](../AGENTS.md) 第 4 节 ——
两边各写一遍必然漂移（这里曾经整棵树停在渲染层重建之前），所以本文只给「去哪一层找什么」：

| 层 | 目录 | 职责 |
|---|---|---|
| 主进程 | `src/main/` | 唯一持有系统权限的地方：窗口生命周期、持久化（设置 / 凭据 / 服务器列表）、媒体协议、托盘 / 菜单 / 媒体键、打包与更新 |
| 桥 | `src/preload/` | `contextBridge` 白名单 —— 渲染层唯一的对外通道 `window.songloft`（接口定义在 `src/shared/bridge.ts`） |
| 纯逻辑 | `src/shared/` | 两侧共用的无副作用代码（类型、IPC 常量、歌词、插件模型、URL 换算），可直接单测 |
| 界面 | `src/renderer/src/` | React 19 + zustand：`App.tsx`（外壳与启动编排）/ `components/`（页面与外壳）/ `state/`（「谁拥有事实」）/ `lib/`（可单测的纯逻辑）/ `styles/`（令牌与外壳样式） |

三条容易看错的地方：

* **没有 `pages/` 与 `hooks/` 这两层**：页面本体在 `components/*.tsx`，hook 分散在 `state/`
  与 `lib/use-*.ts`。
* **侧栏五项**：首页 / 曲库 / 歌单 / 我的收藏 / 最近播放。曲库一页四份内容（服务器曲库 /
  服务器文件夹 / 电台 / 本机磁盘文件）由页头那颗「本地 / 电台 / 服务器」切换决定看哪一份，
  不是四个页面。
* **「扩展」那一整面不在原生面的渲染分派里**：它有自己的侧栏与内容面，见 `AGENTS.md` §4 与
  §8.12。

技术栈版本表见 [`../AGENTS.md`](../AGENTS.md) 第 2 节；具体版本以 `package.json` 为准。

---

## 4. 架构与数据流

1. **渲染层是「不可信的」**，所有系统能力经 `preload` 白名单（`window.songloft`）转出，
   注册在 `src/shared/bridge.ts`，实现在 `src/preload/index.ts`，由 `ipcRenderer.invoke` 落到主进程。
2. **IPC 频道名一律用 `IPC` 常量**（`@shared/ipc`），不要写字符串字面量 —— 先加常量再接线。
3. **播放**走 `HTMLAudioElement` + **Media Session API**。Chromium 会把它自动映射成 Linux 的
   MPRIS / Windows 的 SMTC / macOS 的 Now Playing，**不需要**为每个平台写原生桥。
   键盘媒体键另走 `globalShortcut` 兜底。
   ★ **谁在播**永远只有主窗口：`usePlayer.ts` 是 `state/player-core.ts` 的唯一出口，没有镜像。
   双击音频文件起的那一趟也是同一个主窗口，只是首帧按 `?form=mini` 渲染迷你形态，详见
   [`../AGENTS.md`](../AGENTS.md) 的 §8.17。
4. **媒体地址带 `access_token` 查询参数**（`lib/url.ts`）：封面/音频是交给 `img` / `audio`
   直接请求的，走不了带 `Authorization` 头的 fetch 封装。
5. **封面取主色由主进程代取字节**（`cover:extract`）：渲染层直接读跨域 `canvas` 会污染画布。
6. **持久化只在主进程**（`store.ts`）：设置（本地偏好）/ 凭据（token）/ 服务器列表。
   渲染层启动时拉一次，之后靠 IPC 读写。

- **为什么 `store.ts` 用「临时文件 + rename」落盘**：避免掉电/崩溃留下半截 JSON 把配置读挂。
- **为什么 CSP 只在打包态注入**：开发态要连 HMR 的 websocket 与 react-refresh 的内联脚本，
  套上 CSP 会直接打断热更新 —— 这里是刻意的取舍。

---

## 5. 安全模型

| 措施 | 设置 | 为什么 |
|---|---|---|
| 上下文隔离 | `contextIsolation: true` | 渲染层拿不到 preload 的作用域 |
| 沙箱 | `sandbox: true` | preload 也跑在沙箱里（因此 preload 产物必须是 CJS） |
| Node 集成 | `nodeIntegration: false` | 渲染层没有 `require` / `process` |
| 渲染层禁 import | ESLint 规则拦 `electron` / `node:fs` / `node:child_process` | 防止依赖被随手引进渲染层 |
| CSP | **仅打包态**注入 | 开发态要连 HMR 的 websocket 与 react-refresh 内联脚本，套 CSP 会打断热更新 |
| 导航围栏 | 所有外部链接交给 `shell.openExternal` | 窗口本身不允许被导航到外部页面 |
| 权限请求 | 一律拒绝 | 播放器不需要麦克风/摄像头/通知/地理位置 |
| 自签证书 | 只对当前 session 放开校验 | 自建后端常用自签证书，但不能全局降低校验 |
| 封面取色 | 主进程代取字节 | 直接在渲染层 canvas 读跨域封面会污染画布 |

---

## 6. 打包与桌面集成

### 6.1 三平台的产物

三端都出安装包，由 [`.github/workflows/release.yml`](../.github/workflows/release.yml) 在各自平台的
runner 上**并行构建**，三份全绿才创建 Release（任何一个平台失败都不留半份已发布的 Release）：

| 平台 | 产物 | 在哪构建 |
|---|---|---|
| Windows x64 | NSIS `.exe` + 免安装 `.zip` | `windows-latest` —— `makensis` 与 .exe 的图标/版本资源只在 Windows 上可用 |
| macOS arm64 / x64 | `.dmg` / `.zip` | `macos-latest` —— dmg 走系统的 `hdiutil` |
| Linux x64 | `.deb` / `AppImage` / `.tar.gz` | `ubuntu-24.04` |

Windows 那份 `.zip` 是**免安装（绿色）版**：解压即用、不写注册表，用户数据落在解压目录的
`data\` 下（整个文件夹拷走即带走全部配置）。它靠 exe 旁边一个标记文件认自己，而安装包装完之后
会把那个标记删掉 —— 所以 `win.extraFiles` 与 `build/installer.nsh` 是一件事的两半，缺一个都会
静默让安装版把数据写进安装目录（详见 [AGENTS.md](../AGENTS.md) §8.18）。

**跨平台打包不可行**：`pack:win` / `pack:mac` 只能在对应系统上跑，Linux 上只有 `pack:linux` 那一条
能验证。所以改了 `electron-builder.yml` 的 `win:` / `mac:` / `nsis:` 段之后，别只跑 `pnpm run check`
就算完事 —— 要么推一个 tag，要么在 Actions 里手动触发 release 工作流（`workflow_dispatch`）。

三平台**共用同一张位图母版** `build/icon-source.png`：`win.icon` 与 `mac.icon` 都直接指它，由
electron-builder 自己转 `.ico` / `.icns`。`scripts/make-icons.sh` 因此只需产 PNG（Linux 那套
hicolor 尺寸目录）与托盘图，**不必**额外产出 `.ico` / `.icns`。

仍未落地的两件事：

* **macOS 产物未签名、未公证**：CI 里没有证书，`release.yml` 用 `CSC_IDENTITY_AUTO_DISCOVERY=false`
  关掉身份探测，用户首次打开会被 Gatekeeper 拦下（放行办法见 [`../README.md`](../README.md)）。
* **macOS 的窗口形态**：窗口控制钮是渲染层自绘的，仍停在右上角，与系统惯例（左上角）不符。

### 6.2 Linux 侧会静默失败的点

Linux 侧有几个会**静默失败**（不报错，但产物在用户机器上是坏的）的点。完整因果推导见
[`../AGENTS.md`](../AGENTS.md) 第 8 节，这里只列结论：

1. **`.desktop` 文件名 / `StartupWMClass` / `setDesktopName()` 是同一个身份的三处写法。**
   本项目身份 = `io.github.edwinhuish.songloft-desktop`，四处取值必须一致：

   | 位置 | 值 |
   |---|---|
   | `package.json` → `desktopName` | `io.github.edwinhuish.songloft-desktop` |
   | `src/main/index.ts` → `app.setDesktopName()` | `io.github.edwinhuish.songloft-desktop` |
   | `electron-builder.yml` → `appId` / `StartupWMClass` | `io.github.edwinhuish.songloft-desktop` |
   | 安装后的 `.desktop` 文件名 | `io.github.edwinhuish.songloft-desktop.desktop` |

   ⚠️ **身份刻意不以 `.desktop` 结尾**。若身份自己也以 `.desktop` 结尾（历史上的
   `com.songloft.desktop` 正好踩中），「文件名 → 身份」会多削一层，只能靠「多写一层后缀」抵消
   —— 而这三种写法**看起来都对、构建也不报错**。改回旧形态前先读 AGENTS.md 8.1。

   对不上的症状不只是图标：GNOME 50 起这个身份还会被拿去 `xdg-desktop-portal` 换
   `globalShortcut` 授权，对不上时门户直接拒绝、**错误不会冒到应用层**。

   **改上面四处中的任何一处，必须同时改其余几处，并重跑 `pnpm run verify:package`。**

2. **AppImage 的 AppArmor profile 要单独提供。** deb 那份由 electron-builder 内建生成并自动安装，
   AppImage 没有安装步骤，必须靠 `extraResources` 带上（`build/apparmor-profile`）。
3. **托盘图标不能指望 `build/` 进包。** `buildResources` 不参与打包，运行期要读的真实文件
   必须写进 `extraResources`（`build/tray-22.png` / `tray-44.png` → `resources/`，另有
   `icon-source.png` → `tray.png` 兜底）；开发态同样读 `build/tray-22.png`。托盘小图是
   `build/tray.svg` 渲染的专用简化图形 —— 完整 app 图缩到 22px 会糊成不可辨（见 make-icons.sh）。
4. **图标渲染会静默丢渐变。** ImageMagick 渲 SVG 时渐变可能整体变黑白且退出码为 0。
   `scripts/make-icons.sh` 因此改走 Chrome 渲染、并在渲染后用**色相直方图**断言至少 3 个色相族
   （另有灰度图反向验证，确保断言本身有效）。
5. **AppImage 的 FUSE2 依赖。** Ubuntu 24.04+ 起 `libfuse2` 改名 `libfuse2t64`，用
   `toolsets.appimage: '1.0.3'` 换成静态 runtime，彻底去掉这个依赖。

---

## 7. 测试

### 单元测试

```bash
pnpm test
```

覆盖 `src/shared`、`src/renderer/src/lib`、`src/renderer/src/state` 与 `src/main` 里的纯函数
（vitest，目前 58 个 `*.test.ts`，跟着代码一起长 —— 数量以 `find src -name '*.test.ts'` 为准）：
目前最要紧的一批
用例锁的是 `lyric.ts` 的一个**静默丢行**缺陷：后端返回的四路歌词里，`lxlyric`（逐字）常常只
覆盖副歌，而早先的实现是 `base = wordSource ?? main` —— 一旦有逐字歌词就整份换掉主歌词，于是
主歌词里其余的行被**整行丢弃**，界面上表现为「歌词莫名其妙少几句」，且没有任何报错。

同一批用例还覆盖了时间戳对齐：原先用「按 20ms 分桶」匹配，`12.000` 与 `12.010` 会分别落进
相邻两桶、恰好跨桶边界就漏配。现在改成单调游标 + 容差内最近邻。

`url.test.ts` 锁的是「请求到底打到哪个地址」：token 有没有带上并正确编码、追加参数该用
`?` 还是 `&`、外链 CDN 的地址不能被我们改 query（可能带签名）、`track` 与 `format` 不能同时出现。

### 端到端巡检

```bash
pnpm run build        # 巡检跑的是 out/ 里的构建产物，不是 dev server
pnpm run e2e          # 全量：10 个场景（步数以 e2e.md / report/summary.md 为准），约 30–40 秒
pnpm run e2e:smoke    # 打包产物启动冒烟（先 pnpm run pack:linux）
```

`scripts/e2e/` 下是一个确定性 mock 后端 + 基于 CDP 的驱动器：起一个**隔离的**虚拟显示
（不抢焦点、不动真实配置），启动构建产物，用真实 DOM 交互逐步点击、截图并**断言**。
产物在 `.e2e/`（已 gitignore）：`shots/`、`failures/`、`report/summary.md`、
`report/junit.xml`、`app.log` / `mock.log`。完整说明见 [`e2e.md`](e2e.md)。

⚠️ 少了 `pnpm run build`，巡检的是上一次的构建 —— 界面看着「没变化」、断言照常绿，
测的却是旧代码。CI 里这条链由 `.github/workflows/e2e.yml` 统一执行。

为什么断言而不是只截图：歌词丢行就是「截图看着正常、实际少了几行」的典型。巡检因此断言
满窗歌词必须出现 10 行（mock 主歌词 10 行、逐字源只覆盖 4 行），并断言类型筛选真的收敛
（全部 43 → 本地 41 → 网络 2）、分面条目的**文字**确实换成了流派名。

10 个场景（每步一张图）：外壳与启动 / 曲库 / 四份内容来源 / 歌单 / 搜索 / 多选 / 播放 /
设置 / 扩展 / 登录。**每个场景的关键判据与 mock 基线只维护一份**，在
[`e2e.md`](e2e.md) §3 —— 这里再抄一遍必然与断言漂开。

三条**踩过的坑**记在这里，因为它们的症状都不像缺陷：

* `containsAll` 一度只认数组，而 `settingText` / `modalText` 取的是**整段字符串** ——
  8 条断言永远是红的，红的原因却像「界面上了错的内容」。现在 `lib/assert.mjs` 对两者一视同仁。
* **`rows` 只是渲染出来的行**：长列表走行窗口，43 首只挂 30 行；文件夹树与分类浏览又只吃
  **已加载**的分页。所以总数看 `.vh-sub`，要数量断言先 `LOAD_ALL`（见 `scenarios/_prelude.mjs`）。
* **库的「看法」存在本机设置里**，`Page.reload` 不会清：上一个场景点过文件夹，下一个场景
  进来还是文件夹。每个用到曲库的场景开头都要跑 `OPEN_LIBRARY` 收口。
* **迷你形态与主界面共用一个 BrowserWindow**（`.form-main` / `.form-mini`），不再是第二个
  CDP target；双击文件起的那一趟也只是首帧停在迷你形态，没有第二个播放器窗口。

### 文档用的截图

```bash
pnpm run e2e && pnpm run shots
```

`scripts/e2e/shots.sh` 从巡检产物里生成两样东西，`README.md` 与本文引用的就是它们：

| 产物 | 用途 |
|---|---|
| `docs/screenshots/*.png` | 主要界面的单张图（1440 宽折到 1080），嵌进 README |
| `docs/e2e-walkthrough.png` | **全部巡检状态**的覆盖图：一格一步、带步骤名；用于一屏扫出「哪一格是空的 / 弹窗没关掉」 |

它们都是**生成物**：改了界面就重跑这两条命令，不要手工截图替换 —— 手工图会安静地过期，
而且下一次没人愿意重做。脚本按**步骤名**（不是序号）挑图，序号会随步骤增删而漂。

截图都是**浅色主题**：`scripts/e2e/fixtures/config.json` 里把 `theme` 写成了 `light`。
（`system` 在没有桌面偏好的 Xvfb 里本来也解析成浅色，写死只是为了不受环境影响。
想拍一套深色的，改那一项即可 —— 巡检的断言与主题无关。）

---

## 8. 开发约定

* **版本策略：桌面端独立发版 + 服务端兼容契约**（`src/shared/compat.ts`）。
  桌面端版本号不跟随服务端（服务端版本号不编码 API 兼容性，且发版节奏不同）；
  兼容性靠显式声明 `MIN_SERVER_VERSION`（桌面端全部已用接口最早齐备的稳定版）与
  `TESTED_SERVER_VERSION`（最近核对过的版本）。登录/恢复会话/切换服务器
  拿到 `/api/v1/version` 后比较：低于最低版本在设置页、登录探测与两个内容面的顶栏横幅
  提示升级（不硬拦）；高于已验证版本只提示「未验证」。所有发往 `/api/v1/` 的请求由
  主进程补 `X-Client-Version: <app.getVersion()>`（`src/main/client-version.ts`；
  不在渲染层加是因为开发态会触发 CORS 预检，而后端 `AllowedHeaders` 只放行
  `Accept / Authorization / Content-Type`）。
* 提交前至少跑 `pnpm run check`（类型 + lint + 类名护栏 + 格式 + 单测）；动了界面再加
  `pnpm run e2e` 与 `pnpm run shots:diff`，动了打包配置再加 `pnpm run pack:linux` +
  `pnpm run verify:package`（两者都只覆盖 Linux 产物；
  `win:` / `mac:` 段的改法只能在对应平台或 CI 上验证，见 §6.1）。
* 渲染层**不得**直接 `import electron` / `node:fs` / `node:child_process`，能力一律经 `preload`
  白名单（`window.songloft`）转出 —— ESLint 会拦，理由见上面「安全模型」。
* 纯逻辑（歌词解析、URL 拼接等）放 `src/shared/`，两侧共用且可直接单测。
* **代码风格**：Prettier 说了算（`printWidth: 100`、无分号、单引号）。`pnpm run format` 一键修，
  不要为了让 `format:check` 通过而加 `prettier-ignore`。
* **注释与文档用中文**，且解释「**为什么**」而不是复述代码。
* **不要为了通过 lint 而写 `eslint-disable`**：先判断规则是不是在指出真问题。

---

## 9. 相关文档

| 文档 | 内容 |
|---|---|
| [`../README.md`](../README.md) | 这是什么、有哪些功能、与上游 Flutter 版的差异 |
| [`../AGENTS.md`](../AGENTS.md) | 面向 AI 编码代理的项目说明：架构地图、命令、约定、雷区 |
| [`e2e.md`](e2e.md) | 端到端巡检：判定标准、锚点契约、排障手册（改界面 / 加步骤前必读） |
| [`styling.md`](styling.md) | 样式规范：令牌表、四层分工、`lint:class` 护栏与视觉回归 |
| [`electron-migration-evaluation.md`](electron-migration-evaluation.md) | 换栈评估报告：10 条技术路线横向对比与结论（历史决策依据，不随版本更新） |
| [`screenshots/`](screenshots/) | 主要界面截图（`pnpm run shots` 生成） |
| [`e2e-walkthrough.png`](e2e-walkthrough.png) | 巡检覆盖的全部界面状态一览 |
| [`../NOTICE`](../NOTICE) | 第三方组件署名与编解码器许可说明 |
