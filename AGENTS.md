# AGENTS.md · AgentLearn 项目结构说明

> 这份文档给后续维护本项目的 agent 读。讲清「每个文件在做什么、改哪里」。

## 一句话定位

纯静态 SPA（React + Vite + Tailwind），展示 `E:\learning` 下各种 agent 项目的学习解读。
两个区：「整合区」（已写完 markdown 解读）和「待整合区」（物理扫描 `_inbox/`）。

## 必读

- `package.json` —— 依赖与脚本
- `tailwind.config.ts` —— 设计 token（颜色、字体、阴影）
- `src/index.css` —— 全局样式 + `.prose-doc` Markdown 渲染样式

## 添加整合区项目（最常见改动）

1. **写内容**：`src/content/<slug>.md`（参考 `_template.md`）
2. **注册**：`src/data/projects.ts` 的 `projects` 数组
3. **可选**：在 `src/data/projects.ts` 的 `allTags` 不需要维护，是从 `projects` 自动聚合的

> 路由 `/project/:slug` 自动从 markdown 提取 H2 作为章节锚点。无需另外维护目录。

## 添加待整合项目（不需要改代码）

在 `_inbox/<slug>/` 下放：

- `info.json`（见 `_inbox/_README.md` 的字段说明）
- `README.md`（原始或精简）

保存后 `/inbox` 自动出现。Vite 监听 glob 资源变化，无需重启。

## 修改设计 / 风格

- **配色 / 字体 / 阴影**：改 `tailwind.config.ts` 的 `theme.extend` 即可，组件里用 `text-primary`、`bg-bg` 等语义类名
- **Markdown 渲染样式**：改 `src/index.css` 的 `.prose-doc` 系列
- **装饰光晕**：`src/index.css` 顶部 `body::before/::after`
- **404 / Hero 文案**：在对应 `pages/*.tsx`

## 修改路由

`src/App.tsx` 用 react-router v6 的嵌套路由。Layout 是 `src/components/Layout.tsx`，
里面放 `<Outlet />`。新增页面需要：

1. `src/pages/<NewPage>.tsx` 导出函数组件
2. `src/App.tsx` 加 `<Route>`
3. 顶部导航要进入的话改 `src/components/Topbar.tsx` 的 `items`

## Markdown 渲染

- `src/components/Markdown.tsx` —— react-markdown + 自定义 code/a/h1-h4 组件
- `src/lib/markdown.ts` —— shiki 懒加载 highlighter（首次访问某语言时）
- `src/lib/slug.ts` —— 标题 → 锚点 id

shiki 主题固定 `github-light`（V1 不做暗色）。要换主题改两处：

1. `src/lib/markdown.ts` 的 `themes: ['github-light']`
2. `src/index.css` 的 `.prose-doc pre` 背景色

## Inbox 扫描的边界

- 用 `import.meta.glob('/_inbox/*/info.json', { eager: true, import: 'default' })`
- 路径必须以 `/` 开头（Vite glob 相对 root）
- 缺字段的项目会被 `console.warn` 跳过，不阻塞其他项目
- 不递归子目录；要嵌套层级请手动改 `import.meta.glob` 的模式

## 已知限制

- Vite glob 在 build 时把所有 `_inbox/<slug>/README.md` 打进 bundle；
  `_inbox` 内容很多（>10MB）时 bundle 会膨胀。届时改用 build-time 生成 manifest。
- shiki 按需加载语言，但首屏 LCP 仍受 Google Fonts 影响；如要首屏更快可改用自托管字体。
- 不做暗色模式；如要加，把 `tailwind.config.ts` 的 6 个颜色抽到 CSS 变量 + `darkMode: 'class'` 即可。

## 验收入口

```bash
npm install
npm run typecheck
npm run build
npm run dev          # http://localhost:9876
```

打开后至少要看到：

- `/` 出现 2 张整合区卡片（Claude Code、Pi Agent Harness）+ 3 张待整合卡片
- `/project/<slug>` markdown 正常渲染，代码块有高亮
- `/inbox` 3 张待整合卡片
- `/inbox/<slug>` 渲染原始 README
- `/about` 显示项目说明
- 不存在的 slug 走 404 页面
