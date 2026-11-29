/**
 * 「GitHub 发现」的请求外壳：只管一次发现请求的 loading / 失败分类与竞态，
 * 不缓存结果、不拼请求参数 —— 那些是调用方（商店页）的事，两种用途（主列表 / 聚合搜索
 * 的旁路）各用一份实例，互不干扰对方的 loading 与错误。
 *
 * ★ 网络动作全在主进程（window.songloft.github.discover），渲染层不直连 GitHub。
 * ★ 失败按 reason 分类带回来，不抛异常；这里只兜住 bridge 自己出错的极端情况。
 */
import { useCallback, useRef, useState } from 'react'
import type {
  DiscoveryFailure,
  GithubDiscoveryRequest,
  GithubDiscoveryResult
} from '@shared/github-discovery'

export function useGithubDiscovery() {
  const [loading, setLoading] = useState(false)
  const [failure, setFailure] = useState<DiscoveryFailure | null>(null)
  const reqRef = useRef(0)

  const discover = useCallback(
    async (request: GithubDiscoveryRequest): Promise<GithubDiscoveryResult> => {
      const id = ++reqRef.current
      setLoading(true)
      setFailure(null)
      let result: GithubDiscoveryResult
      try {
        result = await window.songloft.github.discover(request)
      } catch {
        result = { ok: false, reason: 'unavailable', message: 'GitHub 发现暂时不可用' }
      }
      if (id === reqRef.current) {
        setLoading(false)
        if (!result.ok) setFailure(result.reason)
      }
      return result
    },
    []
  )

  return { discover, loading, failure }
}
