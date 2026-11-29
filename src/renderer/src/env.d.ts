/// <reference types="vite/client" />

import type { DetailedHTMLProps, HTMLAttributes } from 'react'

import type { SongloftBridge } from '@shared/bridge'

declare global {
  interface Window {
    /** preload 暴露的白名单（见 src/shared/bridge.ts）——渲染层唯一的跨进程通道 */
    songloft: SongloftBridge
  }
}

// Electron 的 <webview> 是宿主自带的 custom element，React 19 的 JSX 表里没有它。
// 扩展页用它装载真插件页面（独立分区、独立进程），这里只补类型，不改变运行时行为。
declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      webview: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement> & {
        src?: string
        partition?: string
        allowpopups?: boolean
      }
    }
  }
}

export {}
