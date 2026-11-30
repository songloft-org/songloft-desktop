import { fileURLToPath } from 'node:url'

import { defineConfig } from 'vitest/config'

/**
 * 单测覆盖两块：
 *   · `src/shared` 里的纯函数（歌词解析、URL 拼装、格式化）—— 不 import electron / DOM；
 *   · 渲染层 `state/` 与 `lib/` 里可以脱离窗口跑的逻辑（队列、播放顺序、播放策略、
 *     player-core 的媒体接线：后者自己垫最小 DOM，见 state/test-media-stub.ts）。
 *
 * ★ `@` 别名必须与 electron.vite.config.ts 的 renderer 段一致：渲染层源码里混用
 *   `@/…` 与相对导入，少了它，任何间接 import 到 `@/lib/*` 的模块都跑不起来。
 */
export default defineConfig({
  resolve: {
    alias: {
      '@shared': fileURLToPath(new URL('./src/shared', import.meta.url)),
      '@': fileURLToPath(new URL('./src/renderer/src', import.meta.url))
    }
  },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node'
  }
})
