import type { SkinId } from '@shared/ipc'

import { useSettings } from '@/state/useSettings'
import { Icon } from './ui/Icon'

/**
 * 换肤浮层：六套皮肤 × 明暗三档。
 *
 * 每个卡片里的「微型预览图」用写死的字面值画（.tp / .tp-* 在 theme.css 里），
 * 不能用 var(--color-*) —— 预览图要展示的是**其它皮肤**长什么样，
 * 而 var() 拿到的是当前皮肤。
 */
const SKIN_OPTS: { id: SkinId; label: string }[] = [
  { id: 'default', label: '暮紫' },
  { id: 'forest', label: '森野' },
  { id: 'sun', label: '暖阳' },
  { id: 'sakura', label: '樱粉' },
  { id: 'ocean', label: '海雾' },
  { id: 'graphite', label: '墨玉' }
]

const MODE_OPTS = [
  { id: 'system', label: '跟随系统' },
  { id: 'light', label: '明亮' },
  { id: 'dark', label: '暗黑' }
] as const

const MODE_SEG =
  '[&_button.active]:bg-surface [&_button.active]:text-accent [&_button.active]:font-semibold [&_button.active]:shadow-[0_1px_3px_rgba(0,0,0,.08)] [&_button:not(.active):hover]:text-accent [&_button]:text-ink-3 [&_button]:text-[11px] [&_button]:px-2.5 [&_button]:py-[3px] [&_button]:rounded-[5px] [&_button]:whitespace-nowrap items-center bg-surface-2 border-line border-solid border flex gap-0.5 p-0.5 rounded-[7px]'

export function ThemePanel() {
  const settings = useSettings((state) => state.settings)
  const patch = useSettings((state) => state.patch)

  // 预览卡按**解析后的**明暗画：theme=system 时跟随系统，不跟随的话预览永远停在亮色
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches
  const dark = settings.theme === 'system' ? prefersDark : settings.theme === 'dark'

  return (
    <div
      className="popover theme-panel bg-surface border-line border-solid border p-4 absolute rounded-xl right-6 shadow-[var(--shadow)] top-15 [&_.ph]:items-center [&_.ph]:flex [&_.ph]:justify-between [&_.ph]:mb-3.5 [&_.ph_b]:text-ink [&_.ph_b]:text-[12px] w-[344px] z-[210]"
      role="dialog"
      aria-label="外观主题"
    >
      <div className="ph">
        <b>外观主题</b>
        <div className={MODE_SEG}>
          {MODE_OPTS.map((mode) => (
            <button
              key={mode.id}
              className={settings.theme === mode.id ? 'active' : ''}
              onClick={() => void patch({ theme: mode.id })}
            >
              {mode.label}
            </button>
          ))}
        </div>
      </div>

      <div className="theme-grid grid gap-2.5 grid-cols-[1fr_1fr]">
        {SKIN_OPTS.map((skin) => (
          <div
            key={skin.id}
            className={`theme-card${settings.skin === skin.id ? ' active' : ''}`}
            role="button"
            tabIndex={0}
            onClick={() => void patch({ skin: skin.id })}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') void patch({ skin: skin.id })
            }}
          >
            <div
              className={`tp ${skin.id === 'default' ? '' : `tp-${skin.id}`}${dark ? ' dk' : ''}`}
            >
              <div className="tp-top">
                <i />
                <i />
                <i />
              </div>
              <div className="tp-bd">
                <div className="tp-side">
                  <i />
                  <i />
                  <i />
                </div>
                <div className="tp-main">
                  <div className="tp-head">
                    <i className="tp-cv" />
                    <span className="tp-tx">
                      <i />
                      <i />
                    </span>
                  </div>
                  <i className="tp-prog">
                    <i />
                  </i>
                  <i className="tp-line" />
                  <i className="tp-line s" />
                </div>
              </div>
            </div>
            <div className="tn">
              {skin.label}
              <Icon name="i-check" className="check" />
            </div>
          </div>
        ))}
      </div>

      <div className="theme-foot text-ink-3 text-[10px] mt-3 text-center">
        {settings.theme === 'system'
          ? '明暗跟随系统设置实时切换 · 皮肤对所有形态与插件全局生效'
          : '对所有形态与所有插件全局生效'}
      </div>
    </div>
  )
}
