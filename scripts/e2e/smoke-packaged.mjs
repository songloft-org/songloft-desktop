/**
 * 打包产物启动冒烟：只验「解包出来的应用能起来、首屏挂上、能截图」。
 *
 * 和 drive.mjs 的分工：这份不连 mock、不做业务断言 —— 它回答的是
 * 「electron-builder 打出来的东西，在干净 HOME 下还能不能启动」，
 * 而业务正确性由 10 个场景负责。发布流水线把它接在 Linux 构建之后。
 *
 * 环境变量：CDP_PORT（默认 9333）、SHOT_DIR（默认 .e2e/smoke-shots）。
 */

import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { connect, sleep } from './lib/cdp.mjs'
import { HELPERS } from './lib/dom.mjs'
import { describe } from './lib/assert.mjs'

const port = Number(process.env.CDP_PORT ?? 9333)
const shots = resolve(process.env.SHOT_DIR ?? '.e2e/smoke-shots')

async function main() {
  mkdirSync(shots, { recursive: true })
  const { session, target } = await connect({ port })
  console.log(`[smoke] 已连接 ${target.url}`)

  try {
    /*
     * 比 READY_EXPR 更严一点：必须已经有 .win[data-form]，且「登录页」或「侧栏里的页面入口」出现。
     * 只看 .nav-item 会被启动占位骗过（空白首屏）。
     *
     * ★ 判据是「有没有带 data-pane 的页签」，**不是**数 .nav-item 的个数：干净 userData 的
     *   默认落点是免登录主界面，侧栏只有「曲库 / 最近播放 / 连接服务器」三项，登录之后才有
     *   首页 / 歌单 / 收藏 / 搜索。写死项数会让这条冒烟随界面增删而假失败 —— 5 项那个门槛
     *   是 2026-11-23 渲染层重建之前的老侧栏，v2.0.0 的 CI 就在那上面空转到超时。
     */
    const ready = await session.waitFor(
      "Boolean(document.querySelector('.win[data-form]')) && (Boolean(document.querySelector('#login-user')) || Boolean(document.querySelector('.nav-item[data-pane]')))",
      { timeoutMs: 45000 }
    )
    if (!ready) throw new Error('45s 内首屏没有挂上（侧栏与登录页都没出现）')

    await session.evaluate(HELPERS)
    await sleep(800)

    const stats = await session.evaluate('window.__t.counts()')
    const problems = []
    if (stats.winForm !== 'main') problems.push(`窗口形态是 ${stats.winForm}，期望 main`)
    // 干净 HOME 下没有会话：要么是登录页，要么是免登录主界面 —— 后者的侧栏必定有一个
    // 被选中的页签（曲库），所以「没有登录页且没有选中的页签」就是首屏没挂上。
    if (stats.loginForm === 0 && !stats.pane) {
      problems.push('既没有登录页，侧栏也没有任何被选中的页签 —— 首屏没挂上')
    }
    if (session.exceptions.length) {
      problems.push(`渲染层有 ${session.exceptions.length} 个未捕获异常`)
    }

    const shot = join(shots, 'packaged.png')
    const bytes = await session.shot(shot)
    console.log(
      `[smoke] pane=${stats.pane || '(空)'} navs=${stats.navs} login=${stats.loginForm} surface=${stats.surface} shot=${shot} (${bytes}B)`
    )

    if (problems.length) {
      for (const item of problems) console.error(`  ✗ ${item}`)
      for (const item of session.exceptions.slice(-5)) console.error(`  · ${describe(item.text)}`)
      process.exit(1)
    }
    console.log('[smoke] 打包产物启动冒烟通过')
  } finally {
    session.close()
  }
}

main().catch((error) => {
  console.error(`[smoke] 失败：${error instanceof Error ? error.message : error}`)
  process.exit(1)
})
