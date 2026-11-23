import { useCallback, useState } from 'react'

import {
  installFromRegistry,
  refreshRegistry,
  registryRowKey,
  type RegistryEntry,
  type RegistryPage
} from '@/api/plugins'
import { EmptyState } from '@/components/EmptyState'
import { PageHeader } from '@/components/PageHeader'
import { Icon } from '@/components/ui/Icon'
import { useAsync } from '@/hooks/useAsync'
import { requireClient, useAuth } from '@/state/useAuth'
import { confirmDialog } from '@/state/useConfirm'
import { usePlugins } from '@/state/usePlugins'
import { toast } from '@/state/useToasts'
import { useUi } from '@/state/useUi'

const PAGE_SIZE = 12

/**
 * 插件商店：订阅源聚合出来的可安装条目。
 *
 * ★ 只能从插件管理页右上角进（侧栏与标题栏都没有入口）—— 它是「管理」下面的一层，
 *   退回去就是管理页。
 * ★ `force` 只给「刷新」按钮：翻页与搜索不该每次都越过服务端那 5 分钟缓存。
 * ★ 冲突（entryPath 被另一个作者占用）必须先确认，再带 `overwrite` 重发 ——
 *   这是会覆盖掉人家已装插件的动作。
 */
export function PluginStore() {
  const navigate = useUi((state) => state.navigate)
  const status = useAuth((state) => state.status)
  const reloadPlugins = usePlugins((state) => state.load)
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [nonce, setNonce] = useState(0)
  const [installing, setInstalling] = useState<string | null>(null)

  const authenticated = status === 'authenticated'

  const result = useAsync(
    useCallback(async (): Promise<RegistryPage | null> => {
      if (!authenticated) return null
      return refreshRegistry(requireClient(), {
        page,
        pageSize: PAGE_SIZE,
        search: search.trim() || undefined,
        force: nonce > 0
      })
    }, [authenticated, page, search, nonce]),
    [authenticated, page, search, nonce]
  )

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
        confirmLabel: '替换安装',
        danger: true
      })
      if (!ok) return
      overwrite = true
    }
    setInstalling(registryRowKey(entry))
    try {
      await installFromRegistry(requireClient(), {
        downloadUrl: entry.downloadUrl,
        sourceUrl: entry.sourceUrl || undefined,
        overwrite
      })
      toast(`已安装「${entry.name}」`, 'success')
      await reloadPlugins()
      setNonce((value) => value + 1)
    } catch (error) {
      toast('安装失败', 'error', error instanceof Error ? error.message : undefined)
    } finally {
      setInstalling(null)
    }
  }

  const data = result.data
  const total = data?.total ?? 0
  const maxPage = Math.max(1, Math.ceil(total / PAGE_SIZE))

  return (
    <div className="flex min-h-full flex-col gap-3 px-5 pb-4 pt-4">
      <PageHeader
        title="插件商店"
        subtitle={data ? `${total} 个可安装条目 · 来自已启用的订阅源` : '正在读取订阅源…'}
        actions={
          <>
            <button
              className="btn-soft"
              onClick={() => navigate({ name: 'extensions', pane: 'manage' })}
            >
              <Icon name="i-back" className="h-3 w-3" />
              返回管理
            </button>
            <button
              className="btn-soft"
              onClick={() => {
                setPage(1)
                setNonce((value) => value + 1)
              }}
            >
              <Icon name="i-refresh" className="h-3 w-3" />
              刷新
            </button>
          </>
        }
        toolbar={
          <>
            <label className="flex h-7 min-w-[180px] max-w-[320px] flex-1 items-center gap-1.5 rounded-md border border-solid border-line bg-surface px-2 text-ink-3">
              <Icon name="i-search" className="h-3 w-3" />
              <input
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value)
                  setPage(1)
                }}
                placeholder="搜索插件名称或描述"
                className="h-full min-w-0 flex-1 bg-transparent text-[10.5px] text-ink outline-none placeholder:text-ink-3"
              />
            </label>
            <span className="text-[10px] text-ink-3">
              第 {page} / {maxPage} 页
            </span>
            <button
              className="btn-soft sm"
              disabled={page <= 1}
              onClick={() => setPage((value) => value - 1)}
            >
              上一页
            </button>
            <button
              className="btn-soft sm"
              disabled={page >= maxPage}
              onClick={() => setPage((value) => value + 1)}
            >
              下一页
            </button>
          </>
        }
      />

      {data?.warnings?.length ? (
        <div className="rounded-md bg-surface-2 px-2.5 py-1.5 text-[9.5px] leading-[1.6] text-ink-3">
          {data.warnings.join(' · ')}
        </div>
      ) : null}

      {result.error ? <div className="text-[10px] text-danger">{result.error}</div> : null}

      {!data && result.loading ? (
        <div className="py-8 text-center text-[11px] text-ink-3">正在读取订阅源…</div>
      ) : (data?.plugins.length ?? 0) === 0 ? (
        <EmptyState
          icon="i-store"
          title={search.trim() ? '没有匹配的插件' : '订阅源里还没有条目'}
          description={
            search.trim()
              ? `「${search.trim()}」没有结果，换个关键词试试。`
              : '去设置里加一个订阅源，或在插件管理页看看已装的那些。'
          }
        />
      ) : (
        <div className="ext-grid grid grid-cols-[repeat(auto-fill,minmax(228px,1fr))] gap-2">
          {data!.plugins.map((entry) => {
            const key = registryRowKey(entry)
            const busy = installing === key
            return (
              <div
                key={key}
                className="ext-card flex cursor-default flex-col gap-2 rounded-[10px] border border-solid border-line bg-surface p-2.5 transition-colors hover:border-ink-3"
              >
                <div className="flex items-center gap-2">
                  <span className="grid h-[30px] w-[30px] flex-none place-items-center rounded-[7px] bg-accent-soft text-accent">
                    <Icon name="i-puzzle" className="h-3.5 w-3.5" />
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[11.5px] font-semibold text-ink">
                    {entry.name || entry.entryPath}
                  </span>
                  <span className="shrink-0 text-[10px] text-ink-3">v{entry.version}</span>
                </div>

                <p className="m-0 line-clamp-2 min-h-[31px] text-[10.5px] leading-[1.5] text-ink-2">
                  {entry.description || '这个条目没有写描述。'}
                </p>

                <div className="flex flex-wrap items-center gap-1">
                  {entry.installed ? (
                    <span className="ext-badge accent">
                      {entry.hasUpdate ? `可升级（${entry.installedVersion}）` : '已安装'}
                    </span>
                  ) : null}
                  {entry.conflict ? <span className="ext-badge danger">入口冲突</span> : null}
                  {entry.sourceName ? <span className="ext-badge">{entry.sourceName}</span> : null}
                </div>

                <div className="mt-auto flex items-center justify-between gap-2 border-t border-solid border-line pt-1.5 text-[9.5px] text-ink-3">
                  <span className="truncate">{entry.author || '未知作者'}</span>
                  <button
                    className="btn-soft sm"
                    disabled={busy || (entry.installed && !entry.hasUpdate)}
                    onClick={() => void install(entry)}
                  >
                    {busy
                      ? '正在安装…'
                      : entry.conflict
                        ? '替换安装'
                        : entry.installed
                          ? entry.hasUpdate
                            ? '升级'
                            : '已安装'
                          : '安装'}
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
