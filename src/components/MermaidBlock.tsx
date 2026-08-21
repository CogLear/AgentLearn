import { useEffect, useRef, useState } from 'react'
import mermaid from 'mermaid'
import { useTheme } from '@/contexts/ThemeContext'
import { getMermaidConfig, type MermaidThemeMode } from '@/lib/mermaid-theme'

let lastInitMode: MermaidThemeMode | null = null

function ensureMermaidInit(theme: MermaidThemeMode) {
  if (lastInitMode === theme) return
  mermaid.initialize(getMermaidConfig(theme))
  lastInitMode = theme
}

interface MermaidBlockProps {
  code: string
}

const MIN_SCALE = 0.2
const MAX_SCALE = 8

export function MermaidBlock({ code }: MermaidBlockProps) {
  const { theme } = useTheme()
  const [svg, setSvg] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  /** 主题/code 变更期间为 true，旧 svg 隐藏；新 svg 到位后 false，新图淡入 */
  const [stale, setStale] = useState(false)
  const [zoom, setZoom] = useState(false)
  const [scale, setScale] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const overlayRef = useRef<HTMLDivElement>(null)
  // 同步给 wheel handler（避免 stale closure）
  const scaleRef = useRef(1)
  const panRef = useRef({ x: 0, y: 0 })
  useEffect(() => {
    scaleRef.current = scale
  }, [scale])
  useEffect(() => {
    panRef.current = pan
  }, [pan])

  useEffect(() => {
    setStale(true) // 进入"重渲中"：旧 svg 淡出
    let cancelled = false
    async function render() {
      try {
        ensureMermaidInit(theme)
        const id = `mermaid-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
        const result = await mermaid.render(id, code)
        if (!cancelled) {
          setSvg(result.svg)
          setError(null)
          setStale(false) // 新 svg 到位：淡入
        }
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : String(e))
          setSvg(null)
          setStale(false)
        }
      }
    }
    render()
    return () => {
      cancelled = true
    }
  }, [code, theme])

  // ESC 关 + 锁滚动 + 关闭时复位
  useEffect(() => {
    if (!zoom) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setZoom(false)
    }
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
      setScale(1)
      setPan({ x: 0, y: 0 })
    }
  }, [zoom])

  // 滚轮缩放：以光标位置为中心，preventDefault 阻止页面滚动
  useEffect(() => {
    if (!zoom) return
    const el = overlayRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      // 用指数函数做平滑缩放，跟 deltaY 实际值挂钩
      // deltaY=-100 (wheel up) → factor≈1.13, deltaY=100 (wheel down) → factor≈0.89
      // 触控板 deltaY=±4 → factor≈1.005（连发累积也可控）
      const factor = Math.exp(-e.deltaY * 0.0012)
      const cur = scaleRef.current
      const next = Math.max(MIN_SCALE, Math.min(MAX_SCALE, cur * factor))
      if (next === cur) return
      const content = contentRef.current
      if (!content) {
        setScale(next)
        return
      }
      const rect = content.getBoundingClientRect()
      const cx = e.clientX - rect.left - rect.width / 2
      const cy = e.clientY - rect.top - rect.height / 2
      const ratio = next / cur
      const p = panRef.current
      setPan({ x: cx - (cx - p.x) * ratio, y: cy - (cy - p.y) * ratio })
      setScale(next)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [zoom])

  const zoomIn = () => setScale((s) => Math.min(MAX_SCALE, s * 1.25))
  const zoomOut = () => setScale((s) => Math.max(MIN_SCALE, s / 1.25))
  const reset = () => {
    setScale(1)
    setPan({ x: 0, y: 0 })
  }

  // 拖拽平移（只在缩放过的时候有意义）
  const onMouseDown = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('button')) return
    setDrag({ x: e.clientX - pan.x, y: e.clientY - pan.y })
  }
  const onMouseMove = (e: React.MouseEvent) => {
    if (!drag) return
    setPan({ x: e.clientX - drag.x, y: e.clientY - drag.y })
  }
  const onMouseUp = () => setDrag(null)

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
        className={`mermaid-diagram${stale ? ' is-stale' : ''}`}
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
          ref={overlayRef}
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
            ref={contentRef}
            className="mermaid-zoom-content"
            onClick={(e) => e.stopPropagation()}
            onMouseDown={onMouseDown}
            onMouseMove={onMouseMove}
            onMouseUp={onMouseUp}
            onMouseLeave={onMouseUp}
            onDoubleClick={(e) => {
              e.stopPropagation()
              reset()
            }}
            style={{ cursor: drag ? 'grabbing' : scale > 1 ? 'grab' : 'default' }}
          >
            <div
              ref={stageRef}
              className="mermaid-zoom-stage"
              style={{
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${scale})`,
                transition: drag ? 'none' : 'transform 0.18s ease-out',
              }}
              dangerouslySetInnerHTML={{ __html: svg }}
            />
            <div className="mermaid-zoom-toolbar" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                onClick={zoomOut}
                disabled={scale <= MIN_SCALE}
                aria-label="缩小"
                title="缩小"
              >
                −
              </button>
              <span className="mermaid-zoom-level" aria-live="polite">
                {Math.round(scale * 100)}%
              </span>
              <button
                type="button"
                onClick={zoomIn}
                disabled={scale >= MAX_SCALE}
                aria-label="放大"
                title="放大"
              >
                +
              </button>
              <span className="mermaid-zoom-sep" aria-hidden="true" />
              <button
                type="button"
                onClick={reset}
                className="mermaid-zoom-reset"
                title="复位"
              >
                适应
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
