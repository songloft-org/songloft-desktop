/**
 * 渲染层缓存一份客户端版本号。
 *
 * 插件宿主桥的 `host.getInfo().version` 要给插件报真实客户端版本（上游 Flutter 报
 * frontendVersion），而该值只能经主进程 IPC 取。这里缓存一次，避免每个插件页面都发一次
 * IPC；`main.tsx` 启动时预热，`ExtendedMode` 的 context 用 getter 在每次调用时读取最新值。
 */

let cached: string | null = null
let pending: Promise<string | null> | null = null

export function loadClientVersion(): Promise<string | null> {
  if (cached) return Promise.resolve(cached)
  if (!pending) {
    pending = window.songloft.app
      .info()
      .then((info) => {
        cached = info.version
        return cached
      })
      .catch(() => null)
      .finally(() => {
        // 失败后允许下次重试（成功时 cached 已命中，不会再发 IPC）
        pending = null
      })
  }
  return pending
}

/** 已缓存的客户端版本；还没加载到返回 null。 */
export function clientVersion(): string | null {
  return cached
}
