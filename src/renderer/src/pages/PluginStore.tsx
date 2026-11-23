import { useCallback, useEffect, useRef, useState } from 'react'

import {
  installFromRegistry,
  refreshRegistry,
  registryRowKey,
  type RegistryEntry
} from '@/api/plugins'
import { pluginFallbackHue } from '@shared/plugin'
import { Icon } from '@/components/ui/Icon'
import { Tooltip } from '@/components/ui/Tooltip'
import { requireClient, useAuth } from '@/state/useAuth'
import { confirmDialog } from '@/state/useConfirm'
import { usePlugins } from '@/state/usePlugins'
import { toast } from '@/state/useToasts'
import { useUi } from '@/state/useUi'

const PAGE_SIZE = 20

const SEARCH =
  'ext-search [&_.icon]:h-3 [&_.icon]:w-3 bg-surface border-line border-solid border flex h-[26px] items-center gap-1.5 outline-none px-2.5 rounded-md text-[11px] transition-all'

/** 动作按钮：冲突 > 可更新 > 已装 > 未装（档位顺序不可反：冲突条目 installed 是 false） */
function actionOf(entry: RegistryEntry): { label: string; icon: string; cls: string } {
  if (entry.conflict) return { label: '覆盖安装', icon: 'i-download', cls: 'ext-btn danger' }
  if (entry.hasUpdate) return { label: '立即更新', icon: 'i-download', cls: 'ext-btn warn' }
  if (entry.installed) return { label: '重新安装', icon: 'i-refresh', cls: 'ext-btn' }
  return { label: '安装', icon: 'i-download', cls: 'ext-btn primary' }
}

/**
 * 扩展商店（原型 ExtensionsStore 的 1:1 版式）。
 *
 * 卡片网格 auto-fill（窄窗一列、宽窗三列），动作按钮四态四色；
 * 加载态渲染骨架屏（结构复刻真实卡片，加载完无缝换真卡）；
 * 无限滚动：底部哨兵进视口就追加一页，列表耗尽后不再挂观察器。
 */
export function PluginStore() {
  const navigate = useUi((state) => state.navigate)
  const status = useAuth((state) => state.status)
  const reloadPlugins = usePlugins((state) => state.load)
  const authenticated = status === 'authenticated'

  const [entries, setEntries] = useState<RegistryEntry[]>([])
  const [total, setTotal] = useState(0)
  /** 下一页的页码：用 ref 而不是 state —— 它只影响请求，不参与渲染 */
  const pageRef = useRef(1)
  const [keyword, setKeyword] = useState('')
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [installing, setInstalling] = useState<string | null>(null)
  const sentinelRef = useRef<HTMLDivElement>(null)

  const fetchPage = useCallback(
    async (nextPage: number, reset: boolean) => {
      if (!authenticated) {
        setLoading(false)
        return
      }
      if (reset) setLoading(true)
      else setLoadingMore(true)
      try {
        const result = await refreshRegistry(requireClient(), {
          page: nextPage,
          pageSize: PAGE_SIZE,
          search: keyword.trim() || undefined,
          // force 只给「刷新」：翻页与搜索不该每次都越过服务端那 5 分钟缓存
          force: reset && nextPage === 1 && forceNext.current
        })
        forceNext.current = false
        setError(null)
        setTotal(result.total)
        setEntries((prev) => (reset ? result.plugins : [...prev, ...result.plugins]))
      } catch (err) {
        setError(err instanceof Error ? err.message : '读取商店失败')
      } finally {
        setLoading(false)
        setLoadingMore(false)
      }
    },
    [authenticated, keyword]
  )

  const forceNext = useRef(false)

  useEffect(() => {
    pageRef.current = 1
    void fetchPage(1, true)
  }, [fetchPage])

  const hasMore = entries.length < total

  useEffect(() => {
    const element = sentinelRef.current
    if (!element || !hasMore || loading || loadingMore) return
    const observer = new IntersectionObserver(
      (items) => {
        if (!items.some((item) => item.isIntersecting)) return
        pageRef.current += 1
        void fetchPage(pageRef.current, false)
      },
      { rootMargin: '0px 0px 200px 0px' }
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [hasMore, loading, loadingMore, fetchPage])

  const install = async (entry: RegistryEntry) => {
    if (!entry.downloadUrl) {
      toast('这个条目没有下载地址', 'error', '可能是订阅源里的清单不完整。')
      return
    }
    let overwrite = false
    if (entry.conflict) {
      const ok = await confirmDialog({
        title: '入口冲突',
        message: `「${entry.entryPath}」已被 ${entry.conflictWith || '另一个插件'} 占用。安装会替换掉它，原插件的数据也会一起清掉。`,
        confirmLabel: '覆盖安装',
        danger: true
      })
      if (!ok) return
      overwrite = true
    }
    const key = registryRowKey(entry)
    setInstalling(key)
    try {
      await installFromRegistry(requireClient(), {
        downloadUrl: entry.downloadUrl,
        sourceUrl: entry.sourceUrl || undefined,
        overwrite
      })
      toast(`已安装「${entry.name}」`, 'success')
      await reloadPlugins()
      forceNext.current = true
      await fetchPage(1, true)
    } catch (err) {
      toast('安装失败', 'error', err instanceof Error ? err.message : undefined)
    } finally {
      setInstalling(null)
    }
  }

  return (
    <div className="flex flex-1 flex-col gap-3 pt-3">
      <div className="flex flex-none items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Tooltip content="返回扩展管理">
            <button
              className="ext-icobtn border-line border-solid border grid h-8 w-8 place-items-center rounded-md"
              onClick={() => navigate({ name: 'extensions', pane: 'manage' })}
            >
              <Icon name="i-back" />
            </button>
          </Tooltip>
          <div>
            <div className="text-[16px] font-bold tracking-[.2px] text-ink">扩展商店</div>
            <div className="mt-0.5 text-[11px] text-ink-3">
              {loading
                ? '正在读取订阅源…'
                : `安装与更新都在服务端完成 · 共 ${total} 个${entries.length < total ? ` · 已加载 ${entries.length}` : ''}`}
            </div>
          </div>
        </div>
        <div className="flex flex-none gap-1.5">
          <Tooltip content="重新读取商店列表">
            <button
              className="ext-btn"
              disabled={loading}
              onClick={() => {
                forceNext.current = true
                pageRef.current = 1
                void fetchPage(1, true)
              }}
            >
              <Icon name="i-refresh" />
              刷新
            </button>
          </Tooltip>
        </div>
      </div>

      <div className="flex flex-none items-center gap-2">
        <div className={`${SEARCH} flex-1`}>
          <Icon name="i-search" className="text-ink-3" />
          <input
            className="min-w-0 flex-1 border-0 bg-transparent text-ink outline-none placeholder:text-ink-3"
            type="search"
            placeholder="搜索扩展…"
            value={keyword}
            onChange={(event) => {
              setKeyword(event.target.value)
              setEntries([])
              pageRef.current = 1
            }}
          />
        </div>
      </div>

      {error ? <div className="text-[10px] text-danger">{error}</div> : null}

      {!authenticated ? (
        <div className="text-ink-3 flex flex-1 flex-col items-center justify-center gap-1.5 text-center">
          <Icon name="i-store" className="h-6 w-6 text-ink-3" />
          <div className="text-[11.5px]">先连接服务器才能安装扩展</div>
          <div className="text-[10.5px]">扩展装在后端上，商店列表也由订阅源在服务端聚合</div>
        </div>
      ) : loading ? (
        <div className="ext-grid flex-1 content-start pb-1" aria-hidden>
          {Array.from({ length: 6 }, (_, index) => (
            <div className="ext-card ext-skel" key={index}>
              <div className="ext-card-top">
                <div className="ext-skel-b h-[30px] w-[30px] rounded-[7px]" />
                <div className="ext-skel-b h-[11px]" style={{ width: index % 2 ? '58%' : '44%' }} />
                <div className="ext-skel-b h-[10px] w-[30px] flex-none" />
              </div>
              <div className="ext-skel-b h-[10px] w-full" />
              <div className="ext-skel-b h-[10px]" style={{ width: index % 2 ? '72%' : '88%' }} />
              <div className="ext-card-tags">
                <div className="ext-skel-b h-[17px] w-[62px] rounded-full" />
                <div className="ext-skel-b h-[17px] w-[44px] rounded-full" />
              </div>
              <div className="ext-card-foot">
                <div className="ext-skel-b h-[9px] w-[58px]" />
                <div className="ext-skel-b h-[9px] w-[20px]" />
              </div>
            </div>
          ))}
        </div>
      ) : entries.length === 0 ? (
        <div className="text-ink-3 flex flex-1 flex-col items-center justify-center gap-1.5 text-center">
          <Icon name="i-store" className="h-6 w-6 text-ink-3" />
          <div className="text-[11.5px]">
            {keyword.trim() ? '没有匹配的扩展' : '商店里还没有扩展'}
          </div>
          <div className="text-[10.5px]">
            {keyword.trim()
              ? '换个关键词试试，也可以按入口名搜（如 miot）'
              : '订阅源在服务端配置；加一个源之后这里就有条目了'}
          </div>
        </div>
      ) : (
        <div className="ext-grid flex-1 content-start pb-1">
          {entries.map((entry) => {
            const action = actionOf(entry)
            const key = registryRowKey(entry)
            const busy = installing === key
            return (
              <div className="ext-card" key={key}>
                <div className="ext-card-top">
                  <span
                    className="ext-av"
                    style={{
                      background: `hsl(${pluginFallbackHue(entry.entryPath || entry.name)} 42% 56%)`
                    }}
                  >
                    {(entry.name || entry.entryPath).slice(0, 1)}
                  </span>
                  <Tooltip content={entry.name || entry.entryPath}>
                    <span className="ext-card-name">{entry.name || entry.entryPath}</span>
                  </Tooltip>
                  <span className="ext-card-ver">v{entry.version}</span>
                  <button
                    className={action.cls}
                    disabled={busy}
                    onClick={() => void install(entry)}
                  >
                    <Icon name={action.icon} />
                    {busy ? '正在安装…' : action.label}
                  </button>
                </div>
                <p className="ext-card-desc">{entry.description || '暂无描述'}</p>
                <div className="ext-card-tags">
                  {entry.sourceName ? <span className="ext-badge">{entry.sourceName}</span> : null}
                  {entry.hasUpdate ? <span className="ext-badge accent">有新版本</span> : null}
                  {entry.conflict ? <span className="ext-badge danger">入口冲突</span> : null}
                </div>
                {entry.conflict && entry.conflictWith ? (
                  <div className="text-[9.5px] text-danger">已被 {entry.conflictWith} 占用</div>
                ) : null}
                <div className="ext-card-foot">
                  <span className="truncate">{entry.author || '未知作者'}</span>
                  {entry.homepage ? (
                    <a className="link" href={entry.homepage} target="_blank" rel="noreferrer">
                      主页
                    </a>
                  ) : null}
                </div>
              </div>
            )
          })}
          {hasMore ? (
            <div ref={sentinelRef} className="col-span-full h-px" />
          ) : entries.length > PAGE_SIZE ? (
            <div className="text-ink-3 col-span-full pb-2.5 pt-1 text-center text-[10.5px]">
              已加载全部 {entries.length} 个
            </div>
          ) : null}
          {loadingMore ? (
            <div className="text-ink-3 col-span-full py-2 text-center text-[10.5px]">
              正在加载更多…
            </div>
          ) : null}
        </div>
      )}
    </div>
  )
}
