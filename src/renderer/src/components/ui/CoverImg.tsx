import { useEffect, useMemo, useState } from 'react'

import { buildCoverUrl } from '@/lib/url'
import { useAuth } from '@/state/useAuth'

/**
 * 远程封面图（原始路径：song.cover_url / song.source_cover_url / playlist.cover_url）：
 * 经 buildCoverUrl 解析成带 access_token 的可用地址 —— 封面是 `<img>` 直接请求的，
 * 走不了 fetch 封装（拿不到 Authorization 头），后端的媒体端点专门接受
 * `?access_token=` 查询参数（与旧 renderer / Flutter 端同一口径）。
 *
 * width 走后端 `?w=` 缩略档，按显示尺寸要图，别一律拉原图。解析地址随 baseUrl/token
 * 变化重算（token 刷新后旧地址失效，这里跟着换新）。加载失败就隐藏自己 ——
 * 底下的品牌渐变 / CoverArt 自然露出来。
 *
 * 父容器必须有定位（relative）且收边（overflow-hidden）：本组件是 absolute inset-0 的一张图。
 */
export function CoverImg({ raw, width }: { raw: string | null | undefined; width?: number }) {
  const baseUrl = useAuth((s) => s.client?.getMediaBaseUrl() ?? s.baseUrl ?? '')
  const accessToken = useAuth((s) => s.accessToken)
  const [failed, setFailed] = useState(false)
  const src = useMemo(
    () => (raw && baseUrl ? buildCoverUrl(raw, { baseUrl, accessToken }, width) : ''),
    [raw, baseUrl, accessToken, width]
  )
  useEffect(() => setFailed(false), [src])
  if (!src || failed) return null
  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      draggable={false}
      className="absolute inset-0 h-full w-full object-cover"
      onError={() => setFailed(true)}
    />
  )
}
