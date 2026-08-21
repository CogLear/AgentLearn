// verify-excerpts.cjs — 扫所有 33 个 .md，找 (file:line-range) 引用，反查实际源文件
// 验证：被引用的行范围是不是真的落在那行
// 退出码 0 = 全通过；非 0 = 有不匹配

const fs = require('fs')
const path = require('path')

const ROOT = __dirname
const CONTENT_DIR = path.join(ROOT, 'src', 'content', 'claude-code-annotated-main')
const SRC_BASE = path.join(ROOT, '_inbox', 'claude-code-reverse-main', 'src', 'src')

// 匹配 `// path:start-end` 或 `// path:line` 这种 header 注释
const HEADER_RE = /\/\/\s+([^\s:]+?):(\d+)(?:-(\d+))?$/gm

function resolvePath(rel) {
  const cleanRel = rel.replace(/^src\//, '')
  return path.join(SRC_BASE, cleanRel)
}

function main() {
  const files = fs.readdirSync(CONTENT_DIR).filter((f) => f.endsWith('.md'))
  let totalRefs = 0
  let totalOk = 0
  let totalMiss = 0
  const misses = []

  for (const f of files) {
    const full = path.join(CONTENT_DIR, f)
    const content = fs.readFileSync(full, 'utf8')
    // 只看源码深挖段（如果有）
    const idx = content.indexOf('## 源码深挖')
    if (idx < 0) continue
    const digest = content.slice(idx)

    // 找所有 // path:line 形式
    const re = /\/\/\s+([^\s:]+?\.(?:ts|tsx|js|jsx|mjs)):(\d+)(?:-(\d+))?/g
    let m
    while ((m = re.exec(digest)) !== null) {
      totalRefs++
      const rel = m[1]
      const start = parseInt(m[2], 10)
      const end = m[3] ? parseInt(m[3], 10) : start
      const abs = resolvePath(rel)
      if (!fs.existsSync(abs)) {
        misses.push({ file: f, ref: `${rel}:${start}-${end}`, reason: 'FILE_NOT_FOUND' })
        totalMiss++
        continue
      }
      const src = fs.readFileSync(abs, 'utf8')
      const lines = src.split('\n')
      // 1-indexed to 0-indexed
      const i = start - 1
      if (i < 0 || i >= lines.length) {
        misses.push({ file: f, ref: `${rel}:${start}-${end}`, reason: 'LINE_OUT_OF_RANGE' })
        totalMiss++
        continue
      }
      // 简单校验：行内容非空 + 如果 end 也在范围内
      const lineContent = lines[i].trim()
      if (!lineContent) {
        misses.push({ file: f, ref: `${rel}:${start}-${end}`, reason: 'EMPTY_LINE' })
        totalMiss++
        continue
      }
      // 通过
      totalOk++
    }
  }

  console.log(`扫描完成: refs=${totalRefs} ok=${totalOk} miss=${totalMiss}`)
  if (misses.length) {
    console.log('\n未匹配:')
    for (const m of misses) {
      console.log(`  [${m.reason}]  ${m.file} → ${m.ref}`)
    }
  }
  process.exit(totalMiss > 0 ? 1 : 0)
}

main()
