// remark 插件：给每个 H1-H4 节点加唯一 id（去重），写入 node.data.hProperties.id。
//
// 选 remark 而不是在 React 组件 render 里用闭包去重，是因为 React 18 strict mode
// 会把组件 render 调两次，第一次写入的 seen 状态会污染第二次的输出，导致 id
// 全部偏移（-2 起步而不是 -2 起步的第二处才用 -2）。
// 插件在 react-markdown 的 parse 阶段执行，每份 source 只跑一次，不受 render 重复影响。

import { slugify, makeUniqueId } from './slug'

interface MdastNode {
  type: string
  value?: string
  depth?: number
  children?: MdastNode[]
  data?: {
    hProperties?: Record<string, unknown>
    [k: string]: unknown
  }
  [k: string]: unknown
}

function walk(node: MdastNode, visitor: (n: MdastNode) => void): void {
  visitor(node)
  if (node.children) {
    for (const child of node.children) walk(child, visitor)
  }
}

/** 提取 heading 节点的纯文本（递归合并 text/inlineCode 子节点）。 */
function extractHeadingText(node: MdastNode): string {
  let out = ''
  function visit(n: MdastNode): void {
    if (n.type === 'text' && typeof n.value === 'string') {
      out += n.value
      return
    }
    if (n.type === 'inlineCode' && typeof n.value === 'string') {
      out += n.value
      return
    }
    if (n.children) for (const c of n.children) visit(c)
  }
  visit(node)
  return out
}

export function remarkAddHeadingIds() {
  return (tree: MdastNode) => {
    const seen = new Set<string>()
    walk(tree, (node) => {
      if (node.type !== 'heading') return
      const depth = node.depth ?? 0
      if (depth < 1 || depth > 4) return // 暂不处理 H5/H6
      const text = extractHeadingText(node).trim()
      const baseId = slugify(text)
      const id = baseId ? makeUniqueId(baseId, seen) : ''
      if (!id) return
      node.data = node.data ?? {}
      node.data.hProperties = node.data.hProperties ?? {}
      node.data.hProperties.id = id
    })
  }
}
