# OpenCode 源码解析

> **副题**：开源 AI 编程助手深度解析——从 Agent 架构到 ACP 协议
> **来源**：[_inbox/opencode-book-main/README.md](https://github.com/anomalyco/opencode)
> **在线阅读**：[https://opencode-book.myhubs.dev](https://opencode-book.myhubs.dev)
> **版本**：OpenCode v1.18.20(dev 分支) · **许可**：CC BY-NC-SA 4.0

*OpenCode 是一个 100% 开源的 AI 编程助手（MIT 协议），用 TypeScript + Bun 构建，定位为 Claude Code 的开源替代方案。本板块是其完整中文源码解析（22 章 + 3 附录）。*

> **[v1.2.27 → v1.18.20 校准说明（Sprint 1）]**
> 本书原稿基于 OpenCode **v1.2.27**（约 2025 年中），现已在 Sprint 1 校准到 **v1.18.20**（2026-08 dev 分支）。
> **主要变化**（详见 [`docs/calibration/opencode-v1.2-vs-v1.18.md`](../../../../../docs/calibration/opencode-v1.2-vs-v1.18.md)）：
> - 全部 schema 从 **Zod** 迁到 **Effect Schema**（`@effect/schema`）
> - Agent / Compaction / Session 等核心模块从"模块函数"迁到 **Effect Service**（`Context.Service` + `Layer.effect`）
> - Session 模块从单文件 `session/index.ts` 拆分为 18 个文件（`session/overflow.ts` 抽出 `isOverflow` 等）
> - ID 类型从 `xxx.zod` 字符串升级为 `Schema.brand` 品牌类型（`MessageID` 必须以 `msg_` 开头）
> - 权限系统从三级扩展为多维（新增 `doom_loop: ask` / `plan_enter: deny` / `plan_exit: deny`）
> - Provider 抽象分层 V1/V2（`ProviderV2.ID` / `ModelV2.ID` 品牌类型）
> - 部署新增 Docker / Nix / Infra
>
> 13 个核心章节（04 / 05 / 06 / 07 / 08 / 09 / 14 / 15 / 18 / 19 / 20 / 22 / 附录 B）已加 `[v1.18.20 校准 #N]` 注脚。共记录 34 处差异。

---

## 全书结构

### 第一部分：宏观认知

- [第 01 章　项目概览与设计哲学](01-overview.md)
- [第 02 章　仓库结构与模块依赖](02-repo-structure.md)
- [第 03 章　快速上手与开发环境](03-quick-start.md)

### 第二部分：Agent 核心

- [第 04 章　Agent 架构与内置角色](04-agent.md)
- [第 05 章　Session 生命周期](05-session.md)
- [第 06 章　Context 压缩与 Token 管理](06-compaction.md)

### 第三部分：工具集

- [第 07 章　文件操作工具：Read / Edit / Write](07-file-tools.md)
- [第 08 章　执行与集成工具：Bash / Task / LSP](08-exec-tools.md)
- [第 09 章　工具注册机制与权限模型](09-tool-registry.md)

### 第四部分：Skills 系统

- [第 10 章　Skill 架构与加载机制](10-skill-arch.md)
- [第 11 章　内置 Skill 与自定义扩展](11-skill-custom.md)

### 第五部分：ACP 协议

- [第 12 章　ACP 协议设计与类型体系](12-acp-design.md)
- [第 13 章　ACP Agent 实战](13-acp-practice.md)

### 第六部分：Server 与 Bus

- [第 14 章　HTTP Server 与 API 设计](14-server.md)
- [第 15 章　事件总线与消息驱动](15-bus.md)

### 第七部分：高级功能

- [第 16 章　Git Worktree 隔离执行](16-worktree.md)
- [第 17 章　MCP 集成与扩展](17-mcp.md)
- [第 18 章　Provider 抽象与多模型支持](18-provider.md)

### 第八部分：界面与生态

- [第 19 章　TUI 终端界面](19-tui.md)
- [第 20 章　Desktop 与 Web 客户端](20-desktop-web.md)
- [第 21 章　Plugin 系统与社区生态](21-plugin.md)

### 第九部分：配置与生产化

- [第 22 章　配置体系与生产部署](22-config-deploy.md)

### 附录

- [附录 A　推荐阅读路径](appendix-a-reading-path.md)
- [附录 B　工具速查表](appendix-b-tool-reference.md)
- [附录 C　术语表](appendix-c-glossary.md)

---

## OpenCode 全景地图（v1.18.20）

> **本图主图源**：`package.json` workspaces（22 章 + 3 附录 = 26 个 markdown）+ 第 1 章 4 大支柱

OpenCode 全书 22 章 + 3 附录 = 26 个 markdown。4 大支柱是 Agent 系统 / Session 持久化 / 工具生态 / ACP 协议。3 视角（4 大支柱 + 4 类工具 + 4 层扩展）共同构成 OpenCode 的完整架构。

```mermaid
flowchart TD
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    classDef c3 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    classDef c4 fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    classDef c5 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a

    Reader([<b>读者</b><br/>26 markdown]):::c1

    subgraph PILLARS["<b>4 大支柱</b>"]
        direction TB
        P1[<b>Agent 系统</b><br/>7 内置 + 3 隐藏<br/>ch04]:::c2
        P2[<b>Session 持久化</b><br/>4 级 JSON<br/>ch05 + ch06]:::c2
        P3[<b>工具生态</b><br/>13 内置 + 4 层扩展<br/>ch07-09 + ch21]:::c2
        P4[<b>ACP 协议</b><br/>MCP 之上 UI 之下<br/>ch12-13]:::c2
    end

    subgraph TOOLS["<b>4 类工具</b>"]
        direction LR
        T1[<b>文件操作</b><br/>read/edit/write<br/>ch07]:::c5
        T2[<b>执行集成</b><br/>bash/task/lsp<br/>ch08]:::c5
        T3[<b>Skill 技能</b><br/>SKILL.md<br/>ch10-11]:::c5
        T4[<b>Plugin 插件</b><br/>TypeScript SDK<br/>ch21]:::c5
    end

    subgraph EXT["<b>4 层扩展</b>"]
        direction LR
        E1[<b>L1 Agent/Command</b><br/>零代码]:::c3
        E2[<b>L2 Skill</b><br/>Markdown]:::c3
        E3[<b>L3 Plugin</b><br/>TypeScript]:::c3
        E4[<b>L4 MCP</b><br/>标准协议]:::c3
    end

    Reader --> PILLARS
    Reader --> TOOLS
    Reader --> EXT
```

**3 个关键观察**：

1. **3 视角覆盖 26 markdown**。`PILLARS 4`（业务职能）+ `TOOLS 4`（工具分类）+ `EXT 4`（扩展机制）—— 读者从任一视角都能找到对应章节。**这是 pi-main overview 风格的 OpenCode 版本**。
2. **4 大支柱是 22 章的"主轴"**。`P1 Agent / P2 Session / P3 工具 / P4 ACP` 4 个支柱分别对应不同章节。`P3 工具生态` 覆盖最多章节（ch07-09 + ch21）——因为工具是 OpenCode 的核心扩展面。
3. **黄 3 号 4 层扩展 = 紫 5 号 4 类工具** 是不同抽象级。**4 类工具**（按"做什么"分：文件/执行/技能/插件）是 13 内置工具的物理分类；**4 层扩展**（按"难度"分：零代码/Markdown/TypeScript/外部协议）是用户上手路径。两者**正交**——一个工具可以属于多个扩展层。

---

**下一节**：[第 1 章　项目概览与设计哲学](01-overview.md)
