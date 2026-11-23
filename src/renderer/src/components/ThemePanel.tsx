import { themes, type ThemeId } from '@/lib/data'
import { Icon } from './ui/Icon'

export type ThemeMode = 'light' | 'dark' | 'auto'

const MODE_OPTS: { id: ThemeMode; label: string }[] = [
  { id: 'auto', label: '跟随系统' },
  { id: 'light', label: '明亮' },
  { id: 'dark', label: '暗黑' }
]

// 与标题栏「音乐/扩展」形态切换 segment 同款（WinTopBar/ExtendedMode 的 .segment 类串）
const MODE_SEG =
  '[&_button.active]:bg-surface [&_button.active]:text-accent [&_button.active]:font-semibold [&_button.active]:shadow-[0_1px_3px_rgba(0,0,0,.08)] [&_button:not(.active):hover]:text-accent [&_button]:text-ink-3 [&_button]:text-[11px] [&_button]:px-2.5 [&_button]:py-[3px] [&_button]:rounded-[5px] [&_button]:whitespace-nowrap items-center bg-surface-2 border-line border-solid border flex gap-0.5 p-0.5 rounded-[7px]'

export function ThemePanel({
  active,
  mode,
  onSelect,
  onMode
}: {
  active: ThemeId
  mode: ThemeMode
  onSelect: (id: ThemeId) => void
  onMode: (m: ThemeMode) => void
}) {
  return (
    <div className="popover theme-panel bg-surface border-line border-solid border p-4 absolute rounded-xl right-6 shadow-[var(--shadow)] top-15 [&_.ph]:items-center [&_.ph]:flex [&_.ph]:justify-between [&_.ph]:mb-3.5 [&_.ph_b]:text-ink [&_.ph_b]:text-[12px] w-[344px]">
      <div className="ph">
        <b>外观主题</b>
        <div className={MODE_SEG}>
          {MODE_OPTS.map((m) => (
            <button
              key={m.id}
              className={mode === m.id ? 'active' : ''}
              onClick={() => onMode(m.id)}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>
      <div className="theme-grid grid gap-2.5 grid-cols-[1fr_1fr]">
        {themes.map((t) => (
          <div
            key={t.id}
            className={`theme-card${active === t.id ? ' active' : ''}`}
            onClick={() => onSelect(t.id)}
          >
            <div className={`tp tp-${t.id}${mode === 'dark' ? ' dk' : ''}`}>
              <div className="tp-top">
                <i></i>
                <i></i>
                <i></i>
              </div>
              <div className="tp-bd">
                <div className="tp-side">
                  <i></i>
                  <i></i>
                  <i></i>
                </div>
                <div className="tp-main">
                  <div className="tp-head">
                    <i className="tp-cv"></i>
                    <span className="tp-tx">
                      <i></i>
                      <i></i>
                    </span>
                  </div>
                  <i className="tp-prog">
                    <i></i>
                  </i>
                  <i className="tp-line"></i>
                  <i className="tp-line s"></i>
                </div>
              </div>
            </div>
            <div className="tn">
              {t.label}
              <Icon name="i-check" className="check" />
            </div>
          </div>
        ))}
      </div>
      <div className="theme-foot text-ink-3 text-[10px] mt-3 text-center">
        {mode === 'auto'
          ? '明暗跟随系统设置实时切换 · 皮肤对所有形态与插件全局生效'
          : '对所有形态与所有插件全局生效'}
      </div>
    </div>
  )
}
