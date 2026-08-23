# 第 13 章　设计哲学宣言对比

> **本部分**：第三部分：交叉主题
> **来源**：综合对比（基于已写完的 5 个项目）
> **覆盖项目**：Claude Code v2.1.88 · OpenCode v1.2.27 · Pi Agent v0.83.0 · DeerFlow 2.0 · OpenClaw
> **阅读时间**：约 10 分钟
> **上一章**：[第 12 章　可观测性与事件总线](/project/agent-system-patterns-main/12-observability)
> **下一章**：[第 14 章　共性原理与差异路线](/project/agent-system-patterns-main/14-convergence)

> "我们不做 X" 比 "我们做 X" 透露更多设计哲学

### 13.1　为什么这一章独立成节

前面的 12 章都在讲"5 个项目**怎么做的**"（what & how）。这一章反过来问：

- 5 个项目的**创始动机**是什么？
- 每个项目**明确不做什么**？
- 同样的硬约束下，为什么会形成不同的形状？

这背后是"设计哲学"——项目的"性格"决定了它的形状。

### 13.2　5 项目的核心宣言

#### Claude Code：旗舰体验哲学

Anthropic 的 `claude-code` 走"旗舰体验"路线：

- **要什么**：Anthropic 模型最强能力的演示窗口
- **不做什么**：不开放工具生态（`ToolDef` 不可由用户扩展）
- **取舍**：循环代码量 1700+ 行（"潜艇"），换"一个地方看完所有边界情况"
- **AGENTS.md 风格**（Anthropic 公开）："我们接受复杂性，把它放在循环里。"

**"封闭生态"的具体体现**：
- 工具注册中心是 `src/tools.js` 内部代码，不支持外部目录扫描
- 不支持 Plugin 系统
- 不支持 MCP 作为 first-class（虽然有 MCP 客户端，但不像 OpenCode 那样把它做成可扩展核心）
- 评测/evals 在源码注释里能看到，但没公开

**哲学来源**：Anthropic 是模型公司，Claude Code 的存在是为了"展示模型 + 收集真实使用数据"。开放生态不是目标。

#### OpenCode：开放优先 + 协议分层

sst 的 `opencode` 走"开源 MIT + 跨厂商 + 可扩展"路线：

- **要什么**：Claude Code 的能力，开放给所有人
- **不做什么**：不绑死 Anthropic（20+ 内置 Provider + 任意 OpenAI 兼容）
- **取舍**：用 Vercel AI SDK 而非自己写所有协议适配（更轻但被 SDK 限制）
- **README 风格**（GitHub 公开）："Provider 无关的 Claude Code 替代"

**"开放生态"的具体体现**：
- 4 个工具来源（内置 / 自定义文件 / Plugin / MCP）—— 任何来源的优先级都一样
- 静态注册表 + 动态加载器（`BUNDLED_PROVIDERS` + `CUSTOM_LOADERS`）
- 兼容 `.claude/skills/` —— 用户可以从 Claude Code 生态无缝迁移
- 协议分层：API（20+ provider SDK） + Transform（消息格式适配） + Error（跨厂商错误识别）

**哲学来源**：sst 是开发者工具公司，OpenCode 的存在是为了"让任何模型都有一流的编码 Agent 体验"。

#### Pi Agent：最小化赌注

kuwii 的 `pi-agent` 走"骨架式 Agent"路线：

- **要什么**：理解 Agent 核心、学习最小化设计
- **不做什么**：不实现 Sub-agent、不把循环做大、不做 Sub-agent 编排
- **取舍**：核心循环 200 行，但要求协作者遵守"must not throw"契约
- **AGENTS.md 风格**（kuwii 在 Pi 仓库里）："永远不要手改 `models.generated.ts`"

**"最小化"的具体体现**：
- 6 个"must not throw"回调外推所有复杂性
- `pi-ai` 独立成包，与 `pi-agent-core` 严格分层
- 故意不实现 Sub-agent（"留给 extension 和产品层"）
- 没有断路器、没有四层压缩（外推到 `transformContext` 回调）
- 可逆压缩通过"插入 CompactionEntry 进树"实现，原始历史永不删除

**哲学来源**：kuwii 写 Pi 时的目标是"读源码学到 Agent 设计"，所以代码要可读、可教学。最小化赌注 = "把复杂性推给协作者，自己保持可读"。

#### DeerFlow：Super Agent Harness

ByteDance 的 `deerflow` 走"研究类长任务"路线：

- **要什么**：让 Lead Agent 调度多个 Sub-agent 做研究类工作
- **不做什么**：不是 CLI、不直接面向开发者
- **取舍**：2.0 把 5 节点图压缩为 1 个 Lead Agent（"能力从图结构迁移到工具集和中间件"）
- **README 风格**（GitHub 公开）："Super Agent Harness"

**"Harness"的具体体现**：
- Lead Agent + Sub-agent 双层架构（`task` 工具触发）
- Skills 渐进式加载（按需注入系统提示词）
- Sandbox 多实现（local / docker / e2b）
- MemoryMiddleware 3 层结构（user / history / facts）+ confidence 0.7
- 完整的 FastAPI Gateway（生产级 API）
- DanglingToolCallMiddleware 修复用户中断场景

**哲学来源**：ByteDance 需要"能跑研究任务的生产级 Agent"——所以"功能完整 + 可观测 + 可部署"优先于"代码优雅"。

#### OpenClaw：多通道 + 插件生态

OpenClaw 走"跨平台聊天机器人"路线：

- **要什么**：在 40+ 通信渠道（Discord / Telegram / WhatsApp / ...）都能跑
- **不做什么**：不做成单一产品形态，做成"可扩展平台"
- **取舍**：复杂度高（52 模块、35 插件）但每个渠道独立可配置
- **README 风格**（GitHub 公开）："多通道 AI Agent 平台"

**"多通道"的具体体现**：
- 40+ 通信渠道的 Session Key 解析规则
- 13 个生命周期钩子（不同通道独立配置）
- 通道级降级（一个通道失败不影响其他）
- Session 维护机制（30 天过期、500 条上限、10MB 轮转）
- 文件锁 + 原子重命名（跨进程并发保护）

**哲学来源**：OpenClaw 的存在是为了"让 AI Agent 无处不在"——所以"覆盖广度 + 可扩展性"优先于"单个渠道的极致体验"。

### 13.3　"明确不做"对比

| 项目 | 明确不做 | 理由 |
|------|----------|------|
| **Claude Code** | 不开放工具生态、不做 Plugin 系统 | 旗舰体验 > 可扩展性 |
| **OpenCode** | 不绑死 Anthropic | 跨厂商中立 |
| **Pi Agent** | 不实现 Sub-agent、不做压缩迷宫 | 最小化循环 |
| **DeerFlow** | 不是 CLI | 服务后端 + API |
| **OpenClaw** | 不做单一产品形态 | 平台 > 产品 |

**共同的不做**：5 个项目都不做"通用对话产品"——这反映了 Agent 框架与"ChatGPT 套壳"产品的根本区别。

### 13.4　哲学 → 架构的因果链

| 哲学 | 架构表现 |
|------|----------|
| 旗舰体验（Claude Code） | 循环复杂但内部一致 / 工具封闭但深度优化 |
| 开放中立（OpenCode） | 4 源工具 / 20+ Provider / 协议分层 |
| 最小化（Pi Agent） | 200 行循环 / 6 个 callback / 故意不实现 Sub-agent |
| Super Harness（DeerFlow） | Middleware 链 / Checkpointer 多后端 / Reducer 模式 |
| 多通道（OpenClaw） | Session Key 路由 / 通道级配置 / 13 钩子 |

每条哲学都通过"具体决策"落地到代码里。**哲学不是装饰，是设计的种子**。

把 5 个项目的"哲学 → 架构 → 代码"因果链画出来，每条哲学如何"具体落地"就清晰了：

```mermaid
flowchart TB
    subgraph Claude["<b>Claude Code</b>"]
        P1[哲学: 旗舰体验] --> A1[架构: 闭环 + 潜艇循环]
        A1 --> C1["代码:<br/>1700 行 query.ts<br/>4 级渐进压缩<br/>3 类错误恢复"]
    end

    subgraph OpenC["<b>OpenCode</b>"]
        P2[哲学: 开放中立] --> A2[架构: 协议分层 + 4 源]
        A2 --> C2["代码:<br/>BUNDLED_PROVIDERS<br/>CUSTOM_LOADERS<br/>Plugin 架构"]
    end

    subgraph Pi["<b>Pi Agent</b>"]
        P3[哲学: 最小化] --> A3[架构: 契约外推]
        A3 --> C3["代码:<br/>200 行 loop.ts<br/>6 个 must-not-throw 回调<br/>pi-ai 独立包"]
    end

    subgraph Deer["<b>DeerFlow</b>"]
        P4[哲学: Super Harness] --> A4[架构: 图抽象吸收复杂度]
        A4 --> C4["代码:<br/>LangGraph StateGraph<br/>11 个 Middleware<br/>Lead Agent + Sub-agent"]
    end

    subgraph Claw["<b>OpenClaw</b>"]
        P5[哲学: 多通道] --> A5[架构: 通道独立 + 插件]
        A5 --> C5["代码:<br/>40+ 渠道适配器<br/>35 插件<br/>52 模块"]
    end

    style P1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style P2 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style P3 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style P4 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style P5 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style A1 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    style A2 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    style A3 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    style A4 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    style A5 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    style C1 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    style C2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    style C3 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    style C4 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    style C5 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
```

**5 个项目的因果链总结**：

- **Claude Code**：旗舰 → 闭环 → 1700 行循环（"宁可循环复杂也内聚"）
- **OpenCode**：开放 → 协议分层 → 4 源工具 + 20+ Provider（"借 SDK 减工作量"）
- **Pi Agent**：最小化 → 契约外推 → 200 行循环 + 6 回调（"循环看不懂就崩"）
- **DeerFlow**：Harness → 图抽象 → LangGraph + 11 Middleware（"用框架吸收复杂度"）
- **OpenClaw**：多通道 → 通道独立 → 40+ 适配器 + 35 插件（"为广度牺牲深度"）

**关键观察**：

- 5 个项目**没有标准路径**——哲学 → 架构的转化各不相同
- 但哲学 → 代码的转化**有共同点**——**单点突破**（Claude Code = 循环，OpenCode = 协议，Pi = 契约，DeerFlow = 中间件，OpenClaw = 通道）
- 每个项目都选了"1 个核心抽象"承载哲学

### 13.5　共同的设计要点

1. **哲学先于架构**：5 个项目的所有架构决策都可以追溯到创始动机的"哲学宣告"。看代码前先看 README / AGENTS.md，能省一半理解时间。
2. **"明确不做"比"做"更揭示哲学**：Pi 明确不做 Sub-agent 反映"最小化"哲学；Claude Code 明确不开放工具生态反映"旗舰"哲学。**判断一个项目"什么不做"**比"做了什么"更能预测它的未来走向。
3. **哲学与目标用户强相关**：Claude Code → 想要旗舰体验的人；OpenCode → 想要开源替代的人；Pi → 想要理解原理的人；DeerFlow → 想要研究工作流的人；OpenClaw → 想要多通道机器人的人。
4. **哲学之间不矛盾，但有优先级**：5 个哲学里"开放"和"最小化"看似矛盾（开放需要多代码、最小化要少代码），但 OpenCode 和 Pi 都能 work —— 因为它们的目标用户不同。**哲学服务于目标，不是绝对的"对"**。

### 13.6　如果从零做一个 Agent

- **先选哲学**（旗舰 / 开放 / 最小化 / Harness / 多通道），再选技术栈
- 哲学不同，同样的硬约束会引导出完全不同的形状
- 没有"普适最优"——你的目标决定你的形状

### 13.7　实战陷阱：把哲学当教条的 5 个反模式

哲学是"项目的性格"，但**5 个项目都观察到新人会犯的错**——把哲学当教条：

1. **"因为 Pi 最小化，所以我也最小化"**  
   Pi 最小化是**为了教学**——它的目标用户是"读源码学 Agent 原理的人"。  
   如果你的产品是"用户直接用的 CLI"，最小化就是**反生产力**——用户撞到限制会骂。  
   **正确做法**：哲学服务于目标，**不要为了"哲学纯度"牺牲产品**。

2. **"因为 Claude Code 走综合体，所以我也走综合体"**  
   Claude Code 的 1700 行循环是**为单团队旗舰产品优化**。  
   如果你的项目有 5+ 贡献者，综合体就**没有人能维护**。  
   **正确做法**：先看团队规模——综合体 = 单团队，**多团队选中间路线**。

3. **"因为 OpenCode 走开放，所以我也走开放"**  
   OpenCode 的"4 源工具发现"是**为了覆盖 Claude Code 用户**——它的用户是"想要开源替代的人"。  
   如果你的产品是"内部工具"，开放就是**过度设计**——内部工具用内置工具列表就够。  
   **正确做法**：开放需要**用户会扩展**——内部工具用户不会扩展，加 Plugin 系统是给自己挖坑。

4. **"因为 DeerFlow 用 LangGraph，所以我也用 LangGraph"**  
   LangGraph 是**为多 Agent 调度优化**。  
   如果你的产品是"单 Agent CLI"，LangGraph 就是**杀鸡用牛刀**——学习曲线陡，调试困难。  
   **正确做法**：用 LangGraph 之前先问"我需要图抽象吗？"——多分支 / 多 Agent 才需要，单 Agent 不需要。

5. **"因为 OpenClaw 走多通道，所以我也走多通道"**  
   OpenClaw 的 52 个模块是**为了覆盖 40+ 通信渠道**。  
   如果你的产品只跑 1 个渠道（CLI），52 个模块就是**冗余到无法维护**。  
   **正确做法**：多通道哲学是"为广度牺牲深度"——只有产品真的需要广度才走这条路。

### 13.8　哲学的"物化"位置——5 个项目把哲学写在哪里

哲学不是 README 里的一句口号——它在代码里有具体的"物化"位置：

| 项目 | 哲学物化位置 | 关键文件 |
|------|--------------|----------|
| **Claude Code** | `src/AGENTS.md`（如果公开）+ 源码注释里的"why" | `src/services/query.ts` 顶部大段注释 |
| **OpenCode** | `README.md`（"Provider 无关的 Claude Code 替代"）+ Plugin 架构 | `packages/opencode/src/plugin/*` |
| **Pi Agent** | `AGENTS.md`（明确写"不要手改 models.generated.ts"等纪律） | `packages/pi-agent-core/README.md` |
| **DeerFlow** | `README.md`（"Super Agent Harness"）+ 中间件抽象 | `src/agents/middleware/*` |
| **OpenClaw** | `README.md`（"多通道 AI Agent 平台"）+ 插件系统 | `packages/infra/src/plugin/*` |

**物化的 4 个层次**（从外到内）：

1. **README 标题**：一句话定性（"Super Agent Harness"）  
2. **AGENTS.md / CONTRIBUTING.md**：贡献者纪律（"不要手改 X"）  
3. **架构文档**：抽象选型理由（"为什么用 LangGraph"）  
4. **源码注释**：每个"反直觉"决策的解释（"为什么用 findLast 而不是 unshift"）

**关键判断**：判断一个项目的哲学是否"真的落实"——看**第 4 层**。README 写得漂亮但源码注释空洞 = 哲学只是 marketing。

### 13.9　哲学冲突时的 5 种取舍

如果你做一个新项目，**哲学之间会冲突**——下面 5 个常见冲突的处理建议：

**冲突 1：开放 vs 最小化**  
- "我要开源 + 我要保持循环只有 200 行"  
- 解决：把可扩展点放在 core **外**（如 Pi 的 extension），不是 core **内**  
- 反例：在 core 里加 Plugin 系统会破坏最小化

**冲突 2：旗舰 vs 可扩展**  
- "我要做旗舰体验 + 我要让用户能扩展"  
- 解决：核心 100% 闭环（旗舰体验），扩展走 sidecar（独立可插拔进程）  
- 反例：让用户能修改循环的核心逻辑 = 旗舰体验崩溃

**冲突 3：多通道 vs 单 Agent 体验**  
- "我要 40+ 渠道 + 我要每个 Agent 体验深度优化"  
- 解决：分两层——渠道层（薄）+ Agent 层（厚）  
- 反例：每个渠道都自己实现 Agent 逻辑 = 100x 重复代码

**冲突 4：Harness 编排 vs 单 Agent**  
- "我要 Lead Agent + Sub-agent 编排 + 我要单 Agent 也跑得动"  
- 解决：单 Agent 是"特殊化的多 Agent"（Lead 和 Sub 是同一个，但 Sub 被降权）  
- 反例：单 Agent 走独立代码路径，Sub-agent 走另一条 = 行为不一致

**冲突 5：通用 vs 专精**  
- "我要通用 Agent + 我要针对编码场景深度优化"  
- 解决：分两层——通用核心 + 领域配置包（CLAUDE.md / SKILL.md）  
- 反例：把编码优化硬编码到核心 = 失去通用性

### 13.10　哲学的演化——5 个项目都是怎么"演化"过来的

哲学不是一蹴而就的——5 个项目都有"哲学演化"的历史：

| 项目 | 早期哲学 | 当前哲学 | 演化的关键事件 |
|------|----------|----------|----------------|
| **Claude Code** | CLI 工具 | 旗舰编码 Agent | 1.0 → 2.0 增加多模态/CCR |
| **OpenCode** | "Claude Code 替代" | 跨厂商 + Plugin 体系 | 1.0 → 1.2 增加 ACP 协议 |
| **Pi Agent** | 教学项目 | 最小化骨架 + 多运行时 | 0.5 → 0.8 增加可逆压缩 |
| **DeerFlow** | 通用多 Agent | 研究类 Harness | 1.0 → 2.0 重构成 Lead Agent |
| **OpenClaw** | 单一聊天机器人 | 多通道 AI Agent 平台 | 早期 → 现在增加 35 插件 |

**演化的 3 个常见模式**：

1. **从工具到平台**：Claude Code / OpenClaw 都从"工具"演化成"平台"  
2. **从专用到通用**：DeerFlow 从"研究专用"演化成"通用 Harness"  
3. **从封闭到开放**：OpenCode 直接从"开放"哲学出发，但 1.0 → 1.2 增加了更多 SDK 集成（更开放）

**给你的建议**：

- **v1.0 不要想"哲学演化"**——先把当前哲学做透  
- **v2.0 开始"哲学迭代"**——根据用户反馈调整  
- **v3.0 才考虑"哲学冲突"**——多个用户群出现时

### 13.11　如果从零做 Agent——哲学选择决策树

```text
你的目标用户是谁？
│
├─ 内部开发者（5-50 人）
│   └─ 哲学：最小化（Pi 路线）
│
├─ 外部开发者（1 万+）
│   ├─ 想做"最强工具" → 旗舰（Claude Code 路线）
│   └─ 想做"开源替代" → 开放（OpenCode 路线）
│
├─ 研究人员 / 数据科学家
│   └─ 哲学：Harness（DeerFlow 路线）
│
└─ 跨平台 / 多渠道用户
    └─ 哲学：多通道（OpenClaw 路线）
```

**注意**：这不是"哪个最好"——是"哪个最适合你的目标用户"。

**反决策树**：如果你想要"5 个哲学都沾边"——5 个项目都证明这**行不通**。每个项目都因为"哲学纯粹"才成功。

### 13.12　"哲学 vs 实现"的因果链——5 个项目都是怎么落地的

哲学 → 架构 → 代码的因果链，每个项目都不同：

**Claude Code：旗舰 → 闭环 → 潜艇循环**

```text
旗舰体验哲学
  ↓
"所有保护都在循环里"
  ↓
1700 行 query.ts
  ↓
10 个 continue 站点 + 4 级压缩 + 3 类错误恢复
```

**OpenCode：开放 → 协议分层 → 4 源工具**

```text
开放中立哲学
  ↓
"任何来源的工具/Provider 都平等"
  ↓
BUNDLED_PROVIDERS + CUSTOM_LOADERS + Plugin 架构
  ↓
4 源工具发现 + 20+ Provider + ACP 协议
```

**Pi Agent：最小化 → 契约纪律 → 200 行循环**

```text
最小化哲学
  ↓
"复杂性外推到协作者"
  ↓
6 个 must not throw 回调
  ↓
核心循环 200 行 + pi-ai 独立包
```

**DeerFlow：Harness → LangGraph 抽象 → 中间件链**

```text
研究类 Harness 哲学
  ↓
"用框架吸收复杂度"
  ↓
LangGraph StateGraph + 11 个 Middleware
  ↓
Lead Agent + Sub-agent + 5 层防御
```

**OpenClaw：多通道 → 通道独立 → 52 模块**

```text
多通道哲学
  ↓
"每个渠道独立配置"
  ↓
Session Key 解析 + 13 个生命周期钩子
  ↓
40+ 渠道适配器 + 35 插件
```

**关键观察**：

- 哲学 → 架构的转化**没有"标准路径"**——5 个项目完全不同
- 但哲学 → 代码的转化**有共同点**——**单点突破**，不分散
- 共同点：每个项目都选了"1 个核心抽象"承载哲学（Claude Code = 循环，OpenCode = 协议，Pi = 契约，DeerFlow = 中间件，OpenClaw = 通道）

**给你的建议**：

- 选 1 个核心抽象承载你的哲学，**不要分散到 3-4 个**  
- 核心抽象要"内聚"——5 个项目都做了 1 个抽象，没有"3 个抽象"的项目

---

**上一章**：[第 12 章　可观测性与事件总线](/project/agent-system-patterns-main/12-observability)
**下一章**：[第 14 章　共性原理与差异路线](/project/agent-system-patterns-main/14-convergence)
