import { Icon } from './ui/Icon'

export type LibrarySource = 'local' | 'radio' | 'server'

const SOURCES: { id: LibrarySource; label: string; icon: string }[] = [
  { id: 'local', label: '本地', icon: 'i-folder' },
  { id: 'radio', label: '电台', icon: 'i-radio' },
  { id: 'server', label: '服务器', icon: 'i-db' }
]

const SEG =
  'segment [&_button.active]:bg-surface [&_button.active]:text-accent [&_button.active]:font-semibold [&_button.active]:shadow-[0_1px_3px_rgba(0,0,0,.08)] [&_button:not(.active):hover]:text-accent [&_button]:text-ink-3 [&_button]:text-[10px] [&_button]:px-[9px] [&_button]:py-[3px] [&_button]:rounded-[5px] items-center bg-surface-2 border-line border-solid border flex gap-0.5 p-0.5 rounded-[7px]'

/**
 * 曲库顶部的来源切换：本地 / 电台 / 服务器（原型 MusicPanes 的那一组）。
 *
 * ★ 受控组件而不是自己 navigate：三个来源落在同一页的不同内容上，
 *   「本地 / 服务器」只换这一页的筛选，「电台」才换到另一页 —— 判断留给页面，
 *   否则这里要替页面记住一堆条件。
 */
export function LibrarySourceSwitch({
  value,
  onChange
}: {
  value: LibrarySource
  onChange: (source: LibrarySource) => void
}) {
  return (
    <div className={SEG}>
      {SOURCES.map((source) => (
        <button
          key={source.id}
          className={value === source.id ? 'active' : ''}
          onClick={() => onChange(source.id)}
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
