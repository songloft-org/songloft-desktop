import { useEffect, useMemo, useRef, useState } from 'react'

import { pluginPageUrl, type JSPlugin } from '@shared/plugin'
import { resourceContext, useAuth } from '@/state/useAuth'
import { useExtensionRuntime, usePlugins } from '@/state/usePlugins'
import { useSettings } from '@/state/useSettings'
import { Icon } from './ui/Icon'

/** Electron 的 `<webview>`：React 不认这个标签，事件与方法都按 DOM 元素用 */
type WebviewElement = HTMLElement & {
  reload: () => void
  setAudioMuted: (muted: boolean) => void
  getURL: () => string
}

const Webview = 'webview' as unknown as React.ElementType

/**
 * 一个扩展的内容面（webview）。
 *
 * ★ 三条硬约束（少一条就静默坏掉）：
 *   1. `partition` 必须是 `persist:songloft-extensions` —— 否则 guest 被宿主 CSP 改写；
 *   2. `allowpopups` —— 否则 guest 里点链接毫无反应，也不报错；
 *   3. `setAudioMuted` / `reload` 必须等 `dom-ready` 之后 —— 之前调用会抛，
 *      而那个异常会掀掉整棵组件树。
 * ★ 这一层必须**一直挂着**（切到商店不卸载）：正在出声的扩展被掐断是最难解释的一类故障。
 */
export function PluginSurface({ plugin, visible }: { plugin: JSPlugin; visible: boolean }) {
  const accessToken = useAuth((state) => state.accessToken)
  const theme = useSettings((state) => state.settings.theme)
  const runtime = useExtensionRuntime(plugin.entryPath)
  const setRuntime = usePlugins((state) => state.setRuntime)
  const [failed, setFailed] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  const [nonce, setNonce] = useState(0)
  const ref = useRef<WebviewElement | null>(null)
  const { baseUrl } = resourceContext()

  const dark =
    theme === 'dark' ||
    (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)

  const src = useMemo(
    () =>
      pluginPageUrl(plugin, {
        baseUrl,
        accessToken,
        theme: dark ? 'dark' : 'light',
        embed: true
      }),
    [plugin, baseUrl, accessToken, dark]
  )

  useEffect(() => {
    const element = ref.current
    if (!element) return

    const onReady = (): void => {
      setReady(true)
      setFailed(null)
    }
    const onFail = (event: Event): void => {
      const detail = event as Event & { errorDescription?: string }
      setFailed(detail.errorDescription || '页面加载失败')
    }
    const onPlaying = (): void => setRuntime(plugin.entryPath, { playing: true })
    const onPaused = (): void => setRuntime(plugin.entryPath, { playing: false })

    element.addEventListener('dom-ready', onReady)
    element.addEventListener('did-fail-load', onFail)
    element.addEventListener('media-started-playing', onPlaying)
    element.addEventListener('media-paused', onPaused)
    return () => {
      element.removeEventListener('dom-ready', onReady)
      element.removeEventListener('did-fail-load', onFail)
      element.removeEventListener('media-started-playing', onPlaying)
      element.removeEventListener('media-paused', onPaused)
      // 扩展被切走 / 卸载：它不再出声，角标必须跟着灭
      setRuntime(plugin.entryPath, { playing: false })
    }
  }, [plugin.entryPath, setRuntime, nonce])

  // 静音要等 dom-ready：之前调用会抛异常并掀掉组件树
  useEffect(() => {
    if (!ready) return
    ref.current?.setAudioMuted(runtime.muted)
  }, [ready, runtime.muted])

  return (
    <div
      className="relative h-full w-full"
      data-hidden={!visible}
      style={{ visibility: visible ? 'visible' : 'hidden' }}
    >
      <Webview
        key={nonce}
        ref={ref}
        src={src}
        partition="persist:songloft-extensions"
        allowpopups="true"
        className="h-full w-full border-0"
      />

      {!ready && !failed ? (
        <div className="absolute inset-0 grid place-items-center bg-surface text-[11px] text-ink-3">
          <div className="flex flex-col items-center gap-2">
            <Icon name="i-sparkles" className="h-5 w-5 animate-pulse" />
            正在加载「{plugin.name}」…
          </div>
        </div>
      ) : null}

      {failed ? (
        <div className="absolute inset-0 grid place-items-center bg-surface">
          <div className="flex max-w-[380px] flex-col items-center gap-2 text-center">
            <Icon name="i-alert" className="h-6 w-6 text-danger" />
            <div className="text-[12px] font-semibold text-ink">扩展页没有加载出来</div>
            <div className="text-[10px] leading-[1.7] text-ink-3">{failed}</div>
            <button
              className="btn-soft mt-1"
              onClick={() => {
                setFailed(null)
                setReady(false)
                setNonce((value) => value + 1)
              }}
            >
              重试
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
