# 附录 A　阅读路径指南

> **[真源引用 · deerflow 2.0（Sprint 3 校准）]**
> 阅读路径建议:
>
> 1. **入门(1-3 + 4-5 章)**: `docs/intro/what-is-deerflow.md` / `docs/intro/quickstart.md` + 真源 `backend/packages/harness/deerflow/agents/lead_agent/agent.py:make_lead_agent`。
> 2. **架构师(4-12 章)**: 重点读 `agents/middlewares/`(12 个文件)+ `subagents/` + `agents/memory/`。
> 3. **扩展开发者(13-18 章)**: 读 `sandbox/` + `community/(firecrawl,jina_ai,tavily,image_search,infoquest,aio_sandbox)/` + `mcp/` + `skills/`,并参考 21 个公开 skill 作为模板。
> 4. **运维(19-23 章)**: 读 `app/gateway/`(9 个 router) + `app/channels/`(3 个具体 channel) + `docker/`(5 个服务 compose) + `config/`(15 个配置模块)。
> 5. **附录 B (config 字段速查)** + **附录 C (术语表)**: 速查工具,所有字段均有真源文件:行号佐证。

本书涵盖 DeerFlow 的架构设计、核心实现与生产运维，内容较多。根据你的角色和目标，推荐以下三条阅读路径。

本书涵盖 DeerFlow 的架构设计、核心实现与生产运维，内容较多。根据你的角色和目标，推荐以下三条阅读路径。

## 路径一：入门开发者

**推荐章节：第 1-3 章，然后第 4-5 章**

如果你是第一次接触 DeerFlow，建议从第 1 章的项目概览开始，了解 DeerFlow 是什么、解决什么问题。第 2 章和第 3 章带你完成环境搭建和第一次运行，建立直观体验。有了基础认知后，阅读第 4-5 章深入理解工作流的核心概念和对话流转机制。这条路径的目标是让你能够独立配置和使用 DeerFlow，并对系统有一个完整的全局认知。

## 路径二：架构师 / 深度开发者

**推荐章节：第 6-11 章**

如果你已经熟悉 DeerFlow 的基本用法，想要深入理解或定制扩展系统，重点阅读第 6 章 Lead Agent 的调度逻辑、第 7-8 章的工具与 MCP 集成、第 9-11 章的 Sub-Agent 架构和 Skill 系统。这些章节覆盖了 DeerFlow 多 Agent 协作的核心设计——从任务分解、工具调用到代码执行的完整链路。读完这些章节，你将具备为 DeerFlow 开发自定义 Agent、编写新 Skill 或集成第三方 MCP 服务器的能力。

## 路径三：运维 / DevOps 工程师

**推荐章节：第 14-15 章，第 20-22 章**

如果你的职责是部署和运维 DeerFlow，可以直接跳到第 14-15 章了解沙箱隔离与安全机制，然后阅读第 20-22 章的配置体系、模型适配和部署指南。第 20 章的配置速查和附录 B 的字段速查表是日常运维的高频参考资料。第 22 章详细讲解了 Docker Compose 部署、Nginx 配置、LangSmith 追踪和性能调优，覆盖了从搭建到监控的全流程。

## 3 角色阅读路径（v2.0）

> 主图源：`附录 A-阅读路径` 3 类读者

```mermaid
flowchart TD
    R([读者]):::c1
    R --> P1[1 架构师<br/>ch01-11]:::c2
    R --> P2[2 贡献者<br/>ch04-19]:::c2
    R --> P3[3 运维<br/>ch14-15 + 20-22]:::c2
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
```

**3 角色路径**：架构师 / 贡献者 / 运维。**与 opencode 附录 A"3 条路径"是同构的——任何 Agent 项目都按角色分路径**。
