import { useEffect, useMemo, useState } from 'react'
import type { InstalledExt } from '@/lib/extensions'
import { extIconSrc, type ExtIconSource } from '@/lib/ext-icon'
import { resourceContext } from '@/state/useAuth'

/**
 * 扩展头像：四处界面（侧栏 / 管理列表 / 商店卡片 / 标题栏固定 tab）共用同一套逻辑 ——
 * API 给了图标就出图，没给（空串）或加载失败退到 tone 底色 + 首字母。
 *
 * ★ 地址由 `extIconSrc` 按来源拼：已装插件的 static 路由不带 token，商店的代理地址要带。
 *   这里不按后缀、「像不像外链」猜，那会让 /api/v1/proxy 整店退成首字母图。
 * ★ src 变化时重置 failed：切换服务器 / 换账号后同一张卡片要能重新出图。
 * ★ 出图时**不渲染**兜底层：PNG 的透明区域必须透出所在界面，不能露出 tone 底色和首字母，
 *   否则一张透明 LOGO 看起来像被缺省头像垫在下面。
 */
export function ExtIcon({
  icon,
  source,
  name,
  tone,
  size = 30,
  className = ''
}: {
  icon: string | null | undefined
  source: ExtIconSource
  name: string
  tone: InstalledExt['tone']
  size?: 18 | 30
  className?: string
}) {
  const [failed, setFailed] = useState(false)
  const { baseUrl, accessToken } = resourceContext()
  const src = useMemo(
    () => extIconSrc(icon, source, { baseUrl, accessToken }),
    [icon, source, baseUrl, accessToken]
  )
  useEffect(() => setFailed(false), [src])

  const showImage = Boolean(src) && !failed
  const small = size === 18
  const shape = small
    ? 'grid h-[18px] w-[18px] place-items-center rounded-[5px] text-[9px]'
    : 'ext-av'
  return (
    <span
      className={`${showImage ? '' : `${tone} font-bold text-white`} relative flex-none overflow-hidden ${shape} ${className}`}
    >
      {showImage ? (
        <img
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          className="h-full w-full rounded-[inherit] object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        name.slice(0, 1)
      )}
    </span>
  )
}
