/**
 * 最小 CDP 客户端：连一个渲染层 target、发命令、收事件、截图。
 *
 * 为什么手写而不是 Playwright：仓库的运行期依赖只有三个，devDependency 也尽量不加；
 * 这套巡检只需要 Runtime.evaluate + Page.captureScreenshot + 一点事件采集，
 * 用 Node 内置的 fetch / WebSocket 就够（见 docs/e2e.md「为什么不用 Playwright」）。
 *
 * ★ 事件缓冲只留最近 N 条：一轮巡检几分钟，console 可能刷出几千条，全留会把内存吃光，
 *   而失败诊断只关心「失败前后那几秒」。
 */

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const EVENT_CAP = 300

/** 等一个渲染层调试 target 出现；`hash` 用于区分同一进程里的多个页面（本仓库巡检不用） */
export async function findPage({ port = 9222, hash = '', timeoutMs = 30000 } = {}) {
  const deadline = Date.now() + timeoutMs
  let lastError = ''
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json`)
      const list = await res.json()
      const page = list.find(
        (t) => t.type === 'page' && t.webSocketDebuggerUrl && (!hash || t.url.endsWith(hash))
      )
      if (page) return page
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error)
    }
    await sleep(300)
  }
  throw new Error(
    `等不到渲染层调试 target${hash ? `（${hash}）` : ''}${lastError ? `：${lastError}` : ''}`
  )
}

export async function openSocket(url) {
  const socket = new WebSocket(url)
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true })
    socket.addEventListener('error', () => reject(new Error(`连不上调试通道：${url}`)), {
      once: true
    })
  })
  return socket
}

function describeRemoteObject(obj) {
  if (!obj) return ''
  if (obj.type === 'string') return obj.value ?? ''
  if (obj.value !== undefined) return String(obj.value)
  return obj.description ?? obj.className ?? obj.type ?? ''
}

export class CdpSession {
  constructor(ws) {
    this.ws = ws
    this.id = 0
    this.pending = new Map()
    /** 渲染层控制台（console.* 与 Log.entryAdded） */
    this.console = []
    /** 未捕获异常 */
    this.exceptions = []
    /** 失败的请求（含被我们主动阻断的外网访问） */
    this.network = []
    /** 本轮被阻断的外部请求，报告里单列 */
    this.blocked = []

    ws.addEventListener('message', (event) => {
      let msg
      try {
        msg = JSON.parse(event.data)
      } catch {
        return
      }
      if (msg.id !== undefined) {
        const entry = this.pending.get(msg.id)
        if (!entry) return
        this.pending.delete(msg.id)
        if (msg.error) entry.reject(new Error(JSON.stringify(msg.error)))
        else entry.resolve(msg.result)
        return
      }
      this.#onEvent(msg)
    })
  }

  #push(list, item) {
    list.push(item)
    if (list.length > EVENT_CAP) list.shift()
  }

  #onEvent(msg) {
    const { method, params } = msg
    if (method === 'Runtime.consoleAPICalled') {
      this.#push(this.console, {
        at: Date.now(),
        level: params.type,
        text: (params.args ?? []).map(describeRemoteObject).join(' ')
      })
      return
    }
    if (method === 'Runtime.exceptionThrown') {
      const d = params.exceptionDetails ?? {}
      this.#push(this.exceptions, {
        at: Date.now(),
        text: d.exception?.description ?? d.text ?? '未知异常',
        url: d.url,
        line: d.lineNumber
      })
      return
    }
    if (method === 'Log.entryAdded') {
      const e = params.entry ?? {}
      this.#push(this.console, {
        at: Date.now(),
        level: e.level,
        text: `${e.source ? `[${e.source}] ` : ''}${e.text ?? ''}`
      })
      return
    }
    if (method === 'Network.loadingFailed') {
      this.#push(this.network, {
        at: Date.now(),
        requestId: params.requestId,
        errorText: params.errorText,
        blockedReason: params.blockedReason
      })
    }
  }

  send(method, params = {}, timeoutMs = 25000) {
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
      }, timeoutMs)
    })
  }

  async evaluate(expression, { timeoutMs = 25000 } = {}) {
    const res = await this.send(
      'Runtime.evaluate',
      { expression, awaitPromise: true, returnByValue: true },
      timeoutMs
    )
    if (res.exceptionDetails) {
      const d = res.exceptionDetails
      throw new Error(`渲染层抛错: ${d.exception?.description ?? d.text}`)
    }
    return res.result?.value
  }

  /** 轮询一个返回布尔值的表达式，直到为真或超时；返回是否命中 */
  async waitFor(expression, { timeoutMs = 8000, intervalMs = 100 } = {}) {
    const deadline = Date.now() + timeoutMs
    let last
    while (Date.now() < deadline) {
      try {
        last = await this.evaluate(expression)
      } catch {
        last = false
      }
      if (last) return true
      await sleep(intervalMs)
    }
    return false
  }

  async shot(file) {
    const res = await this.send('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: false
    })
    const buf = Buffer.from(res.data, 'base64')
    const { writeFileSync, mkdirSync } = await import('node:fs')
    const { dirname } = await import('node:path')
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, buf)
    return buf.length
  }

  /** 只看最近的日志，失败现场用 */
  recentConsole(n = 15) {
    return this.console.slice(-n)
  }

  recentExceptions(n = 5) {
    return this.exceptions.slice(-n)
  }

  close() {
    try {
      this.ws.close()
    } catch {
      /* 已经断了 */
    }
  }
}

/**
 * 打开调试通道并开好三个域。
 *
 * `blockExternal` 阻断已知的外网域名（客户端更新检查走 GitHub API）：
 * CI 的共享 IP 会撞上频率限制，放它出去只会让结果随网络漂；
 * 断言只覆盖弹窗结构，不覆盖「检查成功」那句话（见 docs/e2e.md）。
 */
export async function connect({ port = 9222, blockExternal = true } = {}) {
  const target = await findPage({ port })
  const ws = await openSocket(target.webSocketDebuggerUrl)
  const session = new CdpSession(ws)
  await session.send('Page.enable')
  await session.send('Runtime.enable')
  await session.send('Log.enable')
  await session.send('Network.enable')
  if (blockExternal) {
    await session
      .send('Network.setBlockedURLs', {
        urls: [
          'https://api.github.com/*',
          'https://github.com/*',
          'https://raw.githubusercontent.com/*',
          'https://objects.githubusercontent.com/*'
        ]
      })
      .catch(() => {
        /* 老版本 CDP 没有也没关系 */
      })
  }
  return { session, target }
}
