/**
 * 性能基线采集器。
 *
 * 起停链路在 `run.sh`（mock 后端 + Xvfb + Electron + 收尾），这里只负责：
 *   连 CDP → 依次量「冷启动 / 首屏可交互 / 大列表加载与滚动 / 播放态 / 设置写盘 / 包体」
 *   → 写 `.perf/<时间戳>/report.json` 与 `summary.md` → 与基线比一张变化表。
 *
 * ★ 为什么用同一套 mock + Xvfb：性能数字只有「同机器、同渲染路径、同数据量」才能横比。
 *   任何一项换了（真后端、真实 GPU、真曲库），基线就作废，必须重建。
 *
 * ★ 为什么 DOM 行数不当主指标：行窗口化落地后 `.lt-row` 条数会从「全部」变成「视口」，
 *   而更该看的是列表加载耗时与滚动帧间隔。所以进度只认 `.vh-sub` 的「全部 N / 已加载 M」。
 *
 * 环境变量：
 *   CDP_PORT        调试端口（默认 9333，刻意与 e2e 的 9222 错开）
 *   PERF_OUT_DIR    产物目录（由 run.sh 传入，默认 .perf）
 *   PERF_START_MS   Electron 进程启动前的 Date.now()，用于算冷启动总时长
 */
import { readdirSync, readFileSync, mkdirSync, writeFileSync, existsSync } from 'node:fs'

import { join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'

import { connect, sleep } from '../e2e/lib/cdp.mjs'
import { HELPERS } from '../e2e/lib/dom.mjs'
import {
  BIG_OPEN_EXPR,
  BOOT_PROBE,
  BOOT_READY_EXPR,
  CLOSE_BIG,
  LIST_INFO,
  LOAD_MAX_ROUNDS,
  LOAD_MORE,
  OPEN_BIG,
  OPEN_LIBRARY,
  PERF_HELPERS,
  PLAYBACK_SAMPLE,
  PLAY_FIRST,
  PLAYING_EXPR,
  READ_BOOT,
  SCROLL_SAMPLE,
  SETTINGS_PATCH,
  withTuning
} from './scenarios.mjs'

const PORT = Number(process.env.CDP_PORT ?? 9333)
const OUT = resolve(process.env.PERF_OUT_DIR ?? '.perf')
const ROOT = resolve(import.meta.dirname, '../..')

/**
 * 「Electron 即将启动」的毫秒时间戳。
 *
 * 优先环境变量；否则读 run.sh 在启动前落的那份文件（`E2E_START_MS_FILE`）。
 * 读不到就退化成 null —— 冷启动那一栏留空，别编一个可比性不明的数字。
 */
function readStartMs() {
  const fromEnv = Number(process.env.PERF_START_MS ?? 0)
  if (fromEnv > 0) return fromEnv
  const file = process.env.E2E_START_MS_FILE
  if (!file) return 0
  try {
    return Number(readFileSync(file, 'utf8').trim()) || 0
  } catch {
    return 0
  }
}

const START_MS = readStartMs()

function log(line) {
  console.log(line)
}

const round = (value, digits = 1) => {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

/** 帧间隔统计：p50 / p95 / 最大 / 掉帧数（>32ms 视为掉帧，60Hz 下两帧的时间） */
function summarizeFrames(frames) {
  if (!frames.length) return { samples: 0, p50Ms: 0, p95Ms: 0, maxMs: 0, jankFrames: 0 }
  const sorted = frames.slice().sort((a, b) => a - b)
  const at = (percent) =>
    sorted[Math.min(sorted.length - 1, Math.floor((percent / 100) * sorted.length))]
  return {
    samples: frames.length,
    p50Ms: round(at(50)),
    p95Ms: round(at(95)),
    maxMs: round(sorted[sorted.length - 1]),
    jankFrames: frames.filter((ms) => ms > 32).length
  }
}

/** 把列表滚到底，直到「已加载」追平「全部」，或连续几轮不再增加 */
async function loadWholeList(session) {
  const startedAt = Date.now()
  let last = await session.evaluate(LIST_INFO)
  let stale = 0

  for (let round = 0; round < LOAD_MAX_ROUNDS; round += 1) {
    if (last.total > 0 && last.loaded >= last.total) break
    const moved = await session.evaluate(LOAD_MORE)
    if (moved !== 'OK') break
    await sleep(220)
    const next = await session.evaluate(LIST_INFO)
    // 只看「已加载」：行窗口化之后 rows 会停在视口行数，拿它判会永远判成没进展
    if (next.loaded <= last.loaded) stale += 1
    else stale = 0
    last = next
    // 连续 8 轮（约 2 秒）没有任何新行：无限滚动到底了，别再把 90 轮跑满
    if (stale >= 8) break
  }

  return { ...last, loadAllMs: Date.now() - startedAt }
}

/** 读产物目录里的 js / css 文件名；目录不存在（还没 build）就当空 */
function readAssetNames(dir) {
  try {
    return readdirSync(dir).filter((name) => /\.(js|css)$/.test(name))
  } catch {
    return []
  }
}

/** 渲染层产物（js / css）的原始与 gzip 体积 */
function bundleStats() {
  const dir = join(ROOT, 'out/renderer/assets')
  const files = readAssetNames(dir)
  const rows = files.sort().map((name) => {
    const buf = readFileSync(join(dir, name))
    return { file: name, rawBytes: buf.length, gzipBytes: gzipSync(buf, { level: 9 }).length }
  })
  const sum = (kind, key) =>
    rows.filter((row) => row.file.endsWith(kind)).reduce((acc, row) => acc + row[key], 0)
  return {
    files: rows,
    jsBytes: sum('.js', 'rawBytes'),
    jsGzipBytes: sum('.js', 'gzipBytes'),
    cssBytes: sum('.css', 'rawBytes'),
    cssGzipBytes: sum('.css', 'gzipBytes')
  }
}

/** 基线对比：只比数字项，缺项返回 null（宁可空着，也不编一个 0%） */
function compare(baseline, current) {
  if (!baseline) return []
  return Object.entries(current).map(([key, value]) => {
    const before = baseline[key]
    const ok = typeof value === 'number' && typeof before === 'number' && before !== 0
    return {
      key,
      before: before ?? null,
      after: value,
      delta: ok ? ((value - before) / before) * 100 : null
    }
  })
}

function mdTable(rows, title) {
  const lines = [
    `### ${title}`,
    '',
    '| 指标 | 本次 | 基线 | 变化 |',
    '| --- | ---: | ---: | ---: |'
  ]
  for (const row of rows) {
    const delta = row.delta === null ? '—' : `${row.delta > 0 ? '+' : ''}${row.delta.toFixed(1)}%`
    lines.push(`| \`${row.key}\` | ${row.after} | ${row.before ?? '—'} | ${delta} |`)
  }
  lines.push('')
  return lines.join('\n')
}

async function main() {
  mkdirSync(OUT, { recursive: true })

  log(`[perf] 连接 CDP ${PORT}`)
  const { session, target } = await connect({ port: PORT })
  log(`[perf] 已连接 ${target.url}`)

  /*
   * 冷启动总时长必须**在 connect 之后**算：run.sh 里 Electron 是后台起的，
   * 驱动器紧接着就启动并等 target 出现 —— 真正的等待都在 findPage 里。
   * （第一版把这行写在 connect 之前，量出来只有 26ms，等于在量 node 的启动时间。）
   */
  const processToReadyMs = START_MS ? Date.now() - START_MS : null
  log(`[perf] 冷启动到可驱动：${processToReadyMs === null ? '—' : `${processToReadyMs}ms`}`)

  const errors = []
  try {
    // ── 首屏可交互（reload 一次，把启动编排完整走一遍）────────────────────
    await session.send('Page.addScriptToEvaluateOnNewDocument', { source: BOOT_PROBE })
    await session.send('Page.reload', { ignoreCache: false })
    // 必须等**新文档**的探针出结果：旧文档没有 __perfBoot，只等 .nav-item 会命中旧文档
    const ready = await session.waitFor(BOOT_READY_EXPR, { timeoutMs: 30000 })
    if (!ready) throw new Error('reload 后 30s 内主界面没有挂上')
    const boot = await session.evaluate(READ_BOOT)
    await session.evaluate(HELPERS)
    await session.evaluate(PERF_HELPERS)
    await sleep(600)
    log(`[perf] 首屏：readyAt=${round(boot.readyAt)}ms fcp=${round(boot.fcp)}ms`)

    // ── 大列表：切到曲库 → 滚到全部加载 ──────────────────────────────────
    const opened = await session.evaluate(OPEN_LIBRARY)
    if (opened !== 'OK') throw new Error(`切曲库失败：${opened}`)
    // 等列表真的挂出来（只看 .vh-sub 在不在，具体数字由 loadWholeList 轮询）
    const listReady = await session.waitFor(
      "Boolean(document.querySelector('.page-keep:not([data-hidden]) .lt-row'))",
      { timeoutMs: 15000 }
    )
    if (!listReady) throw new Error('15s 内曲库列表没有渲染出行')
    await sleep(400)

    const list = await loadWholeList(session)
    log(
      `[perf] 列表：已加载 ${list.loaded} / ${list.total}，DOM 行 ${list.rows}，用时 ${list.loadAllMs}ms`
    )

    // ── 滚动帧率（在完全加载后的列表上滚）─────────────────────────────────
    const scrolled = await session.evaluate(withTuning(SCROLL_SAMPLE))
    const scroll = summarizeFrames(scrolled.frames ?? [])
    log(
      `[perf] 滚动：p50=${scroll.p50Ms}ms p95=${scroll.p95Ms}ms max=${scroll.maxMs}ms 掉帧 ${scroll.jankFrames}/${scroll.samples}`
    )

    // ── 播放态开销：双击首行起播，采 10 秒 ────────────────────────────────
    const played = await session.evaluate(PLAY_FIRST)
    if (played !== 'OK') errors.push(`起播失败：${played}`)
    const isPlaying = await session.waitFor(PLAYING_EXPR, { timeoutMs: 20000 })
    if (!isPlaying) errors.push('20s 内没有进入播放态')
    const playbackRaw = await session.evaluate(withTuning(PLAYBACK_SAMPLE))
    const playback = summarizeFrames(playbackRaw.frames ?? [])
    const longTaskMs = (playbackRaw.longTasks ?? []).reduce((acc, ms) => acc + ms, 0)
    log(
      `[perf] 播放：p95=${playback.p95Ms}ms 掉帧 ${playback.jankFrames}/${playback.samples} longtask ${(playbackRaw.longTasks ?? []).length} 次 / ${round(longTaskMs)}ms`
    )

    // ── 满窗播放（大屏）：整棵树会不会被 4Hz 的 currentTime 拖着重渲染 ──────
    const bigOpened = await session.evaluate(OPEN_BIG)
    let bigRaw = { frames: [], longTasks: [] }
    if (bigOpened !== 'OK') {
      errors.push(`进大屏失败：${bigOpened}`)
    } else if (!(await session.waitFor(BIG_OPEN_EXPR, { timeoutMs: 10000 }))) {
      errors.push('10s 内大屏没有挂出来')
    } else {
      bigRaw = await session.evaluate(withTuning(PLAYBACK_SAMPLE))
      await session.evaluate(CLOSE_BIG)
      await sleep(600)
    }
    const big = summarizeFrames(bigRaw.frames ?? [])
    const bigLongTaskMs = (bigRaw.longTasks ?? []).reduce((acc, ms) => acc + ms, 0)
    log(
      `[perf] 满窗：p95=${big.p95Ms}ms 掉帧 ${big.jankFrames}/${big.samples} longtask ${(bigRaw.longTasks ?? []).length} 次 / ${round(bigLongTaskMs)}ms`
    )

    // ── 设置写盘往返（每次都会落一次盘；同步 IO 会直接顶在这条时间上）──────
    const patchTimes = await session.evaluate(withTuning(SETTINGS_PATCH))
    const patch = summarizeFrames(patchTimes ?? [])
    log(`[perf] 设置写盘：p50=${patch.p50Ms}ms max=${patch.maxMs}ms`)

    // ── 包体 ─────────────────────────────────────────────────────────────
    const bundle = bundleStats()
    log(
      `[perf] 包体：js ${(bundle.jsBytes / 1024).toFixed(0)}KB（gzip ${(bundle.jsGzipBytes / 1024).toFixed(0)}KB）· css ${(bundle.cssBytes / 1024).toFixed(0)}KB（gzip ${(bundle.cssGzipBytes / 1024).toFixed(0)}KB）`
    )

    // ── 汇总 ─────────────────────────────────────────────────────────────
    const metrics = {
      processToReadyMs: processToReadyMs ?? 0,
      bootReadyAtMs: round(boot.readyAt),
      bootFcpMs: round(boot.fcp),
      bootDomContentLoadedMs: round(boot.domContentLoaded),
      listLoaded: list.loaded,
      listTotal: list.total,
      listDomRows: list.rows,
      listLoadAllMs: list.loadAllMs,
      scrollP50Ms: scroll.p50Ms,
      scrollP95Ms: scroll.p95Ms,
      scrollMaxMs: scroll.maxMs,
      scrollJankFrames: scroll.jankFrames,
      playbackP95Ms: playback.p95Ms,
      playbackJankFrames: playback.jankFrames,
      playbackLongTasks: (playbackRaw.longTasks ?? []).length,
      playbackLongTaskMs: round(longTaskMs),
      bigP95Ms: big.p95Ms,
      bigJankFrames: big.jankFrames,
      bigLongTasks: (bigRaw.longTasks ?? []).length,
      bigLongTaskMs: round(bigLongTaskMs),
      settingsPatchP50Ms: patch.p50Ms,
      settingsPatchMaxMs: patch.maxMs,
      bundleJsBytes: bundle.jsBytes,
      bundleJsGzipBytes: bundle.jsGzipBytes,
      bundleCssBytes: bundle.cssBytes,
      bundleCssGzipBytes: bundle.cssGzipBytes
    }

    const report = {
      capturedAt: new Date().toISOString(),
      env: {
        node: process.version,
        platform: `${process.platform} ${process.arch}`,
        cdpPort: PORT,
        songScale: Number(process.env.MOCK_SONG_SCALE ?? 1)
      },
      metrics,
      details: {
        boot,
        list,
        scrolled,
        playback: playbackRaw,
        big: bigRaw,
        patch: patchTimes,
        bundle,
        errors
      },
      baseline: null
    }

    writeFileSync(join(OUT, 'report.json'), `${JSON.stringify(report, null, 2)}\n`)

    // 基线：第一次跑自动落一份；之后一律拿它比。
    // 要重建（换机器 / 换 mock 数据量 / 换了启动开关）就 PERF_REBUILD_BASELINE=1 再跑一次。
    const baselinePath = join(ROOT, '.perf/baseline.json')
    const rebuildBaseline = process.env.PERF_REBUILD_BASELINE === '1'
    let baseline = null
    if (!rebuildBaseline && existsSync(baselinePath)) {
      try {
        baseline = JSON.parse(readFileSync(baselinePath, 'utf8')).metrics ?? null
      } catch {
        baseline = null
      }
    } else {
      mkdirSync(join(ROOT, '.perf'), { recursive: true })
      writeFileSync(baselinePath, `${JSON.stringify(report, null, 2)}\n`)
      log('[perf] 已写入基线 .perf/baseline.json（下一次跑会拿它对比）')
    }

    const compared = compare(baseline, metrics)
    const md = [
      '# 性能基线',
      '',
      `- 采集时间：${report.capturedAt}`,
      `- 环境：${report.env.platform} · Node ${report.env.node} · 曲库倍数 ${report.env.songScale}`,
      `- 冷启动到可驱动：${processToReadyMs === null ? '—' : `${processToReadyMs}ms`}`,
      `- 列表：已加载 ${list.loaded} / ${list.total}，DOM 行 ${list.rows}，用时 ${list.loadAllMs}ms`,
      `- 滚动：p50 ${scroll.p50Ms}ms · p95 ${scroll.p95Ms}ms · 掉帧 ${scroll.jankFrames}/${scroll.samples}`,
      `- 播放：p95 ${playback.p95Ms}ms · 掉帧 ${playback.jankFrames}/${playback.samples} · longtask ${(playbackRaw.longTasks ?? []).length} 次`,
      `- 满窗播放：p95 ${big.p95Ms}ms · 掉帧 ${big.jankFrames}/${big.samples} · longtask ${(bigRaw.longTasks ?? []).length} 次`,
      `- 设置写盘：p50 ${patch.p50Ms}ms · max ${patch.maxMs}ms`,
      `- 包体：js ${(bundle.jsBytes / 1024).toFixed(0)}KB（gzip ${(bundle.jsGzipBytes / 1024).toFixed(0)}KB）· css ${(bundle.cssBytes / 1024).toFixed(0)}KB`,
      '',
      baseline ? mdTable(compared, '与基线对比') : '_本次已作为新基线；再跑一次才能比。_',
      errors.length ? `\n### 采集期间的异常\n\n${errors.map((e) => `- ${e}`).join('\n')}\n` : ''
    ].join('\n')

    writeFileSync(join(OUT, 'summary.md'), md)
    log(`\n${md}`)
    log(`\n[perf] 报告：${join(OUT, 'report.json')}`)
    if (errors.length) process.exitCode = 1
  } finally {
    session.close()
  }
}

main().catch((error) => {
  console.error(`[perf] 失败：${error instanceof Error ? error.message : error}`)
  process.exitCode = 1
})
