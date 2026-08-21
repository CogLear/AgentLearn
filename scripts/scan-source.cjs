// scripts/scan-source.cjs
// 扫描 source_code/ 下的 5 个 agent 源码项目,产出 entry-map.json + baseline-report.md
// 纯 Node.js CommonJS,无外部依赖。
//
// 输出:
//   docs/source-entry-map/<slug>.json   每个项目的元数据(进 git)
//   docs/baseline-report.md              人类可读的基线报告(进 git)
//
// source_code/ 本身不进 git(在 .gitignore 里),只把扫描结果落到 docs/。

'use strict'

const fs = require('fs')
const path = require('path')

const ROOT = path.resolve(__dirname, '..')
const SOURCE_DIR = path.join(ROOT, 'source_code')
const DOCS_DIR = path.join(ROOT, 'docs')
const ENTRY_MAP_DIR = path.join(DOCS_DIR, 'source-entry-map')

// 5 个项目配置:slug → 源码根目录(可能是子目录)
const PROJECTS = [
  {
    slug: 'claude-code-main',
    srcRoot: path.join(SOURCE_DIR, 'claude-code-main'),
    title: 'Claude Code',
    docSlug: 'claude-code-annotated-main',
    note: '主程序为闭源 npm 包;此目录只有 plugins/hooks/examples/CHANGELOG 周边。',
  },
  {
    slug: 'opencode-dev',
    srcRoot: path.join(SOURCE_DIR, 'opencode-dev'),
    title: 'OpenCode',
    docSlug: 'opencode-book-main',
    note: 'dev 分支主战场。',
  },
  {
    slug: 'pi-agent-from-source-main',
    srcRoot: path.join(SOURCE_DIR, 'pi-agent-from-source-main'),
    title: 'Pi Agent Harness',
    docSlug: 'pi-main',
    note: 'pi-agent-src 原本是空 submodule;Sprint 0 已 git clone 落地。',
    extraSrcRoots: [path.join(SOURCE_DIR, 'pi-agent-from-source-main', 'pi-agent-src')],
  },
  {
    slug: 'deerflow2.0-enhanced-main',
    srcRoot: path.join(SOURCE_DIR, 'deerflow2.0-enhanced-main'),
    title: 'DeerFlow 2.0',
    docSlug: 'deerflow-book-main',
    note: 'LangGraph 编排 + 沙箱 + Skills。',
    extraSrcRoots: [path.join(SOURCE_DIR, 'deerflow2.0-enhanced-main', 'backend')],
  },
  {
    slug: 'openclaw-main',
    srcRoot: path.join(SOURCE_DIR, 'openclaw-main'),
    title: 'OpenClaw',
    docSlug: 'openclaw-analysis-main',
    note: '巨型 monorepo;实际 .ts 数量级与文档标称差异较大。',
  },
]

// 扫描单目录:文件数 / 扩展名分布 / 总行数 / 关键文件
const EXT_ORDER = [
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs',
  '.py', '.go', '.rs', '.java',
  '.md', '.mdx',
  '.json', '.yaml', '.yml', '.toml',
  '.css', '.scss', '.html', '.svg',
  '.sh', '.ps1', '.bat',
]

function walkStats(absDir, opts = {}) {
  const maxFiles = opts.maxFiles || 200000 // 防止 openclaw 33K 文件爆栈
  const includeExts = new Set(opts.includeExts || EXT_ORDER)
  const skipDirs = new Set([
    'node_modules', '.git', '.next', '.turbo', 'dist', 'build',
    '.opencode', '.husky', '.vscode', '.github', '.zed',
    'coverage', '__pycache__', '.pytest_cache', '.venv', 'venv',
    'target', '.cargo',
    '.devcontainer', '.claude', '.claude-plugin',
  ])

  const extCounts = Object.create(null)
  let totalFiles = 0
  let totalBytes = 0
  let totalLines = 0
  let truncated = false

  // 关键文件候选(限深 4 层)
  const keyFileCandidates = []
  const stack = [absDir]
  let depth = 0
  const dirDepths = new Map() // dir → depth

  while (stack.length > 0 && !truncated) {
    const dir = stack.pop()
    const d = dirDepths.get(dir) ?? 0
    let entries
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const ent of entries) {
      if (totalFiles > maxFiles) { truncated = true; break }
      const full = path.join(dir, ent.name)
      if (ent.isDirectory()) {
        if (skipDirs.has(ent.name)) continue
        if (ent.name.startsWith('.') && d > 0) continue
        dirDepths.set(full, d + 1)
        stack.push(full)
        if (d + 1 > 6) continue
      } else if (ent.isFile()) {
        totalFiles++
        const ext = path.extname(ent.name).toLowerCase()
        if (includeExts.has(ext)) {
          extCounts[ext] = (extCounts[ext] || 0) + 1
          try {
            const st = fs.statSync(full)
            totalBytes += st.size
            // 只对代码/MD 统计行数(便宜)
            if (['.ts','.tsx','.js','.jsx','.mjs','.cjs','.py','.go','.rs','.md','.mdx','.sh','.ps1','.json','.yaml','.yml','.toml'].includes(ext)) {
              const buf = fs.readFileSync(full, 'utf8')
              totalLines += buf.split(/\r\n|\r|\n/).length
            }
          } catch {}
          if (d <= 3 && /(?:^|\/)(?:index|main|cli|server|app|agent|loop|config|types|schema|router|gateway|daemon|tui|store|bus|provider|tools?)\.(?:ts|tsx|js|py)$/i.test(ent.name)) {
            keyFileCandidates.push({
              rel: path.relative(absDir, full).replace(/\\/g, '/'),
              ext,
              size: safeSize(full),
            })
          }
        }
      }
    }
  }
  return { totalFiles, totalBytes, totalLines, extCounts, keyFileCandidates, truncated }
}

function safeSize(p) {
  try { return fs.statSync(p).size } catch { return 0 }
}

// 从 package.json / pyproject.toml 提取版本
// 接受多个候选根目录,挨个找 package.json;若根目录的 package.json 没 version 或
// 是 "0.0.x" 占位(如 monorepo 容器),就近查找 packages/*/package.json
function readVersion(...absDirs) {
  for (const absDir of absDirs) {
    if (!absDir) continue
    const pkg = path.join(absDir, 'package.json')
    let rootVersion = null
    if (fs.existsSync(pkg)) {
      try {
        const j = JSON.parse(fs.readFileSync(pkg, 'utf8'))
        if (j.version) rootVersion = j.version
      } catch {}
    }
    const pp = path.join(absDir, 'pyproject.toml')
    if (!rootVersion && fs.existsSync(pp)) {
      try {
        const t = fs.readFileSync(pp, 'utf8')
        const m = t.match(/^\s*version\s*=\s*["']([^"']+)["']/m)
        if (m) return { source: 'pyproject.toml', version: m[1], name: '(python project)' }
      } catch {}
    }
    // 如果根 version 存在且不是 "0.0.x" 占位,直接返回
    if (rootVersion && !/^0\.0\./.test(rootVersion)) {
      return { source: 'package.json (root)', version: rootVersion, name: '(from root)' }
    }
    // 退路:扫 packages/*/package.json 找第一个有 version 的
    const packagesDir = path.join(absDir, 'packages')
    if (fs.existsSync(packagesDir)) {
      try {
        const subdirs = fs.readdirSync(packagesDir, { withFileTypes: true }).filter((d) => d.isDirectory())
        for (const d of subdirs) {
          const subPkg = path.join(packagesDir, d.name, 'package.json')
          if (fs.existsSync(subPkg)) {
            try {
              const j = JSON.parse(fs.readFileSync(subPkg, 'utf8'))
              if (j.version) {
                return { source: `packages/${d.name}/package.json`, version: j.version, name: j.name || '(无)' }
              }
            } catch {}
          }
        }
      } catch {}
    }
    // 退到根版本
    if (rootVersion) {
      return { source: 'package.json (root, monorepo 占位)', version: rootVersion, name: '(from root)' }
    }
  }
  return { source: '(none)', version: '(none)', name: '(none)' }
}

// 找 package.json 的 main/bin/src 字段
function readEntry(absDir) {
  const pkg = path.join(absDir, 'package.json')
  if (!fs.existsSync(pkg)) return null
  try {
    const j = JSON.parse(fs.readFileSync(pkg, 'utf8'))
    return {
      main: j.main || null,
      bin: j.bin || null,
      src: j.source || null,
      module: j.module || null,
      types: j.types || null,
      scripts: j.scripts ? Object.keys(j.scripts).slice(0, 10) : [],
      packageManager: j.packageManager || null,
      workspaces: j.workspaces || null,
    }
  } catch { return null }
}

// 顶层关键目录
function topDirs(absDir, limit = 12) {
  try {
    return fs.readdirSync(absDir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith('.') && !['node_modules', 'dist', 'build', 'coverage'].includes(d.name))
      .slice(0, limit)
      .map((d) => d.name)
  } catch { return [] }
}

// 解析 pi-agent-src 实际有几个包
function listPiPackages(absDir) {
  const pkgsDir = path.join(absDir, 'packages')
  if (!fs.existsSync(pkgsDir)) return []
  return fs.readdirSync(pkgsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort()
}

function main() {
  if (!fs.existsSync(DOCS_DIR)) fs.mkdirSync(DOCS_DIR, { recursive: true })

  const report = {
    generatedAt: new Date().toISOString(),
    projects: [],
  }

  for (const proj of PROJECTS) {
    if (!fs.existsSync(proj.srcRoot)) {
      report.projects.push({ ...proj, exists: false })
      continue
    }
    const primary = walkStats(proj.srcRoot, { maxFiles: 200000 })
    const extras = []
    for (const ex of (proj.extraSrcRoots || [])) {
      if (fs.existsSync(ex)) extras.push({ rel: path.relative(proj.srcRoot, ex).replace(/\\/g, '/'), ...walkStats(ex, { maxFiles: 100000 }) })
    }
    const entry = {
      slug: proj.slug,
      title: proj.title,
      docSlug: proj.docSlug,
      note: proj.note,
      root: path.relative(ROOT, proj.srcRoot).replace(/\\/g, '/'),
      version: readVersion(proj.srcRoot, ...(proj.extraSrcRoots || [])),
      topDirs: topDirs(proj.srcRoot),
      primary: {
        totalFiles: primary.totalFiles,
        totalBytes: primary.totalBytes,
        totalLines: primary.totalLines,
        extCounts: primary.extCounts,
        keyFileCandidates: primary.keyFileCandidates.slice(0, 30),
        truncated: primary.truncated,
      },
      extras,
      extraSummary: extras.length
        ? extras.map((e) => `${e.rel}: ${e.totalFiles} files / ${(e.totalBytes/1024/1024).toFixed(1)} MB`)
        : [],
    }
    // pi 包列表
    if (proj.slug === 'pi-agent-from-source-main') {
      const piSrc = path.join(proj.srcRoot, 'pi-agent-src')
      if (fs.existsSync(piSrc)) {
        entry.piPackages = listPiPackages(piSrc)
        entry.piVersion = readVersion(piSrc)
      }
    }
    // package.json entry
    entry.entry = readEntry(proj.srcRoot)

    // 输出 entry-map.json(进 git 的位置)
    if (!fs.existsSync(ENTRY_MAP_DIR)) fs.mkdirSync(ENTRY_MAP_DIR, { recursive: true })
    const outPath = path.join(ENTRY_MAP_DIR, `${proj.slug}.json`)
    fs.writeFileSync(outPath, JSON.stringify(entry, null, 2), 'utf8')
    entry.entryMapPath = path.relative(ROOT, outPath).replace(/\\/g, '/')
    report.projects.push({ ...entry, exists: true })
  }

  // 渲染 markdown
  const md = renderMarkdown(report)
  const reportPath = path.join(DOCS_DIR, 'baseline-report.md')
  fs.writeFileSync(reportPath, md, 'utf8')

  // 控制台简短摘要
  console.log(`✓ wrote ${reportPath}`)
  console.log(`✓ wrote ${report.projects.length} entry-map.json files into docs/source-entry-map/`)
  for (const p of report.projects) {
    if (!p.exists) { console.log(`  ✗ ${p.slug}: source not found`); continue }
    const pri = p.primary
    console.log(`  · ${p.slug}: v${p.version.version}, ${pri.totalFiles} files, ${(pri.totalBytes/1024/1024).toFixed(1)} MB, ~${pri.totalLines.toLocaleString()} lines (${pri.truncated ? 'truncated' : 'full'})`)
  }
}

function renderMarkdown(rep) {
  const lines = []
  lines.push('# AgentLearn 整合区 · 源码基线报告')
  lines.push('')
  lines.push(`> 生成时间: ${rep.generatedAt}`)
  lines.push('> 由 `scripts/scan-source.cjs` 产出;每个项目同时写入 `docs/source-entry-map/<slug>.json`(`source_code/` 本身不入 git,见 .gitignore)。')
  lines.push('')
  lines.push('## 摘要表')
  lines.push('')
  lines.push('| 项目 | 版本 | 文件数 | 大小 | 估算行数 | 顶部目录 | 备注 |')
  lines.push('|------|------|------|------|---------|---------|------|')
  for (const p of rep.projects) {
    if (!p.exists) {
      lines.push(`| ${p.slug} | — | — | — | — | — | 源目录不存在 |`)
      continue
    }
    const pri = p.primary
    const v = p.version.version
    const topDirsStr = (p.topDirs || []).slice(0, 6).map((d) => '`' + d + '`').join(' ')
    const note = p.note || ''
    lines.push(`| **${p.title}** (${p.slug}) | ${v} | ${pri.totalFiles.toLocaleString()}${pri.truncated ? '+' : ''} | ${(pri.totalBytes/1024/1024).toFixed(1)} MB | ${pri.totalLines.toLocaleString()} | ${topDirsStr} | ${note} |`)
  }
  lines.push('')
  lines.push('## 扩展名分布(每个项目 top 6)')
  lines.push('')
  for (const p of rep.projects) {
    if (!p.exists) continue
    const counts = p.primary.extCounts
    const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 6)
    lines.push(`- **${p.title}**: ${top.map(([k, v]) => `\`${k}\`×${v}`).join('  ·  ')}`)
  }
  lines.push('')
  lines.push('## 关键文件候选(根目录起 3 层以内)')
  lines.push('')
  for (const p of rep.projects) {
    if (!p.exists) continue
    const keys = (p.primary.keyFileCandidates || []).slice(0, 15)
    if (keys.length === 0) continue
    lines.push(`### ${p.title} (\`${p.slug}\`)`)
    for (const k of keys) {
      lines.push(`- \`${k.rel}\` (${k.ext}, ${(k.size/1024).toFixed(1)} KB)`)
    }
    lines.push('')
  }
  lines.push('## Pi Agent 实际包结构(Sprint 0 新发现)')
  lines.push('')
  const pi = rep.projects.find((p) => p.slug === 'pi-agent-from-source-main')
  if (pi && pi.piPackages) {
    lines.push(`真源版本: ${pi.piVersion?.version || '(无)'} · 实际 ${pi.piPackages.length} 个包(原 plan 标注 9 个):`)
    lines.push('')
    for (const pkg of pi.piPackages) {
      lines.push(`- \`packages/${pkg}\``)
    }
    lines.push('')
    lines.push('> 与原 plan 差异:`session-backends/`(新)和 `telemetry/`(新)未在 plan 中提及;原 9 包中的 storage 移到了 `session-backends/`。')
    lines.push('')
  }
  lines.push('## 与原 plan 标注版本的差距(用于校准决策)')
  lines.push('')
  lines.push('| 文档 slug | 文档标注版本 | 真源版本 | 差距 | 备注 |')
  lines.push('|----------|------------|---------|------|------|')
  for (const p of rep.projects) {
    if (!p.exists) continue
    const docVer = p.docSlug === 'opencode-book-main' ? 'v1.2.27' :
                   p.docSlug === 'pi-main' ? 'v0.83.0' :
                   p.docSlug === 'claude-code-annotated-main' ? 'v2.1.88(source map)' :
                   p.docSlug === 'deerflow-book-main' ? '(二手书)' :
                   p.docSlug === 'openclaw-analysis-main' ? '2,664 TS(标称)' :
                   '(?)'
    const realVer = p.version.version
    const note = p.docSlug === 'opencode-book-main' ? '跨 ~16 个 minor;部分 API 已变更(zod → Effect Schema)' :
                 p.docSlug === 'pi-main' ? `Sprint 0 落地后比 v0.83.0 更新到 ${realVer};需校准` :
                 p.docSlug === 'claude-code-annotated-main' ? '主程序闭源,真源仅周边' :
                 p.docSlug === 'deerflow-book-main' ? '需做"二手→真源"路径核对' :
                 p.docSlug === 'openclaw-analysis-main' ? `真源约 ${(p.primary.extCounts['.ts'] || 0).toLocaleString()} 个 .ts,文档标称 2,664` :
                 ''
    lines.push(`| ${p.docSlug} | ${docVer} | ${realVer} | ${docVer === realVer ? '一致' : '不一致'} | ${note} |`)
  }
  lines.push('')
  lines.push('## 后续 Sprint 入口提示')
  lines.push('')
  lines.push('- **Sprint 1**: opencode 校准主要看 `opencode-dev/packages/opencode/src/agent/agent.ts`(已用 Effect Schema 重写)。')
  lines.push('- **Sprint 2**: pi-main 校准看 `pi-agent-src/packages/{agent,ai,tui,coding-agent,protocol,client,server,evals,session-backends,telemetry}/`。')
  lines.push('- **Sprint 3**: 三个候选(3A DeerFlow / 3B OpenClaw / 3C Claude Code 周边)在 Sprint 2 收口时再问。')
  return lines.join('\n')
}

if (require.main === module) {
  try { main() } catch (e) { console.error('FATAL:', e); process.exit(1) }
}
