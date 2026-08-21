// number-h2.cjs — 给 pi-main / claude-code-annotated-main 的 H2 加 N.M 编号
// 跟 DeerFlow 风格一致：## N.M　title（chapter.section + 全角空格 + title）
// 保留 {#id} 后缀；不碰 H3、源码深挖 / 原始插图 / 总结 / 小结 段
// 跳过 overview（序言特殊）；附录 A/B/C 文件已自带 A.1/A.2 编号，跳过
// 用法：node number-h2.cjs [--dry-run]

const fs = require('fs')
const path = require('path')

const ROOT = __dirname
const TARGETS = [
  path.join(ROOT, 'src', 'content', 'pi-main'),
  path.join(ROOT, 'src', 'content', 'claude-code-annotated-main'),
  path.join(ROOT, 'src', 'content', 'openclaw-analysis-main'),
]
const DRY_RUN = process.argv.includes('--dry-run')

const SKIP_TITLE_PATTERNS = [
  /^\s*源码深挖\s*$/,
  /^\s*原始插图\s*$/,
  /^\s*总结\s*$/,
  /^\s*小结\s*$/,
  /^\s*实践应用\s*$/,  // pi 的固定收尾之一
]

// 中文数字 → 阿拉伯数字
const CN_NUM = { '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9, '十': 10 }

function getChapterPrefix(filename) {
  // 01-xxx.md → 1
  let m = filename.match(/^(\d{2})-(.+)\.md$/)
  if (m) {
    return { type: 'numeric', n: parseInt(m[1], 10) }
  }
  // 附录A-xxx.md → "A"
  m = filename.match(/^附录([A-Z])-(.+)\.md$/)
  if (m) {
    return { type: 'appendix', letter: m[1] }
  }
  // overview.md → 序言
  if (filename === 'overview.md') {
    return { type: 'overview' }
  }
  return null
}

function processContent(content, prefix) {
  if (!prefix || prefix.type === 'overview') return { content, count: 0 }
  const isAppendix = prefix.type === 'appendix'
  const isNumeric = prefix.type === 'numeric'

  if (isAppendix) return { content, count: 0 } // 附录已自带 A.1 编号

  if (!isNumeric) return { content, count: 0 }

  const lines = content.split('\n')
  let m = 0 // 当前 section 计数
  let count = 0
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const h2Match = line.match(/^##\s+(.*?)(\s*\{#[\w-]+\})?\s*$/)
    if (!h2Match) continue

    const title = h2Match[1].trim()
    const idSuffix = h2Match[2] || ''

    // 跳过特殊段
    if (SKIP_TITLE_PATTERNS.some((re) => re.test(title))) {
      m = 0 // 重置 section 计数
      continue
    }

    // 已经是 N.M 编号（数字.数字 + 全角空格）？
    if (/^\d+\.\d+\s+/.test(title)) {
      // 更新 m 计数（基于现有的 N.M）
      const existingM = parseInt(title.match(/^(\d+)\.(\d+)/)[2], 10)
      m = existingM
      continue
    }

    // 中文数字编号（一、/ 二、 ...）？
    const cnMatch = title.match(/^([一二三四五六七八九十])、(.+)$/)
    if (cnMatch) {
      m++
      const newTitle = `${prefix.n}.${m}　${cnMatch[2]}${idSuffix}`
      lines[i] = line.replace(`## ${title}${idSuffix}`, `## ${newTitle}`)
      count++
      continue
    }

    // 无编号 → 加 N.M
    m++
    const newTitle = `${prefix.n}.${m}　${title}${idSuffix}`
    lines[i] = line.replace(`## ${title}${idSuffix}`, `## ${newTitle}`)
    count++
  }
  return { content: lines.join('\n'), count }
}

function processFile(filepath, filename) {
  const prefix = getChapterPrefix(filename)
  if (!prefix) {
    return { skipped: true, reason: 'unknown filename' }
  }
  if (prefix.type === 'overview') {
    return { skipped: true, reason: 'overview' }
  }
  if (prefix.type === 'appendix') {
    return { skipped: true, reason: 'appendix (already numbered)' }
  }

  const content = fs.readFileSync(filepath, 'utf8')
  const { content: newContent, count } = processContent(content, prefix)
  if (count === 0) {
    return { skipped: true, reason: 'no H2 to number' }
  }
  if (!DRY_RUN) {
    fs.writeFileSync(filepath, newContent, 'utf8')
  }
  return { skipped: false, count, prefix }
}

function main() {
  let totalChanged = 0
  let totalCount = 0
  for (const dir of TARGETS) {
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.md'))
    console.log(`\n[${path.basename(dir)}]`)
    for (const f of files.sort()) {
      const full = path.join(dir, f)
      const result = processFile(full, f)
      if (result.skipped) {
        // 不打印 dry-run 的 skipped（太多了）
        if (!DRY_RUN) console.log(`  skip ${f}: ${result.reason}`)
      } else {
        console.log(`  ✓ ${f}: +${result.count} H2  (chapter ${result.prefix.n})`)
        totalCount += result.count
        totalChanged++
      }
    }
  }
  console.log(`\n${DRY_RUN ? '[DRY-RUN] ' : ''}Done: ${totalChanged} files changed, ${totalCount} H2 sections numbered`)
}

main()
