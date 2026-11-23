import { useEffect, useRef, useState } from 'react'
import { Icon } from './ui/Icon'
import { Select, type SelectOption } from './ui/Select'
import { ExtDetailModal } from './ExtDetailModal'
import { RegistrySourcesModal } from './RegistrySourcesModal'
import { Tooltip } from './ui/Tooltip'
import {
  permDesc,
  registrySources,
  storeExts,
  toneOf,
  type InstalledExt,
  type RegistrySource,
  type StoreActionKind,
  type StoreExt
} from '@/lib/extensions'

const SEARCH =
  'ext-search [&_.icon]:h-3 [&_.icon]:w-3 bg-surface border-line border-solid border flex h-[26px] items-center gap-1.5 outline-none px-2.5 rounded-md text-[11px] transition-all'

/** 无限滚动每次加载的条数（对齐真实返回 page_size=20） */
const PAGE_SIZE = 20

/** 模拟远端拉取的耗时（mock 数据是同步常量，按真实接口的节奏走一遍加载态） */
const LOAD_DELAY = 700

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

/** 动作按钮状态：三色区分（安装=accent 实底 / 立即更新=琥珀描边 / 重新安装=默认灰）。
 *  档位判定顺序不可反——冲突的条目 installed 是 false，只看 installed 会把它画成「安装」；
 *  冲突是第四档特殊态（红描边「覆盖安装」），优先级压过三态。 */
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

/**
 * 扩展商店：管理页下面的一层（唯一入口在管理页页头右上角，唯一退路是本页页头
 * 左上角的「扩展管理」）。卡片网格走 auto-fill（窄窗一列、宽窗自动三列），动作按钮
 * 三态三色（安装/立即更新/重新安装，冲突条目另有红色「覆盖安装」）；装完就地翻状态、
 * 不整页重算（mock 无远端列表）。进店与「刷新」模拟一次远端拉取，期间渲染骨架屏。
 * 列表无限滚动：底部哨兵进视口（含预载带 rootMargin）就追加 PAGE_SIZE 条；
 * 筛选/换源/改关键词都回到 PAGE_SIZE 重新累积。
 */
export function ExtensionsStore({ onBack }: { onBack: () => void }) {
  const [entries, setEntries] = useState<StoreExt[]>(storeExts)
  const [keyword, setKeyword] = useState('')
  const [source, setSource] = useState(0)
  // 无限滚动：当前已显示条数（筛选变化时重置）
  const [visible, setVisible] = useState(PAGE_SIZE)
  // 详情弹窗当前展示的商店条目 id（点卡片打开；与扩展管理同一个 ExtDetailModal）
  const [detailId, setDetailId] = useState<string | null>(null)
  // 订阅源：管理弹窗里增删改开关，「保存」才落回这里；下拉选项随之派生
  const [sources, setSources] = useState<RegistrySource[]>(registrySources)
  const [srcModal, setSrcModal] = useState(false)
  // 商店加载态：进店与点「刷新」都模拟一次远端拉取，期间列表区渲染骨架屏
  const [loading, setLoading] = useState(true)

  const sourceOpts: SelectOption[] = sources.map((s, i) => ({
    value: i,
    label: s.name,
    desc: s.desc
  }))
  const sel = sources[Math.min(source, sources.length - 1)] ?? sources[0]
  const srcName = sel?.name ?? ''
  // 来源收窄：all 只聚合「启用」的源（停用的源不参与聚合搜索，但单独选中它仍然能看）
  const srcFilter = (e: StoreExt) => {
    if (!sel || sel.id === 'all') {
      const ms = sources.filter((s) => s.enabled && s.match).map((s) => s.match as string)
      return ms.length === 0 || ms.includes(e.source)
    }
    return e.source === sel.match
  }
  // 来源筛选：全部之外按 match 收窄；关键词跨 name/desc/entryPath
  const kw = keyword.trim().toLowerCase()
  const list = entries.filter(
    (e) =>
      srcFilter(e) &&
      (!kw ||
        e.name.toLowerCase().includes(kw) ||
        e.desc.toLowerCase().includes(kw) ||
        e.entryPath.toLowerCase().includes(kw))
  )
  const shown = list.slice(0, visible)
  const hasMore = visible < list.length

  /** 安装/更新/覆盖就地翻状态：mock 里「装」就是把条目落成已装最新 */
  const doInstall = (id: string) =>
    setEntries((prev) =>
      prev.map((e) =>
        e.id === id
          ? {
              ...e,
              installed: true,
              installedVersion: e.version,
              hasUpdate: false,
              conflict: false
            }
          : e
      )
    )

  /** 商店条目 → 详情弹窗数据：ExtDetailModal 吃 InstalledExt 形状，商店条目缺的
   *  运行时字段（status/pinned 等）按中性值补位；有更新则亮「可更新」徽标 */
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
    permissions: e.permissions,
    update: e.hasUpdate ? e.version : undefined
  })
  const detail = entries.find((e) => e.id === detailId) ?? null

  /** 保存订阅源：沿用当前选中的源（按 id 找回下标，源被删了就回到全部） */
  const saveSources = (next: RegistrySource[]) => {
    const prevId = sel?.id
    setSources(next)
    const idx = next.findIndex((s) => s.id === prevId)
    setSource(idx >= 0 ? idx : 0)
    setVisible(PAGE_SIZE)
  }

  /** 刷新：回到第一页并重走一次加载态（骨架屏） */
  const reload = () => {
    setVisible(PAGE_SIZE)
    setLoading(true)
  }

  // 加载态计时：loading 翻 true 就起一次延时，到点收工；卸载时清掉
  useEffect(() => {
    if (!loading) return
    const t = setTimeout(() => setLoading(false), LOAD_DELAY)
    return () => clearTimeout(t)
  }, [loading])

  // 无限滚动：哨兵进视口（预载带 200px）就追加一页。deps 带上 visible——
  // 追加后哨兵可能仍在视口内（新增行不够多时），重建观察器让它立刻再触发，
  // 直到填满视口或列表耗尽；!hasMore 时不挂观察器，天然收敛
  const sentinelRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = sentinelRef.current
    if (!el || !hasMore) return
    const io = new IntersectionObserver(
      (es) => {
        if (es.some((e) => e.isIntersecting)) setVisible((v) => v + PAGE_SIZE)
      },
      { rootMargin: '0px 0px 200px 0px' }
    )
    io.observe(el)
    return () => io.disconnect()
  }, [hasMore, visible, kw, source, sources])

  return (
    <div className="flex flex-1 flex-col gap-3 mt-3">
      {/* 页头：返回钮在最左上角（本页唯一退路，与「进商店」那颗钮对角相望），
          图标形态但保留 32px 点击区与描边，够醒目也够好点；标题跟在后面 */}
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
                ? `正在从 ${srcName} 读取扩展…`
                : `安装与更新都在服务端完成 · ${srcName} · 共 ${list.length} 个`}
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

      {/* 搜索 + 来源：搜什么 + 搜哪儿是同一件事的两半，同一行铺满 */}
      <div className="flex flex-none items-center gap-2">
        <div className={`${SEARCH} flex-1`}>
          <Icon name="i-search" className="text-ink-3" />
          <input
            className="bg-transparent border-0 flex-1 min-w-0 outline-none placeholder:text-ink-3 text-ink"
            type="search"
            placeholder="搜索扩展…"
            value={keyword}
            onChange={(ev) => {
              setKeyword(ev.target.value)
              setVisible(PAGE_SIZE)
            }}
          />
        </div>
        <Select
          value={source}
          options={sourceOpts}
          onChange={(v) => {
            setSource(v)
            setVisible(PAGE_SIZE)
          }}
          label="筛选订阅源"
        />
      </div>

      {/* 加载中：骨架屏占位（aria-hidden 纯装饰，读屏不念）；宽度抖动逐卡不同，
          结构复刻真实卡片的四段布局，加载完无缝换真卡 */}
      {loading ? (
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
      ) : list.length === 0 ? (
        <div className="text-ink-3 flex flex-1 flex-col items-center justify-center gap-1.5 text-center">
          <Icon name="i-store" className="text-ink-3 h-6 w-6" />
          <div className="text-[11.5px]">{kw ? '没有匹配的扩展' : '商店里还没有扩展'}</div>
          <div className="text-[10.5px]">
            {kw ? '换个关键词试试，也可以按入口名搜（如 miot）' : '点右上角「订阅源」添加一个源'}
          </div>
        </div>
      ) : (
        <div className="ext-grid flex-1 content-start pb-1">
          {shown.map((e) => {
            const act = actionOf(e)
            return (
              <div
                className="ext-card"
                key={e.id}
                // 点卡片开详情（与管理页点行同一行为）；卡内控件（动作钮/主页链接）
                // 自己消费点击，closest 排除后不冒泡成「打开详情」
                onClick={(ev) => {
                  if ((ev.target as HTMLElement).closest('button, a')) return
                  setDetailId(e.id)
                }}
              >
                <div className="ext-card-top">
                  <span className={`ext-av ${e.tone ?? toneOf(e.entryPath)}`}>
                    {e.name.slice(0, 1)}
                    {/* 真实返回的 icon 是代理地址：加载失败退回字母头像（mock 预览全走兜底） */}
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
                  <button className={act.cls} onClick={() => doInstall(e.id)}>
                    <Icon name={act.icon} />
                    {act.label}
                  </button>
                </div>
                <p className="ext-card-desc">{e.desc || '暂无描述'}</p>
                <div className="ext-card-tags">
                  <span className="ext-badge">{e.source}</span>
                  {/* GitHub 发现条目：来源 tag 右边显示 star 数（千位缩写），配色沿用琥珀徽标 */}
                  {e.stars != null && (
                    <Tooltip content={`GitHub Stars：${e.stars.toLocaleString()}`}>
                      <span className="ext-badge warn star">
                        <Icon name="i-star" className="h-[10px] w-[10px]" />
                        {e.stars >= 1000
                          ? `${(e.stars / 1000).toFixed(1).replace(/\.0$/, '')}k`
                          : e.stars}
                      </span>
                    </Tooltip>
                  )}
                  {/* 权限数量：与管理页同一套——悬停 tooltip 逐项中文说明，点开详情看完整清单 */}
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
          {/* 无限滚动哨兵：IntersectionObserver 盯着它，进视口（含 200px 预载带）
              就追加一页；列表耗尽后不渲染，观察器随之卸载 */}
          {hasMore ? (
            <div ref={sentinelRef} className="col-span-full h-px" />
          ) : list.length > PAGE_SIZE ? (
            <div className="text-ink-3 col-span-full pb-2.5 pt-1 text-center text-[10.5px]">
              已加载全部 {list.length} 个
            </div>
          ) : null}
        </div>
      )}

      {detail ? <ExtDetailModal ext={toDetail(detail)} onClose={() => setDetailId(null)} /> : null}
      {srcModal ? (
        <RegistrySourcesModal
          sources={sources}
          onSave={saveSources}
          onClose={() => setSrcModal(false)}
        />
      ) : null}
    </div>
  )
}
