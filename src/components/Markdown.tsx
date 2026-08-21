import { useMemo } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { useHighlightedCode } from '@/lib/markdown'
import { slugify } from '@/lib/slug'
import { Link } from 'react-router-dom'
import { useTheme } from '@/contexts/ThemeContext'
import { MermaidBlock } from '@/components/MermaidBlock'

interface MarkdownProps {
  source: string
  /** 启用章节锚点（默认开） */
  anchorHeadings?: boolean
}

function CodeHighlight({ code, lang }: { code: string; lang?: string }) {
  const { theme } = useTheme()
  const { html, loading } = useHighlightedCode(code, lang, theme)

  if (loading || html === null) {
    // 加载中 / 降级前
    return (
      <pre>
        <code>{code}</code>
      </pre>
    )
  }
  return (
    <div
      // shiki 输出的根元素；用 dangerouslySetInnerHTML 注入
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}

function extractText(node: React.ReactNode): string {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(extractText).join('')
  if (typeof node === 'object' && 'props' in node) {
    const child = (node as { props: { children?: React.ReactNode } }).props
      .children
    return extractText(child)
  }
  return ''
}

interface HeadingProps {
  level: 1 | 2 | 3 | 4
  children?: React.ReactNode
  className?: string
}

function Heading({ level, children, className }: HeadingProps) {
  const text = extractText(children)
  const id = slugify(text)
  const anchor = id && level >= 2 ? (
    <a
      href={`#${id}`}
      className="ml-2 text-muted opacity-0 hover:opacity-100 hover:text-primary no-style transition-opacity"
      aria-label="anchor"
    >
      #
    </a>
  ) : null

  if (level === 1) {
    return (
      <h1 id={id || undefined} className={className}>
        {children}
        {anchor}
      </h1>
    )
  }
  if (level === 2) {
    return (
      <h2 id={id || undefined} className={className}>
        {children}
        {anchor}
      </h2>
    )
  }
  if (level === 3) {
    return (
      <h3 id={id || undefined} className={className}>
        {children}
        {anchor}
      </h3>
    )
  }
  return (
    <h4 id={id || undefined} className={className}>
      {children}
      {anchor}
    </h4>
  )
}

const baseComponents: Components = {
  pre({ children }) {
    // react-markdown 把 ```lang 包装为 <pre><code>，所以这里 children 通常是单个 <code>
    // 我们用 <code> 的 className 提取 lang，并让外层 <pre> 走我们的高亮
    const codeChild = (() => {
      if (!children) return null
      if (Array.isArray(children)) {
        return children.find(
          (c) =>
            typeof c === 'object' &&
            c !== null &&
            'type' in c &&
            (c as { type: unknown }).type === 'code',
        )
      }
      return children
    })()

    const codeProps = (codeChild as { props?: { className?: string; children?: React.ReactNode } } | null)?.props
    const className: string | undefined = codeProps?.className
    const raw: string = String(codeProps?.children ?? '').replace(/\n$/, '')
    const lang = /language-(\w+)/.exec(className || '')?.[1]

    // mermaid 块走客户端异步渲染，不用 shiki
    if (lang === 'mermaid') {
      return <MermaidBlock code={raw} />
    }

    return <CodeHighlight code={raw} lang={lang} />
  },
  a({ href, children, ...props }) {
    if (href && /^https?:\/\//.test(href)) {
      return (
        <a href={href} target="_blank" rel="noreferrer" {...props}>
          {children}
        </a>
      )
    }
    if (href && href.startsWith('/')) {
      return (
        <Link to={href} {...(props as React.AnchorHTMLAttributes<HTMLAnchorElement>)}>
          {children}
        </Link>
      )
    }
    return (
      <a href={href} {...props}>
        {children}
      </a>
    )
  },
  h1({ children, ...props }) {
    return (
      <Heading
        level={1}
        className={(props as { className?: string }).className}
      >
        {children}
      </Heading>
    )
  },
  h2({ children, ...props }) {
    return (
      <Heading
        level={2}
        className={(props as { className?: string }).className}
      >
        {children}
      </Heading>
    )
  },
  h3({ children, ...props }) {
    return (
      <Heading
        level={3}
        className={(props as { className?: string }).className}
      >
        {children}
      </Heading>
    )
  },
  h4({ children, ...props }) {
    return (
      <Heading
        level={4}
        className={(props as { className?: string }).className}
      >
        {children}
      </Heading>
    )
  },
}

export function Markdown({ source, anchorHeadings = true }: MarkdownProps) {
  const components = useMemo(
    () => (anchorHeadings ? baseComponents : baseComponents),
    [anchorHeadings],
  )

  return (
    <div className="prose-doc">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={components}
      >
        {source}
      </ReactMarkdown>
    </div>
  )
}
