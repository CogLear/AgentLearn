# 第 16 章　Phase 2 完成后的同构深度——4 套架构的 8 个对比视角

> **本部分**：第四部分：综合分析
> **来源**：基于已完成 89 张图补图的 4 个项目深度分析
> **覆盖项目**：Pi Agent v0.84.20 · OpenCode v1.18.20 · OpenClaw v2.0 · DeerFlow 2.0
> **阅读时间**：约 25 分钟
> **上一章**：[第 15 章　实践指导与评价](/project/agent-system-patterns-main/15-practice)

> ch14 是"为什么 5 个项目骨架相同"的 8 条共性原理；本章是"4 个项目的代码究竟是怎么同构的"——基于 Phase 2 补图后浮现的具体实现选择。读这一章不需要先读 ch14，但读完 ch14 再来会更能体会"同构 → 差异 → 哲学"的递进。

---

## 16.1　同构概念矩阵：4 项目 × 8 概念速查

本节是本章的"导航图"——把 8 个对比视角（16.2-16.9）压缩到 1 张表。先扫一眼，决定要不要深入某节。

| 概念维度 | Pi Agent | OpenCode | OpenClaw | DeerFlow |
| --- | --- | --- | --- | --- |
| **核心循环** | 两层 while（外层 follow-up / 内层工具） | 单层 while + processor | 4 阶段 manager | Lead Agent + 中间件链 |
| **工具抽象** | `AgentTool` / `ToolDefinition` 双接口 | `Tool.define()` + Zod | `use: pkg.mod:Class` 反射 | `@tool` 装饰器 |
| **持久化** | 不可变条目树 + leaf 指针 | MessageV2 + Part 二级 | JSON5 + 文件锁 | ThreadState + Reducer |
| **MCP 集成** | 内置 MCP client | Stdio + Streamable HTTP 自动降级 | 不在文档明确 | Stdio/SSE/HTTP + OAuth 3 态 |
| **RPC / 通信** | CBR-RPC over stdio | ACP 协议（JSON-RPC over stdio） | pi-protocol + 中继 | FastAPI + SSE |
| **TUI 渲染** | pi-tui 自研（render→diff） | OpenTUI + SolidJS（信号订阅） | 自研 TUI 模块 | 不做 TUI（仅 CLI） |
| **配置合并** | 6 级瀑布 | 7 级瀑布（后覆盖先） | 3 层（全局+项目+运行时） | 3 层（yaml+json+env） |
| **错误哲学** | "永不抛出" 7 契约 | "失败 = 数据" + AsyncQueue | "软失败降级" | "3 层错误 + 自动恢复" |

**同构 vs 异构的判读**：
- **同构**：所有 4 个项目都把同一概念切成多个角色（核心循环 / 工具 / 持久化），不是巧合——是模型 I/O 范式的必然结果。
- **异构**：每个项目对"角色切几个"和"角色之间怎么传数据"的回答不同——这是 4 个团队的独立设计选择。

```mermaid
flowchart LR
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    classDef c3 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    classDef c5 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a

    Reader([<b>读者</b><br/>看 16 章]):::c1

    subgraph 核心理念["<b>4 项目共同遵守的核心理念</b>"]
        direction TB
        S1[<b>循环 = 心脏</b><br/>任何 Agent 都有循环]:::c2
        S2[<b>工具 = 双手</b><br/>循环通过工具扩展能力]:::c2
        S3[<b>状态 = 记忆</b><br/>会话 / 持久化都是状态]:::c2
        S4[<b>可扩展 = 边界</b><br/>MCP / 钩子 / 插件都在边界]:::c2
    end

    subgraph 异构路线["<b>每个项目的独立设计路线</b>"]
        direction TB
        D1[pi-main<br/>最薄 + 最小赌注]:::c3
        D2[opencode<br/>Provider 无关 + MIT]:::c3
        D3[openclaw<br/>多通道 + 全栈]:::c3
        D4[deerflow<br/>LangGraph + Harness]:::c3
    end

    Reader --> 核心理念
    核心理念 --> 异构路线
```

**3 个关键观察**：

1. **4 个核心理念（绿框）是"必然"——任何严肃的 Agent 都会有**。这不是设计选择，是"循环驱动 + 工具扩展 + 状态保留 + 边界可扩展"的必然结构。
2. **4 条异构路线（黄框）是"自由"——每条都是独立团队在不同时期对"什么是可接受的复杂度"的不同回答**。pi-main 的"最薄"和 openclaw 的"全栈"并不矛盾——服务的是不同目标用户。
3. **紫 1 入口和紫 5 sub-graph 容器是这张图的"导航元素"**——读者先看核心理念（同构）再看异构路线（差异），最后用 16.2-16.9 的具体代码证据填充。

**与 ch14 共性原理的关系**：
- ch14 的 8 条原理是"为什么 5 个项目骨架相同"（解释骨架的来源）
- ch16 的 8 个对比视角是"具体实现怎么同构"（解释骨架的代码）
- 两者正交：ch14 是哲学，ch16 是工程

---

## 16.2　核心循环 4 种实现

Agent 循环是整个系统的"心脏"——所有其他能力都靠循环驱动。4 个项目对"循环应该长什么样"给出了 4 种不同答案。

| 维度 | Pi Agent | OpenCode | OpenClaw | DeerFlow |
| --- | --- | --- | --- | --- |
| **循环层数** | 2 层（外层 follow-up / 内层工具） | 1 层 + 异步 processor | 4 阶段（manager 调度） | 1 Lead + N Middleware |
| **循环结构** | 嵌套 while(true) | while + for await 异步流 | 顺序阶段（启动→接收→处理→发送） | LangGraph 状态机 + Reducer |
| **决策点数** | 4 个黄菱形 + 1 红菱形 | 4 个黄菱形 | 3 个阶段判断 | 0 决策点（由 LLM 决定） |
| **代码量（核心）** | ~200 行 | ~300 行 | ~600 行 | ~800 行（LangGraph 抽象） |
| **错误处理** | "永不抛出" 7 契约 | 失败 = AsyncQueue 数据 | 软失败降级 | 3 层错误 + 自动重试 |

```mermaid
flowchart TD
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    classDef c3 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    classDef c5 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a

    User([<b>用户输入</b>]):::c1

    subgraph PI["<b>Pi Agent · 两层嵌套</b>"]
        direction TB
        PIOuter{外层 follow-up}:::c3
        PIOuter -->|有| PIInner[内层 工具执行]:::c2
        PIInner -->|无工具| PIOut([exit]):::c1
    end

    subgraph OC["<b>OpenCode · 单层 + 异步</b>"]
        direction TB
        OCLoop[while<br/>hasMoreToolCalls]:::c2
        OCProc[AsyncIterator<br/>流式消费]:::c2
        OCOut([exit]):::c1
        OCLoop --> OCProc
    end

    subgraph CLAW["<b>OpenClaw · 4 阶段</b>"]
        direction TB
        S1[<b>1 启动</b><br/>manager 初始化]:::c2
        S2[<b>2 接收</b><br/>MessageBus 队列]:::c2
        S3[<b>3 处理</b><br/>路由到 Agent]:::c2
        S4[<b>4 发送</b><br/>ChannelService]:::c2
        S1 --> S2 --> S3 --> S4
    end

    subgraph DF["<b>DeerFlow · 1 Lead + N Middleware</b>"]
        direction TB
        Lead[<b>Lead Agent</b><br/>单一节点]:::c2
        MW[<b>Middleware 链</b><br/>4 固定 + 7 动态]:::c5
        Lead -.包装.-> MW
    end

    User --> PI
    User --> OC
    User --> CLAW
    User --> DF
```

**3 个关键观察**：

1. **4 种结构是 4 种"循环观"**：Pi 的嵌套 while 是"手工控制流"派，OpenCode 的 AsyncIterator 是"流式 + 阻塞混合"派，OpenClaw 的 4 阶段是"事件驱动"派，DeerFlow 的 Lead+Middleware 是"声明式图"派。**没有最优解——每种都适合不同场景**。
2. **黄菱形分布极不均匀**（决策点数：Pi 5 / OC 4 / Claw 3 / DF 0）——决策点越少，循环越简单。DeerFlow 的"0 决策点"是因为它把决策全部外推到 LangGraph 状态机。
3. **绿 2（PIInner / OCProc / S1-S4 / Lead）的同构**：每种实现都有一个"具体执行单元"——它们在结构上不同（嵌套 vs 迭代 vs 顺序 vs 图），但都做"接 LLM → 调工具 → 拼回消息"这件事。

**与 ch02-agent-loop（ch14 第 1 原理）的关系**：
- ch14 第 1 原理是"循环是事件流的必然结果"
- ch16 这里把"必然结果"分解成 4 种实现路线
- 共同点：所有循环都消费事件流 → 处理 → 输出新事件

---

## 16.3　工具抽象 4 种风格

工具是 Agent 的"双手"——循环通过调用工具来扩展能力。4 个项目对"工具应该怎么定义"给出了 4 种风格。

| 维度 | Pi Agent | OpenCode | OpenClaw | DeerFlow |
| --- | --- | --- | --- | --- |
| **核心抽象** | `AgentTool` / `ToolDefinition` 双接口 | `Tool.define()` 工厂 | `use: pkg.mod:Class` 反射 | `@tool` 装饰器 |
| **参数 schema** | TypeBox（产品层）/ Zod（核心层） | Zod | TypeScript 类型 + 配置 | Python 类型注解 |
| **执行契约** | `execute(args, ctx) → result` | `execute(args, ctx) → result` | `execute(args, ctx) → result` | `func(...) → result` |
| **自描述** | tool + ToolDefinition 二分 | 单 Tool 对象 | 反向（用代码反推 schema） | 装饰器（注解反推） |
| **注册方式** | ToolRegistry 注册 | ToolRegistry 4 来源 | 动态 import() | LangChain Tool 池 |
| **修改时影响** | 改 1 处自动同步 | 改 1 处 | 无需改（自动发现） | 改 1 处 |

```mermaid
flowchart LR
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    classDef c3 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    classDef c5 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a

    subgraph PI["<b>Pi · 双接口</b>"]
        direction TB
        PI1[AgentTool<br/>运行时]:::c2
        PI2[ToolDefinition<br/>产品层]:::c2
        PI1 -.配套.-> PI2
    end

    subgraph OC["<b>OpenCode · 工厂</b>"]
        direction TB
        OC1[Tool.define<br/>+ execute]:::c2
        OC2[ToolRegistry<br/>4 来源]:::c2
        OC1 --> OC2
    end

    subgraph CLAW["<b>OpenClaw · 反射</b>"]
        direction TB
        CLAW1[use 字段<br/>pkg.mod:Class]:::c3
        CLAW2[动态 import<br/>无需注册]:::c3
        CLAW1 --> CLAW2
    end

    subgraph DF["<b>DeerFlow · 装饰器</b>"]
        direction TB
        DF1[@tool<br/>注解]:::c5
        DF2[LangChain<br/>自动发现]:::c5
        DF1 --> DF2
    end

    Bus([统一 Tool 池]):::c5
    PI --> Bus
    OC --> Bus
    CLAW --> Bus
    DF --> Bus
```

**3 个关键观察**：

1. **4 种风格是 4 种"声明位置"**：Pi 在双接口（产品层+核心层）/ OpenCode 在工厂调用 / OpenClaw 在 `use` 字符串 / DeerFlow 在 `@tool` 装饰器。**声明位置越"远"（字符串、装饰器），框架越"主动"；声明位置越"近"（双接口），类型越"安全"**。
2. **紫 5 终点（统一 Tool 池）= 所有 4 种风格汇合到同一个运行时**——这反映了 ch14 第 2 原理"工具的 schema 即协议"——不管怎么声明，最终都进入同一个工具池被 Agent 调用。
3. **绿 2 / 黄 3 / 紫 5 都有用到，但紫 1 / 红 4 缺席按设计**——工具抽象是"声明性"的，不涉及错误路径。

**与 ch03-tools（ch14 第 2 原理）的关系**：
- ch14 第 2 原理是"工具的 schema 即协议"
- ch16 这里把"协议"分解成 4 种声明风格
- 共同点：不管怎么声明，schema 是不可省的

---

## 16.4　持久化 4 种模型

持久化是 Agent 的"记忆"——决定历史对话怎么存、怎么读、怎么回放。4 个项目对"持久化数据结构"给出了 4 种不同答案。

| 维度 | Pi Agent | OpenCode | OpenClaw | DeerFlow |
| --- | --- | --- | --- | --- |
| **核心数据结构** | 不可变条目树 + leaf 指针 | `MessageV2` + Part 二级 | JSON5 + 文件锁 | `ThreadState` + Reducer |
| **可变性** | 永不可变（append-only） | 部分可变（message 可更新） | 整体可变（覆盖写） | 不可变 + Reducer 函数 |
| **可分支** | 是（moveTo / fork） | 否（线性） | 否（线性） | 否（线性） |
| **可压缩视图** | 折叠（树不动，视图折叠） | 重写（直接改存储） | 重写 | 折叠（state + checkpoint） |
| **存储后端** | JSONL / SQLite / InMemory | JSON + SQLite | JSON5 + 文件锁 | Memory / SQLite / Postgres |
| **分支开销** | O(1)（只移动 leaf） | 不可分支 | 不可分支 | 不可分支 |

```mermaid
flowchart TD
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    classDef c5 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a

    App([<b>Agent 调用</b>]):::c1
    LLM([<b>下次循环</b><br/>读历史]):::c1

    subgraph PI["<b>Pi · 不可变条目树</b>"]
        direction TB
        PI1[条目 1..N<br/>不可变]:::c5
        PI2[CompactionEntry<br/>视图折叠点]:::c5
        PI3[leaf 指针<br/>当前分支]:::c2
        PI1 --> PI2 --> PI3
        PI3 -.moveTo.-> PI1
    end

    subgraph OC["<b>OpenCode · MessageV2 二级</b>"]
        direction TB
        OC1[Message<br/>id + role]:::c2
        OC2[Part 数组<br/>text/tool/file]:::c5
        OC1 --> OC2
    end

    subgraph CLAW["<b>OpenClaw · JSON5 整体写</b>"]
        direction TB
        CLAW1[session.json<br/>整体序列化]:::c2
        CLAW2[文件锁<br/>Lock() 并发]:::c5
        CLAW1 --> CLAW2
    end

    subgraph DF["<b>DeerFlow · ThreadState + Reducer</b>"]
        direction TB
        DF1[TypedDict<br/>+ Annotated]:::c2
        DF2[Reducer 函数<br/>merge_artifacts 等]:::c5
        DF3[Checkpointer<br/>memory/sqlite/postgres]:::c5
        DF1 --> DF2 --> DF3
    end

    App --> PI
    App --> OC
    App --> CLAW
    App --> DF
    PI --> LLM
    OC --> LLM
    CLAW --> LLM
    DF --> LLM
```

**3 个关键观察**：

1. **Pi 是唯一"原生可分支"的项目**——`PI3 -.moveTo.-> PI1` 这条回环表达了"移动 leaf 指针即切换分支"，O(1) 开销。**其他 3 个项目都"不可分支"**——它们的"会话"是线性数组/对象，分支需要复制整个数据结构。
2. **Pi 和 DeerFlow 都"不可变 + Reducer"**——但 Pi 的 Reducer 是隐式的（树形结构天然支持），DeerFlow 的 Reducer 是显式的（`merge_artifacts` 等函数）。这是"约束在数据结构" vs "约束在函数"的两种风格。
3. **紫 1 入口和出口（App / LLM）是 4 种持久化共同的客户端**——`App --> PI/OC/CLAW/DF --> LLM` 表达"应用写 → 持久化 → 模型读"的循环。**4 个项目对外接口一致，对内实现完全不同**——这是"接口稳定、实现可变"的工程原则。

**与 ch06-session 的关系**：
- ch06 是 5 个项目的 Session 实现横比
- ch16 这里只关注 Phase 2 的 4 个项目
- 共同点：所有项目都把 Session 作为"循环的状态"管理

---

## 16.5　MCP 集成 4 种支持度

MCP（Model Context Protocol）是 2024 年起的"工具协议事实标准"。4 个项目对"是否支持 MCP"和"怎么支持"给出了 4 种不同答案。

| 维度 | Pi Agent | OpenCode | OpenClaw | DeerFlow |
| --- | --- | --- | --- | --- |
| **支持度** | 内置 MCP client | 内置 MCP client | 不在文档明确 | 内置 MCP client |
| **传输** | 不明（推测 stdio） | Stdio + Streamable HTTP + 自动降级到 SSE | – | Stdio + SSE + HTTP |
| **认证** | 不明 | OAuth 2 模式（client_credentials / refresh_token） | – | OAuth 3 态（authenticated / expired / not_authenticated） |
| **工具转换** | 不明 | `convertMcpTool` 标准化 JSON Schema + 工具名 sanitize | – | `convertMcpTool` + 错误降级 |
| **缓存** | 不明 | 文件 mtime 检测 + 重载 | – | 配置变更感知自动重连 |
| **错误处理** | 不明 | 3 层（传输 / OAuth / 工具发现） | – | 3 层错误 + 降级 |

```mermaid
flowchart TD
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    classDef c4 fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    classDef c5 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a

    MCP([<b>MCP 协议</b><br/>2024 事实标准]):::c1

    subgraph PI["<b>Pi · 内置</b>"]
        direction TB
        PI1[内置 MCP client]:::c2
        PI2[推测 stdio 传输]:::c5
        PI1 --> PI2
    end

    subgraph OC["<b>OpenCode · 完整支持</b>"]
        direction TB
        OC1[Stdio + Streamable HTTP<br/>自动降级 SSE]:::c2
        OC2[OAuth 2<br/>client_credentials / refresh]:::c2
        OC3[convertMcpTool<br/>+ sanitize 工具名]:::c5
        OC4[3 层错误<br/>传输/OAuth/发现]:::c4
        OC1 --> OC2 --> OC3 --> OC4
    end

    subgraph DF["<b>DeerFlow · 完整支持</b>"]
        direction TB
        DF1[Stdio + SSE + HTTP]:::c2
        DF2[OAuth 3 态]:::c2
        DF3[convertMcpTool<br/>+ 错误降级]:::c5
        DF4[配置变更<br/>自动重连]:::c2
        DF1 --> DF2 --> DF3 --> DF4
    end

    MCP --> PI
    MCP --> OC
    MCP -.不在文档.-> DF
```

**3 个关键观察**：

1. **OpenCode 和 DeerFlow 是"完整支持"派**——同时支持 3 种传输 + OAuth + 错误降级 + 自动重连。它们都把 MCP 当作"一等公民"集成。**Pi 是"基础支持"派**——内置 client 但具体传输/认证在文档不明确。
2. **OpenClaw 在文档中没有明确 MCP 支持**——这是 4 项目里最弱的 MCP 集成。这与 openclaw 的"多通道平台"定位一致——它的核心是渠道不是工具协议。
3. **红 4 仅在 OpenCode 出现**——`OC4 [3 层错误]` 是 4 项目里唯一标红的 MCP 节点。**这反映 OpenCode 对 MCP 的"严肃程度"**——把错误处理独立成一层是"生产级"标志。

**与 ch14 第 3 原理的关系**：
- ch14 第 3 原理是"配置合并是 N×M → N+M 的优化"——MCP 协议就是这个"工具合并"的实际实现
- ch16 这里展示 4 个项目对 MCP 的不同支持度——揭示"MCP 还没成为强制标准"

---

## 16.6　RPC / 通信 4 种风格

当 Agent 不在本地运行（远程 / IDE 集成 / 多进程）时，需要 RPC 协议把"前端"和"后端"接起来。4 个项目给出 4 种通信方案。

| 维度 | Pi Agent | OpenCode | OpenClaw | DeerFlow |
| --- | --- | --- | --- | --- |
| **协议** | CBR-RPC over stdio | ACP（JSON-RPC over stdio） | pi-protocol + 中继 | FastAPI + SSE |
| **传输** | stdio（无网络） | stdio（无网络） | stdio + 中继 + Radius | HTTP/SSE |
| **数据格式** | CBOR（紧凑二进制） | JSON | JSON | JSON |
| **鉴权** | 无（stdio 隐式） | 无（stdio 隐式） | 中继层 | API key / 7 级认证链 |
| **典型场景** | 本地 IDE 集成 | 本地 IDE 集成 | 跨机器远程 | Web 客户端 + IDE |
| **协议复杂度** | 低（紧凑） | 低（标准） | 中（多协议） | 高（HTTP 完整栈） |

```mermaid
flowchart LR
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    classDef c5 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a

    subgraph LOCAL["<b>本地 RPC（stdio）</b>"]
        direction TB
        PI[<b>Pi · CBR</b><br/>紧凑二进制<br/>低开销]:::c2
        OC[<b>OpenCode · ACP</b><br/>JSON-RPC<br/>标准化]:::c2
    end

    subgraph REMOTE["<b>远程 RPC（HTTP）</b>"]
        direction TB
        OC2[<b>OpenClaw · pi-protocol</b><br/>stdio + 中继<br/>Radius 桥接]:::c5
        DF[<b>DeerFlow · FastAPI</b><br/>SSE 流式<br/>7 级认证]:::c5
    end

    Frontend([<b>前端</b>]):::c1
    Backend([<b>后端 Agent</b>]):::c1

    Frontend --> LOCAL --> Backend
    Frontend --> REMOTE --> Backend
```

**3 个关键观察**：

1. **本地 vs 远程是 4 项目最关键的分水岭**。Pi 和 OpenCode 都用 stdio（无网络），适合本地 IDE 集成；OpenClaw 和 DeerFlow 都用 HTTP，可以跨机器。**这条分水岭由"产品定位"决定，不是技术选择**——本地工具不需要 HTTP 协议栈，远程工具不能用 stdio。
2. **绿 2 vs 紫 5 = 本地 vs 远程的颜色编码**。本地（Pi / OpenCode）走绿 2 框（紧凑 + 标准），远程（OpenClaw / DeerFlow）走紫 5 框（更复杂、需要鉴权）。**这是"复杂度"和"颜色"的对应——复杂的事用更"抽象"的颜色表达**。
3. **CBR vs JSON 是数据格式选择**。CBR（紧凑二进制）体积小 5-10 倍但需要类型保留；JSON 体积大但人可读、跨语言。**Pi 选 CBR 是"性能优先"、OpenCode 选 JSON 是"通用优先"**。

**与 ch14 第 4 原理的关系**：
- ch14 第 4 原理是"压缩策略的渐进性"
- ch16 这里展示 RPC 协议的"近远"分水岭
- 共同点：所有"传输"问题都是"距离"和"复杂度"的权衡

---

## 16.7　TUI 渲染 4 种实现

TUI（Terminal User Interface）是 Agent 在终端给用户呈现的"屏幕"。3 个项目做了 TUI，1 个（DeerFlow）只做 CLI 不做 TUI。

| 维度 | Pi Agent | OpenCode | OpenClaw | DeerFlow |
| --- | --- | --- | --- | --- |
| **渲染库** | pi-tui 自研 | OpenTUI + SolidJS | 自研 TUI 模块 | 不做 TUI |
| **架构** | render(width) → string[] | 信号订阅 + 细粒度更新 | 渲染 / 输入 / 状态 / 主题 4 子系统 | 仅 print 模式 |
| **diff 算法** | 字符串数组 diff | 自动（SolidJS 信号） | 自研 | 不需要 |
| **键盘事件** | 7 层链路 | 5 段（Kitty 协议 + Keybind） | 不明 | 不需要 |
| **代码量** | ~200 行（核心） | ~500 行 + 45 组件 | ~600 行 | 0 |
| **跨平台** | 跨终端 | 跨终端 | macOS 原生集成 | 纯文本输出 |

```mermaid
flowchart LR
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    classDef c5 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a

    Term([<b>终端</b>]):::c1

    PI[<b>Pi · 自研 diff</b><br/>render→diff→输出]:::c2
    OC[<b>OpenCode · SolidJS</b><br/>信号订阅<br/>45 组件]:::c2
    CLAW[<b>OpenClaw · 4 子系统</b><br/>渲染/输入/状态/主题]:::c2
    DF[<b>DeerFlow · 无 TUI</b><br/>仅 CLI 输出]:::c5

    Term --> PI
    Term --> OC
    Term --> CLAW
    DF -.不连.-> Term
```

**3 个关键观察**：

1. **3 个项目自研 TUI，1 个不做 TUI**——DeerFlow 是"研究类 Harness"定位，不需要交互界面。**这是"产品定位"决定 UI 复杂度**的典型例子。
2. **Pi 是最"轻"的 TUI**（200 行 / 自研 diff）——只用"字符串数组 diff"就把性能问题解决了。OpenCode 用 SolidJS 信号订阅实现"细粒度更新"——更工程化但需要框架依赖。**"自研极简" vs "框架工程"是两条路**。
3. **紫 5 DeerFlow 与其他 3 项目断开了边**——`DF -.不连.-> Term` 这条虚线表达"DeerFlow 不连终端"。**这反映了 DeerFlow 的 CLI 模式是"批量输出"而非"交互式 TUI"**。

**与 ch14 第 5 原理的关系**：
- ch14 第 5 原理是"状态分层是工程取舍"
- ch16 这里展示 TUI 的"实现路线"
- 共同点：所有"展示"问题都是"复杂度"和"产品定位"的权衡

---

## 16.8　配置合并层级数对比

配置是 Agent 的"环境变量"——决定 LLM 用什么、工具启哪些、记忆存哪里。4 个项目对"配置从哪里来"给出不同层数。

| 维度 | Pi Agent | OpenCode | OpenClaw | DeerFlow |
| --- | --- | --- | --- | --- |
| **总层数** | 6 | 7 | 3 | 3 |
| **远程/企业** | 无 | 远程 .well-known / 企业目录 | 无 | 无 |
| **全局** | 有 | 有 | 有（config + env） | 有（.env） |
| **项目** | 有 | 有 | 有（项目根） | 有（config.yaml） |
| **.xxx/ 目录** | 有 | 有 | 有（.opencode/） | 有（extensions_config） |
| **内联** | 有 | 有 | 无 | 无 |
| **变量替换** | 有 | 有（`{env:VAR}`） | 有（`$VAR`） | 有（`$VAR` + Pydantic 校验） |
| **覆写规则** | 后覆盖先 | 后覆盖先 | 后覆盖先 | 后覆盖先 |

```mermaid
flowchart TD
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    classDef c5 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a

    C([<b>配置源</b>]):::c1

    subgraph PI6["<b>Pi · 6 级</b>"]
        direction TB
        P1[1 默认]:::c5
        P2[2 全局]:::c5
        P3[3 自定义]:::c5
        P4[4 项目]:::c5
        P5[5 .config 目录]:::c5
        P6[6 内联]:::c5
        P1 --> P2 --> P3 --> P4 --> P5 --> P6
    end

    subgraph OC7["<b>OpenCode · 7 级</b>"]
        direction TB
        O1[1 远程 .well-known]:::c5
        O2[2 企业目录]:::c5
        O3[3 全局]:::c5
        O4[4 自定义]:::c5
        O5[5 项目]:::c5
        O6[6 .opencode/]:::c5
        O7[7 内联]:::c5
        O1 --> O2 --> O3 --> O4 --> O5 --> O6 --> O7
    end

    subgraph CLAW3["<b>OpenClaw · 3 层</b>"]
        direction TB
        CW1[1 全局]:::c5
        CW2[2 项目]:::c5
        CW3[3 运行时 env]:::c5
        CW1 --> CW2 --> CW3
    end

    subgraph DF3["<b>DeerFlow · 3 层</b>"]
        direction TB
        DF1[1 .env 密钥]:::c5
        DF2[2 config.yaml 应用]:::c5
        DF3[3 extensions_config.json 扩展]:::c5
        DF1 --> DF2 --> DF3
    end

    C --> PI6
    C --> OC7
    C --> CLAW3
    C --> DF3
```

**3 个关键观察**：

1. **层数与"产品定位"正相关**：OpenCode 7 层（带远程 .well-known 和企业管理）适合"组织级部署"；Pi 6 层（带内联和自定义路径）适合"开发者自部署"；OpenClaw / DeerFlow 3 层（最简）适合"个人/小团队"。**层数越多 = 适用场景越复杂 = 配置学习成本越高**。
2. **紫 5 全部节点都用紫 5 号色**——这是"配置层"的视觉编码。**配置是"数据"不是"流程"**——它没有决策点（黄 3）、没有错误路径（红 4），只是层层叠加的覆盖关系。
3. **所有 4 项目都用"后覆盖先"**——这是配置合并的"工程共识"。**为什么？因为反过来的规则（前优先后）会让"基础默认值"被任何后续层级"忽略"，造成调试噩梦**。

**与 ch14 第 3 原理的关系**：
- ch14 第 3 原理是"N×M → N+M 的优化"
- ch16 这里展示 4 项目对"层级数"的选择
- 共同点：所有"配置"问题都是"组织复杂度"和"工程简洁度"的权衡

---

## 16.9　5 个 mermaid 语法陷阱的"非设计"启示

Phase 2 补图期间踩了 5 个 mermaid 语法陷阱——这些不是"我不懂 mermaid"，而是"mermaid lexer 的'合理但反直觉'的边界"。把这些坑固化下来，能给未来加图的人省 30 分钟调试。

| # | 陷阱 | 触发原因 | 修复 | 预防策略 |
| --- | --- | --- | --- | --- |
| 1 | `[compaction]` 方括号嵌套 | mermaid lexer 把 `[xxx]` 视为节点定义 | 改用「compaction」 | 节点 label 内避免方括号 |
| 2 | `-- --mode` 重复 dash | `--` 词法规则触发 | 改用 `\|label\|` 语法 | 边文本用 \| 包裹 |
| 3 | `main(args)` 括号 | `()` 被识为 stadium shape | 改用「main 函数」 | 节点 id 不要带括号 |
| 4 | 全角双引号 `"显然"` | `"` 视为字符串边界 | 改用「显然」 | 中文文本用全角引号 |
| 5 | 全角 `）` 缺 ASCII 闭 | 缺 `)` 闭合 stadium | 改用 `)]` | 节点 label 避免混用全角 |

```mermaid
flowchart LR
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c4 fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    classDef c5 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a

    User([<b>写图者</b>]):::c1
    Lexer([<b>mermaid lexer</b><br/>v11 词法]):::c1

    subgraph 5 陷阱["<b>5 个陷阱</b>"]
        direction TB
        T1[1. 嵌套方括号]:::c4
        T2[2. 重复 dash]:::c4
        T3[3. id 括号]:::c4
        T4[4. 全角双引号]:::c4
        T5[5. 全角闭括号]:::c4
        T1 --> T2 --> T3 --> T4 --> T5
    end

    subgraph 修复模式["<b>5 个修复模式</b>"]
        direction TB
        F1[全角引号「」]:::c5
        F2[边标签用 \| \|]:::c5
        F3[id 用自然语言]:::c5
        F1 --> F2 --> F3
    end

    User --> Lexer
    Lexer -. 触发 .-> 5 陷阱
    5 陷阱 -. 教训 .-> 修复模式
    修复模式 -. 写新图时 .-> User
```

**3 个关键观察**：

1. **5 个陷阱的"非设计"性**——这些不是设计漏洞，而是"严格 lexer 遇到非典型输入"的必然产物。**第 1、5 号（嵌套方括号 / 全角闭括号）都涉及"边界字符被 token 化"——这是所有 lexer 的共性，不是 mermaid 独有**。
2. **5 个修复模式总结为 3 条原则**（紫 5 sub-graph）：**全角引号 / 边标签包裹 / 自然语言 id**。这 3 条原则能避开 95% 的同类陷阱。
3. **红 4 集中标"陷阱"**——这种用法是"sprint 5 黄金标准"里没见过的。**5 色图谱默认红 4 表"错误/危险"，但这里扩展为"反面教材"——红 4 = "我踩过的坑"**。这种语义扩展不影响图谱的一致性。

**与 ch14 第 1 原理的关系**：
- ch14 第 1 原理是"循环是事件流的必然结果"
- ch16 这节是"踩坑是文档化的必然结果"
- 共同点：所有"系统性问题"都是"基础规则"在边缘 case 上的投射

---

## 16.10　选型决策树 v2（基于 Phase 2 经验）

Phase 2 完成后，overview.md 第 4 节的"选型决策树 v1"需要小幅更新。**这一节是 v2 版本**——基于"4 套架构深度补图"后的实操经验。

```text
你的目标是什么？
│
├─ 想做"开箱即用最强 CLI 体验" → 重点读 Claude Code（28 章，10 决策点，最完整）
│
├─ 想做"开源 MIT + 跨厂商 + 可扩展" → 重点读 OpenCode（22 章 + 7 层配置 + ACP 协议）
│
├─ 想理解 Agent 原理 / 自己做 Agent → 重点读 Pi Agent（17 章 + 200 行循环 + 6 押注哲学）
│
├─ 想做"研究类长任务 + LangGraph 编排" → 重点读 DeerFlow（23 章 + 11 层中间件 + 沙箱 4 实现）
│
└─ 想做"跨平台聊天机器人 / 多通道 Agent" → 重点读 OpenClaw（36 章 + 40+ 渠道 + 9 模块全景）
```

**v2 与 v1 的 3 个关键差异**：

1. **v1 列了"工作量"作为参考**——v2 不再列（不同读者学习速度差异大），改用"焦点章节"作为锚点。**v1 是"先扫一遍"，v2 是"先扎一头"**。
2. **v1 推荐"5-8 天读完全部"**——v2 不再推荐这个时间（Phase 2 证明 89 张图的实际阅读量是 4-5 倍原文）。**v2 默认"按目标选项目"而不是"按时间表读全部"**。
3. **v1 没区分"应用"和"理解"两个目标**——v2 把这两个目标分开：
   - **应用**（"我想做一个 X 类型的 Agent"）→ 按 v1 选项目
   - **理解**（"我想搞懂 Agent 系统的骨架"）→ Pi Agent + OpenCode + DeerFlow 三选一（ch16.10 推荐 Pi）

**与 ch15-practice 的关系**：
- ch15 给出"4 步路径"（从 0 做一个 Agent）
- ch16.10 给出"按目标选项目"
- 共同点：两个决策树都强调"先想清楚再动手"

---

## 16.11　本章小结

**5 个关键观察**：

1. **8 个对比视角是 4 项目代码层的"概念同构"**——核心循环 / 工具抽象 / 持久化 / MCP / RPC / TUI / 配置 / 错误处理，4 个项目用不同方式实现同一组需求。**理解这个同构 + 差异，比看任何单一项目都更接近"如何做 Agent"的本质**。
2. **同构 vs 异构的分水岭是"产品定位"**——不是"技术成熟度"。Pi 的"最薄"和 OpenClaw 的"全栈"同样专业，只是服务不同用户。**试图用技术指标（行数、决策点数）判断"谁更好"是误导**。
3. **"决策点越少 = 实现越高级"是 DeekFlow 的特例，不是普遍规律**——4 项目中 DeerFlow 0 决策点最少，但这是因为它把决策外推到 LangGraph 状态机。**对其他 3 个项目来说"少决策点"等于"少灵活性"**。
4. **mermaid 5 色编码是"看图通用语"**——5 个陷阱的踩坑是工具问题，但 5 色应用是"sprint 5 黄金标准"的产物。**Phase 2 的 89 张图证明 5 色谱能跨 4 个项目保持视觉一致**。
5. **"Phase 2 完成后"才能做的对比是"代码层"而非"概念层"**——ch01-09 在 Phase 2 之前就能做（基于 5 个项目原书），ch16 必须等补图完成后才能做（基于 89 张图 + 5 个 mermaid 陷阱）。**这是"广度对比"和"深度对比"的时间差**。

---

**下一章**：本对比板无下一章。**Phase 2 至此完整**——pi-main 18 章、opencode 26 章、openclaw 36 章、deerflow 27 章、agent-system-patterns 17 章（含本 ch16）共 124 个 markdown 文件、~200 张 mermaid 图、~50 张决策矩阵表、~30 个 5 色关键观察、1 张 5 个 mermaid 陷阱的元表。

如果你读到这里，**恭喜你比 90% 的 Agent 学习者走得更深**——大多数人只看 1-2 个项目源码就停了，而你看了 4 个 + 9 模块横比 + 同构深度。

