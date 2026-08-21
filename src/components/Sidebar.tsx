import { Link, useParams } from 'react-router-dom'
import { slugify } from '@/lib/slug'

export interface SidebarChapter {
  id: string
  title: string
}

export interface SidebarPart {
  name: string
  chapters: SidebarChapter[]
}

interface SidebarProps {
  /** 章节型项目：按 part 分组，每条跳到 /project/<slug>/<chapterId> */
  parts?: SidebarPart[]
  /** 项目 slug，用于拼链接（章节型项目必填） */
  slug?: string
  /** 备选：单文档项目。从 markdown 源里抽 H2 做扁平列表 + 锚点跳转 */
  source?: string
}

interface Heading {
  text: string
  id: string
}

function extractH2Headings(source: string): Heading[] {
  const lines = source.split('\n')
  const out: Heading[] = []
  let inFence = false
  const FENCE_RE = /^\s*(```|~~~)/
  for (const line of lines) {
    if (FENCE_RE.test(line)) {
      inFence = !inFence
      continue
    }
    if (inFence) continue
    if (!line.startsWith('## ')) continue
    const text = line.slice(3).trim()
    const id = slugify(text)
    if (id) out.push({ text, id })
  }
  return out
}

/**
 * 左目录：
 * - 有 parts（章节型项目）：按 part 分组，每条跳到 /project/<slug>/<chapterId>，当前 chapter 高亮
 * - 无 parts（单文档项目）：从 source 抽 H2，用锚点跳转
 */
export function Sidebar({ parts, slug, source }: SidebarProps) {
  const { chapterId: urlChapterId } = useParams<{ chapterId: string }>()

  if (parts && parts.length > 0 && slug) {
    return (
      <nav
        aria-label="章节目录"
        className="sticky top-20 self-start hidden lg:block w-[288px] flex-shrink-0"
      >
        <div className="flex items-center gap-2 text-[12px] font-semibold tracking-[0.12em] uppercase text-ink2 mb-4 pl-3">
          <span className="w-1 h-3 rounded-sm bg-primary" />
          章节目录
        </div>
        <div className="border-l border-line pl-4 max-h-[calc(100vh-6rem)] overflow-y-auto pr-2">
          <div className="space-y-5">
            {parts.map((part) => {
              if (part.chapters.length === 0) return null
              return (
                <div key={part.name}>
                  <div className="text-[12.5px] font-semibold tracking-wide text-ink mb-1.5 leading-snug">
                    {part.name}
                  </div>
                  <ul className="space-y-2">
                    {part.chapters.map((c) => {
                      const isActive = c.id === urlChapterId
                      return (
                        <li key={c.id}>
                          <Link
                            to={`/project/${slug}/${c.id}`}
                            className={[
                              'block text-[13.5px] leading-snug py-2.5 pl-3 -ml-3 rounded-md transition-colors no-underline',
                              isActive
                                ? 'text-primary font-medium bg-primarySoft'
                                : 'text-ink2 hover:text-primary hover:bg-primarySoft/40',
                            ].join(' ')}
                          >
                            {c.title}
                          </Link>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              )
            })}
          </div>
        </div>
      </nav>
    )
  }

  // fallback：扁平 H2 列表 + 锚点（单文档项目）
  if (!source) return null
  const headings = extractH2Headings(source)
  if (headings.length === 0) return null

  return (
    <nav
      aria-label="本章节节目录"
      className="sticky top-20 self-start hidden lg:block w-[288px] flex-shrink-0"
    >
      <div className="flex items-center gap-2 text-[12px] font-semibold tracking-[0.12em] uppercase text-ink2 mb-4 pl-3">
        <span className="w-1 h-3 rounded-sm bg-primary" />
        本章目录
      </div>
      <ul className="border-l border-line pl-4 max-h-[calc(100vh-6rem)] overflow-y-auto pr-2 space-y-0">
        {headings.map((h) => (
          <li key={h.id}>
            <a
              href={`#${h.id}`}
              className="block text-[13.5px] leading-snug py-1.5 pl-2 -ml-2 rounded-md transition-colors text-ink2 hover:text-primary hover:bg-primarySoft/40"
            >
              {h.text}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}
