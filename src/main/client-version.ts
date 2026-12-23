/**
 * 给发往 Songloft 后端的 API 请求补上客户端版本头。
 *
 * ★ 为什么不在渲染层的 `ApiClient` 里加（推荐方案原话是「统一请求头」）：
 *   开发态页面源是 `http://localhost:5273`，自定义头会触发 CORS 预检；而后端
 *   `AllowedHeaders` 只放行 `Accept / Authorization / Content-Type`，加上
 *   `X-Client-Version` 会让开发态所有请求在预检阶段就失败。打包态 `file://`
 *   不发 Origin、不预检，但开发态一样不能坏。
 *   主进程的 `onBeforeSendHeaders` 发生在预检之后，Chromium 不会再拿它去预检，
 *   两种形态都安全（已实测）。
 */

import { app, session } from 'electron'

export const CLIENT_VERSION_HEADER = 'X-Client-Version'

/**
 * 这个 URL 是不是 Songloft 后端接口请求。
 *
 * 只认 `/api/v1/` 路径段：媒体（`/api/v1/songs/{id}/play`、封面）、版本接口都算，
 * 第三方 CDN 的封面 / 代理地址不算，避免把客户端版本泄露给外部站点。
 */
export function isServerApiUrl(url: string): boolean {
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
    return parsed.pathname.includes('/api/v1/')
  } catch {
    return false
  }
}

/** 主进程启动时装一次：默认会话里所有后端 API 请求都带上真实客户端版本。 */
export function installClientVersionHeader(): void {
  const version = app.getVersion()
  session.defaultSession.webRequest.onBeforeSendHeaders((details, callback) => {
    if (details.method === 'OPTIONS' || !isServerApiUrl(details.url)) {
      callback({ requestHeaders: details.requestHeaders })
      return
    }
    callback({
      requestHeaders: { ...details.requestHeaders, [CLIENT_VERSION_HEADER]: version }
    })
  })
}
