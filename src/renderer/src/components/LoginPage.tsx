/**
 * 登录 / 选择服务器。
 *
 * ★ 它是**一个目的地**，不是没登录时的默认落点：没有会话时默认进的是免登录的主界面
 *   （见 useAuth.guest 与 App 的整屏判断）。左上角那颗「本地使用」就是不连服务器的出口。
 *
 * 桌面端相对移动端多出来的三件事：
 *   1. **服务器地址是一等公民** —— songloft 后端不是云服务，地址必须手填；
 *   2. **combobox 触发器**：服务器框既能直接键入地址，也能点开面板从已保存的登录里选
 *      （选一条即预填表单；本机存过凭据的服务器免密 —— 密码留空点「登录」就是用保存的
 *      Token 直接进）；label 行右侧的「测试连接」随时能探测当前地址；
 *   3. **凭据都在本机**：账号名跟着凭据按服务器隔离落盘，面板条目上的「账号 · 地址」
 *      副行、表单里的锁图标都是它的映射；移除条目会连同凭据一起清掉。
 *
 * 版式是原稿 .login 那套（components.css 3731 起）的原子类重写：左品牌列垂直居中，
 * 右表单列自己纵向滚（滚动条平时不显形，指针到右缘或刚滚过才出来）。
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import { Switch } from '@headlessui/react'
import { createPortal } from 'react-dom'

import { serverCompatibility } from '@shared/compat'
import type { ServerCredentialSummary, ServerEntry } from '@shared/ipc'

import { useAuth } from '@/state/useAuth'
import { useSettings } from '@/state/useSettings'
import { useSettingsPane } from '@/state/useSettingsPane'
import { useCloseOnSurfaceChange } from '@/state/useSurfaceClose'
import { toast, useToasts } from '@/state/useToasts'
import { Icon } from './ui/Icon'
import { Tooltip } from './ui/Tooltip'

/** 指针离右边缘多近算「到了右边缘」（px）：滚动条本身 10px 宽，再留一点余量 */
const SCROLL_EDGE = 24

/** 滚完再留多久才把滚动条收回去（ms）：太短则一次滚轮就把它闪没了 */
const SCROLLBAR_LINGER = 700

/** 左列特性：每条配一颗语义相符的图标（此前五条共用 sparkles，等于没配） */
const FEATURES = [
  { icon: 'i-play', text: '双击本机音频文件即播' },
  { icon: 'i-library', text: '本地 / 网络 / 电台三类曲库统一管理' },
  { icon: 'i-mic', text: '逐字高亮歌词，点击任意一行直接跳转' },
  { icon: 'i-palette', text: '封面取色驱动全界面主题色' },
  { icon: 'i-keyboard', text: '媒体键与托盘常驻，最小化也能继续放' }
]

/* 表单元素的共用原子串 */

/** 带图标的字段框：底/边/聚焦态在容器上，input 本体透明。
    非禁用一律白底（surface），禁用（has-[:disabled]）才转灰（surface-2）；聚焦 accent 边 */
const ICON_FIELD =
  'bg-surface border-line border border-solid duration-150 flex h-9 items-center gap-2 px-3 rounded-md text-body transition-[border-color,background] w-full focus-within:border-accent has-[:disabled]:bg-surface-2'

/** ICON_FIELD 里的裸 input：无边无底，尺寸交给容器 */
const FIELD_INPUT =
  'border-0 bg-transparent flex-1 min-w-0 outline-none p-0 text-body text-ink placeholder:text-ink-3 disabled:cursor-default disabled:opacity-60'

const FIELD_LABEL = 'text-body font-medium text-ink-2'
/** 字段标签的英文注脚（Server URL / Username / Password） */
const FIELD_LABEL_EN = 'text-ui font-normal text-ink-3'
/** label 行右侧的文字动作（测试连接） */
const BTN_LINK =
  'text-body text-accent bg-transparent border-0 cursor-pointer flex flex-none items-center gap-1 p-0 hover:brightness-[1.1] transition-all disabled:cursor-default disabled:opacity-60'
/** 段落里的一颗行内链接（表单底部的「先用本地文件播放」） */
const BTN_TEXT =
  'text-body text-accent bg-transparent border-0 cursor-pointer inline p-0 hover:underline disabled:cursor-default disabled:opacity-60'
/** 状态行：浅底 + 图标，四态只换配色；每态都有同样的内边距，切态不跳版 */
const STATUS_BASE = 'flex gap-2 items-center px-2.5 py-2 rounded-ctl text-ui leading-[1.5]'
const STATUS_OK = 'bg-ok/10 text-ok'
const STATUS_ERR = 'bg-danger/10 text-danger'
const STATUS_HINT = 'bg-surface text-ink-3'
/** 登录主钮：全宽大钮（新设计稿口径） */
const BTN_PRIMARY =
  'bg-accent border-0 cursor-pointer duration-150 h-9 hover:brightness-[1.07] items-center disabled:cursor-default disabled:opacity-60 text-white inline-flex justify-center text-title gap-1.5 px-4 rounded-menu shadow-accent transition-all w-full'
/** 触发器/面板里的备注名 pill（浅 accent 底） */
const SEL_PILL =
  'bg-accent-soft flex-none max-w-[120px] px-1.5 py-[2px] rounded text-label text-accent truncate'
/** 面板条目的 × 钮：透明底小方钮，随条目高亮显形 */
const SEL_ACT =
  'bg-transparent border-0 cursor-pointer duration-150 flex h-6 w-6 flex-none hover:bg-surface-2 items-center justify-center p-1 rounded transition-opacity [&_.icon]:h-[13px] [&_.icon]:w-[13px]'

/*
 * 服务器 combobox（登录页专用）。
 *
 * 为什么不直接用 ui/Select：那个是 number 值 + 设置档位场景，这里要 URL 输入 +
 * 面板内删除动作 + 特殊的「手动输入」项 —— 硬扩会把设置面板那个简单出口复杂化。
 * 但视觉与交互基建全部沿用它的口径：sel-pop 浮层（surface 底 + line 边 + 8px 圆角 +
 * 同款阴影）、portal 到 body 的 fixed 定位（表单列 overflow-y-auto 会裁 absolute
 * 浮层）、点外 / Esc / 滚动收起、键盘 ↑↓ + Enter、useCloseOnSurfaceChange 切面收起。
 * ★ 与 ui/Select 的差别：触发器是**可编辑 input**（combobox）—— 直接打字就是在配
 *   新服务器；面板条目上的动作钮标 data-act，焦点在其上时 Enter 放行给按钮自己。
 */
function ServerSelect({
  servers,
  accounts,
  selectedUrl,
  url,
  busy,
  onEditUrl,
  onPick,
  onRemove,
  onManual
}: {
  servers: ServerEntry[]
  /** 服务器 URL → 本机保存的登录信息（面板副行、免密判据、TLS 开关的还原值） */
  accounts: Record<string, ServerCredentialSummary>
  selectedUrl: string | null
  /** 触发器 input 的当前值（受控，地址在父组件是唯一事实） */
  url: string
  busy: boolean
  onEditUrl: (value: string) => void
  onPick: (server: ServerEntry) => void
  onRemove: (server: ServerEntry) => void
  onManual: () => void
}) {
  const [open, setOpen] = useState(false)
  // 键盘高亮：打开时落在当前选中项，方向键移动、Enter 确认；鼠标 hover 同步它
  const [hi, setHi] = useState(0)
  const [pos, setPos] = useState<{ left: number; top: number; width: number } | null>(null)
  const boxRef = useRef<HTMLDivElement | null>(null)
  const popRef = useRef<HTMLDivElement | null>(null)

  // 高亮索引与 items 数组对齐：已保存服务器占 0..n-1，「手动输入」固定是末项
  const manualIdx = servers.length
  const curIdx = servers.findIndex((s) => s.url === selectedUrl)
  const cur = curIdx >= 0 ? servers[curIdx] : null

  // 依据触发器矩形定弹层位置：下方放不下且上方放得下时向上翻（ui/Select 同款）
  const place = () => {
    const b = boxRef.current?.getBoundingClientRect()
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
      if (!boxRef.current?.contains(t) && !popRef.current?.contains(t)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      /*
       * ★ 键盘劫持的范围必须跟着焦点走，否则会吃掉整个表单：
       *   焦点不在 combobox 触发器 / 面板里时（账号、密码框打字），一个键都不劫持 ——
       *   之前 Space 在这里被全局拦成「确认高亮项」，在账号框按空格 = 表单被清空重填，
       *   体感就是「手动模式下没法输入」。Esc 是唯一保留的全局键（只关面板，无副作用）。
       */
      const ae = document.activeElement
      const inBox = boxRef.current?.contains(ae) ?? false
      const inPop = popRef.current?.contains(ae) ?? false
      if (e.key === 'Escape') {
        e.stopPropagation()
        setOpen(false)
        return
      }
      if (!inBox && !inPop) return
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const n = manualIdx + 1
        setHi((i) => (e.key === 'ArrowDown' ? (i + 1) % n : (i - 1 + n) % n))
        return
      }
      if (e.key === 'Enter') {
        // 面板内按钮自己响应 Enter（条目 / 动作钮的原生 click），不抢
        if (inPop) return
        e.preventDefault()
        if (hi === manualIdx) {
          onManual()
        } else {
          const server = servers[hi]
          if (server) onPick(server)
        }
        setOpen(false)
        return
      }
      // Space：一律放行 —— 触发器里是普通字符，面板条目聚焦时交给按钮原生激活
      if (e.key === ' ') return
      if (e.key === 'Tab') setOpen(false)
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

  return (
    <>
      {/* 触发器 = 可编辑 combobox：globe + 地址 input + 备注 pill + 展开钮。
          聚焦或点展开钮都会带出面板；直接打字走 onEditUrl（父组件会把选中态清掉） */}
      <div ref={boxRef} className={`${ICON_FIELD}${open ? ' border-accent bg-surface' : ''}`}>
        <Icon name="i-globe" className="h-3.5 w-3.5 flex-none text-ink-3" />
        <input
          id="login-server"
          className={FIELD_INPUT}
          value={url}
          placeholder="选择已保存的服务器，或手动输入"
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-label="服务器地址"
          disabled={busy}
          onFocus={() => {
            if (!open) {
              setHi(curIdx < 0 ? manualIdx : curIdx)
              setOpen(true)
            }
          }}
          onChange={(event) => onEditUrl(event.target.value)}
        />
        {cur ? <span className={SEL_PILL}>{cur.name}</span> : null}
        <button
          type="button"
          aria-label={open ? '收起服务器列表' : '展开服务器列表'}
          className="bg-transparent border-0 cursor-pointer flex flex-none items-center p-0 text-ink-3 transition-none hover:text-ink-2"
          onClick={toggle}
        >
          <Icon
            name="i-chev-down"
            className={`h-3.5 w-3.5 transition-transform duration-150${open ? ' rotate-180' : ''}`}
          />
        </button>
      </div>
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
            {servers.length > 0 ? (
              <div className="flex flex-none items-center justify-between px-2 pb-0.5 pt-1">
                <span className="text-ui font-medium text-ink-2">已保存的登录</span>
                <button
                  type="button"
                  className="bg-transparent border-0 cursor-pointer flex flex-none items-center gap-0.5 p-0 text-label text-ink-3 transition-none hover:text-ink-2"
                  onClick={() => setOpen(false)}
                >
                  {servers.length}
                  <Icon name="i-chev-down" className="h-3 w-3 rotate-180" />
                </button>
              </div>
            ) : null}
            {servers.map((server, i) => {
              const account = accounts[server.url]?.username
              return (
                <div
                  key={server.url}
                  className={`flex flex-none gap-2.5 items-center px-2 py-1.5 rounded-md${
                    i === hi ? ' bg-surface-2' : selectedUrl === server.url ? ' bg-accent-soft' : ''
                  }`}
                  onMouseEnter={() => setHi(i)}
                >
                  {/* 备注名首字母的圆头像（accent 底白字） */}
                  <span className="bg-accent flex h-7 w-7 flex-none items-center justify-center rounded-full text-ui font-semibold text-white">
                    {(server.name || '?').charAt(0).toUpperCase()}
                  </span>
                  <button
                    type="button"
                    role="option"
                    aria-selected={selectedUrl === server.url}
                    disabled={busy}
                    className="border-0 bg-transparent cursor-pointer disabled:cursor-default disabled:opacity-60 flex flex-1 flex-col gap-[2px] items-start min-w-0 p-0 text-left transition-none"
                    onClick={() => {
                      onPick(server)
                      setOpen(false)
                    }}
                  >
                    <span className="flex w-full items-center min-w-0 text-body text-ink">
                      <span className="min-w-0 truncate">{server.name}</span>
                    </span>
                    <span className="w-full truncate text-ui text-ink-3">
                      {account ? `${account} · ${server.url}` : server.url}
                    </span>
                  </button>
                  {/* 移除：连同本机凭据一起清掉；随条目高亮显形（hover 与键盘共用 hi） */}
                  <button
                    type="button"
                    data-act="1"
                    aria-label={`移除 ${server.name}`}
                    disabled={busy}
                    className={`${SEL_ACT} ${i === hi ? 'opacity-100 text-ink-3 hover:text-danger' : 'opacity-0'} focus-visible:opacity-100`}
                    onClick={() => {
                      setOpen(false)
                      onRemove(server)
                    }}
                  >
                    <Icon name="i-close" />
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
              aria-selected={!cur}
              disabled={busy}
              className={`border-0 bg-transparent cursor-pointer disabled:cursor-default disabled:opacity-60 flex w-full flex-none gap-1.5 items-center justify-center px-2 py-2 text-body text-accent transition-none${manualIdx === hi ? ' bg-surface-2' : ''}`}
              onMouseEnter={() => setHi(manualIdx)}
              onClick={() => {
                onManual()
                setOpen(false)
              }}
            >
              <Icon name="i-plus" className="h-3.5 w-3.5 flex-none" />
              手动输入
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

  // 离开这一页（登录成功、或按本地使用）时把定时器收掉，别让它再去动一个已经卸下的组件
  useEffect(() => () => window.clearTimeout(hideTimer.current), [])

  /*
   * 进这一页时清掉上一页残留的提示。整屏已经换过来了，那条「已退出登录」要说的事
   * 由界面自己说完了；留着它只会压在窗口顶部中央（toast 只活 3 秒，
   * 但第一眼看到的就是被糊住的样子）。
   */
  useEffect(() => {
    const { toasts, dismiss } = useToasts.getState()
    for (const item of toasts) dismiss(item.id)
  }, [])

  // 登录态窗口锁：这一页显示期间窗口固定为 1024×680，并锁死缩放入口、堵死一切最大化
  // 途径（双击 drag 区 / 拖边吸附 / 系统快捷键，见 main/window-form.ts 的
  // setWindowLoginLock）；离开（登录成功 / 本地使用）时还原进登录页之前那份尺寸。
  // StrictMode 的双挂载是成对的开关，主进程那一侧对 false/true 连发做了防闪处理。
  useEffect(() => {
    void window.songloft.window.setLocked(true)
    /*
     * ★ 挂载后必须补一次 nudge：App 首帧那次 nudge 算的是主界面的拖拽区域，登录页是
     *   后来才整屏换上去的 —— no-drag 的「本地使用」钮 / 窗控没进新算的区域，
     *   按下会被吞成拖窗口（点不动的「无反应」）。任何一次尺寸变化都会让 Chromium
     *   重算，1px 往返用户看不见（疗法与 App.tsx 首帧那一次相同）。
     */
    const timer = window.setTimeout(() => void window.songloft.window.nudge(), 100)
    return () => {
      window.clearTimeout(timer)
      void window.songloft.window.setLocked(false)
    }
  }, [])

  const [url, setUrl] = useState('')
  const [name, setName] = useState('')
  // 刻意留空：预填「admin」会让人顺手回车，撞上「用户名或密码不正确」才发现用户名错了
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [probing, setProbing] = useState(false)
  const [probeResult, setProbeResult] = useState<Awaited<ReturnType<typeof probe>> | null>(null)
  const [localError, setLocalError] = useState<string | null>(null)
  /** 各已保存服务器上登录过的账号名与当时的 TLS 放行设置（服务器 URL → 摘要） */
  const [accounts, setAccounts] = useState<Record<string, ServerCredentialSummary>>({})

  /*
   * 服务器字段是 combobox：既能从面板选已保存的服务器（saved），也能直接键入新地址
   * （manual）。saved 模式下地址/备注名由选中的服务器派生；选中「有凭据」的服务器时
   * 密码可以留空 —— 免密登录（用本机保存的 Token 直接进）。
   */
  const [mode, setMode] = useState<'saved' | 'manual'>(servers.length > 0 ? 'saved' : 'manual')
  /** saved 模式下选中的服务器 URL（null = 尚未选定，等 servers 到达后按默认规则挑一台） */
  const [selectedUrl, setSelectedUrl] = useState<string | null>(null)
  // 当前登录的服务器（AppSettings，不是 UI 档位）：进「切换账号」时默认选中它
  const activeServerUrl = useSettings((s) => s.settings.activeServerUrl)

  /*
   * 默认选中：优先「当前登录的那台」——从设置「切换账号」进来时表单就是当前服务器；
   * 没有会话则 servers[0]。选中即预填表单。
   * ★ 只做**一次**（autoPickedRef），且判定依据不能是 selectedUrl == null：
   *   「手动输入」也会把 selectedUrl 清成 null —— 拿它当「尚未选定」的判据的话，
   *   effect 会在用户切手动后的下一拍把表单打回 saved + hasCreds（全字段只读），
   *   表现就是「选了手动输入，表单依然锁死」。跑过一次后，模式切换完全交给用户。
   */
  const autoPickedRef = useRef(false)
  useEffect(() => {
    if (autoPickedRef.current || servers.length === 0) return
    const target =
      (activeServerUrl ? servers.find((s) => s.url === activeServerUrl) : undefined) ?? servers[0]
    if (!target) return
    autoPickedRef.current = true
    setMode('saved')
    setSelectedUrl(target.url)
    setUrl(target.url)
    setName(target.name)
    setProbeResult(null)
    setLocalError(null)
  }, [servers, activeServerUrl])

  /*
   * 账号名那一份快照的重读时机：它同时是「哪些服务器还有凭据」的判据（键集即信息），
   * 所以退出登录之后必须重读 —— 凭据抹掉了而 servers 不变，只按 servers 重读的话，
   * 刚退出的那台还会挂着「免密登录」的绿 hint 与锁图标。
   */
  useEffect(() => {
    void window.songloft.servers
      .accounts()
      .then(setAccounts)
      .catch(() => undefined)
  }, [servers])

  /*
   * 账号名要在**凭据快照到达之后**补填。
   *
   * accounts 是异步读回来的，而「自动选中当前服务器」那一步往往比它早 —— 只在自动选中里
   * setUsername 的话，从设置「切换账号」进来时账号框是空的（凭据在，账号名还没到）。
   * ★ 只在用户没动过账号框时补：清空重填是明确动作，不能被一次迟到的快照盖掉。
   */
  const usernameTouchedRef = useRef(false)
  useEffect(() => {
    if (mode !== 'saved' || !selectedUrl || usernameTouchedRef.current) return
    const account = accounts[selectedUrl]?.username
    if (account && account !== username) setUsername(account)
  }, [accounts, mode, selectedUrl, username])

  /*
   * 「允许无效 TLS 证书」跟着保存的登录信息走：选中一台已保存的服务器时恢复它上次登录
   * 时的值；手动输入是一台新服务器，一律关掉（由 pickManual / editUrl 负责）。
   * ★ appliedTlsRef 记「已经按哪台服务器对过一次」：accounts 重读或用户当场改开关后，
   *   不该再把值拽回去。
   */
  const appliedTlsRef = useRef<string | null>(null)
  useEffect(() => {
    if (mode !== 'saved' || !selectedUrl) {
      appliedTlsRef.current = null
      return
    }
    const summary = accounts[selectedUrl]
    if (!summary || appliedTlsRef.current === selectedUrl) return
    appliedTlsRef.current = selectedUrl
    if (summary.skipTlsVerify !== settings.skipTlsVerify) {
      void update({ skipTlsVerify: summary.skipTlsVerify })
    }
  }, [accounts, mode, selectedUrl, settings.skipTlsVerify, update])

  /** 选定一台已保存服务器：填表（地址、备注名、已知的账号名）+ 切 saved 模式 */
  const pickSaved = (server: (typeof servers)[number]): void => {
    setMode('saved')
    setSelectedUrl(server.url)
    setUrl(server.url)
    setName(server.name)
    // 换了服务器，「用户改过账号框」这件事不再适用：让下面那条 effect 去补账号名
    usernameTouchedRef.current = false
    const account = accounts[server.url]?.username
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
    usernameTouchedRef.current = false
    // 新服务器不该继承上一台的 TLS 放行
    if (tlsOn) void update({ skipTlsVerify: false })
    setProbeResult(null)
    setLocalError(null)
  }

  /** 直接在触发器里编辑地址：一旦动了字就是在配新服务器，选中态立即解除 */
  const editUrl = (value: string): void => {
    setUrl(value)
    if (mode === 'saved') {
      setMode('manual')
      setSelectedUrl(null)
      setName('')
      usernameTouchedRef.current = false
      if (tlsOn) void update({ skipTlsVerify: false })
    }
    setProbeResult(null)
    setLocalError(null)
  }

  /** 下拉条目的「移除」：连同本机凭据一起清掉；删的是当前选中项的话回退手动模式 */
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
    /*
     * 免密登录：选中的是本机存过凭据的服务器、密码留空 —— 用保存的 Token 直接进
     * （副标题承诺的「选择已保存的服务器账号即可免密登录」就是这一条）。
     * 失败（Token 过期等）会停在登录页，原因落成 error 显示在状态行。
     */
    if (mode === 'saved' && selectedUrl && selectedUrl in accounts && !password) {
      await switchServer(selectedUrl)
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

  /** 探测到的服务端版本与兼容契约的关系（探测失败 / 无版本时不提示） */
  const probeCompat =
    probeResult?.ok && probeResult.version ? serverCompatibility(probeResult.version) : null

  /** 选中的服务器本机有没有存凭据（决定免密 hint、锁图标与免密提交分支） */
  const hasCreds = mode === 'saved' && selectedUrl != null && selectedUrl in accounts
  const tlsOn = settings.skipTlsVerify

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
    /*
     * 版式是**左右两栏**：左栏一整块毛玻璃（品牌信息浮在玻璃上），右栏就是表单本行 ——
     * 表单不再套卡片，字段直接排在这一栏的底色里（旧 renderer 的 .login 也是这个口径）。
     * 毛玻璃怎么来的、为什么这里可以用 backdrop-filter，见 theme.css 的
     * .login-aura / .login-glass。
     */
    <div className="relative grid h-full grid-cols-2 grid-rows-[minmax(0,1fr)] overflow-hidden bg-surface-2 [@media(max-width:820px)]:grid-cols-1">
      {/*
        登录页的「标题栏」：无边框窗口没有系统标题栏，主界面靠 .titlebar 顶条拖动，
        这一页整屏覆盖把它盖掉了 —— 补一条同款拖拽区。
        ★ 结构与 WinTopBar **同构**：本地使用钮 / 窗控是 .titlebar 的**后代**，
          no-drag 由 base.css 的 `.titlebar button` 后代规则统一给出。此前它们是拖拽条
          的**兄弟**、各自显式 no-drag —— 重叠兄弟的拖拽区域减法在命中时不可靠
          （Chromium 命中上层按钮前就被下层兄弟的 drag 矩形吃成了拖窗口，
          「本地使用」点不动的根因；nudge 补救也盖不住这种结构性重叠）。
          与主界面顶栏完全同构后，行为必然一致（主界面的顶栏按钮一直是可点的）。
      */}
      <div className="titlebar absolute flex-none inset-x-0 top-0 z-2 h-11">
        {/* 本地使用：回免登录主界面（useAuth.closeLogin，guest 一位 → 主界面）。
            这颗钮是「不连服务器」的常驻出口 —— 点它就一定是本地使用，与登录状态无关 */}
        <button
          type="button"
          aria-label="本地使用"
          className="[&_.icon]:h-[15px] [&_.icon]:w-[15px] absolute cursor-pointer duration-150 flex-none flex gap-[5px] hover:bg-surface-2 hover:text-ink items-center left-[18px] px-[7px] py-[3px] rounded-ctl text-label text-ink-2 top-2.5 transition-all"
          onClick={closeLogin}
        >
          <Icon name="i-back" />
          本地使用
        </button>

        {/* 窗口控制：登录页盖掉了主界面的窗控；最大化按钮不设 —— 登录态窗口已锁死
            尺寸（window:set-locked），放一颗点了没反应的钮只会让人困惑。
            位置对齐 WinTopBar（钮 h-6 垂直居中于 44px 条；右缘 14px） */}
        <div className="[&_.icon]:h-[13px] [&_.icon]:w-[13px] [&_button.close:hover]:bg-[#E5534B] [&_button.close:hover]:text-white [&_button:hover]:bg-surface-2 [&_button]:text-ink-2 [&_button]:grid [&_button]:h-6 [&_button]:place-items-center [&_button]:rounded-ctl [&_button]:w-6 absolute flex gap-0.5 right-3.5 top-2.5">
          <button aria-label="最小化" onClick={() => void window.songloft.window.minimize()}>
            <Icon name="i-min" />
          </button>
          <button
            aria-label="关闭"
            className="close"
            onClick={() => void window.songloft.window.close()}
          >
            <Icon name="i-close" />
          </button>
        </div>
      </div>

      {/* 左列：整块毛玻璃（.login-aura 是它采样的光斑层，.login-glass 是玻璃本身）。
          窗口矮于 620px 时 padding 收缩、特性列表整块让位 —— 表单列是最不能被挤的；
          窄于 820px 时整列让位：那点宽度里玻璃没有可采样的余地，留着只会挤表单 */}
      <div className="login-aura [@media(max-width:820px)]:hidden">
        <div className="login-glass flex flex-col gap-5 h-full justify-center p-[60px] [@media(max-height:620px)]:gap-3 [@media(max-height:620px)]:p-8">
          {/* 品牌行：图标在左、名称在右（名称单独起一行会把左列顶部拉得很长） */}
          <div className="flex gap-4 items-center">
            <img
              src="./icon.png"
              alt=""
              className="shadow-[var(--shadow)] h-[68px] rounded-md w-[68px] [@media(max-height:620px)]:h-[52px] [@media(max-height:620px)]:w-[52px]"
              onError={(e) => (e.currentTarget.style.visibility = 'hidden')}
            />
            <h1 className="font-bold m-0 text-[36px] text-ink tracking-[-0.03em]">SONGLOFT</h1>
          </div>
          <p className="m-0 max-w-[40ch] leading-[1.85] text-title text-ink-2">
            自托管音乐库的桌面客户端。连上你自己的 songloft
            后端，本地文件、网络歌曲与电台都在一个曲库里管。
          </p>
          <div className="flex flex-col gap-2.5 [@media(max-height:620px)]:hidden">
            {FEATURES.map((feature) => (
              <div key={feature.text} className="flex gap-2.5 items-center text-body text-ink-2">
                <span className="bg-accent-soft flex flex-none h-7 items-center justify-center rounded-ctl text-accent w-7">
                  <Icon name={feature.icon} className="h-3.5 w-3.5" />
                </span>
                <span>{feature.text}</span>
              </div>
            ))}
          </div>
          <div className="border-line border-solid border-t flex gap-2 items-center mt-3 pt-4 text-ui text-ink-3 [@media(max-height:620px)]:hidden">
            <Icon name="i-lock" className="h-3.5 w-3.5 flex-none" />
            <span>凭据只保存在本机，直连你自己的服务器</span>
          </div>
        </div>
      </div>

      {/* 表单这一列自己纵向滚；滚动条平时不显形（见上）。
          scrollbar-gutter: stable both-edges 让滚动槽一直留着，居中的表单不被它推偏 */}
      <div
        className="flex overflow-y-auto px-8 pb-8 pt-12 [scrollbar-gutter:stable_both-edges] [&::-webkit-scrollbar-thumb]:bg-clip-padding-box [&::-webkit-scrollbar-thumb]:bg-transparent [&::-webkit-scrollbar-thumb]:border-transparent [&::-webkit-scrollbar-thumb]:border-solid [&::-webkit-scrollbar-thumb]:border-0.5 [&::-webkit-scrollbar-thumb]:duration-150 [&::-webkit-scrollbar-thumb]:rounded [&::-webkit-scrollbar-thumb]:transition-[background-color] data-[scrollbar=true]:hover:[&::-webkit-scrollbar-thumb]:bg-[rgba(120,115,140,.5)] data-[scrollbar=true]:[&::-webkit-scrollbar-thumb]:bg-[rgba(120,115,140,.34)]"
        data-scrollbar={atEdge || scrolling ? 'true' : undefined}
        onMouseMove={trackEdge}
        onMouseLeave={() => setAtEdge(false)}
        onScroll={trackScroll}
      >
        <form
          className="flex flex-col gap-3.5 mb-auto ml-auto mr-auto mt-auto w-[min(400px,100%)]"
          noValidate
          onSubmit={handleSubmit}
        >
          <h2 className="font-semibold m-0 text-display text-ink tracking-[-0.02em]">
            连接到服务器
          </h2>
          <div className="mb-1 mt-[-6px] text-body text-ink-3">
            选择已保存的服务器账号即可免密登录，或输入账号密码登录。
          </div>

          {/* 服务器地址：label 行（中英 + 测试连接）+ combobox 触发器 */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-baseline justify-between gap-3">
              <label className="flex items-baseline gap-1.5" htmlFor="login-server">
                <span className={FIELD_LABEL}>服务器地址</span>
                <span className={FIELD_LABEL_EN}>Server URL</span>
              </label>
              <Tooltip content="只测连通性，不登录">
                <button
                  type="button"
                  className={BTN_LINK}
                  disabled={probing}
                  onClick={() => void handleProbe()}
                >
                  {probing ? <Icon name="i-refresh" className="h-3 w-3 animate-spin" /> : null}
                  {probing ? '测试中…' : '测试连接'}
                </button>
              </Tooltip>
            </div>
            <ServerSelect
              servers={servers}
              accounts={accounts}
              selectedUrl={selectedUrl}
              url={url}
              busy={busy}
              onEditUrl={editUrl}
              onPick={pickSaved}
              onRemove={removeSaved}
              onManual={pickManual}
            />

            {/* 备注名：可选字段，用来在「已保存的登录」里区分服务器。
                已选中保存的服务器时跟随它的备注名，凭据已就位则只读。
                地址为空（还没指到任何服务器）时禁用 */}
            <div className="flex flex-col gap-1.5">
              <label className="flex items-baseline gap-1.5" htmlFor="login-name">
                <span className={FIELD_LABEL}>备注名</span>
                <span className={FIELD_LABEL_EN}>Label</span>
                <span className="text-ui text-ink-3">可选</span>
              </label>
              <div className={`${ICON_FIELD}${url.trim() ? '' : ' opacity-70'}`}>
                <Icon name="i-tag" className="h-3.5 w-3.5 flex-none text-ink-3" />
                <input
                  id="login-name"
                  className={FIELD_INPUT}
                  value={name}
                  placeholder="例如「家里的音乐服务器」"
                  disabled={!url.trim() || hasCreds || busy}
                  onChange={(event) => setName(event.target.value)}
                />
              </div>
            </div>
          </div>

          {/* 状态行：探测结果 > 登录错误 > 免密提示 > 手动输入 hint。
              四态同一套内边距与图标位，切态不跳版；aria-live 让读屏也能听到结果 */}
          <div role="status" aria-live="polite">
            {probeResult ? (
              <>
                <div className={`${STATUS_BASE} ${probeResult.ok ? STATUS_OK : STATUS_ERR}`}>
                  <Icon
                    name={probeResult.ok ? 'i-check' : 'i-alert'}
                    className="h-3.5 w-3.5 flex-none"
                  />
                  <span className="min-w-0 truncate">
                    {probeResult.ok
                      ? `连接正常${probeResult.version ? ` · 后端 ${probeResult.version}` : ''}${
                          probeResult.healthy ? '' : '（健康检查未通过）'
                        }${probeResult.elapsedMs > 0 ? ` · ${probeResult.elapsedMs}ms` : ''}`
                      : (probeResult.error ?? '无法连接')}
                  </span>
                </div>
                {probeCompat?.message ? (
                  <span
                    className={`compat-note${probeCompat.level === 'untested' ? ' info' : ''}`}
                    data-compat={probeCompat.level}
                  >
                    {probeCompat.message}
                  </span>
                ) : null}
              </>
            ) : message ? (
              <div className={`${STATUS_BASE} ${STATUS_ERR}`}>
                <Icon name="i-alert" className="h-3.5 w-3.5 flex-none" />
                <span className="min-w-0 truncate">{message}</span>
              </div>
            ) : hasCreds ? (
              <div className={`${STATUS_BASE} ${STATUS_OK}`}>
                <Icon name="i-check" className="h-3.5 w-3.5 flex-none" />
                <span className="min-w-0 truncate">
                  已载入「
                  {servers.find((s) => s.url === selectedUrl)?.name ?? selectedUrl}
                  」，使用本机保存的 Token 登录
                </span>
              </div>
            ) : (
              <div className={`${STATUS_BASE} ${STATUS_HINT}`}>
                <Icon name="i-info" className="h-3.5 w-3.5 flex-none" />
                <span>
                  {mode === 'saved'
                    ? '这台服务器还没存过凭据，登录一次后即可免密'
                    : '手动输入地址，用账号密码登录后会自动保存 Token'}
                </span>
              </div>
            )}
          </div>

          {/* 账号：选中已保存的凭据时只读（账号名跟着凭据存的，不在此处改） */}
          <div className="flex flex-col gap-1.5">
            <label className="flex items-baseline gap-1.5" htmlFor="login-user">
              <span className={FIELD_LABEL}>账号</span>
              <span className={FIELD_LABEL_EN}>Username</span>
            </label>
            <div className={ICON_FIELD}>
              <Icon name="i-user" className="h-3.5 w-3.5 flex-none text-ink-3" />
              <input
                id="login-user"
                className={FIELD_INPUT}
                value={username}
                placeholder="请输入账号"
                autoComplete="username"
                disabled={hasCreds || busy}
                onChange={(event) => {
                  // 用户自己动过账号框：此后不再用凭据里的账号名去覆盖它
                  usernameTouchedRef.current = true
                  setUsername(event.target.value)
                }}
              />
            </div>
          </div>

          {/* 密码：眼睛切换明文。选中已保存的凭据时只读且显示假圆点 —— 本机只存 Token
              不存明文密码，这一格只是「凭据已就位」的视觉；提交走免密分支用不上它 */}
          <div className="flex flex-col gap-1.5">
            <label className="flex items-baseline gap-1.5" htmlFor="login-pass">
              <span className={FIELD_LABEL}>密码</span>
              <span className={FIELD_LABEL_EN}>Password</span>
            </label>
            <div className={ICON_FIELD}>
              <Icon name="i-lock" className="h-3.5 w-3.5 flex-none text-ink-3" />
              <input
                id="login-pass"
                className={FIELD_INPUT}
                type={showPassword && !hasCreds ? 'text' : 'password'}
                value={hasCreds ? '••••••••••••' : password}
                placeholder="请输入密码"
                autoComplete="current-password"
                disabled={hasCreds || busy}
                onChange={(event) => setPassword(event.target.value)}
              />
              {!hasCreds ? (
                <button
                  type="button"
                  aria-label={showPassword ? '隐藏密码' : '显示密码'}
                  className="bg-transparent border-0 cursor-pointer flex flex-none items-center p-0 text-ink-3 transition-colors hover:text-ink-2"
                  onClick={() => setShowPassword((v) => !v)}
                >
                  <Icon name={showPassword ? 'i-eye-off' : 'i-eye'} className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>
          </div>

          {/* TLS 卡片：开启态整卡转暖黄 + 「不校验」徽标 + 描述切换。
              Switch 沿用全局 .switch 类，on 色按设计稿用内联覆写成黄 */}
          <div
            className={`flex items-center gap-3 rounded-card border border-solid px-3 py-2.5 transition-colors duration-150 ${
              tlsOn
                ? 'border-[rgba(214,158,46,.45)] bg-[rgba(255,193,7,.08)]'
                : 'border-line bg-surface'
            }`}
          >
            <span
              className={`flex h-8 w-8 flex-none items-center justify-center rounded-full ${
                tlsOn ? 'bg-[rgba(255,193,7,.16)] text-[#b7791f]' : 'bg-accent-soft text-accent'
              }`}
            >
              <Icon name="i-shield-alert" className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="text-body font-medium text-ink">允许无效 TLS 证书</span>
                {tlsOn ? (
                  <span className="bg-[rgba(255,193,7,.2)] flex-none px-1.5 py-[1px] rounded text-label text-[#b7791f]">
                    不校验
                  </span>
                ) : null}
              </div>
              <div className="mt-[2px] text-ui leading-[1.5] text-ink-3">
                {tlsOn
                  ? '已跳过证书校验，可连接自签名或过期服务端'
                  : '自签名 / 过期证书也可登录，仅限内网使用'}
              </div>
            </div>
            <Switch
              checked={settings.skipTlsVerify}
              onChange={(checked) => void update({ skipTlsVerify: checked })}
              className={`switch flex-none${settings.skipTlsVerify ? ' on' : ''}`}
              style={tlsOn ? { background: '#d69e2e' } : undefined}
              disabled={hasCreds || busy}
              aria-label="忽略证书校验"
            />
          </div>

          <button type="submit" className={BTN_PRIMARY} disabled={busy} aria-busy={busy}>
            {busy ? <Icon name="i-refresh" className="animate-spin" /> : null}
            {busy ? '正在登录…' : '登录'}
          </button>

          {/* 不连服务器的出口：与标题栏那颗「本地使用」同一个动作。
              表单读到最后一句必然是「还得填点什么」，这里给一条不用填的路 */}
          <div className="flex flex-wrap gap-x-1 items-center justify-center pt-1 text-ui text-ink-3">
            还没有服务器？
            <button type="button" className={BTN_TEXT} onClick={closeLogin}>
              先用本地文件播放
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
