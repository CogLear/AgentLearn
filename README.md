# AgentLearn

> **一个私人学习前端**：把 `E:\learning` 下几个开源 Agent 项目的源码，按「项目维度」梳理成可读、可对比、可索引的中文解读集。
>
> React 18 + Vite 5 + Tailwind 3 + react-router v6 + react-markdown + shiki + mermaid。**全静态 SPA**，无后端、无数据库，构建产物可丢任何静态托管。

---

## 目录

1. [它是什么](#它是什么)
2. [站点结构与导航](#站点结构与导航)
3. [快速开始](#快速开始)
4. [目录约定](#目录约定)
5. [整合区项目清单](#整合区项目清单)
6. [添加整合区项目](#添加整合区项目)
7. [待整合区工作流](#待整合区工作流)
8. [架构与数据流](#架构与数据流)
9. [路由 / 渲染模型](#路由--渲染模型)
10. [设计系统（token / 主题 / Markdown 样式）](#设计系统token--主题--markdown-样式)
11. [工具脚本（scripts/）](#工具脚本scripts)
12. [辅助资料（docs/）](#辅助资料docs)
13. [依赖清单与作用](#依赖清单与作用)
14. [已知限制与后续](#已知限制与后续)
15. [致谢](#致谢)

---

## 它是什么

AgentLearn 不是另一个静态站点生成器（不是 VitePress / Docusaurus 的克隆），而是一个**用 React 写就的「书」**：

- **整合区**（已上线）：把单个 Agent 项目的源码拆成「入口 / 循环 / 工具 / 状态 / 源码地图」等章节，写成中文 Markdown，挂上代码高亮和 mermaid 图，用 `react-router` 串成「项目主页 → 章节页 → 上一/下一篇」。
- **待整合区**（物理落地）：`_inbox/<slug>/` 下放 `info.json` + 原始 README 就算登记，等解读写完再迁进整合区。
- **横向对比**：单独一个 `agent-system-patterns-main` 章节把 5 个 Agent 项目按 9 大模块做矩阵对照，解释"为什么 5 个不同团队收敛在同一套骨架"。

目标读者：**写 Agent 的人**。不是科普，是源码级的拆解。

---

## 站点结构与导航

```
/                                       → 重定向到 order 最小的项目（默认 /project/platform）
/project/:slug                          → 单文档项目，直接渲染 src/content/<slug>.md
/project/:slug/:chapterId               → 章节型项目，渲染 src/content/<slug>/<chapterId>.md
/project/:slug/overview                 → 章节型项目的总览（每个章节型项目必带）
*                                       → 404（NotFoundPage）
```

> 当前**没有** `/inbox` 列表页。`_inbox/` 里的项目要进整合区才会出现在 Topbar 切换器里。

顶栏（`Topbar`）：

- 站点 Logo（`AgentLearn`）→ 跳到首页
- **横向 agent 切换器**：所有 `projects` 按 `order` 升序排列，桌面端横排，移动端折叠成汉堡
- 暗/亮主题切换按钮（持久化到 `localStorage`，带切换遮罩防止 Mermaid / shiki 异步重渲闪屏）

项目页布局（`ProjectPage`）：

- 左侧 `Sidebar`（章节型项目：按 `parts` 分组；单文档：隐藏）
- 中间 `Markdown` 渲染区
- 右侧 `Outline`（从 H2 自动生成）
- 顶部：项目名 / 一句话定位 / tag 胶囊 / 阅读时长
- 底部：上一篇 / 下一篇

---

## 快速开始

```bash
# 1. 安装依赖（首次）
npm install

# 2. 启动开发服务（HMR）
npm run dev
# → http://localhost:9876

# 3. 类型检查
npm run typecheck

# 4. 生产构建
npm run build
# → dist/   （纯静态，丢任何 CDN 即可）

# 5. 本地预览构建产物
npm run preview
```

**Node 版本建议**：≥ 18.0.0（Vite 5 要求）。

---

## 目录约定

```
AgentLearn/
├── _inbox/                                  # 物理「待整合」目录
│   ├── opencode-book-main/                  # 等待迁移的 OpenCode 解读（VitePress 版）
│   └── OpencodeSrcChineseDoc-master/        # 等待迁移的 OpenCode 源码逐文件注释
├── docs/                                    # 辅助资料（不进构建）
│   ├── baseline-report.md                   # 启动基线报告
│   ├── calibration/                         # 跨版本校准（如 opencode v1.2 vs v1.18）
│   └── source-entry-map/                    # 每个项目的源码入口映射（JSON）
├── scripts/                                 # 一次性 / 半自动工具脚本
├── src/
│   ├── content/                             # 整合区 markdown 源
│   │   ├── _template.md                     # 新章节的空白模板
│   │   ├── platform/                        # 平台总览（1 章）
│   │   ├── agent-system-patterns-main/      # 横向对比（17 章 + 总览）
│   │   ├── opencode-book-main/              # OpenCode 解读（23 章 + 3 附录）
│   │   ├── pi-main/                         # Pi Agent Harness（17 章 + 总览）
│   │   ├── deerflow-book-main/              # DeerFlow 解读（23 章 + 3 附录）
│   │   ├── claude-code-annotated-main/      # Claude Code 解读（28 章 + 3 附录）
│   │   └── openclaw-analysis-main/          # OpenClaw 解读（32 章 + 2 附录）
│   ├── data/
│   │   ├── projects.ts                      # 整合区清单（手工维护，slug/name/summary/tags/parts）
│   │   └── content.ts                       # import.meta.glob 加载所有 markdown
│   ├── contexts/
│   │   └── ThemeContext.tsx                 # 主题状态（light/dark + 切换遮罩）
│   ├── components/                          # Topbar / Sidebar / Markdown / Outline / ...
│   ├── pages/                               # ProjectPage / NotFoundPage
│   ├── lib/                                 # markdown.ts(shiki) / slug.ts / mermaid-theme.ts
│   ├── App.tsx                              # 路由
│   ├── main.tsx                             # 入口
│   └── index.css                            # 全局样式 + .prose-doc
├── public/                                  # 静态资源（favicon 等）
├── convert-*.cjs                            # 根目录的转换脚本（详见「工具脚本」节）
├── verify-excerpts.cjs
├── number-h2.cjs
├── index.html
├── tailwind.config.ts
├── vite.config.ts
└── package.json
```

---

## 整合区项目清单

`src/data/projects.ts` 的 `projects` 数组（按 `order` 升序）：

| `order` | slug | name | 形态 | tag 关键词 |
| - | - | - | - | - |
| 0 | `platform` | 平台总览 | 单文档 | meta / platform / index / overview |
| 1 | `opencode-book-main` | OpenCode 解读 | 章节型（23 章 + 3 附录） | opencode / tui / acp / skill |
| 2 | `pi-main` | Pi Agent Harness 解读 | 章节型（17 章 + 总览） | pi / harness / tui / minimalism |
| 3 | `deerflow-book-main` | DeerFlow 解读 | 章节型（23 章 + 3 附录） | deerflow / langgraph / multi-agent / sandbox |
| 4 | `claude-code-annotated-main` | Claude Code 解读 | 章节型（28 章 + 3 附录） | claude-code / claude / anthropic / cli / ink |
| 5 | `openclaw-analysis-main` | OpenClaw 解读 | 章节型（32 章 + 2 附录） | openclaw / channels / plugin / browser / cron |
| 6 | `agent-system-patterns-main` | Agent 系统模式 | 章节型（17 章 + 总览） | comparison / patterns / synthesis / cross-project |

> 顺序在 `Topbar` 横向切换器里就是"阅读顺序"——编号 00 是入口，越往后越综合。

---

## 添加整合区项目

### 单文档项目

1. 写 `src/content/<slug>.md`（参考 `src/content/platform/overview.md`）。
2. 在 `src/data/projects.ts` 的 `projects` 数组里追加：
   ```ts
   {
     slug: 'your-slug',                 // 必须与文件名（不含 .md）一致
     name: 'Your Project',
     summary: '一句话定位',
     tags: ['agent-loop', 'tools'],
     sourcePath: 'E:\\learning\\your-project',
     readMinutes: 10,
     order: 7,                          // 下一个可用整数
   }
   ```
3. 保存 → Vite HMR 自动刷新。

### 章节型项目

1. 建目录 `src/content/<slug>/`，约定：
   - `overview.md` —— **必带**，作为"项目主页"渲染
   - `<NN>-<title>.md` 或 `appendix-<X>-<title>.md` —— 章节文件
   - 章节 id **必须与文件名（不含 .md）一致**
2. 在 `projects.ts` 追加，并通过 `parts` 分组：
   ```ts
   {
     slug: 'your-slug',
     name: 'Your Project',
     summary: '...',
     tags: ['...'],
     sourcePath: 'E:\\learning\\your-project',
     readMinutes: 60,
     order: 7,
     parts: [
       { name: '第一部分：基础', chapters: [{ id: 'overview' }] },
       { name: '第二部分：核心模块', chapters: [
         { id: '01-overview' },
         { id: '02-agent-loop' },
         // ...
       ]},
       { name: '附录', chapters: [
         { id: 'appendix-a-reading-path' },
       ]},
     ],
   }
   ```
3. `ProjectPage` 内部会按 `parts` 自动生成侧边栏；侧栏章节名从 markdown 的 H1 自动提取。
4. 保存 → HMR 自动刷新。

### Markdown 写作约定

- 每个章节文件**用 H1 开头作为章节标题**（`Sidebar` 读 H1 做展示名）。
- 用 H2 作为正式小节（`Outline` 读 H2，URL 锚点用 `slug.ts` 里的规则生成）。
- 代码块用标准 ``` 围栏即可——`shiki` 按需懒加载对应语言的高亮器。
- mermaid 图用 ```mermaid 围栏——`MermaidBlock` 在挂载时初始化，主题色随站点主题切换。

### Tag 体系

- 全部 tag 从 `projects` 自动聚合到 `allTags`（详见 `content.ts` 末尾的 `getAllTags`）。
- 当前不做客户端 tag 过滤 UI；保留数据以便后续加。

---

## 待整合区工作流

`_inbox/` 是个"接收 → 暂存 → 迁移"的物理目录。

### 添加入 inbox

1. 在 `_inbox/<slug>/` 下放：
   - `README.md` —— 原始仓库 README 或你自己的精简版
   - 其他原始材料（可选）
2. 目前**没有**自动扫描 UI——进 inbox 的项目直到被人工迁移到 `src/content/`，不会出现在站点上。
3. 这是有意为之：避免 `_inbox` 里的"半成品"污染已上线内容。

### 从 inbox 迁到整合区

1. 写 `src/content/<slug>/<chapter>.md` 章节内容
2. 在 `src/data/projects.ts` 注册 `projects` 数组
3. 决定 `_inbox/<slug>/` 物理目录：
   - **删除**（释放磁盘）—— 推荐
   - **留作历史**（与 `docs/source-entry-map/<slug>.json` 互为引用）

### `_inbox/_README.md` 约定

如有该文件，里面会写 inbox 的字段约定（`info.json` 形状等）。目前 inbox 目录里**没有** `_README.md`——等你需要"半结构化元数据"时再补。

---

## 架构与数据流

### 加载链

```
src/content/<slug>.md          ─┐
src/content/<slug>/<id>.md    ─┤
                                │  import.meta.glob
                                ▼
                        src/data/content.ts
                                │
                                ▼
              singleBySlug / chapterBySlug (内存索引)
                                │
                                ▼
                       getProjectContent(slug)
                       getChapterContent(slug, id)
                                │
                                ▼
                          <ProjectPage>
                                │
                                ▼
                         <Markdown> (react-markdown + shiki)
                         <MermaidBlock>
```

关键点：

- **构建期全量打包**：`import.meta.glob('/src/content/**/*.md', { query: '?raw', eager: true })` 在 `vite build` 时把所有命中的 markdown 字符串塞进 bundle。V1 简单可控。
- **运行时无 IO**：浏览器只接收一个 JS 包，没有 fetch / readFile / 文件系统 API。
- **新增 / 删除文件无需重启 dev server**——Vite glob 是动态的，HMR 自动重扫。

### 路由

`src/App.tsx` 走 react-router v6 的嵌套路由：

```tsx
<Routes>
  <Route path="/" element={<Layout />}>
    <Route index element={<Navigate to={firstHref} replace />} />
    <Route path="project/:slug" element={<ProjectPage />} />
    <Route path="project/:slug/:chapterId" element={<ProjectPage />} />
    <Route path="*" element={<NotFoundPage />} />
  </Route>
</Routes>
```

`<Layout>` 装 `Topbar` + `<Outlet />` + `Footer`，是所有页面的壳。

### 主题系统

`src/contexts/ThemeContext.tsx`：

- `light` / `dark` 两态，存 `localStorage('agentlearn-theme')`。
- 初始值在 `index.html` 内联脚本里从 `localStorage` 读 → 写 `document.documentElement.dataset.theme`，**在 React 挂载前**完成，避免 FOUC（首次渲染闪一下对色）。
- 切换时设 `data-theme`，CSS 变量响应；同时打 600ms 遮罩，掩盖 Mermaid / shiki 的异步重渲。
- 卸载时清理 timer；`localStorage` 写入失败（隐私模式等）静默忽略。

### Markdown 渲染

`src/components/Markdown.tsx`：

- `react-markdown` + `remark-gfm`（支持表格、任务列表、删除线、autolink）。
- 自定义 `code`、`a`、`h1-h4` 组件。
- 代码块用 `shiki` 高亮，主题固定 `github-light` + `github-dark`，**跟随站点主题**。

### Mermaid

`src/components/MermaidBlock.tsx`：

- 客户端 `mermaid.initialize`，主题名 `default` / `dark`，主题色通过 `src/lib/mermaid-theme.ts` 与站点 CSS 变量绑定。
- 切换主题时整张图重新初始化（受遮罩掩盖）。

---

## 路由 / 渲染模型

### `ProjectPage` 决策树

```
拿到 :slug
  ├─ 不在 projects 里             → 404
  ├─ 是章节型（isChapterProject）？
  │   ├─ 没传 :chapterId           → 跳到 flatChapters[0]
  │   └─ 传了 :chapterId
  │       ├─ 找不到对应章节         → 404
  │       └─ 找到
  │           ├─ 章节文件存在       → 渲染该章节
  │           └─ 章节文件不存在     → 404
  └─ 是单文档
      └─ 渲染 src/content/<slug>.md
```

`isChapterProject(slug)` 的判定：`chapterBySlug[slug]` 非空即为章节型。

### 章节 id 命名约定

- 数字章节：`01-overview` / `02-agent-loop` / ...（两位补零，便于排序）
- 附录：`appendix-a-*` / `appendix-b-*` / ...
- 总览：`overview`（特殊，每个章节型项目必备）

---

## 设计系统（token / 主题 / Markdown 样式）

### 颜色 / 字体 / 阴影

入口：`tailwind.config.ts` 的 `theme.extend`。

关键语义类（与 `index.css` 的 CSS 变量双向绑定）：

| 语义类 | 用途 |
| - | - |
| `bg-bg` / `text-ink` | 页面背景 / 主文字 |
| `text-ink2` / `text-muted` | 次级 / 弱化文字 |
| `text-primary` / `bg-primary` | 主题色（暖墨绿） |
| `bg-primarySoft` | 主题色弱化背景（hover、胶囊底） |
| `border-line` | 分割线 |
| `font-serif` | DM Serif Display（标题） |
| `font-sans` | Outfit（正文） |
| `font-mono` | JetBrains Mono（代码） |

### 装饰光晕

`src/index.css` 顶部的 `body::before / body::after`：两个超大半径渐变圆作为页面背景，主题切换时一起换色。

### `.prose-doc` 样式

`src/index.css` 中所有 `.prose-doc` 开头的选择器，统管 Markdown 渲染产物：

- 标题字号阶梯 / 锚点滚动偏移
- 段落行距 / 链接 hover / 引用块 / 表格 / 列表 / 内联代码
- 代码块圆角、内边距、滚动条样式（与 shiki 输出色块协调）

### 字体加载

通过 Google Fonts（CDN）：

- `DM Serif Display` —— 衬线标题
- `Outfit` —— 正文
- `JetBrains Mono` —— 代码

中文回退到系统字体（`Source Han Serif SC` → `Songti SC` → `SimSun`）。

离线场景：把 woff2 放到 `public/fonts/`，在 `src/index.css` 顶部改成 `@font-face` 引入。

---

## 工具脚本（scripts/）

`scripts/` 与根目录的 `*.cjs` 是一次性 / 半自动工具，**不进构建产物**：

| 文件 | 作用 |
| - | - |
| `convert-opencode.cjs` | 把 VitePress 版的 `opencode-book-main` 章节转成 AgentLearn 的目录 + 文件命名 |
| `convert-pi-book.cjs` | 同上，针对 `pi-main` |
| `convert-openclaw.cjs` | 同上，针对 `openclaw-analysis-main` |
| `enrich-claude-content.cjs` | 给 Claude Code 章节补 `overview.md`、合并零散文件 |
| `number-h2.cjs` | 给指定 md 文件的 H2 标题批量加编号（用于 Appendix 重排） |
| `verify-excerpts.cjs` | 校验所有 `src/content/**/*.md` 的代码块引用是否还在源仓库里（防止源码演进后摘录失效） |

使用方式：`node scripts/<name>.cjs` 或 `node <name>.cjs`（根目录的 cjs）。

---

## 辅助资料（docs/）

不进构建，但维护时常常需要查：

- `docs/baseline-report.md` —— 启动基线报告（立项时的范围、里程碑、技术选型记录）
- `docs/calibration/<project>.md` —— 跨版本校准笔记（如 `opencode-v1.2-vs-v1.18.md`：解读用的源码版本与最新版之间的差异）
- `docs/source-entry-map/<project>.json` —— 每个项目源码入口的机器可读映射（被 `verify-excerpts.cjs` 用到）

---

## 依赖清单与作用

### 生产依赖

| 包 | 版本 | 作用 |
| - | - | - |
| `react` / `react-dom` | ^18.3.1 | UI 框架 |
| `react-router-dom` | ^6.27.0 | 客户端路由 |
| `react-markdown` | ^9.0.1 | Markdown → React 元素 |
| `remark-gfm` | ^4.0.0 | GFM 扩展（表格、任务列表等） |
| `shiki` | ^1.22.2 | 代码高亮（按需懒加载语言） |
| `mermaid` | ^11.17.0 | 流程图 / 时序图渲染 |
| `lucide-react` | ^0.451.0 | 图标（Sun/Moon 等） |

### 开发依赖

| 包 | 版本 | 作用 |
| - | - | - |
| `vite` | ^5.4.10 | 构建 / dev server |
| `@vitejs/plugin-react` | ^4.3.3 | Vite 的 React 插件（Fast Refresh） |
| `typescript` | ^5.6.3 | 类型系统 |
| `tailwindcss` | ^3.4.14 | 原子化 CSS |
| `postcss` / `autoprefixer` | ^8.4.47 / ^10.4.20 | Tailwind 的 PostCSS 链路 |
| `@types/*` | - | React / Node 类型声明 |

### 没用的

- ❌ 任何状态管理库（Redux / Zustand / Jotai）—— V1 不需要
- ❌ 任何 UI 组件库（MUI / Ant Design / shadcn）—— 全部自写
- ❌ 任何 CSS-in-JS（styled-components / emotion）—— Tailwind + CSS 变量足够
- ❌ 测试框架（Vitest / Jest）—— 暂未引入；纯静态站点，重在内容准确性而非代码鲁棒性

---

## 已知限制与后续

### 当前 V1 的局限

- **Vite glob 全量打包**：`src/content/**/*.md` 全部进 bundle。`_inbox/` 不进，但若整合区内容超过 ~10MB，bundle 会膨胀——届时改用 build-time 生成 manifest。
- **首屏 LCP 受 Google Fonts 影响**：切换自托管可解。
- **没有全文搜索**：当前只按章节顺序浏览。如要加，可引入 `flexsearch` / `lunr` 之类的客户端索引（索引数据可在 build 时由 markdown 生成）。
- **没有 RSS / sitemap**：纯静态托管通常自带，但 `vite build` 后没自动生成。

### 计划中（未做）

- `/inbox` 列表页：把 `_inbox/` 的项目也展示成卡片墙（无需等待整合完）
- 首页 `/` 改造：现在是直接重定向到第一个项目，未来可做成"项目卡片网格 + tag 过滤"
- `/about` 页面：项目说明 + 维护者署名
- mermaid 主题色与站点主题的更精细联动（目前是二值切换）

### 维护小贴士

- **改 markdown → HMR 立即生效**，无需重启。
- **改 `projects.ts` 顺序** → Topbar 与首页重排（如果未来有首页）。
- **加新 tag** → 不用维护 `allTags`，从 `projects` 自动聚合。
- **删 `_inbox/<slug>/`** → 没有任何代码会感知，物理删除即可。
- **升级 shiki / mermaid** → 注意主题色变量名可能变，必要时改 `src/lib/markdown.ts` 与 `src/lib/mermaid-theme.ts`。

---

## 致谢

- **视觉参考**：`E:\learning\pi-main\pi-intro.html`（Pi Agent 文档的暖白衬线版式）
- **脚手架灵感**：`E:\learning\AgentLearn\_inbox\claude-code-rev-main\agent-tour\`（Anthropic 官方 CLI 还原源码树的 VitePress 学习工具）
- **解读对象**：
  - [Claude Code](https://github.com/anthropics/claude-code) —— Anthropic 官方 CLI
  - [OpenCode](https://github.com/sst/opencode) —— SST 的开源 TUI Agent
  - [Pi Agent Harness](https://github.com/badlogic/pi-mono) —— Mario Zechner 的极简 Agent
  - [DeerFlow](https://github.com/bytedance/deerflow) —— 字节的多 Agent 框架
  - [OpenClaw](https://github.com/openclaw/openclaw) —— 40+ IM 渠道的对话机器人
- **字体**：Google Fonts（DM Serif Display / Outfit / JetBrains Mono）
