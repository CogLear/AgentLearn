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
