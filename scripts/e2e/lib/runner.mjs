/**
 * 步骤执行器。
 *
 * 一个场景 = 一串步骤；每步是「一次动作 + 一组期望」。执行器的职责只有四件：
 *
 *   1. **动作必须回 'OK'**：`NOT_FOUND` / `ERR` 直接判失败 —— 选择器过期时不再静默放行；
 *   2. **期望靠轮询，不靠固定 sleep**：动画与数据到达都是异步的，固定等待要么慢要么飘；
 *      轮询到全部满足（默认 8s）才截图，拍到的是稳定帧；
 *   3. **失败不中断**：继续跑完剩余步骤，一次拿到全部问题（否则第一处失败会盖住后面）；
 *   4. **失败现场落盘**：截图 / DOM / 期望-实际 / 最近的 console 与网络事件，全部进 .e2e。
 *
 * 场景 reset='reload' 会 Page.reload 重走启动编排（筛选、选中集、滚动位置归零）；
 * reset='none' 表示刻意承接上一步的状态（例如「点完筛选再看结果」）。
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { sleep } from './cdp.mjs'
import { HELPERS, READY_EXPR } from './dom.mjs'
import { describe } from './assert.mjs'

const DEFAULT_TIMEOUT = 8000
const SETTLE_MS = 220

async function collect(session, step) {
  const stats = await session.evaluate('window.__t.counts()')
  if (!step.probe) return stats
  const extra = await session.evaluate(step.probe)
  if (extra && typeof extra === 'object' && !Array.isArray(extra)) return { ...stats, ...extra }
  return { ...stats, probe: extra }
}

function judge(stats, expect) {
  return Object.entries(expect).map(([key, assertion]) => {
    let ok
    try {
      ok = Boolean(assertion.test(stats[key]))
    } catch {
      ok = false
    }
    return { key, label: assertion.label ?? '断言', actual: stats[key], ok }
  })
}

async function waitExpect(session, step) {
  const deadline = Date.now() + (step.timeoutMs ?? DEFAULT_TIMEOUT)
  let judged
  for (;;) {
    const stats = await collect(session, step)
    const results = judge(stats, step.expect ?? {})
    judged = { results, stats }
    if (results.every((item) => item.ok) || Date.now() >= deadline) break
    await sleep(120)
  }
  return judged
}

function recentEvents(list, since) {
  return list.filter((item) => (item.at ?? 0) >= since).slice(-20)
}

async function runAction(session, step) {
  // cdpPoint：真实鼠标事件（走浏览器输入管线，Input.dispatchMouseEvent）。
  // 页面内合成 click 到不了 <webview> 的 guest（独立进程，事件根本不进宿主文档），
  // 只有真实输入才能复现「点到插件页」。表达式在页面上下文求值，须回 { x, y }。
  if (step.cdpPoint) {
    try {
      const point = await session.evaluate(step.cdpPoint)
      if (!point || typeof point.x !== 'number' || typeof point.y !== 'number') {
        return 'ERR cdpPoint 没取到坐标'
      }
      const base = {
        x: Math.round(point.x),
        y: Math.round(point.y),
        button: 'left',
        buttons: 1,
        clickCount: 1
      }
      await session.send('Input.dispatchMouseEvent', { ...base, type: 'mousePressed' })
      await session.send('Input.dispatchMouseEvent', { ...base, type: 'mouseReleased' })
      return 'OK'
    } catch (error) {
      return `ERR ${error instanceof Error ? error.message : String(error)}`
    }
  }
  if (!step.run) return 'OK'
  try {
    return await session.evaluate(step.run)
  } catch (error) {
    return `ERR ${error instanceof Error ? error.message : String(error)}`
  }
}

async function writeFailure(dir, scenario, step, payload, session) {
  mkdirSync(dir, { recursive: true })
  const base = `${scenario.id}--${step.id}`
  writeFileSync(join(dir, `${base}.json`), `${JSON.stringify(payload, null, 2)}\n`)
  try {
    const html = await session.evaluate('window.__t.dom(200000)')
    writeFileSync(join(dir, `${base}.html`), html ?? '')
  } catch {
    /* 页面已经崩了就只留 JSON */
  }
}

/**
 * @param {{id:string,title:string,reset?:'reload'|'none',steps:Array<object>}} scenario
 * @param {{session:import('./cdp.mjs').CdpSession, shotsDir:string, failuresDir:string, log:(line:string)=>void}} ctx
 */
export async function runScenario(scenario, ctx) {
  const { session, shotsDir, failuresDir, log } = ctx
  mkdirSync(shotsDir, { recursive: true })
  log(`\n▶ ${scenario.id} · ${scenario.title}`)

  if (scenario.reset === 'reload') {
    try {
      await session.send('Page.reload', { ignoreCache: false }, 20000)
      const ready = await session.waitFor(READY_EXPR, { timeoutMs: 25000 })
      if (!ready) throw new Error('reload 之后 25s 都没挂上主界面')
      await session.evaluate(HELPERS)
      await sleep(300)
    } catch (error) {
      log(`  ! 场景前置 reload 失败：${error instanceof Error ? error.message : error}`)
      return {
        id: scenario.id,
        title: scenario.title,
        error: `reload 失败：${error instanceof Error ? error.message : error}`,
        steps: []
      }
    }
  }

  const records = []
  for (const step of scenario.steps) {
    const started = Date.now()
    const action = await runAction(session, step)

    let results = []
    let stats = {}
    let expectationError = ''
    if (step.expect || step.probe) {
      try {
        const waited = await waitExpect(session, step)
        results = waited.results
        stats = waited.stats
      } catch (error) {
        expectationError = `取统计失败：${error instanceof Error ? error.message : String(error)}`
      }
    } else {
      if (step.waitMs) await sleep(step.waitMs)
      try {
        stats = await collect(session, step)
      } catch {
        stats = {}
      }
    }

    if (action !== 'OK') {
      results = [...results, { key: '__action', label: '动作成功', actual: action, ok: false }]
    }
    if (expectationError) {
      results = [
        ...results,
        { key: '__probe', label: '统计可取', actual: expectationError, ok: false }
      ]
    }

    await sleep(step.waitMs ?? SETTLE_MS)

    const failed = results.filter((item) => !item.ok)
    const record = {
      scenario: scenario.id,
      scenarioTitle: scenario.title,
      id: step.id,
      title: step.title ?? step.id,
      ok: failed.length === 0,
      action,
      durationMs: Date.now() - started,
      expectations: results,
      stats
    }

    if (step.shot !== false) {
      const file = join(shotsDir, `${scenario.id}--${step.id}.png`)
      try {
        record.shot = file
        record.bytes = await session.shot(file)
      } catch (error) {
        failed.push({
          key: '__shot',
          label: '截图成功',
          actual: error instanceof Error ? error.message : String(error),
          ok: false
        })
        record.ok = false
      }
    }

    if (!record.ok) {
      record.console = recentEvents(session.console, started - 1500)
      record.exceptions = recentEvents(session.exceptions, started - 1500)
      record.network = recentEvents(session.network, started - 1500)
      try {
        await writeFailure(
          failuresDir,
          scenario,
          step,
          {
            scenario: scenario.id,
            step: step.id,
            title: record.title,
            action: record.action,
            expectations: record.expectations,
            stats: record.stats,
            console: record.console,
            exceptions: record.exceptions,
            network: record.network
          },
          session
        )
      } catch (error) {
        log(`  ! 失败现场落盘失败：${error instanceof Error ? error.message : error}`)
      }
      log(`  ⛔ ${step.id} ${record.title}`)
      for (const item of failed) {
        log(`     · ${item.key} 期望 ${item.label} 实际 ${describe(item.actual)}`)
      }
    } else {
      log(`  ✓ ${step.id} ${record.title} (${record.durationMs}ms)`)
    }

    records.push(record)
  }

  return { id: scenario.id, title: scenario.title, steps: records }
}
