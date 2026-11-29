import { useCallback, useEffect, useRef, useState } from 'react'
import { Icon } from './ui/Icon'
import { Select, type SelectOption } from './ui/Select'
import { ExtDetailModal } from './ExtDetailModal'
import { RegistrySourcesModal, type GithubSourceDraft } from './RegistrySourcesModal'
import { Tooltip } from './ui/Tooltip'
import {
  permDesc,
  toneOf,
  type InstalledExt,
  type RegistrySource,
  type StoreActionKind,
  type StoreExt
} from '@/lib/extensions'
import { registryToStoreExt } from '@/lib/plugin-view'
import {
  getPluginRegistries,
  installFromRegistry,
  refreshRegistry,
  updatePluginRegistries,
  type RegistrySource as ApiRegistrySource
} from '@/api/plugins'
import {
  getGithubDiscoveryToken,
  getGithubProxy,
  setGithubDiscoveryToken,
  setGithubProxy
} from '@/api/endpoints'
import { useAuth } from '@/state/useAuth'
import { usePlugins } from '@/state/usePlugins'
import { useSettings } from '@/state/useSettings'
import { toast } from '@/state/useToasts'
import { confirmDialog } from '@/state/useConfirm'

const SEARCH =
  'ext-search [&_.icon]:h-3 [&_.icon]:w-3 bg-surface border-line border-solid border flex h-[26px] items-center gap-1.5 outline-none px-2.5 rounded-md text-[11px] transition-all'

/** 服务端分页大小（与 refreshRegistry 的 pageSize 对齐） */
const PAGE_SIZE = 20

/** 骨架屏占位卡宽度预设：名称/描述行逐卡抖动，避免整屏占位一模一样 */
const SKELS = [
  { n: '44%', d: '88%' },
  { n: '58%', d: '72%' },
  { n: '36%', d: '94%' },
  { n: '50%', d: '64%' },
  { n: '42%', d: '80%' },
  { n: '62%', d: '86%' },
  { n: '38%', d: '70%' },
  { n: '54%', d: '92%' },
  { n: '46%', d: '58%' },
  { n: '40%', d: '78%' },
  { n: '56%', d: '84%' },
  { n: '34%', d: '66%' }
]

const ALL_SOURCES: RegistrySource = {
  id: 'all',
  name: '全部订阅源',
  desc: '聚合所有已启用的源',
  enabled: true
}

/** 动作按钮状态：冲突 > 更新 > 已装 > 安装，顺序不可反 */
function actionOf(e: StoreExt): {
  kind: StoreActionKind
  label: string
  icon: string
  cls: string
} {
  if (e.conflict)
    return { kind: 'conflict', label: '覆盖安装', icon: 'i-download', cls: 'ext-btn danger' }
  if (e.hasUpdate)
    return { kind: 'update', label: '立即更新', icon: 'i-download', cls: 'ext-btn warn' }
  if (e.installed)
    return { kind: 'installed', label: '重新安装', icon: 'i-refresh', cls: 'ext-btn' }
  return { kind: 'install', label: '安装', icon: 'i-download', cls: 'ext-btn primary' }
}

function toUiSource(source: ApiRegistrySource): RegistrySource {
  return {
    id: source.url,
    name: source.name,
    desc: source.token ? '私有订阅源' : '公开订阅源',
    url: source.url,
    enabled: source.enabled,
    token: source.token,
    tokenTail: source.token ? source.token.slice(-4) : undefined,
    match: source.name
  }
}

/**
 * 扩展商店：列表走 `/jsplugins/registry/refresh` 真分页，订阅源走
 * `/settings/plugin-registries`，安装走 `/jsplugins/registry/install`（冲突需确认后覆盖）。
 * 不再有本地 mock 数组与假延时：加载态由真实请求驱动，warnings 也照实展示。
 */
export function ExtensionsStore({ onBack }: { onBack: () => void }) {
  const client = useAuth((s) => s.client)
  const patchSettings = useSettings((s) => s.patch)
  const githubEnabled = useSettings((s) => s.settings.githubDiscovery.enabled)
  const [githubToken, setGithubToken] = useState('')
  const [githubProxy, setGithubProxyValue] = useState('')
  const [entries, setEntries] = useState<StoreExt[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [warnings, setWarnings] = useState<string[]>([])
  const [keyword, setKeyword] = useState('')
  const [search, setSearch] = useState('')
  const [source, setSource] = useState(0)
  const [sources, setSources] = useState<RegistrySource[]>([ALL_SOURCES])
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [installingId, setInstallingId] = useState<string | null>(null)
  const [detailId, setDetailId] = useState<string | null>(null)
  const [srcModal, setSrcModal] = useState(false)
  const reqRef = useRef(0)

  const activeSource = sources[Math.min(source, sources.length - 1)] ?? ALL_SOURCES
  const sourceOpts: SelectOption[] = sources.map((s) => ({
    value: sources.indexOf(s),
    label: s.enabled ? s.name : `${s.name}（已停用）`,
    desc: s.desc
  }))
  const sourceUrl = activeSource.id === 'all' ? '' : (activeSource.url ?? '')
  const sourceToken = activeSource.token ?? ''

  /** 拉取一页。append=false 先清空（搜索/换源/刷新），append=true 追加下一页 */
  const loadPage = useCallback(
    async (target: number, append = false, force = false) => {
      const api = useAuth.getState().client
      if (!api) {
        setError('尚未连接服务器')
        setLoading(false)
        return
      }
      const token = ++reqRef.current
      if (append) setLoadingMore(true)
      else setLoading(true)
      setError(null)
      try {
        const res = await refreshRegistry(api, {
          page: target,
          pageSize: PAGE_SIZE,
          search,
          sourceUrl,
          sourceToken,
          force
        })
        if (token !== reqRef.current) return
        const mapped = res.plugins.map(registryToStoreExt)
        setEntries((prev) => (append ? [...prev, ...mapped] : mapped))
        setTotal(res.total)
        setPage(res.page)
        setWarnings(res.warnings)
      } catch (e: unknown) {
        if (token !== reqRef.current) return
        setError(e instanceof Error ? e.message : '商店列表加载失败')
      } finally {
        if (token === reqRef.current) {
          setLoading(false)
          setLoadingMore(false)
        }
      }
    },
    [search, sourceUrl, sourceToken]
  )

  // GitHub 发现的凭据在服务端、开关在本机设置：Token 不回填到界面，只留末尾四位给弹窗显示
  useEffect(() => {
    if (!client) {
      setGithubToken('')
      setGithubProxyValue('')
      return
    }
    let alive = true
    Promise.all([getGithubDiscoveryToken(client), getGithubProxy(client)])
      .then(([token, proxy]) => {
        if (alive) {
          setGithubToken(token)
          setGithubProxyValue(proxy)
        }
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [client])

  // 订阅源（真设置项）。切换账号时重读，URL 本身就是身份
  useEffect(() => {
    if (!client) {
      setSources([ALL_SOURCES])
      return
    }
    let alive = true
    getPluginRegistries(client)
      .then((list) => {
        if (alive) setSources([ALL_SOURCES, ...list.map(toUiSource)])
      })
      .catch(() => {
        if (alive) setSources([ALL_SOURCES])
      })
    return () => {
      alive = false
    }
  }, [client])

  // 输入防抖：后端接收 search 参数，不再前端过滤本地数组
  useEffect(() => {
    const t = setTimeout(() => setSearch(keyword.trim()), 300)
    return () => clearTimeout(t)
  }, [keyword])

  // 关键词 / 订阅源变化 → 回到第一页重拉
  useEffect(() => {
    void loadPage(1)
  }, [client, source, search, loadPage])

  const hasMore = entries.length < total
  const sentinelRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = sentinelRef.current
    if (!el || !hasMore || loading || loadingMore) return
    const io = new IntersectionObserver(
      (es) => {
        if (es.some((e) => e.isIntersecting)) void loadPage(page + 1, true)
      },
      { rootMargin: '0px 0px 200px 0px' }
    )
    io.observe(el)
    return () => io.disconnect()
  }, [hasMore, loading, loadingMore, page, loadPage])

  const doInstall = async (e: StoreExt) => {
    const api = useAuth.getState().client
    if (!api || installingId) return
    if (e.conflict) {
      const ok = await confirmDialog({
        title: `覆盖安装「${e.name}」`,
        message: `本机已由「${e.conflictWith}」占用同一入口，覆盖后会被替换。`,
        confirmLabel: '覆盖安装',
        danger: true
      })
      if (!ok) return
    }
    setInstallingId(e.id)
    try {
      await installFromRegistry(api, {
        downloadUrl: e.downloadUrl ?? '',
        sourceUrl: e.sourceUrl || sourceUrl,
        overwrite: e.conflict
      })
      toast(`已安装「${e.name}」`, 'success')
      await usePlugins.getState().load()
      await loadPage(1, false, true)
    } catch (err: unknown) {
      toast('安装失败', 'error', err instanceof Error ? err.message : undefined)
    } finally {
      setInstallingId(null)
    }
  }

  /** 商店条目 → 详情弹窗数据：ExtDetailModal 吃 InstalledExt 形状 */
  const toDetail = (e: StoreExt): InstalledExt => ({
    id: e.id,
    name: e.name,
    version: e.version,
    author: e.author,
    desc: e.desc,
    entryPath: e.entryPath,
    status: 'active',
    tone: e.tone ?? toneOf(e.entryPath),
    source: e.source,
    homepage: e.homepage,
    permissions: [],
    update: e.hasUpdate ? e.version : undefined
  })
  const detail = entries.find((e) => e.id === detailId) ?? null
  // 详情弹窗复用卡片那套动作口径（冲突 > 更新 > 已装 > 安装），避免两处按钮行为分叉
  const detailAction = detail ? actionOf(detail) : null

  /** 保存订阅源：URL 源整表 PUT（URL 变化即换源），GitHub 发现另写本地开关 + 服务端凭据 */
  const saveSources = async (
    next: RegistrySource[],
    github: GithubSourceDraft
  ): Promise<boolean> => {
    const api = useAuth.getState().client
    if (!api) return false
    const prevUrl = activeSource.id === 'all' ? '' : activeSource.url
    try {
      const saved = await updatePluginRegistries(
        api,
        next
          .filter((s) => s.id !== 'all' && !s.special)
          .map((s) => ({
            url: s.url ?? '',
            name: s.name,
            enabled: s.enabled,
            token: s.token ?? ''
          }))
      )
      if (github.enabled !== githubEnabled) {
        await patchSettings({ githubDiscovery: { enabled: github.enabled } })
      }
      if (github.clearToken || github.token) {
        setGithubToken(await setGithubDiscoveryToken(api, github.token))
      }
      if (github.proxy != null && github.proxy !== githubProxy) {
        await setGithubProxy(api, github.proxy)
        setGithubProxyValue(github.proxy)
      }
      const ui = [ALL_SOURCES, ...saved.map(toUiSource)]
      setSources(ui)
      const idx = ui.findIndex((s) => (s.id === 'all' ? !prevUrl : s.url === prevUrl))
      setSource(idx >= 0 ? idx : 0)
      toast('订阅源已保存', 'success')
      return true
    } catch (err: unknown) {
      toast('订阅源保存失败', 'error', err instanceof Error ? err.message : undefined)
      return false
    }
  }

  const reload = () => void loadPage(1, false, true)

  return (
    <div className="flex flex-1 flex-col gap-3 mt-3">
      <div className="flex flex-none items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Tooltip content="返回扩展管理">
            <button
              className="ext-icobtn border-line border-solid border grid h-8 w-8 place-items-center rounded-md"
              onClick={onBack}
            >
              <Icon name="i-back" />
            </button>
          </Tooltip>
          <div>
            <div className="text-ink text-[16px] font-bold tracking-[.2px]">扩展商店</div>
            <div className="text-ink-3 mt-0.5 text-[11px]">
              {loading
                ? `正在从 ${activeSource.name} 读取扩展…`
                : `安装与更新都在服务端完成 · ${activeSource.name} · 共 ${total} 个`}
            </div>
          </div>
        </div>
        <div className="flex flex-none gap-1.5">
          <Tooltip content="重新读取商店列表">
            <button className="ext-btn" disabled={loading} onClick={reload}>
              <Icon name="i-refresh" />
              刷新
            </button>
          </Tooltip>
          <Tooltip content="管理商店订阅源">
            <button className="ext-btn" onClick={() => setSrcModal(true)}>
              <Icon name="i-gear" />
              订阅源
            </button>
          </Tooltip>
        </div>
      </div>

      <div className="flex flex-none items-center gap-2">
        <div className={`${SEARCH} flex-1`}>
          <Icon name="i-search" className="text-ink-3" />
          <input
            className="bg-transparent border-0 flex-1 min-w-0 outline-none placeholder:text-ink-3 text-ink"
            type="search"
            placeholder="搜索扩展…"
            value={keyword}
            onChange={(ev) => setKeyword(ev.target.value)}
          />
        </div>
        <Select
          value={source}
          options={sourceOpts}
          onChange={(v) => setSource(v)}
          label="筛选订阅源"
        />
      </div>

      {warnings.length ? (
        <div className="text-danger text-[10px]" role="status">
          {warnings.join('；')}
        </div>
      ) : null}
      {error ? (
        <div className="text-ink-3 flex flex-1 flex-col items-center justify-center gap-1.5 text-center">
          <Icon name="i-alert" className="text-danger h-6 w-6" />
          <div className="text-[11.5px]">商店加载失败</div>
          <div className="text-[10.5px]">{error}</div>
          <button className="ext-btn mt-1" onClick={reload}>
            重试
          </button>
        </div>
      ) : loading ? (
        <div className="ext-grid flex-1 content-start pb-1" aria-hidden>
          {SKELS.map((w, i) => (
            <div className="ext-card ext-skel" key={i}>
              <div className="ext-card-top">
                <div className="ext-skel-b h-[30px] w-[30px] rounded-[7px]" />
                <div className="ext-skel-b h-[11px]" style={{ width: w.n }} />
                <div className="ext-skel-b h-[10px] w-[30px] flex-none" />
              </div>
              <div className="ext-skel-b h-[10px] w-full" />
              <div className="ext-skel-b h-[10px]" style={{ width: w.d }} />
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
          <Icon name="i-store" className="text-ink-3 h-6 w-6" />
          <div className="text-[11.5px]">{keyword ? '没有匹配的扩展' : '商店里还没有扩展'}</div>
          <div className="text-[10.5px]">
            {keyword
              ? '换个关键词试试，也可以按入口名搜（如 miot）'
              : '点右上角「订阅源」添加一个源'}
          </div>
        </div>
      ) : (
        <div className="ext-grid flex-1 content-start pb-1">
          {entries.map((e) => {
            const act = actionOf(e)
            return (
              <div
                className="ext-card"
                key={e.id}
                onClick={(ev) => {
                  if ((ev.target as HTMLElement).closest('button, a')) return
                  setDetailId(e.id)
                }}
              >
                <div className="ext-card-top">
                  <span className={`ext-av ${e.tone ?? toneOf(e.entryPath)}`}>
                    {e.name.slice(0, 1)}
                    {e.icon ? (
                      <img
                        alt=""
                        className="absolute inset-0 h-full w-full rounded-[inherit] object-cover"
                        src={e.icon}
                        onError={(ev) => {
                          ev.currentTarget.style.display = 'none'
                        }}
                      />
                    ) : null}
                  </span>
                  <Tooltip content={e.name}>
                    <span className="ext-card-name">{e.name}</span>
                  </Tooltip>
                  <span className="ext-card-ver">v{e.version}</span>
                  <button
                    className={act.cls}
                    disabled={installingId === e.id}
                    onClick={() => void doInstall(e)}
                  >
                    <Icon name={act.icon} />
                    {installingId === e.id ? '安装中…' : act.label}
                  </button>
                </div>
                <p className="ext-card-desc">{e.desc || '暂无描述'}</p>
                <div className="ext-card-tags">
                  <span className="ext-badge">{e.source}</span>
                  {e.permissions?.length ? (
                    <Tooltip
                      content={e.permissions
                        .map((p) => (permDesc[p] ? `${p}（${permDesc[p]}）` : p))
                        .join('\n')}
                    >
                      <span className="ext-badge perm">权限 {e.permissions.length}</span>
                    </Tooltip>
                  ) : null}
                  {e.hasUpdate ? <span className="ext-badge accent">有新版本</span> : null}
                  {e.conflict ? <span className="ext-badge danger">入口冲突</span> : null}
                </div>
                {e.conflict && e.conflictWith ? (
                  <div className="text-danger text-[9.5px]">已被 {e.conflictWith} 占用</div>
                ) : null}
                <div className="ext-card-foot">
                  <span className="truncate">{e.author}</span>
                  {e.homepage ? (
                    <a className="link" href={e.homepage} target="_blank" rel="noreferrer">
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
              已加载全部 {total} 个
            </div>
          ) : null}
          {loadingMore ? (
            <div className="text-ink-3 col-span-full pb-2.5 pt-1 text-center text-[10.5px]">
              正在加载下一页…
            </div>
          ) : null}
        </div>
      )}

      {detail && detailAction ? (
        <ExtDetailModal
          ext={toDetail(detail)}
          onClose={() => setDetailId(null)}
          actions={
            <button
              className={detailAction.cls}
              disabled={installingId === detail.id}
              onClick={() => void doInstall(detail)}
            >
              <Icon name={detailAction.icon} />
              {installingId === detail.id ? '安装中…' : detailAction.label}
            </button>
          }
        />
      ) : null}
      {srcModal ? (
        <RegistrySourcesModal
          sources={sources}
          github={{
            enabled: githubEnabled,
            tokenTail: githubToken ? githubToken.slice(-4) : undefined,
            proxy: githubProxy
          }}
          onSave={saveSources}
          onClose={() => setSrcModal(false)}
        />
      ) : null}
    </div>
  )
}
