// 整合区 markdown 加载。
// - 单文档项目：/src/content/<slug>.md
// - 章节型项目：/src/content/<slug>/<id>.md
// 路径以正斜杠开头，相对 vite root。Vite 在 build/dev 时把所有匹配文件以字符串打包。

const singleModules = import.meta.glob('/src/content/*.md', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

const chapterModules = import.meta.glob('/src/content/*/*.md', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

// /src/content/<slug>.md -> string
const singleBySlug: Record<string, string> = {}
for (const [path, content] of Object.entries(singleModules)) {
  const m = path.match(/\/src\/content\/([^/]+)\.md$/)
  if (m) singleBySlug[m[1]] = content
}

// /src/content/<slug>/<id>.md -> { [id]: string }
const chapterBySlug: Record<string, Record<string, string>> = {}
for (const [path, content] of Object.entries(chapterModules)) {
  const m = path.match(/\/src\/content\/([^/]+)\/([^/]+)\.md$/)
  if (m) {
    if (!chapterBySlug[m[1]]) chapterBySlug[m[1]] = {}
    chapterBySlug[m[1]][m[2]] = content
  }
}

/** 单文档项目：返回 slug.md；章节型项目：返回 slug/overview.md。 */
export function getProjectContent(slug: string): string | undefined {
  return singleBySlug[slug] ?? chapterBySlug[slug]?.['overview']
}

/** 章节型项目：按 slug + chapterId 取文件。 */
export function getChapterContent(slug: string, chapterId: string): string | undefined {
  return chapterBySlug[slug]?.[chapterId]
}

/** 章节型项目：取 overview.md。 */
export function getProjectOverview(slug: string): string | undefined {
  return chapterBySlug[slug]?.['overview']
}

/** 是否为章节型项目（存在子目录）。 */
export function isChapterProject(slug: string): boolean {
  return Boolean(chapterBySlug[slug])
}

export function hasProjectContent(slug: string): boolean {
  return Boolean(singleBySlug[slug] || chapterBySlug[slug])
}
