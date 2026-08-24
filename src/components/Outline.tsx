import { useEffect, useMemo, useState } from 'react'
import { slugify, makeUniqueId } from '@/lib/slug'

interface OutlineProps {
  /** 当前章节的 markdown 源文本 */
  source: string
}

interface Heading {
  text: string
  id: string
  level: 2 | 3
}

/**
 * 从 markdown 里抽 H2/H3 作为本页大纲（右侧目录）。
 * - 跳过 fenced code block 内的内容
 * - 中文标题 slugify 后仍保留中文字符
 * - 对同一 source 内的重复 id 自动加 `-2`/`-3` 后缀，确保 React key 唯一
 *   （重复 key 会让 reconciler 在跨页切换时漏删 DOM 节点，导致旧页的
 *   目录项残留在新页的 Outline 里）
 */
function extractH2H3(source: string): Heading[] {
  const lines = source.split('\n')
  const out: Heading[] = []
  let inFence = false
  const FENCE_RE = /^\s*(```|~~~)/
  const seen = new Set<string>()
  for (const line of lines) {
    if (FENCE_RE.test(line)) {
      inFence = !inFence
      continue
    }
    if (inFence) continue
    if (line.startsWith('### ')) {
      const text = line.slice(4).trim()
      const id = makeUniqueId(slugify(text), seen)
      if (id) out.push({ text, id, level: 3 })
    } else if (line.startsWith('## ')) {
      const text = line.slice(3).trim()
      const id = makeUniqueId(slugify(text), seen)
      if (id) out.push({ text, id, level: 2 })
    }
  }
  return out
}

/** 若 id 已被占用，加 `-2`/`-3`/... 后缀，直到拿到未占用的。
 *  实现已抽到 `lib/slug.ts`，Outline 与 Markdown 共享同一份逻辑。 */

/**
 * 右侧"本页目录"：列出当前页内 H2 与 H3，H3 缩进挂在所属 H2 之下。
 * 滚动时用 IntersectionObserver 高亮当前可视的 heading。
 */
export function Outline({ source }: OutlineProps) {
  const headings = useMemo(() => extractH2H3(source), [source])
  const [active, setActive] = useState<string | null>(null)

  // source 切换时（跨页/跨章节）重置 active，避免上一页的 active id
  // 在新页 Outline 上被错误高亮
  useEffect(() => {
    setActive(null)
  }, [source])

  useEffect(() => {
    if (headings.length === 0) return
    const els = headings
      .map((h) => document.getElementById(h.id))
      .filter((x): x is HTMLElement => !!x)
    if (els.length === 0) return

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
        if (visible[0]) {
          setActive(visible[0].target.id)
        }
      },
      { rootMargin: '-80px 0px -65% 0px', threshold: [0, 1] },
    )
    els.forEach((el) => observer.observe(el))
    return () => observer.disconnect()
  }, [headings])

  if (headings.length === 0) return null

  // 把 H3 挂到所属的最后一个 H2 之下，做成嵌套结构
  // 如果文章里只有 H3 没有 H2（agent-system-patterns-main 这种平铺式写法），
  // 就把每个 H3 自己当成一级项显示，而不是整体丢弃。
  const groups: { h2: Heading; h3: Heading[] }[] = []
  let current: { h2: Heading; h3: Heading[] } | null = null
  for (const h of headings) {
    if (h.level === 2) {
      current = { h2: h, h3: [] }
      groups.push(current)
    } else {
      if (!current) {
        // 没有 H2 父节点：把 H3 自己升格成一级项
        current = { h2: { ...h, level: 2 }, h3: [] }
        groups.push(current)
      } else {
        current.h3.push(h)
      }
    }
  }

  return (
    <nav
      aria-label="本页目录"
      className="sticky top-20 self-start hidden xl:block w-[240px] flex-shrink-0"
    >
      <div className="flex items-center gap-2 text-[12px] font-semibold tracking-[0.12em] uppercase text-ink2 mb-4 pl-3">
        <span className="w-1 h-3 rounded-sm bg-primary" />
        本页目录
      </div>
      <div className="border-l border-line pl-4 max-h-[calc(100vh-6rem)] overflow-y-auto pr-2">
        <ul className="space-y-4">
          {groups.map((g) => (
            <li key={g.h2.id}>
              <a
                href={`#${g.h2.id}`}
                className={[
                  'block text-[13px] leading-snug py-1 pl-2 -ml-2 rounded-md transition-colors',
                  active === g.h2.id
                    ? 'text-primary font-semibold bg-primarySoft'
                    : 'text-ink font-medium hover:text-primary hover:bg-primarySoft/40',
                ].join(' ')}
              >
                {g.h2.text}
              </a>
              {g.h3.length > 0 && (
                <ul className="mt-2 space-y-1.5 pl-3 border-l border-lineSoft ml-2">
                  {g.h3.map((h) => (
                    <li key={h.id}>
                      <a
                        href={`#${h.id}`}
                        className={[
                          'block text-[12.5px] leading-snug py-1 pl-2 -ml-px rounded transition-colors',
                          active === h.id
                            ? 'text-primary font-medium'
                            : 'text-ink2 hover:text-primary',
                        ].join(' ')}
                      >
                        {h.text}
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      </div>
    </nav>
  )
}
