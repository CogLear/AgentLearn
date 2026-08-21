import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// import.meta.dirname 在 Node 20.11+ / Node 22 可用，
// 兜底用 fileURLToPath 兼容老环境。
const __dirname =
  (import.meta as { dirname?: string }).dirname ??
  path.dirname(fileURLToPath(import.meta.url))

// 关键点：把 _inbox 暴露给前端 import.meta.glob，必须在 vite root 内。
// Vite glob 的模式是相对 root 的，所以直接写 '/_inbox/*/...' 即可。
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  server: {
    port: 9876,
    host: '127.0.0.1',
    strictPort: false,
  },
  build: {
    target: 'es2020',
    outDir: 'dist',
    sourcemap: false,
  },
})
