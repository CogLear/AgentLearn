import { useEffect, useState } from 'react'
import mermaid from 'mermaid'
import { useTheme } from '@/contexts/ThemeContext'
import { getMermaidConfig, type MermaidThemeMode } from '@/lib/mermaid-theme'

// 模块级单例：mermaid 只需要 initialize 一次。
let lastInitMode: MermaidThemeMode | null = null

function ensureMermaidInit(theme: MermaidThemeMode) {
  if (lastInitMode === theme) return
  mermaid.initialize(getMermaidConfig(theme))
  lastInitMode = theme
}

interface MermaidBlockProps {
  code: string
}

export function MermaidBlock({ code }: MermaidBlockProps) {
  const { theme } = useTheme()
  const [svg, setSvg] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [zoom, setZoom] = useState(false)

  useEffect(() => {
    let cancelled = false
    async function render() {
      try {
        ensureMermaidInit(theme)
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

  // ESC 关闭 + 锁 body 滚动
  useEffect(() => {
    if (!zoom) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setZoom(false)
    }
    document.addEventListener('keydown', onKey)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prevOverflow
    }
  }, [zoom])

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
    <>
      <div
        className="mermaid-diagram"
        role="button"
        tabIndex={0}
        aria-label="点击放大图表"
        onClick={() => setZoom(true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            setZoom(true)
          }
        }}
        dangerouslySetInnerHTML={{ __html: svg }}
      />
      {zoom && (
        <div
          className="mermaid-zoom-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="放大的 Mermaid 图表"
          onClick={() => setZoom(false)}
        >
          <button
            type="button"
            className="mermaid-zoom-close"
            aria-label="关闭"
            onClick={(e) => {
              e.stopPropagation()
              setZoom(false)
            }}
          >
            ×
          </button>
          <div
            className="mermaid-zoom-content"
            onClick={(e) => e.stopPropagation()}
            dangerouslySetInnerHTML={{ __html: svg }}
          />
        </div>
      )}
    </>
  )
}
