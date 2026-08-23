# 平台总览 · 5 个 Agent 项目的对比学习区

> **本部分**：平台元章
> **覆盖项目**：Claude Code v2.1.88 · Pi Agent v0.84.20 · OpenCode v1.18.20 · OpenClaw v2.0 · DeerFlow 2.0
> **阅读时间**：约 5 分钟
> **位置说明**：本章节是 AgentLearn 平台的"元章"——它不属于任何单一项目，是从外部看 5 个项目如何组织的导航图。

> AgentLearn = "5 个 Agent 项目的对比学习区"。读 1 个项目 = 看到 1 个视角；读 5 个 = 看到 Agent 系统的完整骨架。

---

## 摘要

```mermaid
flowchart TD
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    classDef c3 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    classDef c5 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a

    Reader([<b>新读者</b><br/>5 分钟导览]):::c1

    subgraph GOAL["<b>目标</b>"]
        direction TB
        G1[理解 Agent 系统骨架]:::c2
        G2[对比 5 套实现]:::c2
        G3[迁移到自己的项目]:::c2
    end

    subgraph PROJECTS["<b>5 项目（按 order）</b>"]
        direction TB
        P1[01 Claude Code<br/>旗舰]:::c5
        P2[02 Pi Agent<br/>极简]:::c5
        P3[03 OpenClaw<br/>多通道]:::c5
        P4[04 OpenCode<br/>MIT 替代]:::c5
        P5[05 DeerFlow<br/>研究 Harness]:::c5
    end

    subgraph PATHS["<b>3 学习路径</b>"]
        direction TB
        A[路径 A 想应用<br/>→ OpenCode]:::c3
        B[路径 B 想理解<br/>→ Pi Agent]:::c3
        C[路径 C 想研究<br/>→ DeerFlow]:::c3
    end

    Reader --> GOAL
    GOAL --> PROJECTS
    PROJECTS --> PATHS
```

**色彩分组**：

- 🟣 **紫色 入口**：新读者从 Reader 节点进入，是整张图的"主角"
- 🟢 **绿色 目标**：3 个绿框代表"读这个平台能获得什么"——理解 / 对比 / 迁移
- 🟡 **黄色 决策点**：3 个路径是"按目标选路"的 3 个岔路口
- 🟣 **紫色 5 号 数据**：5 个项目是"事实数据"，紫 5 号表达"这是信息不是流程"
- 🔴 **红色 错误**：本图无——平台总览是中性导航

**3 个关键观察**：

1. **`Reader` 是单入口**——所有新读者从 1 个节点出发。**没有"多入口"或"推荐路径"以外的选择**——降低新用户决策成本。
2. **绿 3 框 + 紫 5 5 框 + 黄 3 框 = "目标 → 事实 → 决策"3 段**。这是认知科学中的经典"是什么 / 怎么选"双层结构。
3. **黄 3 路径指向不同项目**——路径 A 指向 P4 (OpenCode)，路径 B 指向 P2 (Pi Agent)，路径 C 指向 P5 (DeerFlow)。**没有路径指向 P1 (Claude Code) 或 P3 (OpenClaw)**——这是有意选择，因为这两者不是"入门首选"。

---

## 1. 平台目标

AgentLearn 平台有 3 个具体目标（与摘要图中的 3 个绿框对应）：

1. **理解 Agent 系统骨架**——读完任意一个项目的核心章节，你应该能回答"Agent 系统长什么样"
2. **对比 5 套实现**——读完 5 个项目，你应该能回答"为什么 5 个独立团队用不同语言、不同哲学却收敛在同一套骨架"
3. **迁移到自己的项目**——读完 ch16（agent-system-patterns-main 第 16 章）后，你应该能回答"我要做 Agent 该从哪里开始"

平台不覆盖的领域（与 5 章节"局限性"对齐）：

- 训练 / 微调 / RLHF（5 项目都是推理时 Agent）
- 商业 Agent 平台（Devin / Cognition 等闭源产品）
- 多模态 GUI Agent（5 项目都不做视觉/浏览器 GUI）
- Web 端 Agent（5 项目都是 CLI / 后端 / TUI）

---

## 2. 5 项目定位

5 个项目按"工程哲学"可分 3 派：**旗舰派**（CC）、**最小派**（Pi）、**产品派**（OC + Claw）、**研究派**（DF）。

### 2.1 Claude Code v2.1.88

**定位**：旗舰级编码 Agent。

**核心数据**：8 大模块、56 篇文章、28 章 + 3 附录、~1730 行 `query.ts` 核心循环、10 决策点、4 级压缩。

**特点**：

- 唯一闭源项目（Anthropic 官方）
- 用"循环复杂度"换"一个地方看完所有边界情况"
- 不开放工具生态
- **适合**：想看"商业级 Agent 怎么做"

**详细位置**：[claude-code-annotated-main 第 1 章](/project/claude-code-annotated-main/01-全局架构总览)

---

### 2.2 Pi Agent Harness v0.84.20

**定位**：极简骨架（200 行核心循环，6 押注哲学）。

**核心数据**：9 包 monorepo、17 章 + 序言、6 押注哲学、可逆树状压缩、CBR-RPC。

**特点**：

- "骨架"派代表——核心循环只有 ~200 行
- 用"契约纪律"换"代码极简"
- 唯一实现"可逆树状压缩"（CompactionEntry 插入树而非重写）
- 不实现 Sub-agent
- **适合**：想理解 Agent 原理 / 自己做 Agent

**详细位置**：[pi-main 第 1 章](/project/pi-main/01-架构总览——最小化 Agent 的设计哲学)

---

### 2.3 OpenCode v1.18.20

**定位**：开源 MIT 替代。

**核心数据**：22 章 + 3 附录、40+ 模块、TypeScript + Bun、SolidJS + OpenTUI、Hono HTTP、ACP 协议、7 层配置合并、4 大支柱。

**特点**：

- "Provider 无关"派代表——支持 20+ LLM 厂商
- 4 大支柱：Agent / Session / Tools / ACP
- 工具自描述 + Zod schema
- 强 ACP 协议支持（MCP 之上、UI 之下）
- **适合**：想做"跨厂商 + 可扩展"的开源 Agent

**详细位置**：[opencode-book-main 第 1 章](/project/opencode-book-main/01-overview)

---

### 2.4 OpenClaw v2.0

**定位**：多通道 AI Agent 平台。

**核心数据**：36 份源码分析、52 个核心模块、35 插件、52 AI 技能、40+ 通信渠道、4 大子系统 + 9 模块。

**特点**：

- "多通道"派代表——Discord / Telegram / Slack / WhatsApp / 邮件 / SMS / 飞书全覆盖
- 用"复杂度"换"40+ 渠道都能跑"
- 完整 TypeScript + Bun monorepo
- 4 大子系统：Channels / Plugins / Gateway / 媒体理解
- **适合**：想做"跨平台聊天机器人 / 多通道 Agent"

**详细位置**：[openclaw-analysis-main 第 1 章](/project/openclaw-analysis-main/01-OpenClaw 整体架构)

---

### 2.5 DeerFlow 2.0

**定位**：研究类 Super Agent Harness（ByteDance 开源）。

**核心数据**：23 章 + 3 附录、LangGraph 编排、4 服务架构、4 沙箱实现、11 层中间件、3 层记忆、Skills 系统。

**特点**：

- "Harness"派代表——不是 CLI 工具，是给 Agent 加能力的运行时
- LangGraph 状态机 + 4 钩子点 × 11 中间件
- 4 沙箱实现（Local / aio / K8s / Provisioner）
- 渐进式 Skill 加载
- 唯一有"Subagent + Lead Agent 双层架构"的项目
- **适合**：做"研究类长任务 + Harness"

**详细位置**：[deerflow-book-main 第 1 章](/project/deerflow-book-main/01-what-is-deerflow)

---

## 3. 3 学习路径（按目标选项目）

5 项目不是"全读"——按你的目标选 1-2 个重点读，其他浏览。

### 3.1 路径 A：想"应用"（做一个 Agent）

**重点读 [OpenCode 第 9 章　工具注册机制与权限模型](/project/opencode-book-main/09-tool-registry)**——这是 4 来源 + 3 权限的具体实现，迁移到自己项目时直接复制。

**辅助读**：

- [pi-main 第 4 章　工具系统——从定义到执行](/project/pi-main/04-工具系统——从定义到执行) — 工具自描述哲学
- [openclaw 第 8 章　插件开发系统](/project/openclaw-analysis-main/08-插件开发系统) — 4 注册面（tool/command/event/flag）

---

### 3.2 路径 B：想"理解"（搞懂 Agent 原理）

**重点读 [pi-main 第 3 章　Agent 循环——两层嵌套的状态机](/project/pi-main/03-Agent 循环——两层嵌套的状态机)**——200 行核心循环是 Agent 原理的最小可运行实例。

**辅助读**：

- [pi-main 第 5 章　状态、消息与会话树](/project/pi-main/05-状态、消息与会话树) — 可逆树状压缩
- [pi-main 第 6 章　AgentHarness——可持久化编排器](/project/pi-main/06-AgentHarness——可持久化编排器) — 22 种 hook
- [ch16 跨项目同构深度对比](/project/agent-system-patterns-main/16-isomorphism-deep) — 4 套架构的 8 视角

---

### 3.3 路径 C：想"研究"（LangGraph 编排 / Harness）

**重点读 [deerflow-book-main 第 6 章　中间件管道](/project/deerflow-book-main/06-middleware-pipeline)**——11 层中间件是研究派最大特色。

**辅助读**：

- [deerflow-book-main 第 5 章　Lead Agent](/project/deerflow-book-main/05-lead-agent) — 单一 Lead Agent 设计
- [deerflow-book-main 第 4 章　LangGraph 引擎](/project/deerflow-book-main/04-langgraph-engine) — 图结构 + Reducer
- [deerflow-book-main 第 13 章　Sandbox 抽象](/project/deerflow-book-main/13-sandbox-abstraction) — 4 沙箱实现

---

### 3.4 决策表（按目标选起点）

| 你的目标 | 第一站 | 第二站 | 第三站 |
| --- | --- | --- | --- |
| **想应用** | OpenCode 09 ToolRegistry | pi-main 04 工具 | openclaw 08 插件 |
| **想理解** | pi-main 03 循环 | pi-main 05 状态 | ch16 同构深度 |
| **想研究** | deerflow 06 中间件 | deerflow 05 Lead Agent | openclaw 02 4 层 |
| **想教学** | agent-system-patterns ch14 共性原理 | ch15 实践指导 | ch16 同构深度 |

**怎么读这张表**：
- **第一站** = 你打开这个项目后第一个要看的章节
- **第二站** = 第一站读完后自然想看的"横向扩展"
- **第三站** = 完整覆盖 1 个视角的"全套 3 件"

---

## 4. ~200 张图速查索引

平台目前有约 200 张 5 色 mermaid 图，按项目分布：

| 项目 | 图数 | 风格 | 质量 |
| --- | --- | --- | --- |
| [agent-system-patterns-main](/project/agent-system-patterns-main/overview) | ~16 张 | 5 色全用 + 跨项目横比 | 黄金标准 |
| [pi-main](/project/pi-main/01-架构总览——最小化 Agent 的设计哲学) | 18 张 | 5 色全用 + 3-5 关键观察 + 与其他章对应 | 黄金标准（pilot） |
| [opencode-book-main](/project/opencode-book-main/01-overview) | 26 张 | 5 色 + 3 短观察 | Option A 简版（3 张已强化到黄金标准） |
| [openclaw-analysis-main](/project/openclaw-analysis-main/01-OpenClaw 整体架构) | 36 张 | 5 色 + 3 短观察 | Option A 简版（1 张已强化到黄金标准） |
| [deerflow-book-main](/project/deerflow-book-main/01-what-is-deerflow) | 27 张 | 5 色 + 3 短观察 | Option A 简版（1 张已强化到黄金标准） |
| **总计** | **~123 张** | – | – |

**5 色编码规范**（所有图通用）：

| 颜色 | 含义 | 典型用途 |
| --- | --- | --- |
| 🟣 紫（c1） | 入口 / 出口 | 节点 id 起点、`[` `]` 圆角节点 |
| 🟢 绿（c2） | 正常步骤 | 流程节点、动作节点 |
| 🟡 黄（c3） | 决策点 | 菱形 `{}` 节点、判定分支 |
| 🔴 红（c4） | 错误 / 危险 | 异常路径、拒绝状态 |
| 🟣 紫 5（c5） | 数据 / 契约 | 数据节点、扩展点、sub-graph 容器 |

5 色 4 维（起止 / 流程 / 决策 / 错误 / 数据）是 AgentLearn 的"看图通用语"——任何图的色彩选择都遵循这套语义。

---

## 5. 4 个 sprint 节奏

平台采用"4 sprint 一周期"的内容开发节奏，每个 sprint 大约 1-2 周：

### 5.1 sprint 4（修 bug + 强化 1 项目）

- 修复 Outline H3 fallback + 表格长路径溢出
- 强化 Claude Code（99/109 图统一到 5 色）
- 建立 sprint commit 习惯（docs + chore 拆分）

### 5.2 sprint 5（补图 18 章）

- **pi-main 全部 18 章 + overview** 补图
- 5 色规范正式建立
- pi-main 成为"黄金标准"模板

### 5.3 sprint 6（补图 89 章）

- **opencode 26 + openclaw 36 + deerflow 27** 全部补图
- 89 张图全部入库
- 5 个 mermaid 语法陷阱固化（`[compaction]` / `-- --mode` / `main(args)` / 全角双引号 / 全角括号）

### 5.4 sprint 7（跨项目对比 + 强化 3 章）

- 新增 agent-system-patterns-main ch16《4 套架构的同构深度》
- 强化 3 个 Option A 章到 pi-main 黄金标准（opencode 09 / openclaw 02 / deerflow 06）
- 清理 debug 脚本 + 验证产物
- **本平台总览章**

**4 sprint 节奏的 1 个核心原则**：每个 sprint 必须 commit docs（新增/修改内容）+ chore（脚本/工具），保持 git log 可读。

---

## 6. 平台元数据

### 6.1 当前状态（sprint 7 末）

- **总 markdown 文件**：~124 个
- **总 mermaid 图**：~123 张
- **覆盖项目**：5 个深度 + 1 个横比（agent-system-patterns）
- **sprint 节奏**：4 sprint 1 周期
- **未 push commit**：sprint 4-7 共 16 个（待 push）

### 6.2 平台不做的

- ❌ 不做用户系统（纯静态站点）
- ❌ 不做评论 / 点赞（学习是单向的）
- ❌ 不做项目状态变更通知（sprint commit 即历史）
- ❌ 不做英文翻译（中文学习区）

### 6.3 引用

- [pi-main overview](/project/pi-main/01-架构总览——最小化 Agent 的设计哲学) — pi-main 自己的项目概览
- [opencode overview](/project/opencode-book-main/01-overview) — opencode 自己的项目概览
- [openclaw overview](/project/openclaw-analysis-main/01-OpenClaw 整体架构) — openclaw 自己的项目概览
- [deerflow overview](/project/deerflow-book-main/01-what-is-deerflow) — deerflow 自己的项目概览
- [claude-code overview](/project/claude-code-annotated-main/01-全局架构总览) — claude-code 自己的项目概览
- [agent-system-patterns overview](/project/agent-system-patterns-main/overview) — 9 模块横比 + ch16 同构深度
