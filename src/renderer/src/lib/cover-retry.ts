/**
 * 封面图加载失败后的重试口径（纯逻辑，可单测）。
 *
 * ★ 为什么必须有这套东西：客户端往往比后端先起来（本机服务还在启动 / 服务重启中），
 *   那一刻**所有**封面请求都会失败。而侧栏与首页的 `<img>` 是常驻的（页面保活只切
 *   display，元素从不卸载），失败态又没有别的复位路径 —— 于是「歌单页后来加载出来了，
 *   侧栏和首页永远是占位图」。
 * ★ 重试要换一个地址：同一地址可能命中失败/强缓存（后端封面是 1 年 max-age），
 *   「再拉一遍同一个 URL」有时连请求都不发。见 withCoverRetryToken。
 * ★ 次数必须有界：真正没有封面的条目（404）不该变成无限轮询。
 */

/** 连续第 N 次失败后的等待档位：三次退避后放弃（合计约 12s），之后交给纪元信号再试 */
export const COVER_RETRY_DELAYS: readonly number[] = [1000, 3000, 8000]

/**
 * 已连续失败 `attempt` 次后，下一次重试该等多久；返回 null = 这一轮不再重试。
 *
 * 只有**暂时性**失败（后端还没起来、网络抖动）值得自动重试；三次退避覆盖不到的长窗口
 * （比如用户过了一分钟才把后端起来）由 state/cover-epoch 的「环境好转」信号接管。
 */
export function coverRetryDelay(attempt: number): number | null {
  if (!Number.isFinite(attempt) || attempt < 0) return COVER_RETRY_DELAYS[0]
  const delay = COVER_RETRY_DELAYS[Math.floor(attempt)]
  return delay ?? null
}

/**
 * 给封面地址追加一次性重试参数（`token > 0` 且 `allow` 时），否则原样返回。
 *
 * `allow` 由调用方按**原始**地址判断（是不是本机后端的相对路径）。这三类一律不加：
 *   · data URL —— 它自带完整字节，追加参数会让地址直接失效；
 *   · 外链 CDN 绝对地址 —— 可能带签名，改 query 就 404；
 *   · 空地址 —— 本来就没得请求。
 * 分隔符必须判断：`buildCoverUrl` 的结果通常已经有 `?access_token=`，直接拼 `?` 会拼出畸形路径。
 * 末尾的 `#` 片段原样保留在后面（媒体地址一般没有，但别在有人加的时候拼坏）。
 */
export function withCoverRetryToken(url: string, token: number, allow: boolean): string {
  if (!url || !allow) return url
  if (!Number.isFinite(token) || token <= 0) return url
  // 兜底：调用方已经把 allow 判好了，这里再挡一道，免得将来有人复用这个函数时拼坏地址。
  // 注意不能挡 http(s) —— 传进来的是 buildCoverUrl 拼好的**绝对**地址（本机后端也长这样），
  // 「要不要加」只由 allow 决定。
  if (/^data:/i.test(url)) return url
  const hashAt = url.indexOf('#')
  const head = hashAt >= 0 ? url.slice(0, hashAt) : url
  const hash = hashAt >= 0 ? url.slice(hashAt) : ''
  const separator = head.includes('?') ? '&' : '?'
  return `${head}${separator}_cr=${Math.round(token)}${hash}`
}
