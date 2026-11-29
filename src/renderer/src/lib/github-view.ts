/**
 * GitHub 发现结果 → 界面文案（纯函数，不与 React / IPC 耦合）。
 *
 * 主进程把失败按 reason 分类带回来（跨 IPC 只剩 message 就分不清「改 Token」和
 * 「等一会儿」），这里只负责把分类翻成一句能贴在商店页头的短说明 —— 判定仍全在
 * shared/github-discovery，不在界面里另写一套。
 */
import {
  DISCOVERY_MAX_RESULTS,
  type DiscoveryFailure,
  type GithubDiscoveryPage
} from '@shared/github-discovery'

export const DISCOVERY_FAILURE_TEXT: Record<DiscoveryFailure, string> = {
  invalidManifest: '清单不合法',
  unpublished: 'Release 未发布',
  invalidRelease: 'Release 不合法',
  unavailable: '网络不可用',
  rateLimited: 'GitHub 限流',
  invalidToken: 'Token 无效'
}

/**
 * 一页发现的口径说明：`已核对 N 个仓库 · 清单不合法 3 · 结果不完整，约 19:42 后可重试`。
 *
 * ★ 只说「核对了多少、为什么没列出来」，不说「找到多少」—— 后者是 GitHub 搜索的
 * 仓库数，不是核对后能装的插件数，混在一起会让列表条数与标题对不上。
 */
export function discoveryNote(page: GithubDiscoveryPage, now = Date.now()): string {
  const bits: string[] = [`已核对 ${page.checked} 个仓库`]
  for (const [reason, count] of Object.entries(page.failures)) {
    if (count && count > 0) {
      const label = DISCOVERY_FAILURE_TEXT[reason as DiscoveryFailure] ?? reason
      bits.push(`${label} ${count}`)
    }
  }
  if (page.total > DISCOVERY_MAX_RESULTS) bits.push('已达 GitHub 搜索上限 1000 条')
  if (page.incomplete) bits.push('结果不完整')
  if (page.retryAt && page.retryAt > now) {
    const at = new Date(page.retryAt).toLocaleTimeString('zh-CN', {
      hour: '2-digit',
      minute: '2-digit'
    })
    bits.push(`约 ${at} 后可重试`)
  }
  return bits.join(' · ')
}
