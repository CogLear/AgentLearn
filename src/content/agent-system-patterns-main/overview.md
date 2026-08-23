# 概述 · 五个项目定位与横向对比矩阵

> **本部分**：第一部分：基础
> **来源**：综合对比（基于已写完的 5 个项目）
> **覆盖项目**：Claude Code v2.1.88 · OpenCode v1.2.27 · Pi Agent v0.83.0 · DeerFlow 2.0 · OpenClaw（2,664 文件全量分析）
> **阅读时间**：约 5 分钟
> **下一章**：[第 1 章　Provider / LLM 抽象层](/project/agent-system-patterns-main/01-provider)

> "为什么 5 个不同的团队、5 套不同的语言、5 种不同的设计哲学，最终都长出了几乎一样的骨架？"
> ——本文尝试回答这个问题。

## 如何使用本对比板

本板由 12 章组成，按"先看全景 → 逐模块深入 → 综合分析"三段式组织：

- **概述（本章）**：5 个项目在做什么、9 大模块的速查矩阵
- **第一至九章**：每个模块一篇独立章节，含 5 项目对比表 + 关键代码 + 共性原理
- **第十章**：8 条共性原理 + 综合体/最小化路线分歧
- **第十一章**：从零做 Agent 的实践指导 + 5 个项目评价

9 个模块章节的编号对应模块在 Agent 系统中的"出现顺序"——从最底层的 Provider 到最上层的存储。

## 1. 五个项目在做什么

在进入对比前，先把每个项目的定位、复杂度、目标用户摆清楚。后续章节看到具体实现差异时，可以回到这张表找原因。

| 项目 | 一句话 | 形态 | 语言/运行时 | 复杂度 | 核心定位 |
|------|--------|------|------|------|------|
| **Claude Code** | Anthropic 官方 CLI | 单体 CLI | TypeScript / Node | 极高（8 大模块、56 篇文章） | 旗舰级编码 Agent 体验 |
| **OpenCode** | Provider 无关的 Claude Code 替代 | 单体 CLI + Server | TypeScript / Bun | 高（22 章 + 3 附录） | 开源 MIT、跨厂商、ACP 协议 |
| **Pi Agent Harness** | 极简跨运行时 Agent | monorepo 9 包 | TypeScript + Python | 中（17 章） | 最小化赌注的"骨架" |
| **DeerFlow 2.0** | ByteDance Super Agent Harness | LangGraph 编排 | Python / LangChain | 中高（23 章） | 研究类长任务、沙箱 + Skills |
| **OpenClaw** | 多通道 AI Agent 平台 | 40+ 通信渠道 | TypeScript / Bun | 极高（52 模块、35 插件） | 跨平台聊天机器人框架 |

**关键观察**：

- 5 个项目里 **3 个 TypeScript**（Claude Code / OpenCode / Pi / OpenClaw），**1 个 Python**（DeerFlow），但语言选择没有带来架构上的根本差异——所有项目都遵循"Provider 抽象 + 工具注册表 + 循环外推 + 上下文压缩"这套骨架。
- 复杂度差异极大：Pi Agent 的核心循环只有 200 行，Claude Code 的 `query.ts` 接近 1730 行。但骨架相同，差异主要在"错误恢复""边界保护""副功能"。
- 形态差异：Claude Code / OpenCode / Pi 是"一个 Agent"的产品化封装；DeerFlow 是"Lead Agent + Sub-Agent"的 Harness；OpenClaw 是"多通道网关 + 多 Agent 后端"。

---

## 2. 横向对比矩阵（速查表）

下面这张表是本对比板的精华——把 9 大模块的"做了什么"压缩到 9 行 × 5 列。先扫一眼这张表，再决定要不要深入某节。

| 模块 | Claude Code | OpenCode | Pi Agent | DeerFlow | OpenClaw |
|------|-------------|----------|----------|----------|----------|
| **Provider 抽象** | 单家 Anthropic（自实现） | 20+ via Vercel AI SDK | 38 via pi-ai（二分 Api/Provider） | LangChain ChatModel | 自实现 Provider 抽象 |
| **Agent 循环** | `query.ts` async generator，10 决策点 | `processor.ts` + `prompt.ts` | `runAgentLoop` 两层 while | `create_react_agent` 图 | 自有 Manager 调度 |
| **工具系统** | `ToolDef` + `buildTool` 工厂 | `Tool.define()` + Zod | `AgentTool` / `ToolDefinition` 双接口 | `@tool` 装饰器 | 自有 Tool 抽象 |
| **权限模型** | 三级 allow/deny/ask | 三级 Wildcard 规则 | `beforeToolCall` hook | 中间件链 | 三级 + 规则文件 |
| **上下文压缩** | **4 级渐进**（snip/micro/collapse/auto + 断路器） | **2 阶段**（prune + 摘要 + 回放） | **可逆树状摘要**（CompactionEntry 插入树） | 5 个中间件（L0-L5 分层） | 多种策略组合 |
| **Session/状态** | QueryEngine + 消息数组 | `MessageV2` + Part | **不可变条目树** + Leaf 指针 | LangGraph `ThreadState` + Reducer | JSON5 + 文件锁 + mtime 缓存 |
| **长期记忆** | CLAUDE.md + skills | SKILL.md（按需加载） | extension 注入 | MemoryMiddleware 3 层结构 + confidence 0.7 | 向量 + FTS5 混合检索 |
| **Sub-Agent** | Coordinator + Swarm + 工具 | `task` 工具 + 独立 Session | 暂无内建 | Lead/Sub 双层 + SubagentLimit | 自有，多 Agent 通道隔离 |
| **存储后端** | 文件 + 二级缓存 | JSON + SQLite | **JSONL / SQLite / InMemory**（同一接口） | Memory / SQLite / Postgres Checkpointer | JSON5 + 文件锁 + 备份轮转 |

**怎么读这张表**：

- 每一行对应一个独立章节，每一列点进去是"在这个项目里它怎么实现的"。
- 几乎每一行都能找到**两到三种不同实现路线**——这是差异所在。
- 几乎每一行的"触发时机""错误处理""持久化方式"都会一致地朝某个方向收敛——这是共性所在。

把 9 大模块按"依赖层次"画出来，能看清"为什么这个顺序组织章节"：

```mermaid
flowchart TB
    subgraph L1["<b>第 1 层 · 基础设施</b>"]
        P1["01 Provider<br/>LLM 抽象层"]
    end

    subgraph L2["<b>第 2 层 · 核心循环</b>"]
        L2A["02 Agent 循环<br/>(心脏)"]
        L2B["03 工具系统<br/>(双手)"]
        L2C["04 权限与审批<br/>(安全门)"]
    end

    subgraph L3["<b>第 3 层 · 状态管理</b>"]
        L3A["05 上下文压缩"]
        L3B["06 Session 与状态"]
        L3C["07 长期记忆"]
    end

    subgraph L4["<b>第 4 层 · 编排与持久化</b>"]
        L4A["08 Sub-Agent 编排"]
        L4B["09 存储后端"]
    end

    P1 --> L2A
    L2B --> L2A
    L2C --> L2A
    L2A --> L3B
    L3A --> L3B
    L3C --> L3B
    L3B --> L4A
    L3B --> L4B

    style P1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style L2A fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    style L2B fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    style L2C fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    style L3A fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    style L3B fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    style L3C fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    style L4A fill:#ece9f7,stroke:#5a4d8a,color:#2d264a
    style L4B fill:#ece9f7,stroke:#5a4d8a,color:#2d264a
```

**为什么这个层次**：

- **第 1 层**（Provider）是最底层的"协议适配"——没有它上面所有层都跑不起来
- **第 2 层**（循环 + 工具 + 权限）三者**互相依赖**——循环调工具、权限约束工具、工具被循环调度
- **第 3 层**（Session + 压缩 + 记忆）都以"循环的运行状态"为中心——压缩是 Session 的子操作，记忆是 Session 的跨会话视图
- **第 4 层**（Sub-Agent + 存储）是"在 Session 之上叠加"——Sub-Agent 用 Session 隔离上下文，存储是 Session 的物理形态

**章节顺序 = 依赖顺序**：所以本书从 01 Provider 讲到 09 存储——和上面这个图的方向一致。

---

## 3. 5 个项目的"性格"画像（一句话定性）

横向对比表告诉你"做了什么"，这一节告诉你"为什么这样做"——每个项目的"性格"决定了它的形状。

| 项目 | 一句话性格 | 核心取舍 | 不做的（最关键） |
|------|------------|----------|------------------|
| **Claude Code** | "旗舰式编码 Agent" | 用循环复杂度换"一个地方看完所有边界情况" | 不开放工具生态 |
| **OpenCode** | "Provider 无关的开源替代" | 借 SDK 减工作量、接受 SDK 的限制 | 不绑死 Anthropic |
| **Pi Agent** | "最小化骨架" | 用契约纪律换"循环只有 200 行" | 不实现 Sub-agent |
| **DeerFlow** | "研究类 Harness" | 用 LangGraph 抽象吸收复杂度 | 不做 CLI（不是产品） |
| **OpenClaw** | "多通道平台" | 用复杂度换"40+ 渠道都能跑" | 不做单一产品形态 |

**怎么用这张表**：当你看到某个设计决策（比如"为什么用可逆树状摘要"），回到这里看"哪个项目的性格"——这个决策就是那个性格的产物。

## 4. 选型决策树：5 秒判断"我该看哪个项目"

从你的目标出发，倒推应该重点读哪个项目：

```text
你的目标是什么？
│
├─ 想做"开箱即用最强 CLI 体验" → 重点读 Claude Code
│
├─ 想做"开源 MIT + 跨厂商 + 可扩展" → 重点读 OpenCode
│
├─ 想理解 Agent 原理 / 自己做 Agent → 重点读 Pi Agent
│
├─ 想做"研究类长任务 + LangGraph 编排" → 重点读 DeerFlow
│
└─ 想做"跨平台聊天机器人 / 多通道 Agent" → 重点读 OpenClaw
```

**进阶版**：你的目标能不能由"通用 Agent"实现？

- 能 → Pi Agent（最小骨架，可改造成任何形态）
- 不能，必须用特定生态 → Claude Code（编码）、DeerFlow（研究）、OpenClaw（多通道）

## 5. 推荐学习路径

按"先骨架、再优化、最后对比"的顺序读，效率最高：

**第 1 阶段：理解骨架（1-2 天）**
1. Pi Agent 的核心循环章节（200 行）— 看清 Agent 循环的最简形态
2. Provider 抽象章节 — 理解"协议 vs 端点"二分
3. 工具系统章节 — 理解"自描述对象"契约

**第 2 阶段：理解优化（2-3 天）**
1. 上下文压缩章节 — 5 个项目对"满了怎么办"的 4 种回答
2. 错误恢复章节 — "失败是数据"的具体实现
3. 权限章节 — 三级动作的工程化
4. Session / 存储章节 — 状态分层的物理实现

**第 3 阶段：理解路线分歧（1-2 天）**
1. 设计哲学章节 — 5 个项目的"性格"对比
2. Sub-Agent 章节 — 上下文隔离即压缩
3. 沙箱章节 — 物理层 vs 逻辑层安全
4. 可观测性章节 — 事件总线是基础设施

**第 4 阶段：综合（1 天）**
1. 共性原理章节 — 8 条为什么 5 个项目收敛在同一个骨架
2. 实践指导章节 — 从零做一个 Agent 的 4 步路径

**总时间**：5-8 天可以把所有章节过一遍。

**最快的速通路径**（1 天）：
- 读完本章
- 跳到 14 章（共性原理）— 抓住主线
- 跳到 15 章（实践指导）— 知道怎么用
- 跳到 16 章（同构深度）— 4 套架构的具体代码同构与差异
- 中间 9 大模块章节按需查阅

## 6. 本对比板的局限性

诚实交代这套对比**不覆盖**的领域：

1. **不覆盖训练 / 微调 / RLHF** — 5 个项目都是推理时的 Agent，没有训练流程
2. **不覆盖 GUI Agent / 多模态** — OpenClaw 有多通道但不是多模态；视觉理解不是重点
3. **不覆盖 Agent 评测 / Eval 体系** — Pi 有 `pi-evals` 但其他项目没有公开 eval pipeline
4. **不覆盖商业 Agent 平台** — AutoGPT、Devin、Cognition 等闭源产品不在范围
5. **不覆盖 Web 端 Agent** — 5 个项目都是 CLI / 后端 / TUI，没有 Web UI 重点

如果你的场景命中了上述任一条，**这套对比板的结论不能直接套用**——你需要另外的调研。

---

**下一章**：[第 1 章　Provider / LLM 抽象层](/project/agent-system-patterns-main/01-provider)
