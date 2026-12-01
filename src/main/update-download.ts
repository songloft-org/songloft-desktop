/**
 * 把客户端的安装包下到本机，然后交给人去装。
 *
 * **不做自替换**：桌面端的二进制归安装包与包管理器管。应用替自己换二进制一旦半路失败
 * （下载中断、目录不可写、替换到一半），用户手上就剩一个跑不起来的东西，而且没有回滚 ——
 * AppImage 那套自更新正是「先删掉旧文件，再移入新文件」。所以这里只负责把安装包落进
 * 应用数据目录下的 updates/（见 updatesDir），装与不装由用户决定：安装器形态
 * （NSIS exe / dmg / deb）可以「立即更新」拉起系统安装程序，免安装形态（AppImage /
 * 免安装 zip）到所在文件夹里自己动手。关掉应用之后那一份由 main/pending-update.ts
 * 记着，下次启动时再问一次。
 *
 * **同版本不重复下载**：落过盘的版本由 ConfigStore 记着（downloadedUpdates），调用方
 * 在进来之前先查一遍 —— 文件还在就直接复用，不走网络。
 *
 * 两条通路（配置的那条代理 → 直连）的取舍在 net-path.ts 里，这里只管落盘、进度与校验。
 */

import { createWriteStream } from 'node:fs'
import { chmod, mkdir, rename, rm, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'

import { app, shell } from 'electron'

import type {
  ClientUpdateDownloadRequest,
  ClientUpdateDownloadResult,
  ClientUpdateProgress
} from '@shared/ipc'
import type { PendingClientUpdate } from '@shared/update'

import { abortError, getStream, noteProxyFallback, routesFor, type NetRoute } from './net-path'
import { planProxies } from './proxy'

/** 从发起到收到响应头的上限；真正的大头在响应体里，另有停滞看门狗 */
const CONNECT_TIMEOUT_MS = 15_000

/** 多久没有新数据算卡死。宿舍网 / 移动网络下偶尔会停十几秒，别掐太急 */
const STALL_TIMEOUT_MS = 30_000

/** 进度推送的最小间隔：每收到一块就推会让渲染层每秒重绘几十次 */
const PROGRESS_INTERVAL_MS = 200

/** 同时在跑的下载。安装包动辄上百 MB，不做队列 —— 第二个请求直接拒绝 */
let current: AbortController | null = null

/** 正在写的 `.part`（与 current 同生共死），清理旧安装包时避开它 */
let currentTemp: string | null = null

/**
 * 在途下载正在写的文件（正常情况下最多一个）。
 *
 * 清理由下载完成后 / 启动时触发，通常撞不上在途下载；但多窗口下第二次下载完全可能在
 * 第一次回包后、清理跑完前开始。若这时把它的 `.part` 删掉，`rename(temp, file)` 会
 * ENOENT —— 一次成功的下载被报成失败。所以清理前把这份路径一并认作保留。
 */
export function inFlightUpdatePaths(): string[] {
  return currentTemp ? [currentTemp] : []
}

/**
 * 安装包的落盘目录：应用数据目录下的 updates/。
 *
 * 用它而不是系统的「下载」目录：安装包是**应用自己的持久化产物**（同一版本下过一次
 * 就不重复下、关掉应用之后还要拿它提示安装），跟着 userData 走才不会被用户随手清掉，
 * 也不会和用户自己下载的东西混在一起。
 */
export function updatesDir(): string {
  return join(app.getPath('userData'), 'updates')
}

/**
 * 上一次下好、还没被用掉的那个文件。
 *
 * 「打开所在文件夹」不接受渲染层传路径：那等于给它一个任意文件打开的口子
 * （`shell.showItemInFolder` 能定位任何东西）。只认这里记下的那一个。
 */
let lastFile: string | null = null

/** Windows 上不许出现在文件名里的字符（别的平台也一并换掉，产物名本来就是三平台统一的） */
const ILLEGAL_NAME_CHARS = '\\/:*?"<>|'

/**
 * 资产名只用来拼本地文件名，别让发布里一个奇怪的名字把路径带偏。
 *
 * ★ 导出只为单测（见 update-download.test.ts）：这道过滤挡的是「发布里塞一个
 *   `../../.bashrc` 当资产名」——它决定写盘落到哪儿，值得被断言钉住。
 */
export function safeName(raw: string): string {
  // 逐字符过滤而不是写正则字符类：控制字符（U+0000–U+001F）放进正则字面量既不好读，
  // 也会被 lint 的 no-control-regex 判为问题
  const name = Array.from(basename(raw))
    .map((char) => (char.charCodeAt(0) < 0x20 || ILLEGAL_NAME_CHARS.includes(char) ? '_' : char))
    .join('')
    .trim()
  if (!name || name === '.' || name === '..') throw new Error('发布里的资产名不可用')
  return name
}

/**
 * 只允许 https 的 GitHub 资产地址。
 *
 * 地址来自主进程自己查到的 release（不经渲染层把关），这道校验是纵深防御：即便哪天
 * 调用方换了，也不会让应用去下载任意主机上的任意文件再打开它。
 */
export function validateAssetUrl(raw: string): string {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new Error('安装包地址无效')
  }
  if (url.protocol !== 'https:') throw new Error('安装包地址必须是 https')

  const host = url.hostname.toLowerCase()
  if (host !== 'github.com' && !host.endsWith('.githubusercontent.com')) {
    throw new Error(`安装包地址指向了意料之外的主机：${host}`)
  }
  return url.toString()
}

/** 更新目录里挑一个还不存在的名字（同名文件可能是上一次下的同一个版本） */
async function uniquePath(dir: string, name: string): Promise<string> {
  const dot = name.lastIndexOf('.')
  const stem = dot > 0 ? name.slice(0, dot) : name
  const extension = dot > 0 ? name.slice(dot) : ''

  for (let index = 1; index <= 20; index += 1) {
    const candidate = join(dir, index === 1 ? name : `${stem}-${index}${extension}`)
    try {
      await stat(candidate)
    } catch {
      return candidate
    }
  }
  throw new Error('更新目录里同名的文件太多了，先清一清')
}

function isAbort(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError'
}

/**
 * 走一条通路把文件收到 `temp`，返回实际写入的字节数。
 *
 * ⚠️ `net.request` 的响应是个纯 EventEmitter（没有 pause），所以背压只能靠文件流的缓冲兜住；
 *    磁盘比网络快一个量级，实际积不起来。停在那儿不动的情况由停滞看门狗收拾。
 */
function transfer(
  url: string,
  route: NetRoute,
  temp: string,
  expectedSize: number,
  onProgress: (progress: ClientUpdateProgress) => void,
  signal: AbortSignal
): Promise<number> {
  return getStream(url, route, {
    timeoutMs: CONNECT_TIMEOUT_MS,
    headers: {
      Accept: 'application/octet-stream',
      'User-Agent': `songloft-desktop/${app.getVersion()}`
    },
    signal
  }).then(
    ({ response, request }) =>
      new Promise<number>((resolve, reject) => {
        if (response.statusCode !== 200 && response.statusCode !== 206) {
          request.abort()
          reject(new Error(`下载失败：GitHub 返回了 HTTP ${response.statusCode}`))
          return
        }

        const header = response.headers['content-length']
        const headered = Number(Array.isArray(header) ? header[0] : header) || 0
        const total = headered || expectedSize

        const out = createWriteStream(temp)
        let received = 0
        let lastReport = 0
        /** promise 已经落定（成功或失败）：之后的回调只做清理，别二次 settle */
        let done = false

        const stall = setTimeout(() => {
          request.abort()
          settleError(new Error(`下载停滞：超过 ${STALL_TIMEOUT_MS / 1000} 秒没有收到数据`))
        }, STALL_TIMEOUT_MS)

        function cleanup(): void {
          clearTimeout(stall)
          response.removeListener('data', onData)
          response.removeListener('end', onEnd)
          response.removeListener('error', onError)
          response.removeListener('aborted', onAborted)
          out.removeListener('error', onWriteError)
        }

        function settleResolve(bytes: number): void {
          if (done) return
          done = true
          cleanup()
          onProgress({ received, total })
          resolve(bytes)
        }

        function settleError(error: Error): void {
          if (done) return
          done = true
          cleanup()
          // destroy 不带 error：这里已经在 reject 了，再抛一次会变成未捕获的 'error'
          out.destroy()
          reject(signal.aborted ? abortError() : error)
        }

        function report(): void {
          const now = Date.now()
          if (now - lastReport < PROGRESS_INTERVAL_MS && received < total) return
          lastReport = now
          onProgress({ received, total })
        }

        function onData(chunk: Buffer): void {
          stall.refresh()
          received += chunk.length
          out.write(chunk)
          report()
        }

        function onEnd(): void {
          if (done) return
          // 数据收完了，停滞看门狗该撤了（剩下的只是把缓冲刷到盘上）
          clearTimeout(stall)
          out.end(() => {
            // 长度对不上就是没下全：截断的连接有时也会正常 end
            if (expectedSize > 0 && received !== expectedSize) {
              settleError(new Error(`下载不完整：收到 ${received} 字节，应为 ${expectedSize} 字节`))
              return
            }
            settleResolve(received)
          })
        }

        function onError(error: Error): void {
          settleError(error)
        }

        function onAborted(): void {
          settleError(abortError())
        }

        function onWriteError(error: Error): void {
          request.abort()
          settleError(error)
        }

        response.on('data', onData)
        response.once('end', onEnd)
        response.once('error', onError)
        response.once('aborted', onAborted)
        out.once('error', onWriteError)
      })
  )
}

/**
 * 下载安装包：先按配置的通路试，失败再直连一次。
 *
 * 失败的那条通路留下的 `.part` 一律删掉 —— 半份安装包留在更新目录里比没有更糟：
 * 用户会以为它就是完整的。
 */
export async function downloadClientUpdate(
  request: ClientUpdateDownloadRequest,
  onProgress: (progress: ClientUpdateProgress) => void
): Promise<ClientUpdateDownloadResult> {
  if (current) throw new Error('已经有一个安装包在下载了，等它结束或先取消')

  const url = validateAssetUrl(request.asset.url)
  const plan = await planProxies(request)
  if (plan.httpProxyUnreachable) {
    noteProxyFallback('服务端配的 HTTP 代理在本机连不上（TCP 探活失败）')
  }

  const routes = routesFor(plan)

  const controller = new AbortController()
  current = controller

  try {
    const dir = updatesDir()
    await mkdir(dir, { recursive: true })

    const file = await uniquePath(dir, safeName(request.asset.name))
    const temp = `${file}.part`
    currentTemp = temp

    let lastError: unknown = null
    for (const [index, route] of routes.entries()) {
      try {
        onProgress({ received: 0, total: request.asset.size })
        const bytes = await transfer(
          url,
          route,
          temp,
          request.asset.size,
          onProgress,
          controller.signal
        )
        await rename(temp, file)
        // AppImage 下载下来默认没有执行位，双击会被当成普通文件
        if (file.toLowerCase().endsWith('.appimage')) await chmod(file, 0o755)
        lastFile = file
        return { path: file, bytes }
      } catch (error) {
        await rm(temp, { force: true }).catch(() => undefined)
        // 取消不是「通路失败」：换个通路再来一遍只会让用户觉得点了没反应
        if (isAbort(error)) throw new Error('已取消下载', { cause: error })
        lastError = error
        // 配置的那条通路没通就落到直连 —— 只在日志里记一笔（界面不为它占一行字）
        if (index === 0 && routes.length > 1) noteProxyFallback('配置的代理通路没连上')
      }
    }

    const reason = lastError instanceof Error ? lastError.message : '未知原因'
    throw new Error(routes.length > 1 ? `${reason}（代理与直连都没成功）` : reason)
  } finally {
    current = null
    currentTemp = null
  }
}

/** 取消正在跑的下载（没有在跑时什么也不做） */
export function cancelClientUpdate(): void {
  current?.abort()
}

/** 在文件管理器里定位刚下好的安装包 */
export function revealDownloadedUpdate(): void {
  if (!lastFile) throw new Error('还没有下载好的安装包')
  shell.showItemInFolder(lastFile)
}

/**
 * 把一份**跨启动**记下的下载记录接回本模块：调用方确认同版本已下载过、且文件完好时，
 * 不再走网络，直接把它当作「刚下好的那一份」（打开 / 定位都认 lastFile）。
 */
export function reuseDownloadedUpdate(record: PendingClientUpdate): void {
  lastFile = record.path
}

/**
 * 一份已下载记录指向的文件是否还完好（存在、是普通文件、大小与记录一致）。
 *
 * 大小是下载时实打实写进去的字节数：对不上就是被删过、截断过或换过 —— 那就得重下。
 */
export async function downloadedFileIntact(record: PendingClientUpdate): Promise<boolean> {
  try {
    const info = await stat(record.path)
    return info.isFile() && info.size === record.size
  } catch {
    return false
  }
}
