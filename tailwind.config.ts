import type { Config } from 'tailwindcss'

// 编辑出版 / 暖白风格，对齐 pi-intro.html 的视觉语言。
// 颜色都是 CSS 变量（在 src/index.css 里定义），方便 dark 主题切换。
const config: Config = {
  content: [
    './index.html',
    './src/**/*.{ts,tsx}',
    './src/content/**/*.md',
  ],
  darkMode: ['selector', '[data-theme="dark"]'],
  theme: {
    extend: {
      colors: {
        bg: 'var(--bg)',
        surface: 'var(--surface)',
        line: 'var(--line)',
        lineSoft: 'var(--line-soft)',
        ink: 'var(--ink)',
        ink2: 'var(--ink-2)',
        muted: 'var(--muted)',
        primary: 'var(--primary)',
        primarySoft: 'var(--primary-soft)',
        accent: 'var(--accent)',
        accentSoft: 'var(--accent-soft)',
        codeBg: 'var(--code-bg)',
      },
      fontFamily: {
        // 衬线：DM Serif Display（拉丁）+ 思源宋体 / 宋体（中文回退）
        serif: [
          'DM Serif Display',
          'Source Han Serif SC',
          'Songti SC',
          'STSong',
          'SimSun',
          'serif',
        ],
        // 正文：Outfit + 系统中文字体
        sans: [
          'Outfit',
          'PingFang SC',
          'Microsoft YaHei',
          'system-ui',
          '-apple-system',
          'sans-serif',
        ],
        // 代码：JetBrains Mono
        mono: [
          'JetBrains Mono',
          'ui-monospace',
          'SFMono-Regular',
          'Menlo',
          'Consolas',
          'monospace',
        ],
      },
      boxShadow: {
        soft:
          '0 1px 0 var(--shadow-1), 0 8px 24px -12px var(--shadow-2)',
        ring: '0 0 0 1px var(--shadow-3)',
      },
      maxWidth: {
        prose: '720px',
      },
      typography: {
        DEFAULT: {
          css: {
            color: 'inherit',
          },
        },
      },
    },
  },
  plugins: [],
}

export default config
