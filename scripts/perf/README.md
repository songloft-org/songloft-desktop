# 性能基线

一套**可重复**的测量脚本：用与 e2e 相同的起停链路（mock 后端 + Xvfb + Electron），
量冷启动、首屏可交互、大列表加载与滚动、播放态开销、设置写盘往返、包体，并把数字与
`.perf/baseline.json` 比一张变化表。

它**不改产品代码**，所有度量靠 DOM + `performance` API + 已有的 `window.songloft` 桥接。

```bash
pnpm run build          # 先有产物：脚本只吃 out/，不吃源码
pnpm run perf           # 默认为曲库放大 25 倍（约 1000 行）
MOCK_SONG_SCALE=1 pnpm run perf   # 小曲库（43 首，与 e2e 同量）
```

## 产物

| 路径 | 内容 |
| --- | --- |
| `.perf/<时间戳>/report.json` | 原始测量：`metrics` 便于横比，`details` 留每个场景的明细 |
| `.perf/<时间戳>/summary.md` | 人看的一页（含与基线的变化表） |
| `.perf/baseline.json` | 第一次跑自动落一份；之后每次拿它对比 |

`.perf/` 全部不入库：数字绑定机器、字体渲染与无头 GPU 路径，跨机器没有可比性。

**要重建基线**（换机器、换 Electron/Chromium 大版本、改了 mock 数据量、改了 `--disable-gpu`
这类启动开关）：

```bash
PERF_REBUILD_BASELINE=1 pnpm run perf
```

## 指标怎么读

| 指标 | 含义 | 何时会变 |
| --- | --- | --- |
| `processToReadyMs` | Electron 进程启动 → CDP 可驱动 | 主进程启动链路、首帧耗时 |
| `bootReadyAtMs` | reload 后到「侧栏 / 登录页出现」 | 渲染层启动编排、首屏渲染 |
| `bootFcpMs` | 首次内容绘制 | 包体解析、CSS 体积 |
| `listLoadAllMs` | 曲库从第一页滚到全部加载完 | 分页策略、行构建成本、IPC 往返 |
| `listDomRows` | 加载完成后 `.lt-row` 的 DOM 条数 | **行窗口化后应远小于 `listLoaded`** |
| `scrollP95Ms` / `scrollJankFrames` | 滚动时相邻帧间隔的 p95 与掉帧数 | 行渲染成本、样式重排 |
| `playbackP95Ms` / `playbackLongTaskMs` | 播放 10 秒内的帧间隔与长任务总时长 | 高频订阅（`currentTime`）导致的整树重渲染 |
| `settingsPatchP50Ms` | 一次设置写盘 IPC 的往返 | 主进程同步 IO（`writeFileSync`） |
| `bundleJsGzipBytes` | 渲染层 JS 的 gzip 体积 | 依赖与拆分策略 |

`listLoaded` / `listTotal` 取自页头 `.vh-sub` 的「全部 N 首 / 已加载 M」文案，**不数 DOM 行** ——
行窗口化会改变 DOM 条数而不改变这两个数字，基线才能跨批次比。

## 三条必须知道的限制

1. **只看相对变化。** 无头 + `--disable-gpu` 的软件渲染路径与真实桌面不同，绝对值没有意义。
2. **mock 的音频是一段静音 WAV**，播放态测的是「界面在播放时的渲染开销」，不是解码性能。
3. **端口与 e2e 错开**（这里 9333，e2e 9222），但 mock 都是 58091 —— 两边不能同时跑。

## 实现位置

- `run.sh` —— 选目录、定端口、传数据量，其余交给 `scripts/e2e/run.sh`
  （它通过 `E2E_DRIVER` 换驱动器、`E2E_OUT_DIR` 换产物目录、`E2E_START_MS_FILE` 留启动时刻）。
- `measure.mjs` —— 连 CDP、按顺序跑场景、汇总并写报告。
- `scenarios.mjs` —— 页面内表达式（`Runtime.evaluate` 的字符串），含可见性过滤与占位符替换。
