import { CoverArt, Icon } from './ui/Icon'
import { Tooltip } from './ui/Tooltip'

const CTRL =
  'grid place-items-center rounded-md text-ink-2 duration-[120ms] transition-all hover:bg-surface-2 hover:text-ink h-7 w-7 disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-ink-2'

/**
 * 底部播放条（阶段一的骨架版）。
 *
 * 布局与原型一致：左封面 + 标题/歌手两行，中间三颗控制与 3px 细进度线，
 * 右侧音量、播放模式、DLNA 与队列入口。真正的播放状态在阶段四接上
 * state/player，届时本组件换成读 store 的实现，版式不变。
 */
export function PlayerBar() {
  return (
    <div className="playerbar items-center bg-surface border-line border-t flex flex-none gap-3.5 h-14 px-3.5 py-0">
      <div className="items-center flex flex-none gap-2.5 max-w-[210px] min-w-0">
        <div className="cover-art bg-[linear-gradient(135deg,#DDD9F6,#C9C3EE)] h-9 items-center justify-center flex flex-none overflow-hidden rounded-md text-white/70 w-9">
          <CoverArt className="h-9 w-9" />
        </div>
        <div className="flex flex-col min-w-0">
          <span className="playerbar-title truncate text-[11.5px] font-semibold text-ink">
            未在播放
          </span>
          <span className="truncate text-[10px] text-ink-3">选一首歌开始</span>
        </div>
      </div>

      <div className="flex flex-1 flex-col items-center gap-1 min-w-0">
        <div className="items-center flex gap-1">
          <Tooltip content="上一首">
            <button className={CTRL} disabled>
              <Icon name="i-prev" />
            </button>
          </Tooltip>
          <button
            className="bg-accent hover:brightness-[1.07] text-white grid h-8 w-8 place-items-center rounded-full duration-[120ms] transition-all disabled:opacity-45"
            disabled
            aria-label="播放"
          >
            <Icon name="i-play" className="h-[15px] w-[15px]" />
          </button>
          <Tooltip content="下一首">
            <button className={CTRL} disabled>
              <Icon name="i-next" />
            </button>
          </Tooltip>
        </div>
        <div className="items-center flex gap-2 w-full max-w-[420px]">
          <span className="text-[9px] text-ink-3 tabular-nums">0:00</span>
          <div className="progress bg-line flex-1 h-[3px] relative rounded-full overflow-hidden">
            <i className="progress-fill bg-accent absolute inset-y-0 left-0 rounded-full w-0" />
          </div>
          <span className="text-[9px] text-ink-3 tabular-nums">0:00</span>
        </div>
      </div>

      <div className="items-center flex flex-none gap-1">
        <Tooltip content="播放模式">
          <button className={CTRL} disabled>
            <Icon name="i-repeat" />
          </button>
        </Tooltip>
        <Tooltip content="音量">
          <button className={CTRL} disabled>
            <Icon name="i-volume" />
          </button>
        </Tooltip>
        <Tooltip content="投送到音箱">
          <button className={CTRL} disabled>
            <Icon name="i-cast" />
          </button>
        </Tooltip>
        <Tooltip content="播放队列">
          <button className={CTRL} disabled>
            <Icon name="i-queue" />
          </button>
        </Tooltip>
      </div>
    </div>
  )
}
