/**
 * 服务端版本低于兼容契约最低支持版本时的全局横幅。
 *
 * 挂在两个内容面各自的顶栏下方（原生面与扩展面各一处）。高于已验证版本不占横幅，
 * 只在设置页「服务器版本」与登录页探测结果里提示「未验证」—— 服务端发版频繁，
 * 每次都比已验证版本新时在窗口顶部多一条提醒只会变成噪音。
 */

import { serverCompatibility } from '@shared/compat'

import { useAuth } from '@/state/useAuth'
import { Icon } from './ui/Icon'

export function ServerCompatBanner() {
  const status = useAuth((s) => s.status)
  const backendVersion = useAuth((s) => s.backendVersion)
  if (status !== 'authenticated') return null
  const compat = serverCompatibility(backendVersion)
  if (compat.level !== 'unsupported' || !compat.message) return null
  return (
    <div className="compat-banner" role="alert" data-compat={compat.level}>
      <Icon name="i-alert" className="h-3.5 w-3.5 flex-none" />
      <span className="min-w-0">{compat.message}</span>
    </div>
  )
}
