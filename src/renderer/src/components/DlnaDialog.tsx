/**
 * 「投送到音箱」对话框（控制栏那颗投送钮点出来）。
 *
 * 功能与交互照旧 renderer 的 DlnaDialog（renderer-ui2-20261123）移植，三条核心语义原样保留：
 *
 * ★ **控制栏那颗投送钮永远是「打开这个框」**，不随激活状态改行为 —— 切换出口
 *   （本机 ↔ 某台音箱）一律在框里点，用户在按下去之前就能看到自己会切到哪儿。
 *
 * ★ **当前出口只有一个表达方式：设备列表里被置顶且高亮的那一行**（没在投送时则是
 *   「本机播放」那一行）。不加横幅 / 副标题去说同一件事 —— 两处一起说反而要人判断。
 *
 * ★ 设备列表由**本机**发现（主进程发 SSDP 组播，见 main/dlna.ts），空列表最常见的原因是
 *   「音箱和电脑不在一个网段」—— 空态文案把这句直接说出来。
 *
 * 视觉按新 renderer 的对话框家族（ConfirmDialog 同款 rc-mask portal 结构）重排；
 * body 沿用旧版的**定高**口径（320px，旧 .dlna-body）：搜索前的空态与搜索后的列表
 * 两种状态高度一致 —— 否则「正在搜索…」跳成几台设备时对话框会突然缩一截，
 * 底下的「重新搜索」跟着往上跳，指针底下当场换了个东西。
 */

import { useEffect, useMemo } from 'react'
import { createPortal } from 'react-dom'

import { Icon } from './ui/Icon'
import { useCloseOnSurfaceChange } from '@/state/useSurfaceClose'
import { useWinHost } from './ui/win-host'
import { useDlna } from '@/state/dlna'

/** 列表里每一行（本机 / 每台设备）共用的排版：两行字 + 右侧的当前出口标记 */
const ROW =
  'flex h-[52px] w-full flex-none items-center gap-2.5 rounded-md px-1.5 text-left transition-colors duration-[120ms]'

/*
 * 框体两种形态的容器类（内容结构完全共用）：
 * · 模态（主形态）：蒙版里居中的浮框，自带大投影 —— 盖在完整界面上，需要从
 *   背景里「浮」出来；
 * · 内联（迷你形态，用户定稿）：队列面板（MQ_PANEL）同款贴靠面板 —— 300 宽、
 *   border + rounded-[10px]，**无投影**（用户明令「无边缘阴影」）：它不是浮在
 *   别的东西上面，而是排在迷你条正下方，窗口矩形就是它的边界。
 */
const BOX_MODAL =
  'bg-surface border-line border-solid border flex w-[300px] flex-col rounded-xl px-[17px] pb-[13px] pt-[15px] shadow-[0_20px_48px_rgba(20,18,40,.26)]'
const BOX_INLINE =
  'bg-surface border-line border-solid border flex w-[300px] flex-none flex-col rounded-[10px] px-[17px] pb-[13px] pt-[15px]'

/**
 * @param inline 内联形态（迷你播放器用）：不 portal、无蒙版、无投影，直接渲染
 *   成队列面板同款的贴靠面板，排在迷你条正下方（App 的 mq-stage 列里）。它自身
 *   就是舞台内容，RO 量到舞台变高后窗口跟着长，不需要垫片常量。
 */
export function DlnaDialog({ inline = false }: { inline?: boolean }): React.JSX.Element | null {
  const open = useDlna((s) => s.dialogOpen)
  const devices = useDlna((s) => s.devices)
  const discovering = useDlna((s) => s.discovering)
  const busy = useDlna((s) => s.busy)
  const error = useDlna((s) => s.error)
  const casting = useDlna((s) => s.casting)
  const activeDevice = useDlna((s) => s.activeDevice)
  /** 真正投放出去过没有（false = 只选了设备，用户还没按播放） */
  const started = useDlna((s) => s.status?.active === true)
  const close = useDlna((s) => s.closeDialog)
  const refresh = useDlna((s) => s.loadDevices)
  const castTo = useDlna((s) => s.castTo)
  const disconnect = useDlna((s) => s.disconnect)

  /**
   * 当前出口**置顶**：投送中那台设备排到设备列表的最前面。
   *
   * ★ 「声音现在从哪儿出」只由这一行的位置 + 高亮表达。列表里没有它（刚重新搜索过 /
   *   这台刚从网上掉了）时，把手头这个对象补到最前面，免得「正在投送」的那一台凭空消失。
   */
  const ordered = useMemo(() => {
    if (!casting || !activeDevice) return devices
    const index = devices.findIndex((item) => item.id === activeDevice.id)
    if (index === 0) return devices
    if (index < 0) return [activeDevice, ...devices]
    return [devices[index], ...devices.slice(0, index), ...devices.slice(index + 1)]
  }, [casting, activeDevice, devices])

  // 蒙版 portal 到 .win：切面时自行关闭，避免盖在新界面上（与其它弹窗同一习惯）
  useCloseOnSurfaceChange(() => {
    if (open) close()
  })
  const { ref, host } = useWinHost<HTMLDivElement>()
  useEffect(() => {
    if (!open) return
    const key = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') close()
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [open, close])

  if (!open) return null

  /**
   * 切回本机播放。先关框再交接：`disconnect` 会把底栏、音量、进度一次性复位
   * （见 state/dlna 的 endCasting），框里那些「正在由音箱播放」的字此刻已全部作废。
   */
  const playOnLocal = (): void => {
    close()
    if (casting) void disconnect()
  }

  /** 「本机播放」与设备行共用的右侧当前出口标记 */
  const currentMark = <span className="text-[11px] text-accent flex-none">当前输出</span>

  const panel = (
    <div
      ref={ref}
      className={inline ? BOX_INLINE : BOX_MODAL}
      role="dialog"
      aria-modal={!inline}
      aria-labelledby="dlna-title"
    >
      <div className="items-center flex gap-2">
        <b id="dlna-title" className="flex-1 text-[13px] font-bold text-ink tracking-[.2px]">
          投送到音箱
        </b>
        <button
          className="grid h-5.5 w-5.5 place-items-center rounded-[5px] text-ink-3 duration-[120ms] transition-all hover:bg-surface-2 hover:text-ink [&_.icon]:h-[13px] [&_.icon]:w-[13px]"
          title="关闭"
          onClick={close}
        >
          <Icon name="i-close" />
        </button>
      </div>

      <div className="mt-2.5 flex h-[320px] flex-col gap-2.5">
        {/*
            有设备列表时才把错误单独摆一行（比如「投送失败」）：列表为空时错误就在
            空态里说，否则会出现「红字 + 标题：没有找到可投送的音箱」自相矛盾的两条。
          */}
        {error && ordered.length > 0 ? (
          <div className="text-danger text-[11px] leading-[1.4]" role="alert">
            {error}
          </div>
        ) : null}

        {/*
            ★ 本机播放**不进可滚动的设备列表**：它是「什么音箱都没搜到」时唯一还能选的
              一项，跟着列表一起被滚走没有道理。
            ★ 文案**不随投送状态变**：「现在声音在谁那儿」由设备列表第一行（置顶 + 高亮）
              表达，这里再说一遍只会让两处抢同一件事。
          */}
        <button
          type="button"
          className={`${ROW} hover:bg-surface-2${!casting ? ' bg-accent/12' : ''}`}
          onClick={playOnLocal}
        >
          <Icon
            name="i-monitor"
            className={`h-5 w-5 flex-none ${casting ? 'text-ink-3' : 'text-accent'}`}
          />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] text-ink">本机播放</span>
            <span className="block text-[11px] text-ink-3">这台电脑的声音输出</span>
          </span>
          {casting ? null : currentMark}
        </button>

        {/* 上面是本机、下面是局域网里找到的音箱：一条细线，两半各是各的 */}
        <div className="border-line border-t" />

        <div className="-mx-1.5 min-h-0 flex-1 overflow-y-auto px-1.5">
          {ordered.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-1.5 px-5 text-center">
              <Icon name="i-cast" className="text-ink-3 h-6 w-6" />
              <div className="text-[12.5px] font-semibold text-ink-2">
                {error
                  ? '拿不到设备列表'
                  : discovering
                    ? '正在搜索局域网…'
                    : '没有找到可投送的音箱'}
              </div>
              <div className="text-[11px] leading-[1.5] text-ink-3">
                {error ??
                  (discovering
                    ? '一轮 SSDP 大约 3 秒'
                    : '确认音箱已开机、与这台电脑在同一网段（发现是在本机做的，不是服务器）')}
              </div>
            </div>
          ) : (
            ordered.map((device) => {
              const current = casting && activeDevice?.id === device.id
              /*
               * 当前出口那一行的副标题换成**状态**（它已置顶且高亮，型号与 IP 此刻没人要看）：
               * 选中设备**不会**自动播放（这类设备收到地址就自己响、客户端按不住），
               * 所以「还得按一下播放」必须说出来，否则用户会以为投送失败了。
               * 其余行仍是「型号 · IP」—— 两台同名音箱靠 IP 才分得清。
               */
              const subtitle = current
                ? started
                  ? '正在由音箱播放（本机已静音）'
                  : '已选为输出，按播放键才开始投放'
                : [device.model, device.host].filter(Boolean).join(' · ') || 'DLNA 渲染器'
              return (
                <button
                  key={device.id}
                  type="button"
                  className={`${ROW} hover:bg-surface-2${current ? ' bg-accent/12' : ''}`}
                  disabled={busy}
                  onClick={() => {
                    /*
                     * 已经是当前出口的那台：点它没有意义（会重新把这一首推过去，位置不变
                     * 但在放的那一首会被打断重开一次），所以只关框。换设备走另一行。
                     */
                    if (current) {
                      close()
                      return
                    }
                    void castTo(device)
                  }}
                >
                  <Icon
                    name="i-cast"
                    className={`h-5 w-5 flex-none ${current ? 'text-accent' : 'text-ink-3'}`}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate text-[13px] text-ink">{device.name}</span>
                      {/*
                          协议标识：设备行本身不说明它是怎么连上的，一枚小标识把「这是音箱、
                          走的是 DLNA」说清楚，也给将来别的投送协议（AirPlay / Chromecast）
                          留位置。跟在名字后面而不是塞进副标题：当前出口那行的副标题被状态占着。
                        */}
                      <span className="border-line text-ink-3 flex-none rounded-[4px] border px-1 py-px text-[9px] leading-none">
                        DLNA
                      </span>
                    </span>
                    <span className="block truncate text-[11px] text-ink-3">{subtitle}</span>
                  </span>
                  {current ? currentMark : null}
                </button>
              )
            })
          )}
        </div>
      </div>

      <div className="mt-3 flex flex-none justify-end gap-1.5">
        <button
          type="button"
          className="ext-btn"
          disabled={discovering || busy}
          onClick={() => void refresh(true)}
        >
          {discovering ? '正在搜索…' : '重新搜索'}
        </button>
        {/*
            关闭这颗钮与标题 ✕ 是同一个动作 —— 留着是因为框里可能只剩「重新搜索」这一颗，
            而「选完了、什么都不改」这件事不该只能靠找 ✕ 或按 Esc 才能表达。
          */}
        <button type="button" className="ext-btn" onClick={close}>
          关闭
        </button>
      </div>
    </div>
  )

  /* 内联形态：不做蒙版不 portal，直接排在迷你条下面（mq-stage 列的自然成员） */
  if (inline) return panel

  // host 尚未解析时（首帧）就地渲染——useLayoutEffect 已在绘制前补上 portal
  const dialog = (
    <div
      /* z-[55]：大屏是 .win 上的 z-50 全窗覆盖层（App 的 fullPlayer 分支），蒙版若
         还挂 z-40 就整个画在大屏底下 —— 表现即大屏里点投送钮「无法唤出」。
         55 > 大屏 50 与 Tooltip 50，又不撞下拉菜单的 z-[60]。 */
      className="rc-mask items-center bg-[rgba(30,27,48,.26)] flex inset-0 justify-center p-3.5 absolute z-[55]"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) close()
      }}
    >
      {panel}
    </div>
  )
  return host ? createPortal(dialog, host) : dialog
}
