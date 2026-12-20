import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from './ui/Icon'
import { ExtIcon } from './ui/ExtIcon'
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
import { updateBeatInstalled } from '@/lib/plugin-updates'
import { discoveryToStoreExt, registryToStoreExt } from '@/lib/plugin-view'
import { DISCOVERY_FAILURE_TEXT, discoveryNote } from '@/lib/github-view'
import { mergeStoreEntries } from '@/lib/store-merge'
import { GITHUB_DISCOVERY_NAME } from '@shared/ipc'
import {
  discoveryInstallState,
  discoveryRowKey,
  matchesDiscoveryCardKeyword,
  matchesDiscoveryKeyword,
  rankDiscoveryPlugins,
  type GithubDiscoveryPlugin
} from '@shared/github-discovery'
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
import { useGithubDiscovery } from '@/state/useGithubDiscovery'
import { usePluginUpdates } from '@/state/usePluginUpdates'
import { usePlugins } from '@/state/usePlugins'
import { useSettings } from '@/state/useSettings'
import { toast } from '@/state/useToasts'
import { confirmDialog } from '@/state/useConfirm'

const SEARCH =
  'ext-search [&_.icon]:h-3 [&_.icon]:w-3 bg-surface border-line border-solid border flex h-[26px] items-center gap-1.5 outline-none px-2.5 rounded-md text-ui transition-all'

/** 服务端分页大小（与 refreshRegistry / GitHub 每页核对数对齐） */
const PAGE_SIZE = 20
const GITHUB_SOURCE_ID = 'github'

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

/** GitHub 发现是来源下拉里的第三类东西：不是订阅源，不发往 /jsplugins/registry/* */
const GITHUB_SOURCE: RegistrySource = {
  id: GITHUB_SOURCE_ID,
  name: GITHUB_DISCOVERY_NAME,
  desc: '按 topic 搜 GitHub 上的社区插件',
  enabled: true,
  special: 'github'
}

/** 后端的 has_update 复核一道：远端不比本机已装版本新（同版本 / 更旧）不算更新 */
const updateAvailable = (e: StoreExt) => updateBeatInstalled(e.version, e.installedVersion ?? '')

/** 动作按钮状态：不兼容 > 冲突 > 更新 > 已装 > 安装，顺序不可反 */
function actionOf(e: StoreExt): {
  kind: StoreActionKind
  label: string
  icon: string
  cls: string
} {
  if (e.incompatible)
    return { kind: 'blocked', label: '版本不兼容', icon: 'i-alert', cls: 'ext-btn' }
  if (e.conflict)
    return { kind: 'conflict', label: '覆盖安装', icon: 'i-download', cls: 'ext-btn danger' }
  if (e.hasUpdate && updateAvailable(e))
    return { kind: 'update', label: '立即更新', icon: 'i-download', cls: 'ext-btn warn' }
  if (e.installed)
    return { kind: 'installed', label: '重新安装', icon: 'i-refresh', cls: 'ext-btn' }
  return { kind: 'install', label: '安装', icon: 'i-download', cls: 'ext-btn primary' }
}

/**
 * 统一卡片：订阅源条目与 GitHub 发现条目走同一份 JSX，只有专有字段条件渲染。
 * 详情页与安装也从这一层共用同一个 StoreExt，保证两种来源的操作口径不漂移。
 */
function StoreCard({
  e,
  installing,
  onInstall,
  onOpen
}: {
  e: StoreExt
  installing: boolean
  onInstall: (e: StoreExt) => void
  onOpen: (id: string) => void
}) {
  const act = actionOf(e)
  return (
    <div
      className="ext-card"
      onClick={(ev) => {
        if ((ev.target as HTMLElement).closest('button, a')) return
        onOpen(e.id)
      }}
    >
      <div className="ext-card-top">
        <ExtIcon icon={e.icon} source="store" name={e.name} tone={e.tone ?? toneOf(e.entryPath)} />
        <div className="ext-card-title">
          <Tooltip content={e.name}>
            <span className="ext-card-name">{e.name}</span>
          </Tooltip>
          <span className="ext-card-ver">v{e.version}</span>
        </div>
        <button
          className={act.cls}
          disabled={installing || act.kind === 'blocked'}
          onClick={() => onInstall(e)}
        >
          <Icon name={act.icon} />
          {installing ? '安装中…' : act.label}
        </button>
      </div>
      <p className="ext-card-desc">{e.desc || '暂无描述'}</p>
      <div className="ext-card-tags">
        <span className={`ext-badge${e.sourceKind === 'github' ? ' accent' : ''}`}>{e.source}</span>
        {e.stars != null ? (
          <Tooltip content="GitHub Stars">
            <span className="ext-badge star">
              <Icon name="i-star" className="h-[9px] w-[9px]" />
              {e.stars}
            </span>
          </Tooltip>
        ) : null}
        {e.permissions?.length ? (
          <Tooltip
            content={e.permissions
              .map((p) => (permDesc[p] ? `${p}（${permDesc[p]}）` : p))
              .join('\n')}
          >
            <span className="ext-badge perm">权限 {e.permissions.length}</span>
          </Tooltip>
        ) : null}
        {e.hasUpdate && updateAvailable(e) ? (
          <span className="ext-badge accent">有新版本</span>
        ) : null}
        {e.conflict ? <span className="ext-badge danger">入口冲突</span> : null}
        {e.incompatible ? <span className="ext-badge danger">宿主版本过低</span> : null}
      </div>
      {e.conflict && e.conflictWith ? (
        <div className="text-danger text-micro">已被 {e.conflictWith} 占用</div>
      ) : null}
      <div className="ext-card-foot">
        <span className="truncate">{[e.author, e.repository].filter(Boolean).join(' · ')}</span>
        {e.homepage && e.homepage !== e.releaseUrl ? (
          <a
            className="link"
            href={e.homepage}
            target="_blank"
            rel="noreferrer"
            onClick={(ev) => ev.stopPropagation()}
          >
            主页
          </a>
        ) : null}
        {e.releaseUrl ? (
          <a
            className="link"
            href={e.releaseUrl}
            target="_blank"
            rel="noreferrer"
            onClick={(ev) => ev.stopPropagation()}
          >
            发布
          </a>
        ) : null}
      </div>
    </div>
  )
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
 * 扩展商店：订阅源走 `/jsplugins/registry/refresh`，GitHub 发现走主进程
 * `github:discover`（逐仓库核对清单与 release），两条共用同一份卡片、详情与安装。
 * 安装统一走 `/jsplugins/registry/install`（冲突需确认后覆盖），没有本地 mock。
 */
export function ExtensionsStore({ onBack }: { onBack: () => void }) {
  const client = useAuth((s) => s.client)
  const backendVersion = useAuth((s) => s.backendVersion)
  const installed = usePlugins((s) => s.plugins)
  const patchSettings = useSettings((s) => s.patch)
  const githubEnabled = useSettings((s) => s.settings.githubDiscovery.enabled)
  const githubInstalls = useSettings((s) => s.settings.githubInstalls)
  const { discover: discoverGithub } = useGithubDiscovery()
  const {
    discover: discoverGithubSide,
    loading: sideLoading,
    failure: sideFailure
  } = useGithubDiscovery()

  const [githubToken, setGithubToken] = useState('')
  const [githubProxy, setGithubProxyValue] = useState('')
  const [githubNote, setGithubNote] = useState('')
  /** 已核对过的 GitHub 条目（原始模型）：无关键词浏览建立，搜索时在本地按清单身份再比一遍。
   *  GitHub 的仓库搜索只认仓库名/描述/README，认不出清单里的插件名 —— 没有这份集合，
   *  照卡片上的名字搜就一个都搜不到。 */
  const [knownGithub, setKnownGithub] = useState<GithubDiscoveryPlugin[]>([])
  /** 订阅源那一半的分页列表。GitHub 结果单独存，合并只在渲染时算 —— 这样翻页不会把
   *  GitHub 那一截顶到第二页中间，它始终是整个列表的末尾 */
  const [registryEntries, setRegistryEntries] = useState<StoreExt[]>([])
  /** registryEntries 的镜像：分页追加时用它算 hasMore，避免把 registryEntries.length 塞进
   *  loadPage 依赖造成「加载 → 回调变 → 回到第一页重拉」的死循环 */
  const entriesRef = useRef<StoreExt[]>([])
  const [registryTotal, setRegistryTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [warnings, setWarnings] = useState<string[]>([])
  const [keyword, setKeyword] = useState('')
  const [search, setSearch] = useState('')
  const [sourceId, setSourceId] = useState('all')
  const [sources, setSources] = useState<RegistrySource[]>([ALL_SOURCES])
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [installingId, setInstallingId] = useState<string | null>(null)
  const [detailId, setDetailId] = useState<string | null>(null)
  const [srcModal, setSrcModal] = useState(false)
  const reqRef = useRef(0)

  const sourceList = useMemo(
    () => [ALL_SOURCES, GITHUB_SOURCE, ...sources.filter((s) => s.id !== 'all')],
    [sources]
  )
  const activeSource = sourceList.find((s) => s.id === sourceId) ?? ALL_SOURCES
  const sourceOpts: SelectOption<string>[] = sourceList.map((s) => ({
    value: s.id,
    label:
      s.id === GITHUB_SOURCE_ID && !githubEnabled
        ? `${s.name}（已停用）`
        : s.enabled
          ? s.name
          : `${s.name}（已停用）`,
    desc: s.desc
  }))
  const isGithub = sourceId === GITHUB_SOURCE_ID
  const isAll = sourceId === 'all'
  const sourceUrl = isGithub || isAll ? '' : (activeSource.url ?? '')
  const sourceToken = isGithub || isAll ? '' : (activeSource.token ?? '')

  /** 核对过的发现条目 → 卡片。'card' 用于复核 GitHub 自己搜出来的那批（按卡片上写着的字，
   *  去掉只在 README 里提到关键词的仓库）；'identity' 用于本地已知集合，只比插件名 /
   *  入口 / 作者 / owner-repo —— 描述是一整段话，拿它搜已知集合几乎什么都能命中。 */
  const toStoreRows = useCallback(
    (
      plugins: readonly GithubDiscoveryPlugin[],
      term: string,
      match: 'card' | 'identity'
    ): StoreExt[] =>
      rankDiscoveryPlugins(plugins, term)
        .filter((plugin) => {
          if (!term) return true
          return match === 'card'
            ? matchesDiscoveryCardKeyword(plugin, term)
            : matchesDiscoveryKeyword(plugin, term)
        })
        .map((plugin) =>
          discoveryToStoreExt(
            plugin,
            discoveryInstallState({
              plugin,
              installed,
              hostVersion: backendVersion ?? '',
              installs: githubInstalls
            })
          )
        ),
    [installed, backendVersion, githubInstalls]
  )

  /** 「全部订阅源」里的 GitHub 那一截：无关键词 = 浏览已知第一页；有关键词 = 在已知集合
   *  里按清单身份本地匹配。GitHub 那边搜到的新条目由旁路请求补进 knownGithub。 */
  const githubMatches = useMemo(
    () => (isAll ? toStoreRows(knownGithub, search, search ? 'identity' : 'card') : []),
    [isAll, search, knownGithub, toStoreRows]
  )

  /** 两处来源并成一个列表：订阅源按后端原序在前，GitHub 去重后接在末尾 */
  const { entries, githubCount } = useMemo(
    () => mergeStoreEntries(registryEntries, githubMatches),
    [registryEntries, githubMatches]
  )
  const total = registryTotal + githubCount

  /*
   * 商店已经算好的 has_update 回填管理页那张共享表：GitHub 发现不在管理页主动全量扫
   * （一页就是几十个请求），逛过商店就够了。这里是**并入**而非整档替换 —— 商店分页加载，
   * 此刻只看到第一页，不能把管理页全量扫出来的其它更新抹掉。
   */
  useEffect(() => {
    if (loading || !client || entries.length === 0) return
    usePluginUpdates.getState().applyStoreRows(entries, usePlugins.getState().plugins, githubProxy)
  }, [entries, loading, client, githubProxy])

  /** 拉取一页。append=false 先清空（搜索/换源/刷新），append=true 追加下一页 */
  const loadPage = useCallback(
    async (target: number, append = false, force = false) => {
      const api = useAuth.getState().client
      if (!api) {
        setError('尚未连接服务器')
        setLoading(false)
        return
      }
      const req = ++reqRef.current
      if (append) setLoadingMore(true)
      else setLoading(true)
      setError(null)
      try {
        if (isGithub) {
          const res = await discoverGithub({
            page: target,
            search,
            proxy: githubProxy,
            token: githubToken,
            force
          })
          if (req !== reqRef.current) return
          if (!res.ok) {
            setError(res.message)
            setRegistryEntries([])
            entriesRef.current = []
            setRegistryTotal(0)
            setHasMore(false)
            setGithubNote('')
            return
          }
          const rows = toStoreRows(res.page.plugins, search, 'card')
          const next = append ? [...entriesRef.current, ...rows] : rows
          entriesRef.current = next
          setRegistryEntries(next)
          setRegistryTotal(res.page.total)
          setPage(target)
          // GitHub 一页可能被校验过滤成空；这时不自动翻下一页，免得连翻几页空结果
          setHasMore(res.page.nextPage != null && rows.length > 0)
          setWarnings([])
          setGithubNote(discoveryNote(res.page))
        } else {
          const res = await refreshRegistry(api, {
            page: target,
            pageSize: PAGE_SIZE,
            search,
            sourceUrl,
            sourceToken,
            force
          })
          if (req !== reqRef.current) return
          const mapped = res.plugins.map(registryToStoreExt)
          const next = append ? [...entriesRef.current, ...mapped] : mapped
          entriesRef.current = next
          setRegistryEntries(next)
          setRegistryTotal(res.total)
          setPage(res.page)
          setHasMore(next.length < res.total)
          setWarnings(res.warnings)
          setGithubNote('')
        }
      } catch (e: unknown) {
        if (req !== reqRef.current) return
        setError(e instanceof Error ? e.message : '商店列表加载失败')
      } finally {
        if (req === reqRef.current) {
          setLoading(false)
          setLoadingMore(false)
        }
      }
    },
    [
      search,
      sourceUrl,
      sourceToken,
      isGithub,
      githubProxy,
      githubToken,
      discoverGithub,
      toStoreRows
    ]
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

  // 输入防抖：订阅源那一半由后端按 search 过滤，发现那一半再本地复核卡片上的字
  useEffect(() => {
    const t = setTimeout(() => setSearch(keyword.trim()), 300)
    return () => clearTimeout(t)
  }, [keyword])

  // 关键词 / 订阅源变化 → 回到第一页重拉
  useEffect(() => {
    void loadPage(1)
  }, [client, sourceId, search, loadPage])

  // 「全部订阅源」无论有没有关键词都要问 GitHub：把核对过的条目累积进已知集合，
  // 搜索时就能在本地按**清单里的插件名 / 入口 / 作者 / owner-repo**再匹配一遍 ——
  // GitHub 的仓库搜索只认仓库名/描述/README，照卡片上的名字搜它一句都匹配不上。
  // 请求失败不清空已知集合：本地命中照样能出现在结果里（匿名限流时尤其重要）。
  // 被订阅源开关关掉时这一档不参与聚合（单独选中「GitHub 发现」仍可看）。
  useEffect(() => {
    if (!isAll || !client || !githubEnabled) {
      setKnownGithub([])
      return
    }
    let alive = true
    discoverGithubSide({
      page: 1,
      search,
      proxy: githubProxy,
      token: githubToken,
      force: false
    }).then((res) => {
      if (!alive || !res.ok) return
      const fresh = rankDiscoveryPlugins(res.page.plugins, search)
      setKnownGithub((prev) => {
        const seen = new Set(prev.map(discoveryRowKey))
        return [...prev, ...fresh.filter((p) => !seen.has(discoveryRowKey(p)))]
      })
    })
    return () => {
      alive = false
    }
  }, [isAll, search, client, githubEnabled, githubProxy, githubToken, discoverGithubSide])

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
    const fromGithub = e.sourceKind === 'github'
    setInstallingId(e.id)
    try {
      await installFromRegistry(api, {
        downloadUrl: e.downloadUrl ?? '',
        // GitHub release 是公开资产：source_url 必须留空，否则后端会按私有源去查 token
        sourceUrl: fromGithub ? '' : e.sourceUrl || sourceUrl,
        githubProxy: fromGithub ? githubProxy : undefined,
        overwrite: e.conflict
      })
      if (fromGithub && e.githubRepoId != null) {
        // 装上的包里多半没有 download_url / updateUrl，这条记录是下次认出同源的唯一凭据
        await patchSettings({
          githubInstalls: {
            ...githubInstalls,
            [e.entryPath]: { repositoryId: e.githubRepoId, version: e.version }
          }
        })
      }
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
    source: e.repository ? `${e.source} · ${e.repository}` : e.source,
    homepage: e.homepage || e.releaseUrl,
    permissions: e.permissions ?? [],
    minHostVersion: e.minHostVersion,
    update: e.hasUpdate && updateAvailable(e) ? e.version : undefined
  })
  const detail = entries.find((e) => e.id === detailId) ?? null
  // 详情弹窗复用卡片那套动作口径（不兼容 > 冲突 > 更新 > 已装 > 安装），避免两处按钮行为分叉
  const detailAction = detail ? actionOf(detail) : null

  /** 保存订阅源：URL 源整表 PUT（URL 变化即换源），GitHub 发现另写本地开关 + 服务端凭据 */
  const saveSources = async (
    next: RegistrySource[],
    github: GithubSourceDraft
  ): Promise<boolean> => {
    const api = useAuth.getState().client
    if (!api) return false
    const prevId = sourceId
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
      const stillThere =
        prevId === 'all' || prevId === GITHUB_SOURCE_ID || ui.some((s) => s.id === prevId)
      setSourceId(stillThere ? prevId : 'all')
      toast('订阅源已保存', 'success')
      return true
    } catch (err: unknown) {
      toast('订阅源保存失败', 'error', err instanceof Error ? err.message : undefined)
      return false
    }
  }

  const reload = () => void loadPage(1, false, true)
  const card = (e: StoreExt) => (
    <StoreCard
      key={e.id}
      e={e}
      installing={installingId === e.id}
      onInstall={(item) => void doInstall(item)}
      onOpen={setDetailId}
    />
  )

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
            <div className="text-ink text-head font-bold tracking-[.2px]">扩展商店</div>
            <div className="text-ink-3 mt-0.5 text-ui">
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
        <Select value={sourceId} options={sourceOpts} onChange={setSourceId} label="筛选订阅源" />
      </div>

      {warnings.length ? (
        <div className="text-danger text-label" role="status">
          {warnings.join('；')}
        </div>
      ) : null}
      {githubNote ? (
        <div className="text-ink-3 text-label" role="status">
          {githubNote}
        </div>
      ) : null}
      {githubCount > 0 ? (
        <Tooltip content="按「入口 + 名称」与订阅源结果去重：重复的保留订阅源那条，其余接在列表末尾">
          <div className="text-ink-3 w-fit text-label" role="status">
            已合并 GitHub 发现 {githubCount} 个（已去重，列在末尾）
          </div>
        </Tooltip>
      ) : null}
      {isAll && sideLoading ? (
        <div className="text-ink-3 text-label" role="status">
          正在读取 GitHub 发现…
        </div>
      ) : null}
      {isAll && sideFailure ? (
        <div className="text-ink-3 text-label" role="status">
          GitHub 发现未能并入：{DISCOVERY_FAILURE_TEXT[sideFailure]}
        </div>
      ) : null}
      {error ? (
        <div className="text-ink-3 flex flex-1 flex-col items-center justify-center gap-1.5 text-center">
          <Icon name="i-alert" className="text-danger h-6 w-6" />
          <div className="text-ui">商店加载失败</div>
          <div className="text-label">{error}</div>
          <button className="ext-btn mt-1" onClick={reload}>
            重试
          </button>
        </div>
      ) : loading ? (
        <div className="ext-grid flex-1 content-start pb-1" aria-hidden>
          {SKELS.map((w, i) => (
            <div className="ext-card ext-skel" key={i}>
              <div className="ext-card-top">
                <div className="ext-skel-b h-[30px] w-[30px] rounded-ctl" />
                <div className="ext-card-title">
                  <div className="ext-skel-b h-[11px]" style={{ width: w.n }} />
                  <div className="ext-skel-b h-[10px] w-[30px]" />
                </div>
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
          <div className="text-ui">
            {keyword
              ? isGithub
                ? 'GitHub 上没有匹配的插件'
                : '没有匹配的扩展'
              : '商店里还没有扩展'}
          </div>
          <div className="text-label">
            {keyword
              ? isGithub
                ? '换个关键词，或在「订阅源」里检查 Token / 代理'
                : '换个关键词试试，也可以按入口名搜（如 miot）'
              : '点右上角「订阅源」添加一个源'}
          </div>
        </div>
      ) : (
        <div className="ext-grid flex-1 content-start pb-1">
          {entries.map(card)}
          {hasMore ? (
            <div ref={sentinelRef} className="col-span-full h-px" />
          ) : entries.length > PAGE_SIZE ? (
            <div className="text-ink-3 col-span-full pb-2.5 pt-1 text-center text-label">
              已加载全部 {total} 个
            </div>
          ) : null}
          {loadingMore ? (
            <div className="text-ink-3 col-span-full pb-2.5 pt-1 text-center text-label">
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
              disabled={installingId === detail.id || detailAction.kind === 'blocked'}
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
