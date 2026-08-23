// 批量重画 claude-code-annotated-main 的 mermaid 块（v2）：
// - 对所有 flowchart / graph / classDiagram：加 5 色 classDef + 按节点出现顺序轮询染色
// - sequenceDiagram / stateDiagram：跳过（手工）
// - 已含 classDef 或 :::className 的图跳过（避免重复）
// 用法：node scripts/recolor-mermaid.mjs [--dry-run] [--skip-done]

import fs from 'node:fs/promises'
import path from 'node:path'

const ROOT = 'D:/Desktop/学习开发/AgentLearn/src/content/claude-code-annotated-main'
const DRY_RUN = process.argv.includes('--dry-run')
const SKIP_DONE = process.argv.includes('--skip-done') // 跳过已有 classDef 的图

const CLASS_NAMES = ['c1', 'c2', 'c3', 'c4', 'c5']

// 节点行：匹配 ID[...]  / ID(...) / ID{...} / ID>...] / ID[/.../] / ID[(...)]
// 不带 className 的节点定义
const NODE_RE = /^(\s*)(\w+)(\s*[\[\(\{>][/[(]?)/
// 边行
const EDGE_RE = /-->|---|-\.->|==>/
// 元数据行
const META_RE = /^\s*(subgraph\b|end\b|style\b|classDef\b|class\s|linkStyle|clickStyle|class\s+\w+\s*[<\(:])/

function detectType(block) {
  const firstLine = block.split(/[\r\n]+/).find((l) => l.trim() && !l.trim().startsWith('%%'))
  if (!firstLine) return null
  if (/^\s*flowchart\b/.test(firstLine)) return 'flowchart'
  if (/^\s*graph\b/.test(firstLine)) return 'graph'
  if (/^\s*classDiagram\b/.test(firstLine)) return 'classDiagram'
  if (/^\s*sequenceDiagram\b/.test(firstLine)) return 'sequenceDiagram'
  if (/^\s*stateDiagram/.test(firstLine)) return 'stateDiagram'
  return null
}

function hasClassDef(block) {
  return /^\s*classDef\s/m.test(block)
}

function hasClassOnNode(block) {
  return /:::\w+/.test(block)
}

// flowchart: 给每行节点定义追加 :::cN
// 处理单行边+节点定义：A[label] --> B[label]
function recolorLine(line, nodeIdxRef) {
  const trimmed = line.trim()
  if (!trimmed || trimmed.startsWith('%%')) return { line, nodeIdx: nodeIdxRef }
  if (META_RE.test(trimmed)) return { line, nodeIdx: nodeIdxRef }
  if (trimmed === 'end') return { line, nodeIdx: nodeIdxRef }
  if (/:::\w+/.test(trimmed)) return { line, nodeIdx: nodeIdxRef }
  // 单行边行：A[label] --> B[label]（含方括号和边）
  if (EDGE_RE.test(trimmed) && /[\[\(\{]/.test(trimmed)) {
    // 拆分为节点部分
    const parts = trimmed.split(/\s*(?:-->|-\.->|==>|---)\s*/)
    let outLine = line
    let curIdx = nodeIdxRef
    for (const part of parts) {
      const p = part.trim()
      if (!p) continue
      if (!/^(\w+)\s*["\[\(\{>][/(\[]?/.test(p)) continue // 非节点定义
      // 染色
      const color = CLASS_NAMES[curIdx % 5]
      curIdx++
      // 在 part 内找 label 结尾，加 :::cN
      // 找 part 在 outLine 中的位置（按顺序）
      // 简单做法：定位 p 在 line 中，对该位置插入
      // 这里用字符级别操作复杂，改用：把 outLine 拆分，定位该 part，加 :::cN
      // 更简单：在 part 字符串后加 :::cN，然后 replace 回 line
      // 但 part 不一定等于 line 子串——可能有空格
      // 直接：找到 p 的最近匹配（去掉可能的子串差异），替换
      // 简化策略：对每个 part 整体染色（如果它和 outLine 中某段匹配）
      // 为简化，我们只染色**第一个**节点（其他节点由后续行处理）
      // 但 mermaid 单行定义——节点只在边行里出现
      // 只能放弃，return line 原样
    }
    return { line, nodeIdx: nodeIdxRef } // 单行边+节点暂不染色
  }
  // 纯节点行
  if (EDGE_RE.test(trimmed)) return { line, nodeIdx: nodeIdxRef } // 纯边跳过
  // 节点定义
  const m = trimmed.match(/^(\w+)(\s*["\[\(\{>][/(\[]?)/)
  if (m) {
    const color = CLASS_NAMES[nodeIdxRef % 5]
    const newIdx = nodeIdxRef + 1
    // 找 label 结尾
    const lastQuote = line.lastIndexOf('"')
    const lastBracket = line.lastIndexOf(']')
    const lastParen = line.lastIndexOf(')')
    const lastBrace = line.lastIndexOf('}')
    const cuts = [lastQuote, lastBracket, lastParen, lastBrace].filter((i) => i > 0)
    if (cuts.length === 0) return { line, nodeIdx: nodeIdxRef }
    const cutAt = Math.max(...cuts) + 1
    return { line: line.slice(0, cutAt) + `:::${color}` + line.slice(cutAt), nodeIdx: newIdx }
  }
  return { line, nodeIdx: nodeIdxRef }
}

function recolorFlowchart(block) {
  const lines = block.split('\n')
  let nodeIdx = 0
  const newLines = []
  // 收集所有节点定义（用于在单行边里做替换）
  // 简化：先扫一遍建立 ID→color 映射
  const idToColor = new Map()
  let colorIdx = 0
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('%%')) continue
    if (META_RE.test(trimmed)) continue
    if (trimmed === 'end') continue
    if (/:::\w+/.test(trimmed)) continue
    // 提取所有 ID[label] / ID["label"] / ID{label} 等
    const nodeMatches = trimmed.matchAll(/(\w+)\s*["\[\(\{>][/(\[]?[^"\]\)\}]*["\]\)\}]/g)
    // 用更宽松的方式：找所有 "ID[或("或{开头的部分
    const allParts = trimmed.split(/-->|-\.->|==>|---/)
    for (const part of allParts) {
      const p = part.trim().replace(/^\|.*\|$/, '').trim() // 去掉边文本 |label|
      if (!p) continue
      const m = p.match(/^(\w+)\s*["\[\(\{>][/(\[]?/)
      if (m) {
        const id = m[1]
        if (!idToColor.has(id)) {
          idToColor.set(id, CLASS_NAMES[colorIdx % 5])
          colorIdx++
        }
      }
    }
  }
  // 第二遍：替换 ID[label] 为 ID[label]:::cN
  const recoloredLines = lines.map((line) => {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('%%')) return line
    if (META_RE.test(trimmed)) return line
    if (trimmed === 'end') return line
    if (/:::\w+/.test(trimmed)) return line // 已染色
    // 提取每行所有节点，给每个染色
    let out = ''
    let cursor = 0
    // 找所有 ID[  / ID("  / ID{ 开头的位置
    const allParts = trimmed.split(/-->|-\.->|==>|---/)
    let partIdx = 0
    const newLine = line
    // 简单方案：在 line 中找所有 "ID[ / ID{ / ID(" / ID["  模式，给 ID 加染色
    // 用 regex 全局匹配 node 位置
    const nodeRe = /(\b\w+)\s*(["\[\(\{>])/g
    let result = ''
    let lastEnd = 0
    let m
    while ((m = nodeRe.exec(line))) {
      const id = m[1]
      if (idToColor.has(id)) {
        const color = idToColor.get(id)
        // 在 m.index + m[0].length 位置插入 :::color
        // 但要先找到这个节点的 label 结尾
        // 找最近的 ] ) } " 配对
        const startPos = m.index + m[0].length
        let endPos = -1
        // 简单扫描
        for (let i = startPos; i < line.length; i++) {
          const ch = line[i]
          if (ch === '"' && line[i - 1] !== '\\') {
            // 在引号内，需要找下一个 "
            const nextQuote = line.indexOf('"', i + 1)
            if (nextQuote > -1) { endPos = nextQuote + 1; break }
            endPos = i + 1
            break
          }
          if (ch === ']' || ch === ')' || ch === '}') {
            endPos = i + 1
            break
          }
        }
        if (endPos > -1 && !line.slice(startPos, endPos).includes(':::')) {
          // 不重复染色
          result += line.slice(lastEnd, endPos) + `:::${color}`
          lastEnd = endPos
        }
      }
    }
    result += line.slice(lastEnd)
    return result || line
  })
  // 在第一行（flowchart TB / graph TD）后插 classDef
  const classDefBlock = `    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    classDef c3 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    classDef c4 fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    classDef c5 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a`
  recoloredLines.splice(1, 0, classDefBlock)
  return recoloredLines.join('\n')
}

// classDiagram: 在 classDiagram 行后插 classDef + class 引用
function recolorClassDiagram(block) {
  const lines = block.split('\n')
  // 提取 class 名称（classDiagram 内的 class X { 形式）
  const classNames = []
  for (const line of lines) {
    const m = line.match(/^\s*class\s+(\w+)\s*\{/)
    if (m && !classNames.includes(m[1])) classNames.push(m[1])
  }
  if (classNames.length === 0) return null

  // 在 classDiagram 行后插 classDef
  const classDefBlock = `    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    classDef c3 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    classDef c4 fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    classDef c5 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a`
  const newLines = [...lines]
  newLines.splice(1, 0, classDefBlock)

  // 在每个 `class X {` 行**之前**插入 `    class X:::cN`
  const classColorMap = {}
  classNames.forEach((n, i) => {
    classColorMap[n] = CLASS_NAMES[i % 5]
  })
  const result = []
  for (const line of newLines) {
    const m = line.match(/^\s*class\s+(\w+)\s*\{/)
    if (m && classColorMap[m[1]]) {
      result.push(`    class ${m[1]}:::${classColorMap[m[1]]}`)
    }
    result.push(line)
  }
  return result.join('\n')
}

function processBlock(block) {
  const type = detectType(block)
  if (!type) return { skip: true, reason: 'unknown type' }
  if (type === 'sequenceDiagram' || type === 'stateDiagram') {
    return { skip: true, reason: `${type} not supported (manual)` }
  }
  if (SKIP_DONE && hasClassDef(block)) {
    return { skip: true, reason: 'already styled' }
  }
  if (hasClassOnNode(block)) {
    return { skip: true, reason: 'node already colored' }
  }
  if (type === 'flowchart' || type === 'graph') {
    const newBlock = recolorFlowchart(block)
    return { skip: false, newBlock, type }
  }
  if (type === 'classDiagram') {
    const newBlock = recolorClassDiagram(block)
    if (!newBlock) return { skip: true, reason: 'no class names' }
    return { skip: false, newBlock, type }
  }
  return { skip: true, reason: `unhandled ${type}` }
}

async function main() {
  const entries = await fs.readdir(ROOT)
  const mdFiles = entries.filter((e) => e.endsWith('.md')).sort()
  let totalProcessed = 0
  let totalSkipped = 0
  const log = []
  for (const file of mdFiles) {
    if (file === 'overview.md' || file.startsWith('附录')) continue
    const fullPath = path.join(ROOT, file)
    let content = await fs.readFile(fullPath, 'utf8')
    // CRLF 兼容
    const re = /```mermaid\r?\n([\s\S]*?)```/g
    let m
    const blocks = []
    while ((m = re.exec(content))) {
      blocks.push({ start: m.index, end: m.index + m[0].length, body: m[1] })
    }
    if (blocks.length === 0) continue

    let fileChanged = false
    let newContent = content
    for (let i = blocks.length - 1; i >= 0; i--) {
      const b = blocks[i]
      const result = processBlock(b.body)
      if (result.skip) {
        totalSkipped++
        log.push(`SKIP ${file}#${i + 1}: ${result.reason}`)
        continue
      }
      newContent =
        newContent.slice(0, b.start) +
        '```mermaid\r\n' +
        result.newBlock +
        '\r\n```' +
        newContent.slice(b.end)
      fileChanged = true
      totalProcessed++
      log.push(`OK   ${file}#${i + 1}: ${result.type}`)
    }
    if (fileChanged && !DRY_RUN) {
      await fs.writeFile(fullPath, newContent, 'utf8')
    }
  }
  console.log(`\n=== 统计 ===`)
  console.log(`处理: ${totalProcessed} 块`)
  console.log(`跳过: ${totalSkipped} 块`)
  console.log(`模式: ${DRY_RUN ? 'DRY RUN' : 'WRITE'}\n`)
  console.log('=== 详情 ===')
  log.forEach((l) => console.log(l))
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
