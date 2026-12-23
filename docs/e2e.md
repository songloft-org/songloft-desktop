# 端到端巡检与 CI 门禁

本文是 `scripts/e2e/` 与 `.github/workflows/e2e.yml` 的说明书：验什么、怎么判定、失败时看哪里、
以及新增一步时该遵守哪些契约。改巡检前先读这一页，比读 2000 行驱动器快。

---

## 1. 这是什么

一套**真实点击 + DOM 内容断言 + 截图**的界面巡检：

1. `scripts/e2e/run.sh` 起一个 mock 后端（`server.mjs`，127.0.0.1:58091）；
2. 在 Xvfb 虚拟显示里启动**构建产物**（`out/`，不是 dev server）；
3. 通过 CDP 连上渲染层，按 10 个场景逐条动作与断言（当前 133 步；步数随场景增删而变，
   以本轮 `report/summary.md` 为准）；
4. 每步一张截图，失败步骤额外落盘 DOM / 期望实际 / console / 网络事件；
5. 结束时写 `report/junit.xml`（机读）与 `report/summary.md`（人读）。

它抓的是「界面真的渲染成了什么」：少一行歌词、筛选点错 chip、页面槽保活失效、
迷你形态少一颗键 —— 这些截图看着都「挺正常」。

### 为什么手写 CDP，而不是 Playwright

仓库的运行期依赖很少（清单见 `AGENTS.md` §2），devDependency 也尽量不加。这套巡检只需要
`Runtime.evaluate` + `Page.captureScreenshot` + 一点事件采集，Node 22 内置的
`fetch` / `WebSocket` 就够；换 Playwright 会带进一整套浏览器下载与版本耦合，
而收益（重试、HTML 报告）这里用几十行就能覆盖。

---

## 2. 怎么跑

```bash
pnpm run build        # 巡检跑的是 out/，没有构建产物会直接退出
pnpm run e2e          # 全量：10 个场景（当前 138 步），约 30–40 秒
E2E_SCENARIOS=50-selection pnpm run e2e   # 只跑一个场景（排障用）
pnpm run e2e:smoke    # 打包产物启动冒烟（先 pnpm run pack:linux）
```

产物全部落在 `.e2e/`（已 gitignore）：

| 路径 | 内容 |
|---|---|
| `shots/` | 每步一张 PNG，命名 `场景--步骤.png` |
| `report/summary.md` | 中文场景表 + 失败明细（CI 直接追加到 Step Summary） |
| `report/junit.xml` | 每个步骤一个 `testcase`；`failures=0 errors=0` 才算过 |
| `failures/` | 失败步骤的 `*.json`（期望/实际、console、网络）与 `*.html`（`.win` 快照） |
| `app.log` / `mock.log` | 主进程日志、mock 日志（含「未命中」端点清单） |

`pnpm run shots` 从 `shots/` 生成文档用图（`docs/screenshots/` + `docs/e2e-walkthrough.png`）。

---

## 3. 场景目录

| 场景 | 覆盖 | 关键断言 / mock 基线 |
|---|---|---|
| `00-shell` | 启动落点、侧栏、设置入口、标题栏搜索、两个内容面、迷你形态进出 | 自动登录后落在首页；侧栏 5 项；搜索「摇滚」12 首；扩展面 ↔ 原生面切换后仍停在设置页；迷你形态 9 颗控制键 |
| `10-library` | 服务器曲库、分页到底、类型筛选、七档排序、分类浏览、流派筛选、页内搜索 | 全部 43 / 本地 41 / 网络 2；表尾「已经到底了 · 共 43 首」；分面索引 5 个歌手、5 个流派；点「摇滚」→ 12 首 + 面包屑「流派 › 摇滚」；页内搜「摇滚」→ 副标题「搜索「摇滚」」+ 12 首，清空恢复 43 首 |
| `20-sources` | 曲库四份内容（服务器 / 文件夹 / 电台 / 本机）、页面槽保活 | 文件夹树 `music/ → 5 位歌手 → 专辑 → 曲目`；电台 2 台；电台行 ⋯ 菜单六项（曲库含「删除电台」）+ Esc 收起 + 行右键弹同一份菜单；本机空态；筛成「网络」后切走再回来仍是 2 首 |
| `30-playlists` | 歌单卡片与详情、页内搜索、我的收藏、最近播放 | 3 张用户歌单；深夜写码 5 首；页内搜「深夜」→ 1 张卡、清空回 3 张；收藏 6 首；最近播放断言「至少 5 行 + 副标题带首」（mock 预置 10 条，不把 10 写死成判据） |
| `40-search` | 结果页、分组标题、空态、返回 | 「歌曲 · 12」分组；搜不到时「没有找到相关结果」；返回后曲库仍是 43 首 |
| `50-selection` | 多选（Ctrl / Shift / 锚点）、Ctrl+A 两段式、右键菜单、Esc、歌手页 / 专辑页、实体页排序与视图 | 只选 1 首不出操作条；Shift 区间 5 行、同锚点收回 2 行；Ctrl+A 第一下 30 行、第二下「已选中全部 43 首」；右键 8 项 + 分隔线；「查看歌手」进歌手页（专辑横带 ≥1、标题行「歌曲 N 首」、歌曲 ≥1）→ 切缩略图（卡片 ≥1、行 0）→ 排序改「名称」→ 切回列表 → 点专辑卡进专辑页（标题行「曲目 N 首」）→ 返回逐级回到曲库；歌手页歌曲右键「查看专辑」同样可达 |
| `60-playback` | 起播、暂停/继续、队列、歌词（满窗）、迷你形态 | 播放图标随真实 `<audio>` 状态变；队列当前项 1 个；满窗歌词 10 行；迷你条 9 键 + 内联队列 |
| `70-settings` | 八分区顺序、缓存/代理/快捷键/关于内容、两个更新弹窗 | 分区顺序「常规/外观/播放/音乐库/缓存/网络/快捷键/关于」；缓存 137 文件 / 640 MB / 2 GB；代理三值；后端版本 v2.13.15；日志等级「调试」；服务端更新两条通道、客户端更新底部「打开发布页」 |
| `80-extensions` | 扩展管理、行尾「更多操作」菜单、插件商店、来源下拉、订阅源、扩展页 webview | 3 个插件与版本角标；订阅源插件的「可更新 v1.3.0」徽标（社区源没 updateUrl，靠注册表 has_update），豆瓣标签的同版本误报（0.9.3=本机）复核掉不弹徽标；⋯ 菜单五项齐全且**完整落在视口内**（位置由 `rmenu.ts` 算，下方放不下翻上方），Esc 收起；商店 4 张卡与四档动作（安装/立即更新/重新安装/覆盖安装）；GitHub 发现卡 Token 不回填（末尾 WXYZ）；webview 挂上且蒙层撤掉；回管理页后 webview 仍挂着（`pluginWebviewsAll` = 1、可见数 = 0，即「藏起来」而非「销毁重建」），点回原扩展立刻可见；顶栏 ⋯ 折叠菜单（这份 mock 下收不下的扩展为零，开出来是空盒）真实点击插件页（`cdpPoint`）与点宿主区域都能收起（后者点击穿透切页） |
| `90-auth` | 退出登录、登录页、连不上、重新登录 | 退出后侧栏消失；地址不通说「无法连接」（不是密码错）；登录成功恢复 5 项侧栏 |

场景顺序有两条硬约束：`00-shell` 最前（证明应用起来了）、`90-auth` 最后
（退出登录会把原生面整棵换成登录页，之前所有页面槽状态都丢失）。

---

## 4. 执行模型

一个场景 = `{ id, title, reset, steps[] }`；
一步 = `{ id, title, run?, cdpPoint?, probe?, expect?, timeoutMs? }`。

- **动作必须回 `'OK'`**：`NOT_FOUND` / `ERR` 直接判失败。这条堵住「选择器过期了，
  步骤还在往下跑、截图看着还行」的静默放行。
- **`cdpPoint` 走真实输入**：表达式在页面上下文求值出 `{ x, y }`，由
  `Input.dispatchMouseEvent` 派发按下 + 抬起。给「合成事件到不了的地方」用——
  点 `<webview>`（guest 独立进程，click / pointerdown 都不进宿主文档）只能靠它。
- **期望靠轮询**：每 120ms 重新取一次 `counts()`，直到全部断言满足或超时
  （默认 8s，播放/商店/弹窗类 12–20s）；判定后才截图，拍到的是稳定帧。
- **失败不中断**：继续跑完剩余步骤，一次拿到全部问题；失败步骤写 `failures/`。
- **`reset: 'reload'`** 会 `Page.reload` 重走启动编排。注意它**不重置持久化设置**
  （库的看法、上次队列都在本机设置里），所以每个用到曲库的场景开头都要跑
  `scenarios/_prelude.mjs` 的 `OPEN_LIBRARY`，把来源 / 类型 / 看法收口到基线。
- **`LOAD_ALL`** 把分页拉完。长列表一页 30 首，而**文件夹树与分类浏览只吃已加载的歌**：
  不拉完，「5 位歌手」会少一位、「摇滚 12 首」会变成 7 首。

### 两条容易写错的口径

1. `rows` 是「渲染出来的行」，不是总数。长列表只挂视口附近几十行（`lib/row-window.ts` 的
   `visibleRowRange`，经 `lib/infinite.tsx` 的 `useInfinite`）；总数看页头 `.vh-sub`
   （「服务器 · 全部 43 首…」）。要验「真的到底了」，先滚到底，再看表尾 `.lt-foot` 的文字。
2. 页面槽常驻，`vis()` 必须过滤 `[data-hidden="true"]` **与 `[inert]`** 子树，
   否则会把藏在别的页里的行一起数进来 —— 计数翻倍，而断言看着还挺像那么回事。

---

## 5. 锚点契约（改界面前必读）

只允许四类锚点；**视觉类名（字号、边距那一串）不算契约**：

| 类型 | 例子 |
|---|---|
| `data-*` | `.nav-item[data-pane="library"]`、`.pl[data-plk]`、`.frow.dir[data-fdir]`、`.crumbs button[data-fpath]`、`.win[data-form]` |
| 图标 symbol | `use[href="#i-pip"]`、`#i-folder`、`#i-queue`（图标名是界面契约，改样式不会动） |
| `aria-label` | `input[aria-label="搜索歌曲、歌手、歌单"]`、`button[aria-label="筛选订阅源"]`、`.set-nav nav[aria-label="设置分区"]` |
| 可见文案 | 导航项、分区名、按钮文字、空态文案、菜单条目 |

原语类（`.lt-row` / `.gs-card` / `.pl` / `.frow` / `.set-nav` / `.playbar` / `.bigscreen` /
`.mq-panel` / `.m-h`）可以当结构锚点，但它们是「结构」不是「样式」—— 改名时
`scripts/e2e/lib/dom.mjs` 的 `counts()` 与 `_prelude.mjs` 要一起改，并更新本文。

现有 `data-e2e` 只有两处（`SelectionBar` 的根与计数胶囊）：那是唯一「整块没有稳定类名、
又必须按内容断言」的组件。**新增 `data-e2e` 前先找上面四类锚点**，不要为了省事往 JSX 里撒钩子。

### 键盘事件从 body 派发

`__t.key()` 派在 `document.body` 上，事件会依次冒泡到 `document` 与 `window`。
右键菜单的 Esc 挂在 `document`，全局快捷键挂在 `window` —— 直接派在 `window` 上
不会往 `document` 传，菜单就关不掉（这条踩过）。

---

## 6. 判定标准

**通过（全部满足）**

1. 构建成功，`out/renderer/index.html` 存在；
2. mock `/api/v1/version` 就绪，端口 58091 / 9222 未被占用；
3. 全部步骤（当前 138 步）执行完，失败步骤 0，动作返回值无 `NOT_FOUND` / `ERR`；
4. 截图数等于执行步数；
5. JUnit `failures=0 errors=0`；
6. 渲染层未捕获异常为 0（`E2E_FAIL_ON_ERROR=0` 可临时关闭这条）。

**失败（任一）**：上述任一条不满足；驱动器超时 / 崩溃；Electron 提前退出；mock 未起。

**已知容忍项**：

- 客户端更新检查要访问 GitHub，巡检与 CI 都会主动阻断（`lib/cdp.mjs` 的
  `Network.setBlockedURLs`），所以只断言弹窗结构与按钮，不钉「检查成功」那句话；
- mock 未命中端点会打印清单，但只有**必需端点**缺失才判失败；新增端点时先补 mock，
  不要靠白名单长期放行。

---

## 7. CI 里怎么跑

定义在 `.github/workflows/e2e.yml`（`workflow_call`），三处共用：

| 调用方 | 触发 | 说明 |
|---|---|---|
| `ci.yml` | PR、push main/master、手动、夜间 `03:17 UTC` | PR 上新推送会取消旧运行；主干与夜间不取消 |
| `ci.yml` 的 `deps-drift` | 仅夜间 | 在 22.04 / 24.04 上跑 `install-deps.sh --check-only`，提前发现包改名 |
| `release.yml` | `v*` 标签、手动 | 发版前再跑一次；失败则三平台一份产物都不构建 |

**环境**：固定 `ubuntu-22.04`（`libasound2` 尚未改名成 `libasound2t64`）、
Node 来自 `.nvmrc`、pnpm 来自 `packageManager`、`pnpm install --frozen-lockfile`。

**步骤**：装虚拟显示 / 图形库 / 中文字体（`scripts/e2e/install-deps.sh`）→
缓存 Electron 二进制（键含 lockfile 哈希）→ `pnpm run build` → `pnpm run e2e`。

**可见性**：

- 每轮把 `report/summary.md` 追加进 `$GITHUB_STEP_SUMMARY`（失败也写）；
- 失败步骤由驱动器打 `::error title=e2e 场景--步骤::…` 注解，最多 10 条（完整清单在摘要与 JUnit）；
- **无论成败**都上传 `.e2e`（截图 / 失败现场 / JUnit / 日志），保留 14 天；
- 日志里不打整页 HTML —— 它落盘在 `failures/*.html`，避免把 Actions 日志刷没。

**超时**：e2e job 30 分钟（实际 40 秒左右，留足冷启动与重试空间）；
check 15 分钟；package 30 分钟；发版 build 45 分钟。

---

## 8. 多环境与稳定性

| 维度 | 做法 |
|---|---|
| 发行版 | e2e 固定 22.04；`install-deps.sh` 用 `apt-cache` 探测 ALSA 包名，两代 Ubuntu 都能装；夜间额外探测 24.04 |
| 显示 | Xvfb `1680×1050×24`、`--ozone-platform=x11`，剥掉 `WAYLAND_DISPLAY` / `XAUTHORITY` |
| 字体 | `fonts-noto-cjk`；只影响截图可读性，DOM 断言与字体无关 |
| 隔离 | 每轮重建 `SONGLOFT_USER_DATA`；夹具固定浅色主题与 1440×920 窗口；不碰真实配置 |
| 网络 | 只连 127.0.0.1；GitHub API 主动阻断并记入报告 |
| GPU / 内存 | `--disable-gpu`、`--disable-dev-shm-usage`、`--no-sandbox`；`/tmp` 太小自动退到项目内 `.tmp` |
| 端口 | 起 mock / Electron 前探测 58091 与 9222，占用直接失败（避免连到上一轮残留实例） |
| 并发 | 单 job、单实例、无并行，避免 CDP 与 mock 端口争用 |
| 稳定性策略 | 轮询替代固定 sleep；断言按内容不按像素；失败不 fail-fast；进程组收尾（`setsid` + 按组 kill） |

视觉回归（`pnpm run shots:diff`）**不进 CI 门禁**：基线绑定当时那份构建产物与字体渲染，
跨机器没有可比性。CI 只把截图作为产物，供人一眼扫出「哪一格是空的」。

平台边界：Windows / macOS 不跑界面巡检，只由发布流水线完成打包构建；Linux 产物在
`release.yml` 里额外做一次启动冒烟（`scripts/e2e/smoke-packaged.sh`）。

---

## 9. 排障手册

| 症状 | 先看 | 常见原因 |
|---|---|---|
| `mock 后端没起来` | `.e2e/mock.log` | 58091 被真实后端占着；先停掉它（巡检要的是 mock 数据） |
| 大面积 `NOT_FOUND` | `failures/*.json` 的 `action` | 界面结构改了，锚点要跟着改（只改 `lib/dom.mjs` / `_prelude.mjs` / 场景，不要退回视觉类名） |
| `rows` 只有个位数 | `stats.pageSubtitle` / `libSub` | 库停在文件夹视图或某个类型筛选上 —— 场景没跑 `OPEN_LIBRARY` |
| 分类浏览数量不对 | `pageSubtitle` 的「已加载」 | 没 `LOAD_ALL`；文件夹树 / 分面只吃已加载的分页 |
| 播放图标一直是 `i-play` | `app.log`、`failures/*.json` 的 `network` | 双击落在文件夹行上（那种行没有播放 handler）；或音频地址没起来 |
| 迷你形态断言失败 | `stats.winForm` | 窗口还停在上一轮的迷你态；`90-auth` 之类的收尾没还原 |
| 弹窗类断言红 | `stats.modalText` | 没点中「检查更新」那一颗（设置里有两颗同名按钮，必须按作用域 / 序号点） |
| CI 上中文变豆腐块 | 截图 | 镜像没装 `fonts-noto-cjk`；`install-deps.sh` 已包含 |

失败现场在 `failures/<场景>--<步骤>.json`：`expectations` 是逐条「期望 / 实际」，
`stats` 是当时的全量统计，`console` / `exceptions` / `network` 是失败前后 1.5 秒内的事件。

---

## 10. 加一步 / 加一个场景

新增步骤前先回答三个问题：

1. **这一步证明什么**（失败时能指出哪个用户可见行为坏了吗）？只证明「DOM 里有这个元素」
   的步骤没有价值。
2. **锚点属于哪一类**（`data-*` / 图标 symbol / `aria-label` / 文案）？四类都不沾就先别加。
3. **它的前置状态是什么**（哪个场景、哪个来源、有没有先 load-all）？跨场景依赖一律
   写成 `_prelude.mjs` 的前置，不要指望 reload 会清持久化设置。

新增场景：在 `scripts/e2e/scenarios/` 放 `<序号>-<名字>.mjs`，导出
`{ id, title, reset, steps }`，然后在 `index.mjs` 里按顺序注册。若它要改窗口形态
（迷你、满窗）或退出登录，放在 90-auth 之前，并在结束时还原。

新增 mock 端点：改 `scripts/e2e/server.mjs`，保持**确定性**（不要 `Math.random()`）；
响应形状对齐真实后端，否则断言会对着「兜底值」绿。

改完至少跑：

```bash
pnpm run check                 # 类型 / lint / 格式 / 单测
pnpm run build && pnpm run e2e # 全量巡检
pnpm run shots                 # 文档图（可选）
```

CI 相关改动（`.github/workflows/`）本地无法完整验证，至少跑 `pnpm run check` +
`pnpm run pack:linux` + `pnpm run e2e:smoke`，推送后按 Actions 日志核对镜像与依赖。
