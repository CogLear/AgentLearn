// convert-openclaw.cjs — 把 _inbox/openclaw-analysis-main/ 整合进 src/content/openclaw-analysis-main/
// 复用 Claude Code / Pi 的模式：每章 attribution + content + 末尾 prev/next nav
// 总产物 36 个 .md（1 overview + 32 主章 + 3 附录）

const fs = require('fs')
const path = require('path')

const ROOT = __dirname
const INBOX = path.join(ROOT, '_inbox', 'openclaw-analysis-main')
const OUT = path.join(ROOT, 'src', 'content', 'openclaw-analysis-main')
const BASE = 'https://github.com/yourusername/openclaw'  // 原项目占位

// 章节清单（按 4 part 分组）
// key = 原文件 basename，value = { no, short, long, part }
const CHAPTERS = {
  // 第一部分：架构总览
  'openclaw-ANALYSIS': { no: '01', short: '架构总览', long: 'OpenClaw 整体架构', part: '第一部分：架构总览' },

  // 第二部分：核心系统
  'openclaw-agents': { no: '02', short: 'Agent 系统', long: '300+ 文件的 Agent 核心', part: '第二部分：核心系统' },
  'openclaw-channels': { no: '03', short: 'Channels 系统基础', long: '通道系统入门', part: '第二部分：核心系统' },
  'openclaw-channels-implementations': { no: '04', short: 'Channels 实现', long: '渠道实现模块', part: '第二部分：核心系统' },
  'openclaw-channels-plugins': { no: '05', short: 'Channels 插件', long: 'Channels 插件', part: '第二部分：核心系统' },
  'openclaw-messaging-channels': { no: '06', short: '六大通信渠道', long: '40+ 通信渠道综合', part: '第二部分：核心系统' },
  'openclaw-telegram-channel': { no: '07', short: 'Telegram 专题', long: 'Telegram 频道模块', part: '第二部分：核心系统' },
  'openclaw-plugins': { no: '08', short: 'Plugins 系统', long: '插件开发系统', part: '第二部分：核心系统' },
  'openclaw-api-web': { no: '09', short: 'Plugin SDK 与 Web API', long: 'API 与 Web 模块', part: '第二部分：核心系统' },
  'openclaw-gateway': { no: '10', short: 'Gateway 网关', long: '核心网关模块', part: '第二部分：核心系统' },
  'openclaw-daemon': { no: '11', short: 'Daemon 守护进程', long: '守护进程模块', part: '第二部分：核心系统' },
  'openclaw-config': { no: '12', short: 'Config 配置', long: '配置系统模块', part: '第二部分：核心系统' },
  'openclaw-sessions': { no: '13', short: 'Sessions 会话', long: '会话管理模块', part: '第二部分：核心系统' },

  // 第三部分：功能模块
  'openclaw-media': { no: '14', short: 'Media 理解', long: 'Media Understanding 系统', part: '第三部分：功能模块' },
  'openclaw-media-core': { no: '15', short: 'Media Core', long: '媒体核心模块', part: '第三部分：功能模块' },
  'openclaw-browser': { no: '16', short: 'Browser 控制', long: '浏览器控制系统', part: '第三部分：功能模块' },
  'openclaw-browser-core': { no: '17', short: 'Browser Core', long: '浏览器核心模块', part: '第三部分：功能模块' },
  'openclaw-feature-modules': { no: '18', short: '特性功能', long: '配对、链接理解、Markdown、TTS', part: '第三部分：功能模块' },
  'openclaw-memory': { no: '19', short: 'Memory 记忆', long: '记忆系统', part: '第三部分：功能模块' },
  'openclaw-cron': { no: '20', short: 'Cron 任务', long: 'Cron 定时任务', part: '第三部分：功能模块' },
  'openclaw-wizard': { no: '21', short: 'Wizard 向导', long: '配置向导模块', part: '第三部分：功能模块' },
  'openclaw-autoreply': { no: '22', short: 'Auto-Reply', long: '自动回复系统', part: '第三部分：功能模块' },
  'openclaw-routing-discord-tts': { no: '23', short: 'Routing & TTS', long: '路由 / Discord / TTS 综合', part: '第三部分：功能模块' },
  'openclaw-security': { no: '24', short: 'Security 安全', long: '安全审计与防护', part: '第三部分：功能模块' },
  'openclaw-hooks': { no: '25', short: 'Hooks 钩子', long: '13 个生命周期钩子', part: '第三部分：功能模块' },

  // 第四部分：基础设施
  'openclaw-cli': { no: '26', short: 'CLI 工具', long: '命令行入口', part: '第四部分：基础设施' },
  'openclaw-tui': { no: '27', short: 'TUI 工具', long: '终端 UI 模块', part: '第四部分：基础设施' },
  'openclaw-system-features': { no: '28', short: '系统功能', long: '命令、日志、macOS、终端', part: '第四部分：基础设施' },
  'openclaw-process-runtime': { no: '29', short: '进程与运行时', long: '进程管理与运行时', part: '第四部分：基础设施' },
  'openclaw-core-utils': { no: '30', short: '核心工具', long: '核心工具与类型', part: '第四部分：基础设施' },
  'openclaw-infra': { no: '31', short: 'Infra 基础设施', long: 'Infra 基础设施层', part: '第四部分：基础设施' },
  'openclaw-providers-web': { no: '32', short: 'Providers & Web', long: 'Providers 与 Web 模块', part: '第四部分：基础设施' },

  // 附录
  'openclaw-SUPPLEMENTARY': { no: 'A', short: '补充系统', long: '扩展 / 技能 / 应用层', part: '附录', isAppendix: true },
  'ANALYSIS_PROGRESS': { no: 'B', short: '分析进度', long: '分析进度与文档导航', part: '附录', isAppendix: true },
  'ANALYSIS_COMPLETION_REPORT': { no: 'C', short: '完成检查', long: '完成检查报告与质量验证', part: '附录', isAppendix: true },
}

const ATTRIBUTION = (srcFile) =>
  `> **本部分**：本节对应的 OpenClaw 模块分析\n` +
  `> **来源**：[_inbox/openclaw-analysis-main/${srcFile}](${BASE})\n` +
  `> **版本**：基于 OpenClaw monorepo 2,664 个 TS 文件的源码分析\n` +
  `> **许可**：MIT（[OpenClaw 仓库许可](${BASE}/blob/main/LICENSE)）\n` +
  `> **阅读时间**：约 5-7 分钟`

// 清理文件名：把 `/` `&` `:` `*` `?` `"` `<` `>` `|` `\` 替换为 `-`（URL & Windows 路径都安全）
function safeFileName(s) {
  return s.replace(/[\/\\:*?"<>|&]/g, '-').replace(/\s+/g, ' ').trim()
}

function fileName(slug) {
  // 特殊处理：openclaw-ANALYSIS 这个 key 对应的是 openclaw-ANALYSIS.md（已经带 -ANALYSIS）
  if (slug === 'openclaw-ANALYSIS') return 'openclaw-ANALYSIS.md'
  if (slug === 'ANALYSIS_PROGRESS') return 'ANALYSIS_PROGRESS.md'
  if (slug === 'ANALYSIS_COMPLETION_REPORT') return 'ANALYSIS_COMPLETION_REPORT.md'
  return `${slug}-ANALYSIS.md`
}

// 章节 id（用于 file name 和 link）：安全化 long
function chapterFileId(meta) {
  if (meta.isAppendix) {
    return `附录${meta.no}-${safeFileName(meta.long)}`
  }
  return `${meta.no}-${safeFileName(meta.long)}`
}

function readFile(p) {
  return fs.readFileSync(p, 'utf8')
}

// 提取去掉 H1 的内容（保留从 ## 开始的部分）
function stripH1(content) {
  const lines = content.split('\n')
  let i = 0
  // 跳过前导空行
  while (i < lines.length && lines[i].trim() === '') i++
  // 跳过 H1
  if (i < lines.length && lines[i].startsWith('# ')) i++
  // 跳过后续空行
  while (i < lines.length && lines[i].trim() === '') i++
  return lines.slice(i).join('\n').trim()
}

function buildChapterMd(meta, body, srcFile) {
  const lines = []
  // H1
  if (meta.isAppendix) {
    lines.push(`# 附录${meta.no}　${meta.long}`)
  } else {
    lines.push(`# 第 ${meta.no} 章　${meta.long}`)
  }
  lines.push('')
  // attribution
  lines.push(`> **短标题**：${meta.short}`)
  lines.push(`> **本部分**：${meta.part}`)
  lines.push(`> **来源**：[_inbox/openclaw-analysis-main/${srcFile}](${BASE})`)
  lines.push(`> **版本**：基于 OpenClaw 2,664 个 TS 文件的源码分析 · **许可**：MIT（[OpenClaw](${BASE})）`)
  lines.push(`> **阅读时间**：约 5-7 分钟`)
  lines.push('')
  // body
  lines.push(body.trim())
  lines.push('')

  // prev/next nav
  const allIds = Object.keys(CHAPTERS)
  const idx = allIds.indexOf(meta._key)
  const prev = idx > 0 ? allIds[idx - 1] : null
  const next = idx < allIds.length - 1 ? allIds[idx + 1] : null

  lines.push('---')
  lines.push('')
  if (prev) {
    const pm = CHAPTERS[prev]
    const prevId = chapterFileId(pm)
    if (pm.isAppendix) {
      lines.push(`**上一节**：[附录${pm.no}　${pm.long}](${prevId})`)
    } else {
      lines.push(`**上一章**：[第 ${pm.no} 章　${pm.long}](${prevId})`)
    }
  } else {
    lines.push(`**上一节**：[项目概览](overview)`)
  }
  if (next) {
    const nm = CHAPTERS[next]
    const nextId = chapterFileId(nm)
    if (nm.isAppendix) {
      lines.push(`**下一节**：[附录${nm.no}　${nm.long}](${nextId})`)
    } else {
      lines.push(`**下一章**：[第 ${nm.no} 章　${nm.long}](${nextId})`)
    }
  }
  lines.push('')

  return lines.join('\n')
}

function buildOverviewMd(readmeContent) {
  // 简化 README：去掉"📖 文档分类"和"🚀 快速导航"（用 AgentLearn 自己的 sidebar）
  const lines = []
  lines.push('# OpenClaw 源码分析')
  lines.push('')
  lines.push('> **副题**：多通道 AI Agent 平台完整源码分析（基于 2,664 个 TypeScript 文件）')
  lines.push('> **来源**：[_inbox/openclaw-analysis-main/](https://github.com/yourusername/openclaw)')
  lines.push('> **版本**：OpenClaw 2,664 TS 文件 / 52 个核心模块 / 35 个扩展插件 / 52 个 AI 技能')
  lines.push('> **许可**：MIT')
  lines.push('')
  lines.push('*OpenClaw 是一个多通道 AI Agent 平台，支持 40+ 通信渠道（Discord / Slack / Signal / WhatsApp / Telegram / Matrix / IRC / LINE / iMessage 等）。本板块是其完整源码分析笔记。*')
  lines.push('')
  // 提取 README 里的关键段
  const skip = ['## 📖 文档分类', '## 🚀 快速导航', '## 📦 原项目信息', '## 🤝 贡献', '## 📄 许可', '## 🎉 致谢']
  const readmeLines = readmeContent.split('\n')
  let inSkip = false
  let skipUntilNextH2 = false
  for (const line of readmeLines) {
    if (skip.some((s) => line.startsWith(s))) {
      skipUntilNextH2 = true
      continue
    }
    if (skipUntilNextH2 && /^##\s/.test(line)) {
      skipUntilNextH2 = false
    }
    if (skipUntilNextH2) continue
    lines.push(line)
  }
  lines.push('')
  // 末尾：parts 目录
  lines.push('---')
  lines.push('')
  lines.push('## 全书结构')
  lines.push('')
  const partGroups = {}
  for (const [key, meta] of Object.entries(CHAPTERS)) {
    if (meta.isAppendix) continue
    if (!partGroups[meta.part]) partGroups[meta.part] = []
    partGroups[meta.part].push({ key, meta })
  }
  for (const [part, chs] of Object.entries(partGroups)) {
    lines.push(`### ${part}`)
    lines.push('')
    for (const { key, meta } of chs) {
      const id = chapterFileId(meta)
      lines.push(`- [第 ${meta.no} 章　${meta.long}](${id})`)
    }
    lines.push('')
  }
  // 附录
  const appendices = Object.entries(CHAPTERS).filter(([_, m]) => m.isAppendix)
  if (appendices.length) {
    lines.push('### 附录')
    lines.push('')
    for (const [_, meta] of appendices) {
      const id = chapterFileId(meta)
      lines.push(`- [附录${meta.no}　${meta.long}](${id})`)
    }
    lines.push('')
  }
  lines.push('---')
  lines.push('')
  const firstChapter = Object.entries(CHAPTERS).find(([_, m]) => !m.isAppendix)
  if (firstChapter) {
    const [_, m] = firstChapter
    const id = chapterFileId(m)
    lines.push(`**下一章**：[第 ${m.no} 章　${m.long}](${id})`)
  }
  lines.push('')
  return lines.join('\n')
}

// ========== 主流程 ==========

function main() {
  if (!fs.existsSync(OUT)) fs.mkdirSync(OUT, { recursive: true })

  let written = 0
  let bytes = 0

  // 1. overview.md（来自 README.md）
  const readme = readFile(path.join(INBOX, 'README.md'))
  const overviewMd = buildOverviewMd(readme)
  fs.writeFileSync(path.join(OUT, 'overview.md'), overviewMd, 'utf8')
  written++
  bytes += Buffer.byteLength(overviewMd, 'utf8')
  console.log(`  [${String(written).padStart(2, '0')}/36] overview.md  (${(Buffer.byteLength(overviewMd, 'utf8') / 1024).toFixed(1)}KB)`)

  // 2. 35 章 + 3 附录
  for (const [key, meta] of Object.entries(CHAPTERS)) {
    // 找原文件（特殊 key：openclaw-ANALYSIS / ANALYSIS_PROGRESS / ANALYSIS_COMPLETION_REPORT 没有 -ANALYSIS 后缀）
    let srcFile
    if (key === 'openclaw-ANALYSIS' || key === 'ANALYSIS_PROGRESS' || key === 'ANALYSIS_COMPLETION_REPORT') {
      srcFile = `${key}.md`
    } else {
      srcFile = `${key}-ANALYSIS.md`
    }
    const srcPath = path.join(INBOX, srcFile)
    if (!fs.existsSync(srcPath)) {
      console.error(`  ERR: ${srcFile} 不存在`)
      continue
    }
    const content = readFile(srcPath)
    const body = stripH1(content)
    const enrichedMeta = { ...meta, _key: key }
    const chapterMd = buildChapterMd(enrichedMeta, body, srcFile)

    // 输出文件名
    const outName = chapterFileId(meta) + '.md'
    fs.writeFileSync(path.join(OUT, outName), chapterMd, 'utf8')
    written++
    bytes += Buffer.byteLength(chapterMd, 'utf8')
    console.log(`  [${String(written).padStart(2, '0')}/36] ${outName}  (${(Buffer.byteLength(chapterMd, 'utf8') / 1024).toFixed(1)}KB)`)
  }

  console.log(`\nDone: wrote ${written} files, ${(bytes / 1024).toFixed(1)}KB total`)
}

main()
