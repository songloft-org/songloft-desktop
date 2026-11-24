/**
 * 登录 / 选择服务器。
 *
 * ★ 它是**一个目的地**，不是没登录时的默认落点：没有会话时默认进的是免登录的主界面
 *   （见 useAuth.guest 与 App 的整屏判断）。所以这一页多了一颗「返回」—— 用户是自己
 *   走进来的（侧栏「连接服务器」/ 设置里的「切换账号」/ 退出登录），也得能自己走出去。
 *
 * 桌面端相对移动端多出来的三件事（原稿 LoginPage 的口径，1:1 保留）：
 *   1. **服务器地址是一等公民** —— songloft 后端不是云服务，地址必须手填；
 *   2. **探测按钮**：填完地址先点一下，能立刻分出「地址错了」「服务没起来」
 *      「地址对但需要 TLS 放行」三种情况，而不是登录失败后盲猜；
 *   3. **服务器下拉框**：表单第一字段是服务器选择 —— 本机存过的服务器全部列出（有凭据的
 *      标账号名徽标），选一条即预填表单；条目上的两颗动作钮分别「用本机凭据直接进入」与
 *      「移除」，面板末项「手动填写新服务器…」是新增登录的入口（多台 NAS 之间切换，
 *      不该每次重敲地址与密码）。
 *
 * 版式是原稿 .login 那套（components.css 3731 起）的原子类重写：左品牌列垂直居中，
 * 右表单列自己纵向滚（滚动条平时不显形，指针到右缘或刚滚过才出来）。
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import { Switch } from '@headlessui/react'
import { createPortal } from 'react-dom'

import type { ServerEntry } from '@shared/ipc'

import { useAuth } from '@/state/useAuth'
import { useSettings } from '@/state/useSettings'
import { useSettingsPane } from '@/state/useSettingsPane'
import { useCloseOnSurfaceChange } from '@/state/useSurfaceClose'
import { toast } from '@/state/useToasts'
import { Icon } from './ui/Icon'

const DEFAULT_URL = 'http://localhost:58091'

/** 指针离右边缘多近算「到了右边缘」（px）：滚动条本身 10px 宽，再留一点余量 */
const SCROLL_EDGE = 24

/** 滚完再留多久才把滚动条收回去（ms）：太短则一次滚轮就把它闪没了 */
const SCROLLBAR_LINGER = 700

const FEATURES = [
  '双击本机音频文件即播',
  '本地 / 网络 / 电台三类曲库统一管理',
  '逐字高亮歌词，点击任意一行直接跳转',
  '封面取色驱动全界面强调色',
  '媒体键与托盘常驻，最小化也能继续放'
]

/* 表单元素的共用原子串（原稿 .input / .field-label / .field-hint 的度量） */
const INPUT =
  'bg-surface border-line border border-solid duration-[120ms] h-9 outline-none px-3 rounded-md text-[12.5px] text-ink transition-[border-color,background] user-select-text w-full placeholder:text-ink-3 focus:bg-surface-2 focus:border-accent'
const FIELD_LABEL = 'text-[12.5px] font-medium text-ink-2'
const FIELD_HINT = 'text-[11.5px] text-ink-3 leading-[1.6]'
const BTN_SOFT =
  'bg-surface border-line border border-solid cursor-pointer duration-[120ms] flex-none h-9 hover:border-accent hover:text-accent items-center text-ink-2 inline-flex text-[12.5px] gap-1.5 px-3 rounded-md transition-all'
const PROBE_RESULT =
  'border border-solid flex gap-2 items-center leading-[1.6] px-3 py-2 rounded-md text-[12px]'
/** 登录主钮（原稿 data-variant=primary data-size=lg）：与「本地使用」同排，吃掉全部剩余宽度 */
const BTN_PRIMARY =
  'bg-accent border-0 cursor-pointer duration-[150ms] flex-1 h-8 hover:brightness-[1.07] items-center disabled:cursor-default disabled:opacity-60 text-white inline-flex justify-center text-[12.5px] gap-1.5 px-4 rounded-[14px] shadow-[0_2px_6px_rgba(127,119,221,.3)] transition-all'

/** 服务器下拉触发器：INPUT 的度量（h-9 / 圆角 6 / surface 底 + line 边），内容双行左对齐 */
const SEL_TRIGGER =
  'bg-surface border-line border border-solid cursor-pointer duration-[120ms] flex h-9 items-center gap-2 outline-none px-3 rounded-md text-left transition-[border-color,background] w-full'

/* 下拉条目的图标动作钮（直进 / 移除）：透明底小方钮，随条目高亮显形 */
const SEL_ACT =
  'bg-transparent border-0 cursor-pointer duration-[120ms] flex h-6 flex-none hover:bg-surface-2 items-center justify-center p-1 rounded transition-opacity [&_.icon]:h-[13px] [&_.icon]:w-[13px] w-6'

/*
 * 服务器选择下拉（登录页专用）。
 *
 * 为什么不直接用 ui/Select：那个的 value 是 number、面向设置档位，这里要 URL 值 +
 * 面板内动作钮（凭据直进 / 移除）+ 特殊的「手动填写」项 —— 硬扩会把设置面板那个
 * 简单出口复杂化。但视觉与交互基建全部沿用它的口径：sel-pop 浮层（surface 底 +
 * line 边 + 8px 圆角 + 同款阴影）、portal 到 body 的 fixed 定位（表单列
 * overflow-y-auto 会裁 absolute 浮层）、点外 / Esc / 滚动收起、键盘 ↑↓ + Enter、
 * useCloseOnSurfaceChange 切面收起。键盘焦点落在面板动作钮上时 Enter 放行给按钮
 * 自己（data-act 标记），否则 Enter 一律确认当前高亮项。
 */
function ServerSelect({
  servers,
  accounts,
  selectedUrl,
  manual,
  manualUrl,
  busy,
  onPick,
  onQuick,
  onRemove,
  onManual
}: {
  servers: ServerEntry[]
  /** 服务器 URL → 本机保存的账号名（有凭据的才有条目；用于徽标与直进钮的显隐） */
  accounts: Record<string, string>
  selectedUrl: string | null
  manual: boolean
  manualUrl: string
  busy: boolean
  onPick: (server: ServerEntry) => void
  onQuick: (server: ServerEntry) => void
  onRemove: (server: ServerEntry) => void
  onManual: () => void
}) {
  const [open, setOpen] = useState(false)
  // 键盘高亮：打开时落在当前选中项，方向键移动、Enter 确认；鼠标 hover 同步它
  const [hi, setHi] = useState(0)
  const [pos, setPos] = useState<{ left: number; top: number; width: number } | null>(null)
  const btnRef = useRef<HTMLButtonElement | null>(null)
  const popRef = useRef<HTMLDivElement | null>(null)

  // 高亮索引与 items 数组对齐：已保存服务器占 0..n-1，「手动填写」固定是末项
  const manualIdx = servers.length
  const curIdx = manual ? manualIdx : servers.findIndex((s) => s.url === selectedUrl)

  // 依据触发器矩形定弹层位置：下方放不下且上方放得下时向上翻（ui/Select 同款）
  const place = () => {
    const b = btnRef.current?.getBoundingClientRect()
    const p = popRef.current
    if (!b || !p) return
    const up = window.innerHeight - b.bottom - 8 < p.offsetHeight + 4 && b.top - 8 > p.offsetHeight
    setPos({
      left: Math.max(8, Math.min(b.left, window.innerWidth - p.offsetWidth - 8)),
      top: up ? b.top - p.offsetHeight - 4 : b.bottom + 4,
      width: b.width
    })
  }

  useLayoutEffect(() => {
    if (open) place()
  }, [open])

  useCloseOnSurfaceChange(() => setOpen(false))

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node
      if (!btnRef.current?.contains(t) && !popRef.current?.contains(t)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setOpen(false)
        btnRef.current?.focus()
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const n = manualIdx + 1
        setHi((i) => (e.key === 'ArrowDown' ? (i + 1) % n : (i - 1 + n) % n))
      } else if (e.key === 'Enter' || e.key === ' ') {
        // 焦点在面板里的动作钮上：放行给按钮自己的 Enter，不抢成「确认高亮项」
        const t = document.activeElement
        if (popRef.current?.contains(t) && t instanceof HTMLElement && t.dataset.act) return
        e.preventDefault()
        if (hi === manualIdx) {
          onManual()
        } else {
          const server = servers[hi]
          if (server) onPick(server)
        }
        setOpen(false)
        btnRef.current?.focus()
      } else if (e.key === 'Tab') {
        setOpen(false)
      }
    }
    // 任意滚动（右列表单自滚 / 窗口滚）都收起：fixed 定位不跟随滚动容器
    const onScroll = (e: Event) => {
      if (!popRef.current?.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [open, hi, manualIdx, servers, onPick, onManual])

  const toggle = () => {
    if (!open) setHi(curIdx < 0 ? manualIdx : curIdx)
    setOpen((v) => !v)
  }

  const cur = curIdx >= 0 ? servers[curIdx] : null

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={`${SEL_TRIGGER}${open ? ' border-accent bg-surface-2' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="选择服务器"
        onClick={toggle}
      >
        <span className="flex min-w-0 flex-1 flex-col items-start gap-[2px]">
          {cur ? (
            <>
              <span className="w-full truncate text-[12.5px] text-ink">{cur.name}</span>
              <span className="w-full truncate text-[11px] text-ink-3">{cur.url}</span>
            </>
          ) : (
            <>
              <span className="text-[12.5px] text-ink">手动填写新服务器</span>
              <span className="w-full truncate text-[11px] text-ink-3">
                {manualUrl || '输入后端地址，探测后登录'}
              </span>
            </>
          )}
        </span>
        <Icon
          name="i-chev-down"
          className={`h-3 w-3 flex-none text-ink-3 transition-transform duration-150${open ? ' rotate-180' : ''}`}
        />
      </button>
      {open &&
        createPortal(
          <div
            ref={popRef}
            className="sel-pop"
            role="listbox"
            aria-label="已保存的服务器"
            style={
              pos
                ? { left: pos.left, top: pos.top, width: pos.width, maxWidth: 'none' }
                : { visibility: 'hidden' }
            }
          >
            {servers.map((server, i) => {
              const account = accounts[server.url]
              return (
                <div
                  key={server.url}
                  className={`flex flex-none gap-0.5 items-center px-1 py-0.5 rounded-md${i === hi ? ' bg-surface-2' : ''}`}
                  onMouseEnter={() => setHi(i)}
                >
                  <button
                    type="button"
                    role="option"
                    aria-selected={selectedUrl === server.url}
                    className="border-0 bg-transparent cursor-pointer flex-1 flex flex-col gap-[2px] items-start min-w-0 p-0.5 text-left transition-none"
                    onClick={() => {
                      onPick(server)
                      setOpen(false)
                      btnRef.current?.focus()
                    }}
                  >
                    <span className="flex w-full gap-1.5 items-center min-w-0 text-[12.5px] text-ink">
                      <span className="min-w-0 truncate">{server.name}</span>
                      {account ? (
                        <span className="bg-accent-soft flex-none px-1.5 py-[1px] rounded text-[10px] text-accent">
                          {account}
                        </span>
                      ) : null}
                    </span>
                    <span className="w-full truncate text-[11px] text-ink-3">{server.url}</span>
                  </button>
                  {/* 两颗动作钮随条目高亮显形（鼠标 hover 与键盘导航共用同一份 hi） */}
                  {account ? (
                    <button
                      type="button"
                      data-act="1"
                      aria-label={`用本机凭据直接进入 ${server.name}`}
                      disabled={busy}
                      className={`${SEL_ACT} ${i === hi ? 'opacity-100 hover:text-accent' : 'opacity-0'} focus-visible:opacity-100`}
                      onClick={() => {
                        setOpen(false)
                        onQuick(server)
                      }}
                    >
                      <Icon name="i-play" />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    data-act="1"
                    aria-label={`移除 ${server.name}`}
                    disabled={busy}
                    className={`${SEL_ACT} ${i === hi ? 'opacity-100 hover:text-danger' : 'opacity-0'} focus-visible:opacity-100`}
                    onClick={() => {
                      setOpen(false)
                      onRemove(server)
                    }}
                  >
                    <Icon name="i-trash" />
                  </button>
                </div>
              )
            })}
            {servers.length > 0 ? (
              <div aria-hidden className="bg-line mx-1 my-0.5 h-[1px] flex-none" />
            ) : null}
            <button
              type="button"
              role="option"
              aria-selected={manual}
              className={`border-0 bg-transparent cursor-pointer flex flex-none gap-2 items-center px-2 py-1.5 rounded-md text-left transition-none${manualIdx === hi ? ' bg-surface-2' : ''}`}
              onMouseEnter={() => setHi(manualIdx)}
              onClick={() => {
                onManual()
                setOpen(false)
                btnRef.current?.focus()
              }}
            >
              <Icon name="i-plus" className="h-3.5 w-3.5 flex-none text-ink-3" />
              <span className="text-[12.5px] text-ink-2">手动填写新服务器…</span>
            </button>
          </div>,
          document.body
        )}
    </>
  )
}

export function LoginPage() {
  const servers = useAuth((s) => s.servers)
  const busy = useAuth((s) => s.busy)
  const error = useAuth((s) => s.error)
  const probe = useAuth((s) => s.probe)
  const login = useAuth((s) => s.login)
  const switchServer = useAuth((s) => s.switchServer)
  const forgetServer = useAuth((s) => s.forgetServer)
  const closeLogin = useAuth((s) => s.closeLogin)
  const settings = useSettingsPane((s) => s.settings)
  const update = useSettingsPane((s) => s.update)

  /*
   * 右侧表单列那根滚动条什么时候显形。两个触发条件都得自己算：
   * 「指针到了右边缘」与「刚滚过」都写不进 ::-webkit-scrollbar 的伪类链（选择器非法，
   * 整条规则连声明一起被丢掉），于是算成容器的 data-scrollbar，两种触发合成同一个「显示」。
   */
  const [atEdge, setAtEdge] = useState(false)
  const [scrolling, setScrolling] = useState(false)
  const hideTimer = useRef<number | undefined>(undefined)

  // 离开这一页（登录成功、或按返回）时把定时器收掉，别让它再去动一个已经卸下的组件
  useEffect(() => () => window.clearTimeout(hideTimer.current), [])

  const [url, setUrl] = useState(servers[0]?.url ?? DEFAULT_URL)
  const [name, setName] = useState('')
  // 刻意留空：预填「admin」会让人顺手回车，撞上「用户名或密码不正确」才发现用户名错了
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [probing, setProbing] = useState(false)
  const [probeResult, setProbeResult] = useState<Awaited<ReturnType<typeof probe>> | null>(null)
  const [localError, setLocalError] = useState<string | null>(null)
  /** 各已保存服务器上登录过的账号名（服务器 URL → 账号名） */
  const [accounts, setAccounts] = useState<Record<string, string>>({})

  /*
   * 服务器字段是下拉框选择，手动输入是其中的一种模式：
   *   saved  = 选中了一台已保存服务器（地址 / 备注名由它派生，表单隐藏地址与备注字段）
   *   manual = 手动填写新服务器（地址 + 探测 + 备注名，即原来的输入方式）
   * 初始模式按「有没有已保存服务器」定；没有的话直接 manual（DEFAULT_URL 由初始 url 兜底）。
   */
  const [mode, setMode] = useState<'saved' | 'manual'>(servers.length > 0 ? 'saved' : 'manual')
  /** saved 模式下选中的服务器 URL（null = 尚未选定，等 servers 到达后按默认规则挑一台） */
  const [selectedUrl, setSelectedUrl] = useState<string | null>(null)
  // 当前登录的服务器（AppSettings，不是 UI 档位）：进「切换账号」时默认选中它
  const activeServerUrl = useSettings((s) => s.settings.activeServerUrl)

  /*
   * 默认选中（只在尚未选定过时执行一次逻辑）：优先「当前登录的那台」——从设置
   * 「切换账号」进来时表单就是当前服务器；没有会话则 servers[0]。选中即预填表单。
   */
  useEffect(() => {
    if (selectedUrl) return
    const target =
      (activeServerUrl ? servers.find((s) => s.url === activeServerUrl) : undefined) ?? servers[0]
    if (!target) return
    setMode('saved')
    setSelectedUrl(target.url)
    setUrl(target.url)
    setName(target.name)
    setProbeResult(null)
    setLocalError(null)
  }, [servers, selectedUrl, activeServerUrl])

  /*
   * 账号名那一份快照的重读时机（原稿同款口径）：它同时是「哪些服务器还有凭据」的判据
   * （键集即信息），所以退出登录之后必须重读 —— 凭据抹掉了而 servers 不变，只按 servers
   * 重读的话，刚退出的那台还会挂着「凭据直进」的动作钮与账号徽标。
   */
  useEffect(() => {
    void window.songloft.servers
      .accounts()
      .then(setAccounts)
      .catch(() => undefined)
  }, [servers])

  /** 选定一台已保存服务器：填表（地址、备注名、已知的账号名）+ 切 saved 模式 */
  const pickSaved = (server: (typeof servers)[number]): void => {
    setMode('saved')
    setSelectedUrl(server.url)
    setUrl(server.url)
    setName(server.name)
    const account = accounts[server.url]
    if (account) setUsername(account)
    setProbeResult(null)
    setLocalError(null)
  }

  /** 切手动模式：清空表单，让「新增一台服务器」从空白开始（地址、备注名都重新填） */
  const pickManual = (): void => {
    setMode('manual')
    setSelectedUrl(null)
    setUrl('')
    setName('')
    setUsername('')
    setProbeResult(null)
    setLocalError(null)
  }

  /**
   * 下拉条目的「凭据直进」：先选定填表，再用本机凭据直接进。
   * 凭据过期或已被清掉时 switchServer 会停在登录页，那时表单里已经是对应地址与账号，
   * 用户只需要补一个密码。
   */
  const quickLogin = (server: (typeof servers)[number]): void => {
    pickSaved(server)
    void switchServer(server.url)
  }

  /** 下拉条目的「移除」：删的是当前选中项的话，表单回退到手动模式 */
  const removeSaved = (server: (typeof servers)[number]): void => {
    if (!window.confirm(`移除「${server.name}」及其本机凭据？`)) return
    if (selectedUrl === server.url) pickManual()
    void forgetServer(server.url)
  }

  const handleProbe = async (): Promise<void> => {
    const target = url.trim()
    if (!target) {
      setLocalError('请先填写服务器地址')
      return
    }
    setProbing(true)
    setLocalError(null)
    setProbeResult(null)
    try {
      setProbeResult(await probe(target))
    } catch (err) {
      setProbeResult({
        ok: false,
        version: null,
        healthy: false,
        error: err instanceof Error ? err.message : '探测失败',
        elapsedMs: 0
      })
    } finally {
      setProbing(false)
    }
  }

  const handleSubmit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault()
    setLocalError(null)
    if (!url.trim()) {
      setLocalError('请填写服务器地址')
      return
    }
    if (!username.trim() || !password) {
      setLocalError('请填写用户名与密码')
      return
    }
    try {
      await login(url.trim(), username.trim(), password, name.trim() || undefined)
      toast('登录成功', 'success')
    } catch {
      // 具体原因（401 / 网络不可达）已在 store 里落成可读文案
    }
  }

  const message = localError ?? error

  /** 指针到右边缘没有：clientX 与 rect.right 都是窗口内绝对坐标，与滚动位置无关 */
  const trackEdge = (event: React.MouseEvent<HTMLDivElement>): void => {
    const rect = event.currentTarget.getBoundingClientRect()
    setAtEdge(rect.right - event.clientX <= SCROLL_EDGE)
  }

  /** 滚动期间把滚动条留住；内容没超出就没有滚动条可显形，连状态都不必动 */
  const trackScroll = (event: React.UIEvent<HTMLDivElement>): void => {
    const el = event.currentTarget
    if (el.scrollHeight <= el.clientHeight) return
    setScrolling(true)
    window.clearTimeout(hideTimer.current)
    hideTimer.current = window.setTimeout(() => setScrolling(false), SCROLLBAR_LINGER)
  }

  return (
    <div className="relative grid h-full grid-cols-2 grid-rows-[minmax(0,1fr)]">
      {/*
        本地使用：回免登录主界面（useAuth.closeLogin，guest 一位 → 主界面）。
        这颗钮是「不连服务器」的常驻出口 —— 点它就一定是本地使用，与登录成功与否无关。
        ★ 它叠在下方拖拽条的矩形里：拖拽区域按几何计算（drag 矩形 − no-drag 矩形），
          不标 no-drag 的话点它就变成拖窗口（见 base.css 拖拽区基线的说明）。
      */}
      <button
        type="button"
        aria-label="本地使用"
        className="[-webkit-app-region:no-drag] [&_.icon]:h-[15px] [&_.icon]:w-[15px] absolute cursor-pointer duration-[120ms] flex-none flex gap-[5px] hover:bg-surface-2 hover:text-ink items-center left-[18px] px-[7px] py-[3px] rounded-[5px] text-[10px] text-ink-2 top-4 transition-all z-3"
        onClick={closeLogin}
      >
        <Icon name="i-back" />
        本地使用
      </button>

      {/*
        登录页的「标题栏」：无边框窗口没有系统标题栏，主界面靠 .titlebar 顶条拖动，
        这一页整屏覆盖把它盖掉了 —— 补一条同款拖拽区。★ 拖拽判定只认**命中元素自身的
        矩形**（WinTopBar 的教训：容器在部分平台上不算数），所以这是一片空叶子 div，
        不包任何子元素；窗口控制与返回钮是它的兄弟、各自显式 no-drag，从区域里让出。
      */}
      <div aria-hidden className="titlebar absolute flex-none inset-x-0 top-0 z-2 h-11" />

      {/* 右上角窗口控制：登录页盖掉了主界面的窗控，无边框窗口不能连关闭/最小化都没有。
          位置对齐 WinTopBar（钮 h-6 垂直居中于 44px 条 → top 10px；右缘 14px） */}
      <div className="[-webkit-app-region:no-drag] [&_.icon]:h-[13px] [&_.icon]:w-[13px] [&_button.close:hover]:bg-[#E5534B] [&_button.close:hover]:text-white [&_button:hover]:bg-surface-2 [&_button]:text-ink-2 [&_button]:grid [&_button]:h-6 [&_button]:place-items-center [&_button]:rounded-[5px] [&_button]:w-6 absolute flex gap-0.5 right-3.5 top-2.5 z-3">
        <button aria-label="最小化" onClick={() => void window.songloft.window.minimize()}>
          <Icon name="i-min" />
        </button>
        <button aria-label="最大化" onClick={() => void window.songloft.window.toggleMaximize()}>
          <Icon name="i-max" />
        </button>
        <button
          aria-label="关闭"
          className="close"
          onClick={() => void window.songloft.window.close()}
        >
          <Icon name="i-close" />
        </button>
      </div>

      {/* 左列：品牌信息垂直居中；渐变底 = accent / 青色两团 radial 压在页面底色上。
          窗口矮于 620px 时降级：padding 收缩、特性列表整块让位 —— 表单列是最不能被挤的 */}
      <div className="flex flex-col gap-5 justify-center overflow-hidden p-[60px] bg-[radial-gradient(90%_90%_at_20%_10%,color-mix(in_srgb,var(--color-accent)_34%,transparent),transparent_62%),radial-gradient(80%_70%_at_90%_90%,color-mix(in_srgb,#22c3d6_26%,transparent),transparent_60%),var(--color-surface-2)] [@media(max-height:620px)]:gap-3 [@media(max-height:620px)]:p-8">
        <img
          src="./icon.png"
          alt=""
          className="shadow-[var(--shadow)] h-[68px] rounded-md w-[68px] [@media(max-height:620px)]:h-[52px] [@media(max-height:620px)]:w-[52px]"
          onError={(e) => (e.currentTarget.style.visibility = 'hidden')}
        />
        <div>
          <h1 className="font-bold m-0 text-[36px] text-ink tracking-[-0.03em]">Songloft</h1>
          <p className="m-0 max-w-[40ch] leading-[1.85] mt-2 text-[13.5px] text-ink-2">
            自托管音乐库的桌面客户端。连上你自己的 songloft
            后端，本地文件、网络歌曲与电台都在一个曲库里管。
          </p>
        </div>
        <div className="flex flex-col gap-[9px] mt-2 [@media(max-height:620px)]:hidden">
          {FEATURES.map((feature) => (
            <div key={feature} className="items-center flex gap-[9px] text-[12.5px] text-ink-3">
              <Icon name="i-sparkles" className="text-accent" />
              <span>{feature}</span>
            </div>
          ))}
        </div>
      </div>

      {/* 表单这一列自己纵向滚；滚动条平时不显形（见上）。
          scrollbar-gutter: stable both-edges 让滚动槽一直留着，居中的表单不被它推偏 */}
      <div
        className="flex overflow-y-auto p-8 [scrollbar-gutter:stable_both-edges] [&::-webkit-scrollbar-thumb]:bg-clip-padding-box [&::-webkit-scrollbar-thumb]:bg-transparent [&::-webkit-scrollbar-thumb]:border-transparent [&::-webkit-scrollbar-thumb]:border-solid [&::-webkit-scrollbar-thumb]:border-0.5 [&::-webkit-scrollbar-thumb]:duration-[120ms] [&::-webkit-scrollbar-thumb]:rounded [&::-webkit-scrollbar-thumb]:transition-[background-color] data-[scrollbar=true]:hover:[&::-webkit-scrollbar-thumb]:bg-[rgba(120,115,140,.5)] data-[scrollbar=true]:[&::-webkit-scrollbar-thumb]:bg-[rgba(120,115,140,.34)]"
        data-scrollbar={atEdge || scrolling ? 'true' : undefined}
        onMouseMove={trackEdge}
        onMouseLeave={() => setAtEdge(false)}
        onScroll={trackScroll}
      >
        <form
          className="flex flex-col gap-2.5 mb-auto ml-auto mr-auto mt-auto w-[min(390px,100%)]"
          onSubmit={handleSubmit}
        >
          <h2 className="font-semibold m-0 text-[21px] text-ink tracking-[-0.02em]">
            连接到服务器
          </h2>
          <div className="mt-[-8px] mb-1 text-[12.5px] text-ink-3">
            选择服务器或手动填写地址，凭据只保存在本机
          </div>

          {/* 服务器：下拉选择（本机存过的服务器 + 「手动填写」项），见 ServerSelect。
              saved 模式下地址由选中的服务器派生（触发器第二行），不再重复展示 */}
          <div className="flex flex-col gap-1.5">
            <label className={FIELD_LABEL}>服务器</label>
            <ServerSelect
              servers={servers}
              accounts={accounts}
              selectedUrl={selectedUrl}
              manual={mode === 'manual'}
              manualUrl={url}
              busy={busy}
              onPick={pickSaved}
              onQuick={quickLogin}
              onRemove={removeSaved}
              onManual={pickManual}
            />
          </div>

          {/* 手动模式才有地址输入与探测：地址行 + 探测三态 */}
          {mode === 'manual' ? (
            <div className="flex flex-col gap-1.5">
              <label className={FIELD_LABEL} htmlFor="server-url">
                服务器地址
              </label>
              <div className="flex gap-2">
                <input
                  id="server-url"
                  className={INPUT}
                  value={url}
                  placeholder={DEFAULT_URL}
                  spellCheck={false}
                  autoCapitalize="off"
                  onChange={(event) => {
                    setUrl(event.target.value)
                    setProbeResult(null)
                  }}
                />
                <button
                  type="button"
                  className={BTN_SOFT}
                  disabled={probing}
                  onClick={() => void handleProbe()}
                >
                  <Icon
                    name={probing ? 'i-refresh' : 'i-wifi'}
                    className={probing ? 'animate-spin' : ''}
                  />
                  探测
                </button>
              </div>

              {probeResult ? (
                <div
                  className={`${PROBE_RESULT} ${
                    probeResult.ok
                      ? 'border-[rgba(53,200,140,.4)] text-[#35c88c]'
                      : 'border-[rgba(200,98,92,.4)] text-danger'
                  }`}
                >
                  <Icon name={probeResult.ok ? 'i-check' : 'i-alert'} className="flex-none" />
                  <span>
                    {probeResult.ok
                      ? `连接正常${probeResult.version ? ` · 后端 ${probeResult.version}` : ''}${
                          probeResult.healthy ? '' : '（健康检查未通过）'
                        }`
                      : (probeResult.error ?? '无法连接')}
                    {probeResult.elapsedMs > 0 ? ` · ${probeResult.elapsedMs}ms` : ''}
                  </span>
                </div>
              ) : (
                <div className={FIELD_HINT}>
                  后端默认监听 58091 端口；自签 HTTPS 需先打开下方证书放行
                </div>
              )}
            </div>
          ) : null}

          <div className="flex items-center justify-between gap-3">
            <div>
              <div className={FIELD_LABEL}>允许自签 / 无效 TLS 证书</div>
              <div className={FIELD_HINT}>只在内网自建时打开；打开后本机不再校验证书</div>
            </div>
            <Switch
              checked={settings.skipTlsVerify}
              onChange={(checked) => void update({ skipTlsVerify: checked })}
              className={`switch flex-none${settings.skipTlsVerify ? ' on' : ''}`}
              aria-label="忽略证书校验"
            />
          </div>

          <div className="flex gap-2.5">
            <div className="flex flex-1 flex-col gap-1.5 min-w-0">
              <label className={FIELD_LABEL} htmlFor="login-user">
                用户名
              </label>
              <input
                id="login-user"
                className={INPUT}
                value={username}
                autoComplete="username"
                onChange={(event) => setUsername(event.target.value)}
              />
            </div>
            <div className="flex flex-1 flex-col gap-1.5 min-w-0">
              <label className={FIELD_LABEL} htmlFor="login-pass">
                密码
              </label>
              <input
                id="login-pass"
                className={INPUT}
                type="password"
                value={password}
                autoComplete="current-password"
                onChange={(event) => setPassword(event.target.value)}
              />
            </div>
          </div>

          {/* 备注名只在手动模式出现：已保存服务器的备注名已经定过，表单里再放一个只会让人想改 */}
          {mode === 'manual' ? (
            <div className="flex flex-col gap-1.5">
              <label className={FIELD_LABEL} htmlFor="login-name">
                备注名（可选）
              </label>
              <input
                id="login-name"
                className={INPUT}
                value={name}
                placeholder="例如：家里的 NAS"
                onChange={(event) => setName(event.target.value)}
              />
            </div>
          ) : null}

          {message ? (
            <div className={`${PROBE_RESULT} border-[rgba(200,98,92,.4)] text-danger`}>
              <Icon name="i-alert" className="flex-none" />
              <span>{message}</span>
            </div>
          ) : null}

          {/* 登录 + 本地使用同一行：登录 flex-1 吃满剩余宽度，「本地使用」（BTN_SOFT
              自带 flex-none）只占内容的最小宽。本地使用把「不连服务器也能用」从隐藏
              事实（返回钮 / guest 位）变成显式入口——动作与左上角「返回」同源
              （closeLogin），只是给了它一个看得见的位置 */}
          <div className="flex gap-2.5">
            <button type="submit" className={BTN_PRIMARY} disabled={busy}>
              {busy ? <Icon name="i-refresh" className="animate-spin" /> : null}
              {busy ? '正在登录…' : '登录'}
            </button>
            <button
              type="button"
              className={BTN_SOFT}
              disabled={busy}
              onClick={() => {
                setLocalError(null)
                closeLogin()
              }}
            >
              <Icon name="i-play" className="flex-none" />
              本地使用
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
