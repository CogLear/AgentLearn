import { useEffect, useState } from 'react'
import { createHighlighter, type Highlighter } from 'shiki'
import type { Theme } from '@/contexts/ThemeContext'

// shiki 1.x 异步初始化；只做"懒加载单例"。同时加载 light / dark 两套主题。
let highlighterPromise: Promise<Highlighter> | null = null

const SUPPORTED_LANGS = [
  'bash',
  'console',
  'css',
  'html',
  'javascript',
  'json',
  'jsonc',
  'jsx',
  'markdown',
  'python',
  'tsx',
  'typescript',
  'yaml',
] as const

const SHIKI_THEME = {
  light: 'github-light',
  dark: 'github-dark',
} as const

function getHighlighter(): Promise<Highlighter> {
  if (!highlighterPromise) {
    highlighterPromise = createHighlighter({
      themes: [SHIKI_THEME.light, SHIKI_THEME.dark],
      langs: SUPPORTED_LANGS as unknown as string[],
    })
  }
  return highlighterPromise
}

export function isSupportedLang(lang: string | undefined): lang is string {
  if (!lang) return false
  return (SUPPORTED_LANGS as readonly string[]).includes(lang)
}

/**
 * 异步获取高亮后的 HTML。
 * 失败/不支持的语言：返回原始文本（用 <pre><code> 包裹）。
 */
export async function highlightCode(
  code: string,
  lang: string | undefined,
  theme: Theme = 'light',
): Promise<string> {
  try {
    if (isSupportedLang(lang)) {
      const hl = await getHighlighter()
      return hl.codeToHtml(code, {
        lang,
        theme: theme === 'dark' ? SHIKI_THEME.dark : SHIKI_THEME.light,
      })
    }
  } catch (e) {
    console.warn('[shiki] highlight failed:', e)
  }
  // 降级：纯文本
  const escaped = code
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
  return `<pre><code>${escaped}</code></pre>`
}

/**
 * Hook：把 code 异步高亮成 HTML 字符串。
 * loading 时返回 raw（仍受 prose-doc 样式控制）。
 * theme 变化时重高亮（切主题时所有 <pre> 重渲）。
 */
export function useHighlightedCode(
  code: string,
  lang: string | undefined,
  theme: Theme,
): { html: string | null; loading: boolean } {
  const [html, setHtml] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    highlightCode(code, lang, theme)
      .then((out) => {
        if (!cancelled) {
          setHtml(out)
          setLoading(false)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setHtml(null)
          setLoading(false)
        }
      })
    return () => {
      cancelled = true
    }
  }, [code, lang, theme])

  return { html, loading }
}
