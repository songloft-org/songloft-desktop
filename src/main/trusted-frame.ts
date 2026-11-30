/**
 * 「这条 IPC 是不是本应用自己的页面发来的」—— 纯函数，不依赖 Electron，可直接单测。
 *
 * ★ 单独一个模块的理由：这是 IPC 那道闸的全部判据（见 main/index.ts 的 handle）。
 *   判据写错有两种方向，代价都不对称：
 *     · 放过不该放的（判太宽）—— 第三方页面拿到凭据读写、安装包下载这些能力；
 *     · 挡住本该放的（判太窄）—— 界面一点就哑，而且 invoke 拿到的是 undefined，
 *       报错信息不指向这里，排查会从「设置读不出来」开始绕一大圈。
 *   所以它值得被几条固定的字符串钉住，而不是埋在 index.ts 里靠肉眼读。
 */

/**
 * 打包态：所有窗口加载的都是同一个产物页面（区别只在 hash）。用**路径后缀**判，
 * 而不是整串相等 —— 安装目录、用户目录、Windows 的盘符各不相同。
 */
const RENDERER_PAGE_SUFFIX = '/renderer/index.html'

/** 开发态地址的比较口径：同源即算自己人（端口 / 子路径由 electron-vite 决定） */
function sameOrigin(url: string, base: string): boolean {
  try {
    return new URL(url).origin === new URL(base).origin
  } catch {
    return false
  }
}

/**
 * 这个 URL 是不是本应用自己渲染层的一个页面。
 *
 * @param url          发送方帧的 URL（`event.senderFrame.url`）
 * @param devServerUrl 开发态 electron-vite 给的地址（`ELECTRON_RENDERER_URL`），打包态为空
 */
export function isTrustedRendererUrl(url: string, devServerUrl?: string | null): boolean {
  if (!url) return false

  /*
   * ★ 用 origin 比较，不用 `startsWith`：`http://localhost:5273.evil.com` 也以
   *   `http://localhost:5273` 开头，前缀匹配会把一个外部站点当成开发服务器。
   */
  if (devServerUrl && sameOrigin(url, devServerUrl)) return true

  return url.startsWith('file://') && url.includes(RENDERER_PAGE_SUFFIX)
}
