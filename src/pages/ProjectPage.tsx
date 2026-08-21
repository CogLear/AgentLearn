import { Link, Navigate, useParams } from 'react-router-dom'
import { getProject, projects } from '@/data/projects'
import { getProjectContent, getChapterContent, isChapterProject } from '@/data/content'
import { Markdown } from '@/components/Markdown'
import { Sidebar, type SidebarChapter, type SidebarPart } from '@/components/Sidebar'
import { Outline } from '@/components/Outline'

export function ProjectPage() {
  const { slug = '', chapterId } = useParams<{ slug: string; chapterId: string }>()
  const project = getProject(slug)

  if (!project) {
    return <NotFound />
  }

  const isChapter = isChapterProject(slug)

  // 章节型项目：把 parts 转成 Sidebar 用的 shape，并加载 overview 渲染
  let sidebarParts: SidebarPart[] | undefined
  let flatChapters: SidebarChapter[] = []
  let defaultSource: string | undefined
  if (isChapter && project.parts) {
    sidebarParts = project.parts.map((p) => ({
      name: p.name,
      chapters: p.chapters.map((c) => ({ id: c.id, title: chapterTitle(slug, c.id) })),
    }))
    flatChapters = sidebarParts.flatMap((p) => p.chapters)
    defaultSource = getProjectContent(slug) // = overview.md
  } else {
    defaultSource = getProjectContent(slug)
  }

  if (!defaultSource) {
    return <Navigate to="/404-fallback" replace />
  }

  // 章节型项目无 chapterId：跳到第一章
  if (isChapter && !chapterId) {
    const first = flatChapters[0]
    if (first) {
      return <Navigate to={`/project/${slug}/${first.id}`} replace />
    }
  }

  // 找当前 chapter + 加载它的内容
  const currentIdx = chapterId
    ? flatChapters.findIndex((c) => c.id === chapterId)
    : -1

  let displaySource = defaultSource
  if (isChapter && currentIdx >= 0) {
    const current = flatChapters[currentIdx]
    const chapterContent = getChapterContent(slug, current.id)
    if (chapterContent) {
      displaySource = chapterContent
    } else {
      // 章节文件找不到 → 404
      return <NotFound />
    }
  }

  // 项目级 prev/next
  const idx = projects.findIndex((p) => p.slug === project.slug)
  const prevProject = idx > 0 ? projects[idx - 1] : null
  const nextProject = idx >= 0 && idx < projects.length - 1 ? projects[idx + 1] : null

  // 章节内 prev/next
  const prevChapter = currentIdx > 0 ? flatChapters[currentIdx - 1] : null
  const nextChapter =
    currentIdx >= 0 && currentIdx < flatChapters.length - 1
      ? flatChapters[currentIdx + 1]
      : null

  return (
    <article className="container-content pt-8 md:pt-12 pb-12">
      <div className="flex gap-8 xl:gap-10">
        <Sidebar
          parts={sidebarParts}
          slug={isChapter ? slug : undefined}
          source={!isChapter ? displaySource : undefined}
        />
        <div className="flex-1 min-w-0">
          <div className="max-w-[min(1080px,100%)]">
            <Markdown source={displaySource} />

            {/* 翻页：章节型项目走章节翻页；单文档项目走项目翻页 */}
            {isChapter ? (
              (prevChapter || nextChapter) && (
                <nav className="mt-16 pt-6 border-t border-line flex justify-between gap-4 text-[13.5px]">
                  {prevChapter ? (
                    <Link
                      to={`/project/${slug}/${prevChapter.id}`}
                      className="group no-underline text-ink2 hover:text-primary max-w-[45%]"
                    >
                      <div className="text-muted text-[11.5px] tracking-wider uppercase">
                        ← 上一章
                      </div>
                      <div className="mt-1 font-serif text-[15px]">
                        {prevChapter.title}
                      </div>
                    </Link>
                  ) : (
                    <span />
                  )}
                  {nextChapter ? (
                    <Link
                      to={`/project/${slug}/${nextChapter.id}`}
                      className="group no-underline text-ink2 hover:text-primary max-w-[45%] text-right"
                    >
                      <div className="text-muted text-[11.5px] tracking-wider uppercase">
                        下一章 →
                      </div>
                      <div className="mt-1 font-serif text-[15px]">
                        {nextChapter.title}
                      </div>
                    </Link>
                  ) : (
                    <span />
                  )}
                </nav>
              )
            ) : (
              (prevProject || nextProject) && (
                <nav className="mt-16 pt-6 border-t border-line flex justify-between gap-4 text-[13.5px]">
                  {prevProject ? (
                    <Link
                      to={`/project/${prevProject.slug}`}
                      className="group no-underline text-ink2 hover:text-primary max-w-[45%]"
                    >
                      <div className="text-muted text-[11.5px] tracking-wider uppercase">
                        ← 上一项
                      </div>
                      <div className="mt-1 font-serif text-[15px]">
                        {prevProject.name}
                      </div>
                    </Link>
                  ) : (
                    <span />
                  )}
                  {nextProject ? (
                    <Link
                      to={`/project/${nextProject.slug}`}
                      className="group no-underline text-ink2 hover:text-primary max-w-[45%] text-right"
                    >
                      <div className="text-muted text-[11.5px] tracking-wider uppercase">
                        下一项 →
                      </div>
                      <div className="mt-1 font-serif text-[15px]">
                        {nextProject.name}
                      </div>
                    </Link>
                  ) : (
                    <span />
                  )}
                </nav>
              )
            )}
          </div>
        </div>
        <Outline source={displaySource} />
      </div>
    </article>
  )
}

// 从 chapter 文件里抽第一个 H1 作为显示标题。
function chapterTitle(slug: string, chapterId: string): string {
  const content = getChapterContent(slug, chapterId) ?? ''
  for (const line of content.split('\n')) {
    if (line.startsWith('# ')) return line.slice(2).trim()
  }
  return chapterId
}

function NotFound() {
  return (
    <div className="container-content pt-20 pb-12 text-center">
      <h1 className="font-serif text-[40px] tracking-tight">404</h1>
      <p className="mt-3 text-ink2">没有找到这个章节。</p>
      <Link to="/" className="mt-6 inline-block text-primary no-underline hover:underline">
        回到首页
      </Link>
    </div>
  )
}
