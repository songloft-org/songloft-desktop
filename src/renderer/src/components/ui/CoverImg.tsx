import { useMemo } from 'react'

import { useCoverRetry } from '@/lib/use-cover-retry'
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
 * ★ 失败瞬间就退场：重试口径在 lib/use-cover-retry（退避 + 环境好转时再来一轮），
 *   但「等下一轮重试」的那几秒里不能再挂着失败的 `<img>` —— 浏览器会在它左上角画
 *   破碎图片图标（`broken` 就是这一段窗口），先露出底层渐变，换了地址再挂回来。
 *   以前这里是「一次 onError 就永久隐藏、只随 src 复位」，而侧栏与首页的 `<img>` 从启动
 *   起常驻（页面保活只切 display），客户端又常常比后端先起来 —— 一次失败就再也回不来，
 *   表现为「歌单页的封面加载出来了，侧栏和首页永远是占位图」。别把它简化回去。
 *
 * 父容器必须有定位（relative）且收边（overflow-hidden）：本组件是 absolute inset-0 的一张图。
 */
export function CoverImg({ raw, width }: { raw: string | null | undefined; width?: number }) {
  const baseUrl = useAuth((s) => s.client?.getMediaBaseUrl() ?? s.baseUrl ?? '')
  const accessToken = useAuth((s) => s.accessToken)
  const base = useMemo(
    () => (raw && baseUrl ? buildCoverUrl(raw, { baseUrl, accessToken }, width) : ''),
    [raw, baseUrl, accessToken, width]
  )
  /*
   * 只有本机后端的相对路径才允许追加重试参数：data URL 加了会失效，外链 CDN 可能带签名
   * （改 query 直接 404），本地媒体协议也不需要。判据看**原始** raw，不是拼好的绝对地址。
   */
  const allow = typeof raw === 'string' && raw.startsWith('/')
  const { src, failed, broken, onError, onLoad } = useCoverRetry({ base, allow })

  // broken = 这一次请求刚失败、还在等下一轮重试：此刻也不能让失败图留在 DOM 里
  if (!src || failed || broken) return null
  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      /* 解码放到别的线程：一页几十张封面同时解码会顶住主线程（滚动时最明显） */
      decoding="async"
      draggable={false}
      className="absolute inset-0 h-full w-full object-cover"
      onError={onError}
      onLoad={onLoad}
    />
  )
}
