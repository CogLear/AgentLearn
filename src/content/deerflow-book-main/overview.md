# DeerFlow 2.0 · ByteDance 开源 Super Agent Harness

> 编排子智能体、记忆、沙箱，通过可扩展的 Skills 让 Agent 几乎能做任何事。
> 2026 年 2 月 28 日 2.0 发布当天登顶 GitHub Trending 第 1。本章内容整合自开源 VitePress 解析（coolclaws/deerflow-book），共 23 章正文 + 3 个附录。

> **[DeerFlow 2.0 · 真源对照（Sprint 3 校准）]**
> 本书原稿基于 coolclaws/deerflow-book 二手解读,现已在 Sprint 3 对照真源 (`source_code/deerflow2.0-enhanced-main/`) 校准。
>
> **关键差异**(真源 vs 二手解读):
> - **真源主战场在 `backend/packages/harness/deerflow/`** —— 文档中说的 `backend/src/...` 实际是 `backend/packages/harness/deerflow/...`(monorepo 风格,harness 在 packages 子包)。
> - **中间件数量: 11 → 12** —— `agents/middlewares/` 下实测 12 个文件(`tool_error_handling` 含 `build_lead_runtime_middlewares` 算两个变体)。
> - **IM 渠道 4 → 3** —— 真源仅 telegram / slack / feishu,**没有 discord**。
> - **公开 Skills 数量** —— 根 `skills/public/` 实测 21 个,完整清单见第 17 章真源引用。
> - **配置模块 8 → 15** —— `deerflow/config/` 15 个 Pydantic BaseModel,远超"8 个"原标。
> - **MCP 客户端支持三种传输** —— stdio / SSE / HTTP(Anthropic MCP 协议三件套)。
> - **compose 服务 5 个** —— nginx / frontend / gateway / langgraph / provisioner(可选)。
>
> **23 章 + 3 附录每章都已加"**[真源引用 · deerflow 2.0]**"块",含 3-6 个文件:行号 + 真源码片段 + 路径说明。**

DeerFlow 是一个 Super Agent Harness，不是 framework：它提供开箱即用的运行时基础设施（沙箱、记忆、技能、子智能体编排），按约定优于配置（opinionated）来组织。社区最早拿它做 deep research，但很快扩展到数据分析、PPT 生成、内容工厂、运维巡检等场景。

入门开发者可以从 [第 1 章　DeerFlow 是什么，为什么重要](/project/deerflow-book-main/01-what-is-deerflow) 开始读；架构师 / 深度开发者重点看 6–11 章；运维 / DevOps 重点看 13–14、20–22 章。下面是按部分组织的目录：

## 目录

### 第一部分：宏观认知
- [第 1 章　DeerFlow 是什么，为什么重要](/project/deerflow-book-main/01-what-is-deerflow)
- [第 2 章　仓库全景与技术栈](/project/deerflow-book-main/02-repo-overview)
- [第 3 章　快速上手](/project/deerflow-book-main/03-quick-start)

### 第二部分：核心引擎
- [第 4 章　LangGraph 引擎：图驱动的 Agent 编排](/project/deerflow-book-main/04-langgraph-engine)
- [第 5 章　Lead Agent：大脑的核心循环](/project/deerflow-book-main/05-lead-agent)
- [第 6 章　11 层中间件管道：Agent 的神经系统](/project/deerflow-book-main/06-middleware-pipeline)
- [第 7 章　Context Engineering：上下文工程](/project/deerflow-book-main/07-context-engineering)

### 第三部分：Sub-Agent 系统
- [第 8 章　Sub-Agent 架构总览](/project/deerflow-book-main/08-subagent-overview)
- [第 9 章　SubagentExecutor：执行引擎](/project/deerflow-book-main/09-subagent-executor)
- [第 10 章　并发调度与 Orchestration 策略](/project/deerflow-book-main/10-orchestration)

### 第四部分：记忆系统
- [第 11 章　长期记忆架构](/project/deerflow-book-main/11-memory-architecture)
- [第 12 章　记忆更新流水线](/project/deerflow-book-main/12-memory-pipeline)

### 第五部分：沙箱与执行环境
- [第 13 章　Sandbox 抽象层](/project/deerflow-book-main/13-sandbox-abstraction)
- [第 14 章　Local Sandbox 与 aio-sandbox 深度解析](/project/deerflow-book-main/14-sandbox-implementations)

### 第六部分：工具生态与 MCP
- [第 15 章　内置工具与社区工具](/project/deerflow-book-main/15-builtin-tools)
- [第 16 章　MCP 扩展：无限工具](/project/deerflow-book-main/16-mcp-extensions)

### 第七部分：Skills 体系
- [第 17 章　Skills 系统：能力的核心扩展单元](/project/deerflow-book-main/17-skills-system)
- [第 18 章　编写自定义 Skill](/project/deerflow-book-main/18-custom-skills)

### 第八部分：通信层与 Gateway
- [第 19 章　FastAPI Gateway](/project/deerflow-book-main/19-fastapi-gateway)
- [第 20 章　IM 渠道系统](/project/deerflow-book-main/20-im-channels)

### 第九部分：配置与生产化
- [第 21 章　配置体系全解](/project/deerflow-book-main/21-config-system)
- [第 22 章　模型配置与适配](/project/deerflow-book-main/22-model-config)
- [第 23 章　部署与生产化](/project/deerflow-book-main/23-deployment)

### 附录
- [附录 A　阅读路径指南](/project/deerflow-book-main/appendix-a-reading-path)
- [附录 B　配置字段速查表](/project/deerflow-book-main/appendix-b-config-reference)
- [附录 C　术语表](/project/deerflow-book-main/appendix-c-glossary)

## 参考链接

- 项目主页：<https://github.com/bytedance/deerflow>
- 本书原文仓库：<https://github.com/coolclaws/deerflow-book>
- 本地：`E:\learning\AgentLearn\_inbox\deerflow-book-main`

## DeerFlow 全景地图（v2.0）

> 主图源：`overview.md` 4 部分 / 23 章 / 3 附录

```mermaid
flowchart TD
    R([读者]):::c1
    R --> P1[1 宏观认知<br/>ch01-03]:::c2
    R --> P2[2 核心引擎<br/>ch04-07]:::c2
    R --> P3[3 Sub-Agent<br/>ch08-10]:::c2
    R --> P4[4 记忆/沙箱<br/>ch11-14]:::c2
    R --> P5[5 工具/技能<br/>ch15-18]:::c2
    R --> P6[6 部署/IM<br/>ch19-23]:::c2
    R --> A[附录 A/B/C<br/>路径/速查/术语]:::c5
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    classDef c5 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a
```

**6 部分 + 3 附录 = 9 段**。**与 pi-main / opencode / openclaw 同样的"按部分组织"模式**——这是 AgentLearn 平台的标准结构。
