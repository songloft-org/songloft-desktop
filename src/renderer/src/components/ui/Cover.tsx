import { useEffect, useMemo, useState } from 'react'

import { buildCoverUrl } from '@/lib/url'
import { resourceContext } from '@/state/useAuth'
import { CoverArt } from './Icon'

export interface CoverProps {
  coverUrl: string | null | undefined
  /** 请求的缩略宽度（走后端 `?w=`），按显示尺寸给，别一律要原图 */
  width?: number
  size?: number | string
  radius?: number | string
  className?: string
  alt?: string
}

/**
 * 封面：有图就出图，没有（或加载失败）就退到品牌占位图。
 *
 * ★ 地址走 `buildCoverUrl`：它认得「相对路径要带 access_token、外链 CDN 不能乱加 ?w=」
 *   那两条（见 lib/url）。这里不自己拼字符串。
 * ★ 解构出两个字符串当依赖：`resourceContext()` 每次返回新对象，直接依赖它会每帧重算。
 */
export function Cover({
  coverUrl,
  width = 320,
  size = 36,
  radius = 6,
  className = '',
  alt = ''
}: CoverProps) {
  const [failed, setFailed] = useState(false)
  const { baseUrl, accessToken } = resourceContext()
  const src = useMemo(
    () => buildCoverUrl(coverUrl, { baseUrl, accessToken }, width),
    [coverUrl, width, baseUrl, accessToken]
  )

  useEffect(() => setFailed(false), [src])

  const showImage = Boolean(src) && !failed

  return (
    <div
      className={`cover overflow-hidden flex-none ${className}`}
      style={{ width: size, height: size, borderRadius: radius }}
    >
      {showImage ? (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          decoding="async"
          draggable={false}
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <CoverArt className="h-full w-full" />
      )}
    </div>
  )
}
