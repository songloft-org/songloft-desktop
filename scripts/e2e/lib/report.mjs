/**
 * 报告层：把执行记录变成两样东西。
 *
 *   report/junit.xml     —— 机读：CI 能解析，`failures` / `errors` 为 0 才算过；
 *   report/summary.md    —— 人读：场景表 + 失败明细，CI 里直接追加进 Step Summary。
 *
 * 为什么自己写而不引第三方 reporter：整套巡检没有依赖，JUnit 的 XML 形状又足够简单。
 * XML 转义与截断只在这里做一次 —— 散落到各处一定会漏掉某个引号。
 *
 * ★ 控制台不打印整页 DOM：失败现场落盘（failures/*.html），日志只留人话摘要。
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe } from './assert.mjs'

const MAX_FAILURES_IN_SUMMARY = 20
const MAX_ANNOTATIONS = 10

function xml(value) {
  return (
    String(value ?? '')
      // XML 1.0 不允许这些控制字符；日志里偶尔会混进 ANSI 颜色码
      // eslint-disable-next-line no-control-regex -- 这里就是要清掉控制字符
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;')
  )
}

const seconds = (ms) => (ms / 1000).toFixed(3)

function failedExpectations(record) {
  return (record.expectations ?? []).filter((item) => !item.ok)
}

export function totalsOf(runs) {
  const steps = runs.flatMap((run) => run.steps ?? [])
  const failed = steps.filter((step) => !step.ok)
  const actionFailed = steps.filter((step) => step.action && step.action !== 'OK')
  return {
    scenarios: runs.length,
    scenarioErrors: runs.filter((run) => run.error).length,
    steps: steps.length,
    failed: failed.length,
    actionFailed: actionFailed.length,
    durationMs: steps.reduce((sum, step) => sum + (step.durationMs ?? 0), 0)
  }
}

/**
 * @param {Array<object>} runs runScenario 的返回值
 * @param {object} meta {startedAt, finishedAt, node, platform, appLog, mockLog, blocked}
 */
export function buildJunit(runs, meta = {}) {
  const steps = runs.flatMap((run) => run.steps ?? [])
  const failures = steps.filter((step) => !step.ok).length + runs.filter((run) => run.error).length
  const total = steps.length + runs.filter((run) => run.error).length
  const time = seconds(meta.durationMs ?? totalsOf(runs).durationMs)

  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<testsuites name="songloft-e2e" tests="${total}" failures="${failures}" errors="0" time="${time}">`
  ]

  for (const run of runs) {
    const runSteps = run.steps ?? []
    const runFailures = runSteps.filter((step) => !step.ok).length + (run.error ? 1 : 0)
    const runTime = seconds(runSteps.reduce((sum, step) => sum + (step.durationMs ?? 0), 0))
    lines.push(
      `  <testsuite name="${xml(run.id)}" tests="${runSteps.length + (run.error ? 1 : 0)}" failures="${runFailures}" errors="0" time="${runTime}">`
    )
    lines.push(`    <properties><property name="title" value="${xml(run.title)}"/></properties>`)

    if (run.error) {
      lines.push(
        `    <testcase classname="songloft.e2e.${xml(run.id)}" name="（场景前置）" time="0">`
      )
      lines.push(`      <failure message="${xml(run.error)}">${xml(run.error)}</failure>`)
      lines.push('    </testcase>')
    }

    for (const step of runSteps) {
      const name = `${step.id} ${step.title}`
      lines.push(
        `    <testcase classname="songloft.e2e.${xml(run.id)}" name="${xml(name)}" time="${seconds(step.durationMs ?? 0)}">`
      )
      if (!step.ok) {
        const detail = failedExpectations(step)
          .map((item) => `${item.key} 期望 ${item.label}，实际 ${describe(item.actual)}`)
          .join('\n')
        const message = detail || `动作失败：${step.action}`
        lines.push(`      <failure message="${xml(message)}">${xml(detail || message)}</failure>`)
        if (step.console?.length || step.exceptions?.length) {
          lines.push(
            `      <system-out>${xml(
              [...(step.exceptions ?? []), ...(step.console ?? [])]
                .map((item) => item.text)
                .join('\n')
            )}</system-out>`
          )
        }
      }
      lines.push('    </testcase>')
    }

    lines.push('  </testsuite>')
  }

  lines.push('</testsuites>')
  return `${lines.join('\n')}\n`
}

export function buildSummary(runs, meta = {}) {
  const totals = totalsOf(runs)
  const pass = totals.failed === 0 && totals.scenarioErrors === 0
  const lines = []

  lines.push(`# e2e 巡检：${pass ? '✅ 通过' : '⛔ 失败'}`)
  lines.push('')
  lines.push(
    `- 场景 ${totals.scenarios} 个、步骤 ${totals.steps} 步；失败步骤 ${totals.failed} 个（动作失败 ${totals.actionFailed} 个）`
  )
  lines.push(
    `- 耗时 ${(totals.durationMs / 1000).toFixed(1)}s；Node ${meta.node ?? '?'}；${meta.platform ?? ''}`
  )
  if (meta.startedAt)
    lines.push(`- 开始 ${meta.startedAt}${meta.finishedAt ? `，结束 ${meta.finishedAt}` : ''}`)
  if (meta.blocked?.length) {
    lines.push(
      `- 已阻断 ${meta.blocked.length} 个外网请求（客户端更新检查，结果按结构断言，不依赖外网）`
    )
  }
  lines.push('')

  lines.push('| 场景 | 结果 | 步骤 | 失败 | 耗时 |')
  lines.push('|---|---|---|---|---|')
  for (const run of runs) {
    const steps = run.steps ?? []
    const bad = steps.filter((step) => !step.ok).length + (run.error ? 1 : 0)
    const ms = steps.reduce((sum, step) => sum + (step.durationMs ?? 0), 0)
    lines.push(
      `| ${run.id} · ${run.title} | ${bad ? '⛔' : '✅'} | ${steps.length} | ${bad} | ${(ms / 1000).toFixed(1)}s |`
    )
  }

  const failedRuns = runs.filter((run) => run.error || (run.steps ?? []).some((step) => !step.ok))
  if (failedRuns.length) {
    lines.push('')
    lines.push('## 失败明细')
    let shown = 0
    for (const run of failedRuns) {
      lines.push('')
      if (run.error) {
        lines.push(`### ${run.id} · ${run.title}（场景前置失败）`)
        lines.push('')
        lines.push(`- ${run.error}`)
      }
      for (const step of run.steps ?? []) {
        if (step.ok) continue
        if (shown >= MAX_FAILURES_IN_SUMMARY) break
        shown += 1
        lines.push(`### ${run.id}--${step.id} · ${step.title}`)
        lines.push('')
        if (step.action !== 'OK') lines.push(`- 动作返回：\`${step.action}\``)
        for (const item of failedExpectations(step)) {
          lines.push(`- \`${item.key}\` 期望 **${item.label}**，实际 \`${describe(item.actual)}\``)
        }
        if (step.shot) lines.push(`- 截图：\`${step.shot}\``)
        if (step.exceptions?.length) {
          lines.push(
            `- 渲染层异常：\`${String(step.exceptions.at(-1)?.text ?? '').slice(0, 200)}\``
          )
        }
      }
    }
    if (shown >= MAX_FAILURES_IN_SUMMARY) {
      lines.push('')
      lines.push(`（仅列前 ${MAX_FAILURES_IN_SUMMARY} 条，完整清单见 report/junit.xml）`)
    }
  }

  lines.push('')
  lines.push('## 产物')
  lines.push('')
  lines.push('| 路径 | 内容 |')
  lines.push('|---|---|')
  lines.push('| `shots/` | 每步一张截图（命名 `场景--步骤.png`） |')
  lines.push('| `failures/` | 失败步骤的期望/实际、DOM 快照、console 与网络事件 |')
  lines.push('| `report/junit.xml` | 机读结果（每个步骤一个 testcase） |')
  lines.push('| `report/summary.md` | 本文件 |')
  lines.push('| `app.log` / `mock.log` | 主进程日志与 mock 日志（尾部由运行脚本打印） |')
  lines.push('')

  return `${lines.join('\n')}\n`
}

/** GitHub Actions 注解：只发前 N 条失败步骤，避免刷屏（完整清单在摘要与 JUnit） */
export function buildAnnotations(runs) {
  const lines = []
  for (const run of runs) {
    if (run.error) {
      lines.push(`::error title=e2e ${run.id}::${run.error.replace(/\n/g, ' ')}`)
    }
    for (const step of run.steps ?? []) {
      if (step.ok || lines.length >= MAX_ANNOTATIONS) continue
      const detail = failedExpectations(step)
        .map((item) => `${item.key} 期望 ${item.label}，实际 ${describe(item.actual)}`)
        .join('；')
      lines.push(
        `::error title=e2e ${run.id}--${step.id}::${(detail || step.action).replace(/\n/g, ' ').slice(0, 900)}`
      )
    }
  }
  return lines
}

export function writeReports({ outDir, runs, meta }) {
  const dir = join(outDir, 'report')
  mkdirSync(dir, { recursive: true })
  const junitPath = join(dir, 'junit.xml')
  const summaryPath = join(dir, 'summary.md')
  writeFileSync(junitPath, buildJunit(runs, meta))
  writeFileSync(summaryPath, buildSummary(runs, meta))
  return { dir, junitPath, summaryPath, totals: totalsOf(runs) }
}
