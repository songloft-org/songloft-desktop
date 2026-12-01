import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'

const shared = resolve(__dirname, 'src/shared')

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    resolve: {
      alias: { '@shared': shared }
    },
    build: {
      rollupOptions: {
        input: { index: resolve(__dirname, 'src/main/index.ts') }
      }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    resolve: {
      alias: { '@shared': shared }
    },
    build: {
      rollupOptions: {
        input: { index: resolve(__dirname, 'src/preload/index.ts') },
        // sandbox: true 的 preload 不能是 ESM —— 必须留在 CJS。
        output: { format: 'cjs', entryFileNames: '[name].cjs' }
      }
    }
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    resolve: {
      alias: {
        '@shared': shared,
        '@': resolve(__dirname, 'src/renderer/src')
      }
    },
    // Tailwind 4 只接在渲染层：主进程 / preload 是 Node 侧，不需要也不该扫原子类。
    // ★ 不照搬原型的 server.host = true —— 那会把开发服务器暴露到局域网。
    plugins: [react(), tailwindcss()],
    server: {
      port: 5273
    },
    build: {
      rollupOptions: {
        input: { index: resolve(__dirname, 'src/renderer/index.html') },
        output: {
          /*
           * 渲染层只有一个入口，页面槽又全部常驻，于是业务代码与三个运行期依赖原先
           * 全挤在同一个 chunk（1.7MB）里。拆开**不减少总字节**，但有两件实际好处：
           *   · Chromium 可以并行解析几个更小的文件（首屏关键路径上的解析时间）；
           *   · 依赖 chunk 的 hash 只在依赖升级时变 —— 应用代码天天变，以前每次
           *     更新都让用户重下一次 1.7MB。
           *
           * ★ hls.js 必须**排除**：它是动态 import 出来的独立 chunk（只有电台播 HLS 才
           *   加载）。这里把它算进 vendor 会让它被主 chunk 引用，等于把 1.3MB 搬回首屏。
           */
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined
            if (id.includes('hls.js')) return undefined
            // React 运行时放一起：拆成两个 chunk 反而容易制造循环依赖（scheduler 被 react-dom 用）
            if (/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'react'
            return 'vendor'
          }
        }
      }
    }
  }
})
