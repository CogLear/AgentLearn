# Claude Code 源码深度解析

## 这是什么

**Claude Code** 是 Anthropic 发布的官方 CLI Agent，本站点对其 v2.1.88 反编译 source map 进行了 8 大模块、56 篇文章、28 章 + 3 附录的源码深度解析，覆盖从 CLI 启动管线到 query 循环内核、从工具系统的纵深防御到 KAIROS 上游代理的完整实现细节。

读者画像：想要理解"工业级 Agent 怎么写"的工程师、面试候选人、AI Infra 从业者。

## 9 个 part 的组织

| Part | 章数 | 主题 |
|------|------|------|
| 第一部分：全局架构 | 1 | 宏观架构图 + 7 大设计决策 |
| 第二部分：核心入口 | 4 | main 启动 → CLI 解析 → 入口点 → bootstrap |
| 第三部分：工具系统 | 4 | ToolDef 契约 → 文件类 → BashTool 纵深防御 → Agent/MCP |
| 第四部分：命令系统 | 3 | 三路优先级 → Git/会话 → AI/调试 |
| 第五部分：Agent 协调（核心） | 5 | query → QueryEngine → 四级压缩 → Coordinator → Swarm/Fork |
| 第六部分：服务与基础 | 4 | API 多云 → 7 级认证链 → state + Zod → System Prompt 缓存 |
| 第七部分：UI 与交互 | 3 | Ink → 核心组件 → Buddy/voice/hooks |
| 第八部分：网络与远程 | 3 | CCR → KAIROS → Bridge |
| 第九部分：实战 | 1 | 从零搭建轻颗粒 Agent |
| 附录 | 3 | 架构与统计 / 用户关切 / 484 面试题精选 |

## 阅读路径

**5 分钟速览**：只看 01 全局架构总览。
**30 分钟理解主线**：01 → 02 → 06 → 13 → 14。
**2 小时完整阅读**：按 1-28 章顺序读。
**面试突击**：附录 C（484 题精选，4 类分组）。

## 素材来源

- **主料**：[shareAI-lab/learn-claude-code](https://github.com/shareAI-lab/learn-claude-code)（CC BY-NC 4.0，56 篇文章）
- **辅材**：[Claude Code 源码分析](https://github.com/Wang-Yanshuo/claude-code-source-analysis)（19 篇 blog 风格）
- **反编译素材**：claude-code-reverse-main 的 v2.1.88 source map
- **历史视角**：claude_code_annotated-main/docs/zh/ 的 5 篇分析（隐私 / 隐藏功能 / 卧底 / 远程 / 未来）

> **版权声明**：本板块内容来自第三方对 Claude Code 公开 source map 的分析（CC BY-NC 4.0），与 Anthropic 官方文档无关。Claude Code 是 Anthropic 的注册商标。文中源码片段为反编译还原版本，与实际发布版可能存在差异。

## 立即开始

- [第 1 章　全局架构总览](/project/claude-code-annotated-main/01-全局架构总览)
- [附录 C　484 面试题精选](/project/claude-code-annotated-main/附录C-484面试题精选)



---

**下一章**：[第 1 章　全局架构总览](/project/claude-code-annotated-main/01-全局架构总览)
