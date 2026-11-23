import { CoverArt, Icon } from './components/ui/Icon'
import { Tooltip } from './components/ui/Tooltip'
import { windowRole } from './lib/window-role'

const CTRL =
  'grid place-items-center rounded text-ink-2 duration-[120ms] transition-all hover:bg-[rgba(127,119,221,.12)] hover:text-accent h-6 w-6'

/**
 * 迷你窗根。
 *
 * 同一个入口里按 hash 分成两档身份（见 shared/window-role.ts）：
 *   · `mini`      —— 跟随者：主窗口持有播放，这里只显示镜像、把动作发回去；
 *   · `mini-host` —— 宿主：本地文件会话里它就是播放器，没有主窗口。
 *
 * 阶段一先把版面立起来（300×48 一条），阶段六接快照与遥控命令。
 */
export function MiniApp() {
  const role = windowRole()

  return (
    <div className="mini-player bg-surface border-line border-solid border flex items-center gap-2 h-12 px-2 rounded-[10px] shadow-[var(--shadow)] w-[300px] overflow-hidden">
      <div className="mini-cover bg-[linear-gradient(135deg,#DDD9F6,#C9C3EE)] flex-none h-8 overflow-hidden rounded-[6px] text-white/70 w-8">
        <CoverArt className="h-8 w-8" />
      </div>

      <div className="flex flex-col flex-1 min-w-0">
        <span className="truncate text-[10.5px] font-semibold text-ink">未在播放</span>
        <span className="mini-time truncate text-[9px] text-ink-3">
          {role === 'mini-host' ? '本地文件' : 'Songloft'}
        </span>
      </div>

      <div className="items-center flex flex-none gap-0.5">
        <Tooltip content="上一首">
          <button className={CTRL} disabled>
            <Icon name="i-prev" className="h-3.5 w-3.5" />
          </button>
        </Tooltip>
        <button
          className="bg-accent text-white grid h-6.5 w-6.5 place-items-center rounded-full disabled:opacity-45"
          disabled
          aria-label="播放"
        >
          <Icon name="i-play" className="h-3 w-3" />
        </button>
        <Tooltip content="下一首">
          <button className={CTRL} disabled>
            <Icon name="i-next" className="h-3.5 w-3.5" />
          </button>
        </Tooltip>
      </div>
    </div>
  )
}
