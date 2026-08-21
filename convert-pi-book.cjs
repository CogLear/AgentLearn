// convert-pi-book.cjs — 把 _inbox/pi-agent-from-source-main/book/ 下 HTML 转 MD
// 输出 18 个 .md 到 src/content/pi-main/
// 一次性脚本，跑完产物可直接 typecheck + build

const fs = require('fs')
const path = require('path')

const ROOT = __dirname
const BOOK_DIR = path.join(ROOT, '_inbox', 'pi-agent-from-source-main', 'book')
const OUT_DIR = path.join(ROOT, 'src', 'content', 'pi-main')
const BASE_URL = 'https://kuwii.xyz/pi-agent-from-source/'

// ========== 章节清单（按 common.js 的 BOOKS.zh.chapters） ==========
const CHAPTERS = [
  { no: '01', file: 'ch01-architecture',              title: '架构总览——最小化 Agent 的设计哲学', short: '架构总览',     part: '第一部分：基础' },
  { no: '02', file: 'ch02-ai-layer',                  title: '与模型对话——pi-ai 统一 LLM 层',      short: 'pi-ai 统一 LLM 层',  part: '第一部分：基础' },
  { no: '03', file: 'ch03-agent-loop',                title: 'Agent 循环——两层嵌套的状态机',        short: 'Agent 循环',   part: '第二部分：Agent 核心' },
  { no: '04', file: 'ch04-tools',                     title: '工具系统——从定义到执行',              short: '工具系统',     part: '第二部分：Agent 核心' },
  { no: '05', file: 'ch05-state-and-session-tree',    title: '状态、消息与会话树',                  short: '状态与会话树', part: '第二部分：Agent 核心' },
  { no: '06', file: 'ch06-harness',                   title: 'AgentHarness——可持久化编排器',         short: 'AgentHarness', part: '第三部分：持久化编排' },
  { no: '07', file: 'ch07-compaction',                title: '上下文压缩与分支摘要',                 short: '上下文压缩',   part: '第三部分：持久化编排' },
  { no: '08', file: 'ch08-bootstrap',                 title: '启动流水线——从 cli.ts 到模式分发',     short: '启动流水线',   part: '第四部分：编码 Agent 产品' },
  { no: '09', file: 'ch09-agent-session',             title: 'AgentSession——中央编排器',            short: 'AgentSession', part: '第四部分：编码 Agent 产品' },
  { no: '10', file: 'ch10-system-prompt',             title: '系统提示词与资源组装',                  short: '系统提示词',   part: '第四部分：编码 Agent 产品' },
  { no: '11', file: 'ch11-modes',                     title: '三种运行模式',                          short: '三种运行模式', part: '第四部分：编码 Agent 产品' },
  { no: '12', file: 'ch12-tui-rendering',             title: 'pi-tui——自研的差分渲染器',             short: 'pi-tui 渲染器', part: '第五部分：终端界面' },
  { no: '13', file: 'ch13-input-and-editor',          title: '输入、键位与编辑器',                    short: '输入与编辑器', part: '第五部分：终端界面' },
  { no: '14', file: 'ch14-extensions',                title: '扩展系统——扩展最小化核心',              short: '扩展系统',     part: '第六部分：扩展与连接' },
  { no: '15', file: 'ch15-remote',                    title: '远程控制——守护进程、RPC 与协议',         short: '远程控制',     part: '第六部分：扩展与连接' },
  { no: '16', file: 'ch16-evals',                     title: '行为评估——pi-evals',                    short: '行为评估',     part: '第七部分：质量与结语' },
  { no: '17', file: 'ch17-epilogue',                  title: '结语——最小化赌注',                       short: '结语',         part: '第七部分：质量与结语' },
]

// ========== HTML 工具函数 ==========

function readFile(p) {
  return fs.readFileSync(p, 'utf8')
}

// 提取 <body> 内全部内容
function extractBody(html) {
  const m = html.match(/<body[^>]*>([\s\S]*)<\/body>/i)
  return m ? m[1] : html
}

// 提取 <article class="chapter"> 内部内容（去掉 header 之前/div#pb-nav-holder 之后）
function extractArticle(body) {
  // 找到 <article class="chapter"> 开头
  const artStart = body.match(/<article\s+class="chapter"[^>]*>/i)
  if (!artStart) return null
  let start = artStart.index + artStart[0].length
  // 找 <div id="pb-nav-holder"> 之前
  const navMatch = body.slice(start).match(/<div\s+id="pb-nav-holder"[^>]*>/i)
  const end = navMatch ? start + navMatch.index : body.length
  return body.slice(start, end).trim()
}

// 提取 header 信息（kicker / h1 / sub）
function extractHeader(article) {
  const headerMatch = article.match(/<header\s+class="chapter-head"[^>]*>([\s\S]*?)<\/header>/i)
  if (!headerMatch) return null
  const h = headerMatch[1]
  const kicker = (h.match(/<p\s+class="chapter-kicker"[^>]*>([\s\S]*?)<\/p>/i) || [])[1] || ''
  const h1 = (h.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1] || ''
  const sub = (h.match(/<p\s+class="chapter-sub"[^>]*>([\s\S]*?)<\/p>/i) || [])[1] || ''
  return {
    kicker: stripTags(kicker).trim(),
    h1: stripTags(h1).trim(),
    sub: stripTags(sub).trim(),
  }
}

// 去 HTML 标签（保留内容）
function stripTags(s) {
  return s.replace(/<[^>]+>/g, '')
}

// HTML 实体解码
function decodeEntities(s) {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
}

// 内联元素转 MD（处理嵌套）
// 顺序：先处理最里层的 <code>、<strong>、<em>、<a>
function inlineToMd(s) {
  // 先 escape 反引号（在 <code> 内）和星号
  // 反复处理直到稳定（处理嵌套）
  let prev
  let cur = s
  let iter = 0
  while (prev !== cur && iter < 10) {
    prev = cur
    iter++

    // <code>foo</code> → `foo`
    cur = cur.replace(/<code(?:\s+class="language-([\w-]+)")?[^>]*>([\s\S]*?)<\/code>/gi, (m, lang, content) => {
      const inner = decodeEntities(stripTags(content)).replace(/`/g, '`')
      // 如果含换行 → 用 fenced
      if (inner.includes('\n') || inner.length > 80) {
        return '\n```' + (lang || '') + '\n' + inner + '\n```\n'
      }
      return '`' + inner + '`'
    })

    // <a href="X">Y</a> → [Y](X)
    cur = cur.replace(/<a\s+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (m, href, text) => {
      const t = decodeEntities(stripTags(text)).trim()
      if (!t) return ''
      return '[' + t + '](' + href + ')'
    })

    // <strong>foo</strong> → **foo**
    cur = cur.replace(/<strong[^>]*>([\s\S]*?)<\/strong>/gi, (m, content) => '**' + decodeEntities(stripTags(content)).trim() + '**')

    // <em>foo</em> → *foo*
    cur = cur.replace(/<em[^>]*>([\s\S]*?)<\/em>/gi, (m, content) => '*' + decodeEntities(stripTags(content)).trim() + '*')

    // <code class="language-X"> → 已在上面处理
  }
  // 最后清理残留
  return decodeEntities(stripTags(cur))
}

// 把一个 <pre><code class="language-X">...</code></pre> 块转成 fenced
function preToMd(preBlock) {
  const m = preBlock.match(/<pre>\s*<code(?:\s+class="language-([\w-]+)")?[^>]*>([\s\S]*?)<\/code>\s*<\/pre>/i)
  if (!m) return ''
  const lang = m[1] || ''
  const code = decodeEntities(m[2])
    .replace(/^\n+/, '')
    .replace(/\n+$/, '')
  return '```' + lang + '\n' + code + '\n```'
}

// ========== 块级转换 ==========

// 把 article 主体（去掉 header）转成 MD 块序列
// 输入：article 主体 string
// 输出：MD string（多行）
function bodyToMd(articleBody) {
  const lines = []
  let i = 0
  const s = articleBody

  while (i < s.length) {
    // 跳过空白
    while (i < s.length && /\s/.test(s[i])) i++
    if (i >= s.length) break

    // 找下一个 tag 起点
    const nextTag = s.indexOf('<', i)
    if (nextTag < 0) {
      // 剩余纯文本
      const tail = decodeEntities(s.slice(i)).trim()
      if (tail) lines.push(tail, '')
      break
    }
    // nextTag 之前的纯文本
    if (nextTag > i) {
      const pre = decodeEntities(s.slice(i, nextTag)).trim()
      if (pre) lines.push(pre, '')
    }

    // 找 tag 结束
    const tagEnd = s.indexOf('>', nextTag)
    if (tagEnd < 0) break
    const tagStr = s.slice(nextTag, tagEnd + 1)
    const tagNameMatch = tagStr.match(/^<\s*(\w+)/)
    const tagName = tagNameMatch ? tagNameMatch[1].toLowerCase() : ''

    if (tagName === 'h2' || tagName === 'h3' || tagName === 'h4') {
      // 找结束 tag（直接 indexOf，H 标签关闭都是 </h2> / </h3> / </h4>）
      const closeTag = `</${tagName}>`
      const closeIdx = s.indexOf(closeTag, tagEnd + 1)
      if (closeIdx < 0) break
      const inner = s.slice(tagEnd + 1, closeIdx)
      // 提取 id 属性
      const idMatch = tagStr.match(/\bid="([^"]+)"/)
      const id = idMatch ? ` {#${idMatch[1]}}` : ''
      const level = tagName === 'h2' ? '##' : tagName === 'h3' ? '###' : '####'
      const text = inlineToMd(inner).trim()
      lines.push(`${level} ${text}${id}`, '')
      i = closeIdx + closeTag.length
    } else if (tagName === 'p') {
      // 找 </p>（注意嵌套 div）
      const closeIdx = findCloseTag(s, 'p', tagEnd + 1)
      if (closeIdx < 0) break
      const inner = s.slice(tagEnd + 1, closeIdx)
      // 跳过 epigraph（单独处理）和纯空段落
      const innerTrim = inner.trim()
      if (innerTrim && !innerTrim.startsWith('<div')) {
        const md = inlineToMd(innerTrim)
        if (md.trim()) lines.push(md, '')
      }
      i = closeIdx + 4
    } else if (tagName === 'blockquote') {
      const closeIdx = findCloseTag(s, 'blockquote', tagEnd + 1)
      if (closeIdx < 0) break
      const inner = s.slice(tagEnd + 1, closeIdx)
      // blockquote 内部可能有 <p>，要 inlineToMd
      const innerMd = bodyToMd(inner).trim()
      const quoted = innerMd.split('\n').filter((l) => l.trim()).map((l) => '> ' + l).join('\n')
      if (quoted) lines.push(quoted, '')
      i = closeIdx + 13
    } else if (tagName === 'ul' || tagName === 'ol') {
      const closeIdx = findCloseTag(s, tagName, tagEnd + 1)
      if (closeIdx < 0) break
      const inner = s.slice(tagEnd + 1, closeIdx)
      const isOrdered = tagName === 'ol'
      const items = extractListItems(inner)
      items.forEach((it, idx) => {
        const text = inlineToMd(it).trim().replace(/\n+/g, ' ')
        lines.push((isOrdered ? `${idx + 1}.` : '-') + ' ' + text)
      })
      lines.push('')
      i = closeIdx + (isOrdered ? 5 : 4)
    } else if (tagName === 'pre') {
      const closeIdx = findCloseTag(s, 'pre', tagEnd + 1)
      if (closeIdx < 0) break
      const block = s.slice(nextTag, closeIdx + 6)
      lines.push(preToMd(block), '')
      i = closeIdx + 6
    } else if (tagName === 'hr') {
      lines.push('---', '')
      i = tagEnd + 1
    } else if (tagName === 'table') {
      const closeIdx = findCloseTag(s, 'table', tagEnd + 1)
      if (closeIdx < 0) break
      const block = s.slice(nextTag, closeIdx + 8)
      lines.push(tableToMd(block), '')
      i = closeIdx + 8
    } else if (tagName === 'figure') {
      const closeIdx = findCloseTag(s, 'figure', tagEnd + 1)
      if (closeIdx < 0) break
      const block = s.slice(nextTag, closeIdx + 9)
      // 暂时不输出 figure，章末统一加原始插图链接
      i = closeIdx + 9
    } else if (tagName === 'div') {
      // 检查 class：epigraph / table-wrap / fig-box
      const classMatch = tagStr.match(/\bclass="([^"]+)"/)
      const cls = classMatch ? classMatch[1] : ''
      if (cls.includes('epigraph')) {
        // 跳过（与 blockquote 重复渲染）
        const closeIdx = findCloseTag(s, 'div', tagEnd + 1)
        if (closeIdx < 0) break
        i = closeIdx + 6
      } else if (cls.includes('table-wrap')) {
        // 包含 <table>，跳过 div 直接看 table
        const closeIdx = findCloseTag(s, 'div', tagEnd + 1)
        if (closeIdx < 0) break
        // 找内部 table
        const tableStart = s.indexOf('<table', tagEnd)
        const tableEnd = s.indexOf('</table>', tableStart)
        if (tableStart > 0 && tableEnd > tableStart) {
          const tableBlock = s.slice(tableStart, tableEnd + 8)
          lines.push(tableToMd(tableBlock), '')
        }
        i = closeIdx + 6
      } else {
        // 跳过未知 div
        const closeIdx = findCloseTag(s, 'div', tagEnd + 1)
        if (closeIdx < 0) break
        // 递归处理 div 内部（保留 div 里的内容）
        const inner = s.slice(tagEnd + 1, closeIdx)
        const innerMd = bodyToMd(inner)
        if (innerMd.trim()) lines.push(innerMd)
        i = closeIdx + 6
      }
    } else {
      // 跳过未知 tag
      const closeIdx = findCloseTag(s, tagName, tagEnd + 1)
      if (closeIdx < 0) {
        // 自闭合 tag
        i = tagEnd + 1
      } else {
        i = closeIdx + tagName.length + 3
      }
    }
  }

  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

// 找最近的关闭 tag（按深度计数，处理嵌套同名 tag）
function findCloseTag(s, name, from) {
  const openRe = new RegExp(`<${name}(\\s[^>]*)?>`, 'gi')
  const closeRe = new RegExp(`</${name}\\s*>`, 'i')
  let depth = 1
  let pos = from
  while (depth > 0 && pos < s.length) {
    const open = s.slice(pos).search(openRe)
    const close = s.slice(pos).search(closeRe)
    if (close < 0) return -1
    if (open >= 0 && open < close) {
      depth++
      pos += open + 1
    } else {
      depth--
      if (depth === 0) {
        return pos + close
      }
      pos += close + closeRe.source.length
    }
  }
  return -1
}

// 提取 <li>...</li> 列表项
function extractListItems(ulHtml) {
  const items = []
  const re = /<li[^>]*>([\s\S]*?)<\/li>/gi
  let m
  while ((m = re.exec(ulHtml)) !== null) {
    // 内部可能是 <p>foo</p> 或者纯文本
    const inner = m[1].trim()
    // 简单处理：去掉 p 标签，inlineToMd
    const cleaned = inner.replace(/<p[^>]*>/g, '').replace(/<\/p>/g, '')
    items.push(cleaned)
  }
  return items
}

// HTML <table> → MD pipe table
function tableToMd(tableHtml) {
  // 提取 thead/tr/th 和 tbody/tr/td
  const theadMatch = tableHtml.match(/<thead[^>]*>([\s\S]*?)<\/thead>/i)
  const tbodyMatch = tableHtml.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/i)

  function extractCells(rowHtml) {
    // 简单 split，<th> 和 <td> 都视为 cell
    const cells = []
    const re = /<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi
    let m
    while ((m = re.exec(rowHtml)) !== null) {
      cells.push(inlineToMd(m[1]).trim().replace(/\n+/g, ' '))
    }
    return cells
  }

  function extractRows(segHtml) {
    const rows = []
    const re = /<tr[^>]*>([\s\S]*?)<\/tr>/gi
    let m
    while ((m = re.exec(segHtml)) !== null) {
      rows.push(extractCells(m[1]))
    }
    return rows
  }

  const theadRows = theadMatch ? extractRows(theadMatch[1]) : []
  const tbodyRows = tbodyMatch ? extractRows(tbodyMatch[1]) : []

  if (theadRows.length === 0 && tbodyRows.length === 0) return ''

  const headerRow = theadRows[0] || tbodyRows[0]
  const allRows = [...theadRows.slice(1), ...tbodyRows]
  if (allRows.length === 0 && theadRows.length === 1) {
    // 只有 header，没有 body
    const sep = headerRow.map(() => '------')
    return [headerRow, sep].map((r) => '| ' + r.join(' | ') + ' |').join('\n')
  }
  const sep = headerRow.map(() => '------')
  const lines = []
  lines.push('| ' + headerRow.join(' | ') + ' |')
  lines.push('|' + sep.map((s) => ' ' + s + ' ').join('|') + '|')
  for (const r of allRows) {
    // pad 到 header 长度
    while (r.length < headerRow.length) r.push('')
    lines.push('| ' + r.join(' | ') + ' |')
  }
  return lines.join('\n')
}

// 数 figure（canvas）数
function countFigures(articleBody) {
  const re = /<figure\s+class="fig"[^>]*>/gi
  return (articleBody.match(re) || []).length
}

// 提取 figure 的 caption
function extractCaptions(articleBody) {
  const caps = []
  const re = /<figure\s+class="fig"[^>]*>[\s\S]*?<figcaption[^>]*>([\s\S]*?)<\/figcaption>/gi
  let m
  while ((m = re.exec(articleBody)) !== null) {
    caps.push(stripTags(m[1]).trim())
  }
  return caps
}

// ========== 章节生成 ==========

function chapterId(file) {
  // ch01-architecture → 01-架构总览——最小化Agent的设计哲学（只用 title，不重复 short）
  const ch = CHAPTERS.find((c) => c.file === file)
  return ch ? `${ch.no}-${ch.title}` : file
}

function buildChapterMd(meta, body, file, originalArticle) {
  const fileUrl = `${BASE_URL}${file}.html`
  // 计数 / 提取 caption 用原始 article（MD body 已 strip 掉 figure）
  const figureCount = originalArticle ? countFigures(originalArticle) : 0
  const captions = originalArticle ? extractCaptions(originalArticle) : []
  const lines = []
  lines.push(`# 第 ${meta.no} 章　${meta.title}`)
  lines.push('')
  lines.push(`> **本部分**：${meta.part}`)
  lines.push(`> **来源**：[_inbox/pi-agent-from-source-main/book/${file}.html](${fileUrl})`)
  lines.push(`> **版本**：Pi Agent v0.83.0 · **许可**：CC BY 4.0（[原书许可](https://github.com/kuwii/pi-agent-from-source/blob/main/LICENSE)）`)
  lines.push(`> **阅读时间**：约 7 分钟`)
  lines.push('')

  // chapter sub
  if (meta._sub) {
    lines.push(`*${meta._sub}*`)
    lines.push('')
  }

  // body
  lines.push(body.trim())
  lines.push('')

  // 章末：原始插图清单
  if (figureCount > 0) {
    lines.push('---')
    lines.push('')
    lines.push(`## 原始插图`)
    lines.push('')
    lines.push(`本章共 ${figureCount} 张原创插图（流程图 / 依赖图 / 时序图 / 类图），本站不重画，请访问下方原书查看：`)
    lines.push('')
    captions.forEach((cap, idx) => {
      // 去除前缀 "图 N：" 等
      const cleanCap = cap.replace(/^图\s*\d+[：:]\s*/, '').trim()
      lines.push(`- [图 ${idx + 1}：${cleanCap}](${fileUrl})`)
    })
    lines.push('')
    lines.push(`> 📊 [查看原书第 ${meta.no} 章全部插图](${fileUrl})`)
    lines.push('')
  }

  // 上一章 / 下一章
  const idx = CHAPTERS.findIndex((c) => c.file === file)
  const prev = idx > 0 ? CHAPTERS[idx - 1] : null
  const next = idx < CHAPTERS.length - 1 ? CHAPTERS[idx + 1] : null
  lines.push('---')
  lines.push('')
  if (prev) {
    const prevId = chapterId(prev.file)
    lines.push(`**上一章**：[第 ${prev.no} 章　${prev.title}](${prevId})`)
  } else {
    lines.push(`**上一章**：[序言](overview)`)
  }
  if (next) {
    const nextId = chapterId(next.file)
    lines.push(`**下一章**：[第 ${next.no} 章　${next.title}](${nextId})`)
  }
  lines.push('')

  return lines.join('\n')
}

function buildOverviewMd(article) {
  const header = extractHeader(article)
  const body = article.replace(/<header[\s\S]*?<\/header>/i, '').trim()
  // 提取 article 内 figure/caption
  const figureCount = countFigures(body)
  const captions = extractCaptions(body)

  const lines = []
  lines.push('# Pi Agent 源码解析')
  lines.push('')
  lines.push(`> **项目**：PI AGENT FROM SOURCE`)
  lines.push(`> **副题**：${header ? header.sub : '一个最小化 AI 编程 Agent 的架构、模式与内部机制'}`)
  lines.push(`> **来源**：[_inbox/pi-agent-from-source-main/book/index.html](${BASE_URL})`)
  lines.push(`> **版本**：Pi Agent v0.83.0 · **许可**：CC BY 4.0`)
  lines.push('')
  if (header && header.sub) {
    lines.push(`*${header.sub}*`)
    lines.push('')
  }

  // body
  lines.push(bodyToMd(body))
  lines.push('')

  // 7 parts 目录
  lines.push('---')
  lines.push('')
  lines.push('## 全书结构')
  lines.push('')
  const partGroups = {}
  CHAPTERS.forEach((c) => {
    if (!partGroups[c.part]) partGroups[c.part] = []
    partGroups[c.part].push(c)
  })
  Object.entries(partGroups).forEach(([part, chs]) => {
    lines.push(`### ${part}`)
    lines.push('')
    chs.forEach((c) => {
      const id = chapterId(c.file)
      lines.push(`- [第 ${c.no} 章　${c.title}](${id})`)
    })
    lines.push('')
  })

  if (figureCount > 0) {
    lines.push('---')
    lines.push('')
    lines.push('## 原始插图')
    lines.push('')
    lines.push(`序言共 ${figureCount} 张原创插图：`)
    lines.push('')
    captions.forEach((cap, idx) => {
      const cleanCap = cap.replace(/^图\s*\d+[：:]\s*/, '').trim()
      lines.push(`- [图 ${idx + 1}：${cleanCap}](${BASE_URL})`)
    })
    lines.push('')
  }

  lines.push('---')
  lines.push('')
  lines.push('**下一章**：[第 1 章　架构总览——最小化 Agent 的设计哲学](' + chapterId('ch01-architecture') + ')')
  lines.push('')
  lines.push('> **本平台定位**：本站是 AgentLearn 整合区，把 [pi-agent-from-source](https://github.com/kuwii/pi-agent-from-source) 这本 17 章书原文导入。插图请到原书查看。')
  lines.push('')

  return lines.join('\n')
}

// ========== 主流程 ==========

function main() {
  if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true })

  let written = 0
  let bytes = 0

  // 1. 序言
  const indexHtml = readFile(path.join(BOOK_DIR, 'index.html'))
  const indexBody = extractBody(indexHtml)
  const indexArticle = extractArticle(indexBody)
  if (indexArticle) {
    const overviewMd = buildOverviewMd(indexArticle)
    const out = path.join(OUT_DIR, 'overview.md')
    fs.writeFileSync(out, overviewMd, 'utf8')
    written++
    bytes += Buffer.byteLength(overviewMd, 'utf8')
    console.log(`  [${String(written).padStart(2, '0')}/18] overview.md  (${(Buffer.byteLength(overviewMd, 'utf8') / 1024).toFixed(1)}KB)`)
  } else {
    console.error('  ERR: failed to extract index.html article')
    return
  }

  // 2. 17 章
  CHAPTERS.forEach((meta) => {
    const file = meta.file
    const htmlPath = path.join(BOOK_DIR, file + '.html')
    if (!fs.existsSync(htmlPath)) {
      console.error(`  ERR: ${htmlPath} 不存在`)
      return
    }
    const html = readFile(htmlPath)
    const body = extractBody(html)
    const article = extractArticle(body)
    if (!article) {
      console.error(`  ERR: failed to extract article from ${file}.html`)
      return
    }
    // 去掉 header（我们用 meta 里的 kicker / h1 / sub）
    const header = extractHeader(article)
    const bodyNoHeader = article.replace(/<header\s+class="chapter-head"[^>]*>[\s\S]*?<\/header>/i, '').trim()
    const bodyMd = bodyToMd(bodyNoHeader)
    const id = chapterId(file)
    const enrichedMeta = { ...meta, _sub: header ? header.sub : '' }
    const chapterMd = buildChapterMd(enrichedMeta, bodyMd, file, article)
    const out = path.join(OUT_DIR, id + '.md')
    fs.writeFileSync(out, chapterMd, 'utf8')
    written++
    bytes += Buffer.byteLength(chapterMd, 'utf8')
    console.log(`  [${String(written).padStart(2, '0')}/18] ${id}.md  (${(Buffer.byteLength(chapterMd, 'utf8') / 1024).toFixed(1)}KB)`)
  })

  console.log(`\nDone: wrote ${written} files, ${(bytes / 1024).toFixed(1)}KB total`)
}

main()
