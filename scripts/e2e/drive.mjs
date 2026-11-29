/**
 * e2e 巡检编排器。
 *
 * 起停链路在 run.sh（mock + Xvfb + Electron + 收尾），这里只负责：
 *   连 CDP → 按场景顺序执行 → 汇总 → 写报告（JUnit + 中文摘要）→ 用退出码表达结论。
 *
 * 环境变量：
 *   CDP_PORT          调试端口（默认 9222）
 *   E2E_OUT_DIR       产物根目录（默认 .e2e）
 *   SHOT_DIR          截图目录（默认 $E2E_OUT_DIR/shots）
 *   E2E_FAILURES      失败现场目录（默认 $E2E_OUT_DIR/failures）
 *   E2E_REPORT_DIR    报告目录（默认 $E2E_OUT_DIR/report）
 *   E2E_SCENARIOS     只跑指定场景，逗号分隔（如 `00-shell,10-library`）
 *   E2E_FAIL_ON_ERROR 默认 1：存在未捕获的渲染层异常即判失败（设 0 只看不判）
 *
 * 只在 Linux 无头环境跑（Windows / macOS 由发布流水线负责打包，不跑界面巡检）。
 */

import { join, resolve } from 'node:path'
import { connect, sleep } from './lib/cdp.mjs'
import { HELPERS, READY_EXPR } from './lib/dom.mjs'
import { runScenario } from './lib/runner.mjs'
import { buildAnnotations, totalsOf, writeReports } from './lib/report.mjs'
import { SCENARIOS } from './scenarios/index.mjs'

const CDP_PORT = Number(process.env.CDP_PORT ?? 9222)
const OUT = resolve(process.env.E2E_OUT_DIR ?? '.e2e')
const SHOTS = resolve(process.env.SHOT_DIR ?? join(OUT, 'shots'))
const FAILURES = resolve(process.env.E2E_FAILURES ?? join(OUT, 'failures'))
const REPORT = resolve(process.env.E2E_REPORT_DIR ?? join(OUT, 'report'))

const filter = (process.env.E2E_SCENARIOS ?? '')
  .split(',')
  .map((item) => item.trim())
  .filter(Boolean)

const selected = filter.length ? SCENARIOS.filter((item) => filter.includes(item.id)) : SCENARIOS

/* 已知噪声：这些异常不影响结论（音频被下一次播放打断、网络被主动阻断、
   ResizeObserver 的循环告警、Wayland/GPU 的环境差异）。 */
const EXCEPTION_IGNORE = [
  /The play\(\) request was interrupted/i,
  /AbortError/i,
  /net::ERR_/i,
  /Failed to fetch/i,
  /ResizeObserver loop/i,
  /NotAllowedError/i,
  /NotSupportedError/i,
  /The operation was aborted/i
]

const startedAt = new Date()
const startedMs = Date.now()

function log(line) {
  console.log(line)
}

async function boot(session) {
  const ready = await session.waitFor(READY_EXPR, { timeoutMs: 30000 })
  if (!ready) throw new Error('30s 内主界面没有挂上（侧栏 / 登录页都没出现）')
  await session.evaluate(HELPERS)
  // 让启动编排把设置、会话校验与首屏数据都跑完，再进第一步
  await sleep(500)
}

async function main() {
  if (!selected.length) {
    throw new Error(
      `E2E_SCENARIOS 没有匹配到任何场景：${filter.join(',')}\n可用：${SCENARIOS.map((s) => s.id).join(',')}`
    )
  }

  log(`[e2e] 场景 ${selected.length} 个：${selected.map((s) => s.id).join(', ')}`)
  const { session, target } = await connect({ port: CDP_PORT })
  log(`[e2e] 已连接 ${target.url}`)

  try {
    await boot(session)

    const runs = []
    for (const scenario of selected) {
      const result = await runScenario(scenario, {
        session,
        shotsDir: SHOTS,
        failuresDir: FAILURES,
        log
      })
      runs.push(result)
    }

    /*
     * 未捕获异常单独成一条「场景」：它不属于某一步，但**必须让整轮失败**——
     * 组件抛错后界面往往还留着上一帧，只看断言会以为一切正常。
     */
    const fatal = session.exceptions.filter(
      (item) => !EXCEPTION_IGNORE.some((re) => re.test(item.text ?? ''))
    )
    if (fatal.length && process.env.E2E_FAIL_ON_ERROR !== '0') {
      runs.push({
        id: 'zz-runtime',
        title: '渲染层未捕获异常',
        steps: fatal.map((item, i) => ({
          scenario: 'zz-runtime',
          scenarioTitle: '渲染层未捕获异常',
          id: `exception-${i + 1}`,
          title: '未捕获异常',
          ok: false,
          action: 'ERR',
          durationMs: 0,
          expectations: [{ key: 'exception', label: '无未捕获异常', actual: item.text, ok: false }],
          stats: {}
        }))
      })
    }

    const finishedAt = new Date()
    const meta = {
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      durationMs: Date.now() - startedMs,
      node: process.version,
      platform: `${process.platform} ${process.arch}`,
      blocked: session.network.filter((item) => item.blockedReason)
    }

    const { junitPath, summaryPath, totals } = writeReports({ outDir: OUT, runs, meta })

    log('\n================ e2e 结论 ================')
    log(
      `场景 ${totals.scenarios} 个 · 步骤 ${totals.steps} 步 · 失败 ${totals.failed} 步 · 用时 ${(
        totals.durationMs / 1000
      ).toFixed(1)}s`
    )
    log(`JUnit: ${junitPath}`)
    log(`摘要:  ${summaryPath}`)

    for (const line of buildAnnotations(runs)) log(line)

    if (totals.failed > 0 || totals.scenarioErrors > 0) {
      log('⛔ 巡检未通过（细节见失败明细与 failures/）')
      process.exitCode = 1
    } else {
      log('✅ 全部场景通过')
    }
  } finally {
    session.close()
  }
}

main().catch((error) => {
  console.error(`[e2e] 失败：${error instanceof Error ? error.message : error}`)
  process.exitCode = 1
})
