/**
 * 截图基线（视觉回归用）：只拍图，不做断言。
 *
 * ── 为什么另起一份，而不是直接用 drive.mjs ────────────────────────────────────
 * `drive.mjs` 的选择器写的是**上一版渲染层**的类名（`.surface-native` / `.page-slot` /
 * `.card` / `.playerbar` / `.settings-nav` / `.segmented` …），现在一大半已经不存在了；
 * 它跑一轮会产出 99 张图，但其中八十多步的点击是 NOT_FOUND —— 拍出来的是**上一页**，
 * 拿它当基线比没有基线更危险（改坏了也「一致」）。
 *
 * 这份脚本换了一条判据：**按语义定位**（`data-pane` / 图标 symbol / 文案），不按视觉类名。
 * 于是它与样式层解耦 —— 正是重构样式时需要的性质：
 *   · 类名怎么改都不影响它找到按钮（`use[href="#i-gear"]` 这种）；
 *   · 页面识别靠 `data-*` 与文案，不靠 `.card` 这类会随重构变的东西。
 *
 * ── 它负责什么、不负责什么 ────────────────────────────────────────────────────
 * 负责：把主要界面各拍一张，供 `shots-diff.sh` 逐张比对。
 * 不负责：断言（正确性归 `drive.mjs`）。所以它**既不 fail-fast 也不判对错**，
 * 只把每一步的「页面指纹」打进日志（面板 id / 列表行数 / 卡片数 / 是否迷你形态）——
 * 一旦某一步没走到位，日志里那行指纹会立刻显出「还是上一页」。
 *
 * 用法（由 run.sh 起 mock 与 Electron，再调它）：
 *   SHOT_DIR=.e2e/shots node scripts/e2e/shots-baseline.mjs
 */

import { writeFileSync, mkdirSync } from 'node:fs'

const CDP_PORT = process.env.CDP_PORT ?? '9222'
const OUT = process.env.SHOT_DIR ?? '.e2e/shots'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** 等渲染层那个 page target（不是 devtools / service worker） */
async function findPage() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)
      const targets = await res.json()
      const page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)
      if (page) return page
    } catch {
      /* 还没起来 */
    }
    await sleep(500)
  }
  throw new Error('等不到渲染层调试 target')
}

class Session {
  constructor(ws) {
    this.ws = ws
    this.id = 0
    this.pending = new Map()
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data)
      const entry = this.pending.get(msg.id)
      if (!entry) return
      this.pending.delete(msg.id)
      if (msg.error) entry.reject(new Error(JSON.stringify(msg.error)))
      else entry.resolve(msg.result)
    })
  }

  send(method, params = {}) {
    this.id += 1
    const id = this.id
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.ws.send(JSON.stringify({ id, method, params }))
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id)
          reject(new Error(`CDP 超时: ${method}`))
        }
      }, 25000)
    })
  }

  async evaluate(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true
    })
    if (res.exceptionDetails) {
      const d = res.exceptionDetails
      throw new Error(`渲染层抛错: ${d.exception?.description ?? d.text}`)
    }
    return res.result?.value
  }

  async shot(name) {
    const res = await this.send('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: false
    })
    const buf = Buffer.from(res.data, 'base64')
    writeFileSync(`${OUT}/${name}.png`, buf)
    return buf.length
  }
}

/**
 * 页面内助手。全部**按语义定位**：
 *   · pane / 歌单 走 data-*；
 *   · 图标钮走 `use[href="#i-*"]`（图标名是界面契约的一部分，改样式不会动它）；
 *   · 文案钮走 visible text（"扩展""播放""关于"这类导航文案同样是契约）。
 */
const HELPERS = `
window.__s = (() => {
  const vis = (sel) => [...document.querySelectorAll(sel)].filter((e) => !e.closest('[data-hidden="true"]'))
  const q = (sel) => vis(sel)[0] || null
  const byText = (sel, text) => vis(sel).find((e) => (e.textContent || '').includes(text)) || null
  /* 图标钮：<button><svg><use href="#i-xxx"/></svg></button> —— 从 use 反查最近的 button */
  const byIcon = (icon) => {
    const use = document.querySelector('use[href="#' + icon + '"]')
    return use ? use.closest('button') : null
  }
  /** React 受控输入：必须走原型上的 value setter，再派发 input */
  const setValue = (el, value) => {
    const desc = Object.getOwnPropertyDescriptor(el.__proto__, 'value')
    desc.set.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  }
  return {
    click(sel) {
      const el = q(sel)
      if (!el) return 'NOT_FOUND:' + sel
      el.click()
      return 'OK'
    },
    clickText(sel, text) {
      const el = byText(sel, text)
      if (!el) return 'NOT_FOUND:' + sel + '/' + text
      el.click()
      return 'OK'
    },
    clickIcon(icon) {
      const el = byIcon(icon)
      if (!el) return 'NOT_FOUND:#' + icon
      el.click()
      return 'OK'
    },
    dblclick(sel, index = 0) {
      const el = vis(sel)[index]
      if (!el) return 'NOT_FOUND:' + sel
      el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
      return 'OK'
    },
    type(sel, text) {
      const el = q(sel)
      if (!el) return 'NOT_FOUND:' + sel
      el.focus()
      setValue(el, text)
      return 'OK'
    },
    /**
     * 提交一个表单。搜索框是 form[role=search] + onSubmit —— 合成的 keydown **不会**
     * 触发浏览器的默认提交动作，所以这里直接 requestSubmit()（它才会走 React 的 onSubmit）。
     */
    submit(sel) {
      const el = q(sel)
      if (!el) return 'NOT_FOUND:' + sel
      if (typeof el.requestSubmit === 'function') el.requestSubmit()
      else el.submit()
      return 'OK'
    },
    key(key) {
      window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
      return 'OK'
    },
    /* 页面指纹：证明这一步真的走到了该走的界面，而不是停留在上一页 */
    probe() {
      return {
        /* 侧栏高亮那一项（data-pane）—— 切页成功与否先看它 */
        pane: document.querySelector('.nav-item.active')?.dataset.pane ?? '',
        rows: vis('.lt-row').length,
        cards: vis('.gs-card').length,
        playlists: vis('.pl-card').length,
        settings: vis('.set-nav .n.active').map((e) => (e.textContent || '').trim()).join(''),
        mini:
          document.querySelector('.form-mini')?.getAttribute('data-hidden') !== 'true' ? 'on' : ''
      }
    }
  }
})()
'ok'
`

/**
 * [输出名, 表达式（一次点击 / 一次输入）, 点完等多久]
 *
 * 顺序即浏览顺序：先走五个导航页，再进播放态（底栏 / 队列 / 满窗），
 * 然后是设置、扩展、迷你形态 —— 后两步会改变窗口形态，所以压在最后。
 */
const STEPS = [
  /* 显式点一次首页：启动落点会随「有没有会话 / 上次停在哪」变（当前版本会落在曲库），
     取景名是契约，不能指望首帧恰好是它。点一下是幂等的。 */
  ['01-home', 'window.__s.click(\'.nav-item[data-pane="home"]\')', 1600],
  ['02-library', 'window.__s.click(\'.nav-item[data-pane="library"]\')', 1800],
  /* 双击一行 = 播放（这一条是「有当前曲」的最短路径，之后底栏才有内容可拍） */
  ['03-library-playing', 'window.__s.dblclick(".lt-row", 3)', 2000],
  ['04-queue-panel', 'window.__s.clickIcon("i-queue")', 1200],
  ['05-queue-closed', 'window.__s.clickIcon("i-queue")', 900],
  ['06-fullplayer', "window.__s.click('.playbar .thumb')", 1800],
  ['07-fullplayer-closed', "window.__s.key('Escape')", 1200],
  ['08-playlists', 'window.__s.click(\'.nav-item[data-pane="playlists"]\')', 1600],
  ['09-playlist-detail', "window.__s.click('.side-list [data-pl]')", 2000],
  ['10-liked', 'window.__s.click(\'.nav-item[data-pane="liked"]\')', 1600],
  ['11-recent', 'window.__s.click(\'.nav-item[data-pane="recent"]\')', 1600],
  [
    '12-search',
    '(window.__s.type(\'input[aria-label="搜索歌曲、歌手、歌单"]\', "夜"), window.__s.submit(\'form[role="search"]\'))',
    2400
  ],
  ['13-settings-general', 'window.__s.clickIcon("i-gear")', 1600],
  ['14-settings-playback', 'window.__s.clickText(".set-nav button.n", "播放")', 1400],
  ['15-settings-about', 'window.__s.clickText(".set-nav button.n", "关于")', 1400],
  ['16-extensions-manage', 'window.__s.clickText(".segment button", "扩展")', 2000],
  /* 商店不是侧栏项：它是管理页页头右上角那颗「扩展商店」（唯一入口） */
  ['17-extensions-store', 'window.__s.clickText("button", "扩展商店")', 2000],
  ['18-back-music', 'window.__s.clickText(".segment button", "音乐")', 1400],
  /* 切回音乐面只是换面，内容仍停在设置页 —— 再点一次侧栏首页才是真正的「回去」 */
  ['19-back-home', 'window.__s.click(\'.nav-item[data-pane="home"]\')', 1600],
  /* 迷你形态会改窗口几何，放最后：之后的截图都是 320 宽 */
  ['20-mini-bar', 'window.__s.clickIcon("i-pip")', 2000],
  ['21-mini-queue', "window.__s.click('.m-h button:last-child')", 1600],
  ['22-mini-restored', 'window.__s.clickIcon("i-restore")', 2000],
  /* 缩略图视图单独留一张：四角控件（左上选择框 / 左下收藏 / 右上 ⋯ / 右下时长）与
     hover 播放钮只在 grid 出现，上面那 22 张全是列表视图，盖不到它们。
     先切回曲库再点第二颗看法钮（列表 / 缩略图 / 文件夹），等一帧让页面槽从 hidden 出来。 */
  [
    '23-library-grid',
    "(async () => { window.__s.click('.nav-item[data-pane=\"library\"]'); await new Promise((r) => setTimeout(r, 900)); return window.__s.click('.vsw button:nth-child(2)') })()",
    1600
  ]
]

async function main() {
  mkdirSync(OUT, { recursive: true })
  const page = await findPage()
  const socket = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true })
    socket.addEventListener('error', reject, { once: true })
  })
  const session = new Session(socket)
  console.log(`[shots] 已连接 ${page.url}`)

  // 等 React 挂上（首页那几块卡片出现即视为就绪；最多 15 秒）
  for (let i = 0; i < 30; i += 1) {
    const ready = await session.evaluate(
      '!!document.querySelector(\'.nav-item[data-pane="home"]\')'
    )
    if (ready) break
    await sleep(500)
  }
  await session.evaluate(HELPERS)

  let failedClick = 0
  for (const [name, action, wait] of STEPS) {
    let result = 'OK'
    if (action) result = String(await session.evaluate(action))
    if (result !== 'OK') {
      failedClick += 1
      console.log(`  ! ${name}: ${result}`)
    }
    await sleep(wait)
    const probe = await session.evaluate('window.__s.probe()')
    const size = await session.shot(name)
    console.log(`  ${result === 'OK' ? '✓' : '!'} ${name}.png (${size}B) ${JSON.stringify(probe)}`)
  }

  console.log(
    failedClick === 0
      ? `[shots] ${STEPS.length} 张全部产出`
      : `[shots] ${STEPS.length} 张里 ${failedClick} 步没点到（看上面的 ! 行）`
  )
  // 有没点到的步骤时以非 0 退出：基线里混进「上一页」的图比缺图更坏
  process.exit(failedClick === 0 ? 0 : 1)
}

main().catch((err) => {
  console.error('[shots] 失败：', err.message)
  process.exit(1)
})
