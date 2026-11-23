/// <reference types="vite/client" />

import type { SongloftBridge } from '@shared/bridge'

declare global {
  interface Window {
    /** preload 暴露的白名单（见 src/shared/bridge.ts）——渲染层唯一的跨进程通道 */
    songloft: SongloftBridge
  }
}

export {}
