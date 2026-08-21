import { useEffect, useState } from 'react'
import mermaid from 'mermaid'
import { useTheme } from '@/contexts/ThemeContext'

// 模块级单例：mermaid 只需要 initialize 一次。
// 主题切换时通过 mermaid.initialize({ theme }) 重新配置即可（v11 支持运行时切主题）。
let mermaidInitVersion = 0

function ensureMermaidInit(theme: 'light' | 'dark') {
  const want = theme === 'dark' ? 'dark' : 'default'
  // 每次主题变化都重新 initialize 一下（mermaid 自身缓存已渲 svg，重新 init 不重复）
  // 用一个简单 counter 标记上次 init 用的主题，避免重复 init
  const marker = theme === 'dark' ? 1 : 0
  if (mermaidInitVersion !== marker) {
    mermaid.initialize({
      startOnLoad: false,
      theme: want,
      securityLevel: 'loose',
      fontFamily:
        'ui-sans-serif, system-ui, -apple-system, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif',
      // 避免反复打印「Use <br> for line break」类警告
      flowchart: { htmlLabels: true },
    })
    mermaidInitVersion = marker
  }
}

interface MermaidBlockProps {
  code: string
}

/**
 * 客户端异步渲染 mermaid 图。失败时回退到原始代码 + 错误信息。
 * 服务端不渲染（避免 mermaid 在 Node 跑），用占位 div 提示客户端会替换。
 */
export function MermaidBlock({ code }: MermaidBlockProps) {
  const { theme } = useTheme()
  const [svg, setSvg] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    async function render() {
      try {
        ensureMermaidInit(theme)
        // 每次用新 id 避免 mermaid 内部 dedup
        const id = `mermaid-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
        const result = await mermaid.render(id, code)
        if (!cancelled) {
          setSvg(result.svg)
          setError(null)
        }
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : String(e))
          setSvg(null)
        }
      }
    }
    render()
    return () => {
      cancelled = true
    }
  }, [code, theme])

  if (error) {
    return (
      <div className="my-6 rounded-lg border border-red-200 bg-red-50/40 p-4 dark:border-red-900/50 dark:bg-red-950/30">
        <p className="mb-2 text-sm font-semibold text-red-700 dark:text-red-300">
          Mermaid 渲染失败（{error}）
        </p>
        <pre className="m-0 overflow-x-auto rounded bg-bg-2 p-3 text-xs leading-relaxed">
          <code>{code}</code>
        </pre>
      </div>
    )
  }

  if (!svg) {
    return (
      <div className="my-6 flex h-32 items-center justify-center rounded-lg border border-line bg-bg-2/40 text-sm text-muted">
        渲染图中…
      </div>
    )
  }

  return (
    <div
      className="mermaid-diagram my-6 flex justify-center overflow-x-auto rounded-lg border border-line bg-bg p-4"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  )
}
