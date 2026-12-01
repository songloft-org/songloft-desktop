import { Icon } from './Icon'
import { Tooltip } from './Tooltip'

/**
 * 标题栏右侧的三颗窗口钮（最小化 / 最大化 / 关闭）。
 *
 * ★ 音乐面与扩展面都要它，且必须长得一样、落点一样 —— 收成一处，别再各抄一份。
 *   （顶栏 `h-11` 是奇数内容高，任何多出来的一层包裹都会让图标少/多 1px，
 *   见 `BrandLockup` 的注释。）
 *
 * ★ `ml-0.5` 保留在容器上：它是「与前一组图标钮之间比 gap 略宽一点」的那半格，
 *   跟着组件走，调用方不需要再补间距。
 */
export function WindowControls() {
  return (
    <div className="win-ctrls [&_.icon]:h-[13px] [&_.icon]:w-[13px] [&_button.close:hover]:bg-[#E5534B] [&_button.close:hover]:text-white [&_button:hover]:bg-surface-2 [&_button]:text-ink-2 [&_button]:grid [&_button]:h-6 [&_button]:place-items-center [&_button]:rounded-ctl [&_button]:w-6 items-center flex gap-0.5 ml-0.5">
      <Tooltip content="最小化">
        <button onClick={() => void window.songloft.window.minimize()}>
          <Icon name="i-min" />
        </button>
      </Tooltip>
      <Tooltip content="最大化">
        <button onClick={() => void window.songloft.window.toggleMaximize()}>
          <Icon name="i-max" />
        </button>
      </Tooltip>
      <Tooltip content="关闭">
        <button className="close" onClick={() => void window.songloft.window.close()}>
          <Icon name="i-close" />
        </button>
      </Tooltip>
    </div>
  )
}
