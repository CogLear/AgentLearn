# AgentLearn

> 一个私人的学习前端：按项目维度梳理「各种 agent 系统是怎么构建的」。
> React + Vite + Tailwind · 编辑出版 / 暖白风格。

## 它做什么

- **整合区** —— 已写完解读的 agent 项目（Claude Code、Pi Agent Harness 等），按「入口 / Agent Loop / Tool 系统 / 会话状态 / 源码地图」统一维度梳理。
- **待整合区** —— `_inbox/<slug>/` 下放 `info.json` + `README.md` 即可被自动扫描成卡片墙，无需写代码。
- **设计** —— 暖白底、墨绿主色、衬线标题，参考 `E:\learning\pi-main\pi-intro.html` 的视觉语言。

## 快速开始

```bash
# 1. 安装依赖（首次）
npm install

# 2. 启动开发服务
npm run dev
# 打开 http://localhost:9876

# 3. 类型检查
npm run typecheck

# 4. 构建产物
npm run build
# 产物在 dist/

# 5. 预览构建产物
npm run preview
```

## 目录约定

```
AgentLearn/
├── _inbox/                          # 物理「待整合」目录
│   ├── _README.md                   # 解释约定
│   └── <slug>/
│       ├── info.json                # 元数据
│       └── README.md                # 原始 README
├── src/
│   ├── content/                     # 整合区项目解读（Markdown）
│   │   ├── _template.md
│   │   ├── claude-code-annotated-main/  # 章节型：9 章 + 附录
│   │   ├── deerflow-book-main/         # 章节型：23 章 + 附录
│   │   └── pi-main.md
│   ├── data/
│   │   ├── projects.ts              # 整合区清单（手工维护）
│   │   ├── content.ts               # 用 import.meta.glob 加载 markdown
│   │   └── inbox.ts                 # 用 import.meta.glob 扫描 _inbox/
│   ├── pages/                       # 6 个页面
│   ├── components/                  # 通用组件
│   └── lib/                         # 工具
├── public/
├── index.html
├── package.json
└── ...
```

## 如何添加整合区项目

1. 复制 `src/content/_template.md` 为 `src/content/<your-slug>.md`，按章节填内容。
2. 在 `src/data/projects.ts` 的 `projects` 数组里追加：

   ```ts
   {
     slug: 'your-slug',
     name: 'Your Project',
     summary: '一句话定位',
     tags: ['agent-loop', 'tools'],
     sourcePath: 'E:\\learning\\your-project',
     readMinutes: 10,
     order: 3,
   }
   ```

3. 保存 → Vite HMR 自动刷新首页和详情页。

## 如何添加待整合项目

1. 在 `_inbox/` 下建子目录，比如 `_inbox/foo/`。
2. 写 `info.json`：

   ```json
   {
     "slug": "foo",
     "name": "Foo",
     "summary": "一句话定位",
     "tags": ["rag", "python"],
     "sourcePath": "E:\\learning\\foo",
     "status": "unread",
     "addedAt": "2026-08-20"
   }
   ```

3. 写 `README.md`（原始 README 或精简版）。
4. 保存 → `/inbox` 自动出现新卡片。

整合完成后，把内容迁移到 `src/content/<slug>.md` + `src/data/projects.ts`，
物理目录可以删掉或留作历史。

## 设计 token（修改入口）

- `tailwind.config.ts` —— 颜色 / 字体 / 阴影 / 容器宽度
- `src/index.css` —— 装饰光晕、`.prose-doc` Markdown 渲染样式
- `public/favicon.svg` —— 站点图标

## 字体

通过 Google Fonts 加载（CDN）：

- `DM Serif Display` —— 衬线标题
- `Outfit` —— 正文
- `JetBrains Mono` —— 代码

中文回退到系统字体（`Source Han Serif SC` → `Songti SC` → `SimSun` 等）。
如果希望离线使用，把 woff2 放到 `public/fonts/` 并在 `src/index.css` 顶部
改成 `@font-face` 引入。

## 不在 V1 范围

- 暗色模式
- 全文搜索（V1 只在首页提供 tag 过滤）
- 运行时文件系统扫描（V1 用 Vite glob 在 build/dev 时聚合）
- CI / 部署

## 致谢

- 视觉参考：`E:\learning\pi-main\pi-intro.html`
- 脚手架参考：`E:\learning\AgentLearn\_inbox\claude-code-rev-main\agent-tour\`（Anthropic 官方 CLI 还原源码树的 VitePress 学习工具）
- 字体：Google Fonts
