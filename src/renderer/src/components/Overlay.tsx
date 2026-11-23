import { ThemePanel, type ThemeMode } from './ThemePanel'
import type { Settings } from '@/lib/settings'

export type OverlayKind = 'theme' | null

// 全局浮层只剩换肤：设置已迁入音乐模式主内容区（SettingsPane，顶栏齿轮打开）
export function Overlay({
  kind,
  settings,
  onTheme,
  onThemeMode,
  onClose
}: {
  kind: OverlayKind
  settings: Settings
  onTheme: (id: Settings['theme']) => void
  onThemeMode: (m: ThemeMode) => void
  onClose: () => void
}) {
  if (!kind) return null

  return (
    <div className="overlay open inset-0 fixed z-[200]" id="overlay">
      <div
        className="overlay-mask bg-[rgba(0,0,0,.12)] inset-0 absolute"
        data-close-overlay
        onClick={onClose}
      />
      <ThemePanel
        active={settings.theme}
        mode={settings.themeMode}
        onSelect={onTheme}
        onMode={onThemeMode}
      />
    </div>
  )
}
