/**
 * 扩展图标的地址解析。
 *
 * ★ 两类 `icon` 的拼法不同，别互相套用（见 AGENTS.md「两种插件图标的 URL 规则」）：
 *   · 已装插件：`static/` 下的裸文件名，由 `pluginIconPath` 拼成 `/api/v1/jsplugin/.../static/...`，
 *     这条静态路由无需认证，**不带** access_token；
 *   · 商店条目：`/api/v1/proxy?url=<encoded>`，需要走 `buildResourceUrl` 补 baseUrl + token ——
 *     它不是 http(s) 外链，按「像不像外链」判断会整店退回首字母图。
 * 空串（API 没给图标）原样返回空，交给 UI 用缺省头像兜底。
 */
import { buildResourceUrl, type ResourceContext } from './url'

export type ExtIconSource = 'installed' | 'store'

export function extIconSrc(
  icon: string | null | undefined,
  source: ExtIconSource,
  ctx: ResourceContext
): string {
  const value = icon?.trim() ?? ''
  if (!value) return ''
  if (source === 'store') return buildResourceUrl(value, ctx)
  if (/^https?:\/\//i.test(value)) return value
  const base = ctx.baseUrl.replace(/\/+$/, '')
  return `${base}${value.startsWith('/') ? '' : '/'}${value}`
}
