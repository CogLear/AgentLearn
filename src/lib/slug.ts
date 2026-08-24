// 把任意字符串转成 URL 友好的 slug。
// 主要用于把 markdown 标题变成锚点 id。
export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    // 去除标点（保留中文、字母、数字、空格、连字符）
    .replace(/[\u2000-\u206f\u2e00-\u2e7f'!"#$%&()*+,./:;<=>?@\[\\\]^`{|}~]/g, '')
    // 空格 → 连字符
    .replace(/\s+/g, '-')
    // 多个连字符合并
    .replace(/-+/g, '-')
    // 收尾连字符
    .replace(/^-+|-+$/g, '')
}

/**
 * 在一个文档内对 slugify 结果做去重：若 id 已被占用，加 `-2`/`-3`/... 后缀。
 * 用于保证：
 *   1. React 兄弟节点 key 唯一（避免跨页切换时 reconciler 漏删 DOM）
 *   2. 渲染出的 `<h2 id="...">` 与 Outline 中的 `href="#..."` 一一对应
 *      （这样点 Outline 第二处"一、模块概述"能跳到文档里的第二处）
 *
 * 调用方负责维护 `seen` 集合（每次新 source 起一个空 set）。
 */
export function makeUniqueId(id: string, seen: Set<string>): string {
  if (!id) return id
  if (!seen.has(id)) {
    seen.add(id)
    return id
  }
  let n = 2
  while (seen.has(`${id}-${n}`)) n++
  const unique = `${id}-${n}`
  seen.add(unique)
  return unique
}
