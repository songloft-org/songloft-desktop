import { useUi, type NativeRoute } from '@/state/useUi'
import { Icon } from './ui/Icon'

const SOURCES = [
  { name: 'local', label: '本地', icon: 'i-folder' },
  { name: 'radio', label: '电台', icon: 'i-radio' },
  { name: 'library', label: '服务器', icon: 'i-db' }
] as const

const SEG =
  'segment [&_button.active]:bg-surface [&_button.active]:text-accent [&_button.active]:font-semibold [&_button.active]:shadow-[0_1px_3px_rgba(0,0,0,.08)] [&_button:not(.active):hover]:text-accent [&_button]:text-ink-3 [&_button]:text-[10px] [&_button]:px-[9px] [&_button]:py-[3px] [&_button]:rounded-[5px] items-center bg-surface-2 border-line border-solid border flex gap-0.5 p-0.5 rounded-[7px]'

/**
 * 曲库页顶部的来源切换：本地 / 电台 / 服务器。
 *
 * ★ 三条各占一条路由（也就是各占一个页面槽）：共用一个槽的话，换个来源会把
 *   「服务器」那一半的筛选条件一并卸掉。这里只是 `navigate`，别处不重算任何条件。
 */
export function LibrarySourceSwitch({ active }: { active: NativeRoute['name'] }) {
  const navigate = useUi((state) => state.navigate)

  return (
    <div className={SEG}>
      {SOURCES.map((source) => (
        <button
          key={source.name}
          className={active === source.name ? 'active' : ''}
          onClick={() => navigate({ name: source.name })}
        >
          <span className="flex items-center gap-1">
            <Icon name={source.icon} className="h-3 w-3" />
            {source.label}
          </span>
        </button>
      ))}
    </div>
  )
}
