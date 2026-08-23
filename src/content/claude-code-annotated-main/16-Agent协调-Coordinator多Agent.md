# 第 16 章　Agent 协调：Coordinator 与 tasks 多 Agent 调度

> 本章基于 [claude-code-notes-main v0.1](https://github.com/shareAI-lab/learn-claude-code)（CC BY-NC 4.0）与 `01-coordinator.md`、`02-tasks.md` 整理。
> 涉及源码版本：v2.1.88（反编译 source map 还原）。所有引用不构成 Anthropic 官方文档。

> **版权声明**：本章内容来自第三方对 Claude Code 公开 source map 的分析（CC BY-NC 4.0），与 Anthropic 官方文档无关。Claude Code 是 Anthropic 的注册商标。

> 阅读时间：9 分钟。


## 16.1　Coordinator 多 Agent 协调器

### 一、模块概述

`coordinator` 模块是 Claude Code 多 Agent 架构的控制中枢。它通过环境变量 `CLAUDE_CODE_COORDINATOR_MODE` 切换"协调器模式"，决定当前进程是作为主协调者（orchestrator）还是普通会话运行。

在协调器模式下，Claude 不再直接执行任务，而是扮演派发者（dispatcher）角色：通过 `AgentTool` 生成子工作者（worker），借助 `SendMessageTool` 向已存在的工作者发送后续消息，并以 `TaskStopTool` 终止偏离方向的工作者。工作者完成时，结果以 `<task-notification>` XML 格式回流给协调器。

模块只有一个源文件 `coordinatorMode.ts`，但其影响范围贯穿整个请求生命周期，因为它向 `QueryEngine` 注入的用户上下文和系统提示词直接塑造了 LLM 的行为策略。

---

### 二、架构设计

#### 2.1 核心类/接口/函数

| 函数 | 签名 | 职责 |
|------|------|------|
| `isCoordinatorMode()` | `() => boolean` | 读取环境变量，判断当前是否处于协调器模式 |
| `matchSessionMode()` | `(sessionMode) => string \| undefined` | 恢复会话时，对齐历史模式与当前进程模式；必要时翻转环境变量 |
| `getCoordinatorUserContext()` | `(mcpClients, scratchpadDir?) => {[k: string]: string}` | 生成注入模型上下文的工具清单描述，告知协调器"工作者能用哪些工具" |
| `getCoordinatorSystemPrompt()` | `() => string` | 返回长达数百行的协调器专属系统提示词，定义角色、工具用法、并发策略等 |
| `isScratchpadGateEnabled()` | `() => boolean` | 通过 Statsig Feature Gate 检查临时文件目录功能是否开启 |

#### 2.2 模块依赖关系图

```mermaid
graph TD
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    classDef c3 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    classDef c4 fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    classDef c5 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    classDef c3 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    classDef c4 fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    classDef c5 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    classDef c3 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    classDef c4 fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    classDef c5 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a
    A[QueryEngine.ts\n调用 getCoordinatorUserContext\ngetCoordinatorSystemPrompt]:::c1 -- 注入 --> B[coordinator/coordinatorMode.ts]:::c2
    B --> C[isCoordinatorMode\n读取 process.env]:::c3
    B --> D[matchSessionMode\n写入 process.env]:::c4
    B --> E[getCoordinatorUserContext\n→ 工具清单字符串]:::c5
    B --> F[getCoordinatorSystemPrompt\n→ 系统提示词字符串]:::c1
    B --> G[services/analytics/growthbook.js\nFeature Gate]:::c2
    B --> H[constants/tools.js\nASYNC_AGENT_ALLOWED_TOOLS]:::c3



```

**注意循环依赖的处理**：`filesystem.ts → permissions → … → coordinatorMode` 存在潜在循环，因此 `isScratchpadGateEnabled()` 在本模块内单独实现，而非复用 `filesystem.ts` 的同名函数。实际 scratchpad 路径通过 `QueryEngine` 依赖注入传入，彻底规避循环。

#### 2.3 关键数据流

```mermaid
flowchart TD
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    classDef c3 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    classDef c4 fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    classDef c5 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    classDef c3 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    classDef c4 fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    classDef c5 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    classDef c3 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    classDef c4 fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    classDef c5 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a
    A[用户启动 CLI\nCLAUDE_CODE_COORDINATOR_MODE=1]:::c1 --> B[QueryEngine.submitMessage]:::c2
    B --> C[getCoordinatorUserContext\nmcpClients, scratchpadDir\n返回 workerToolsContext]:::c3
    B --> D[getCoordinatorSystemPrompt\n返回协调器行为规则字符串]:::c4
    C --> E[query 函数注入\nsystemPrompt / userContext]:::c5
    D --> E
    E --> F[Claude API\n含协调器规则的上下文]:::c1
    F -- Claude 调用 AgentTool --> G[LocalAgentTask / RemoteAgentTask\n启动工作者]:::c2
    G -- 工作者完成 --> H[task-notification XML 入队\n→ 推送给协调器 Claude]:::c3



```

---

### 三、核心实现走读

#### 3.1 关键流程（编号步骤）

**协调器模式检测流程**

1. 进程启动，`isCoordinatorMode()` 读取 `CLAUDE_CODE_COORDINATOR_MODE` 环境变量
2. 同时检查 Bun Bundle 的 `feature('COORDINATOR_MODE')` 特性标志（用于死代码消除）
3. 仅当两者均为真时，返回 `true`

**会话恢复模式对齐流程**

1. 用户执行 `/resume` 恢复旧会话
2. `matchSessionMode(sessionMode)` 接收存档的模式字符串（`'coordinator'` 或 `'normal'`）
3. 与当前进程模式比较；若不一致，**原地修改** `process.env.CLAUDE_CODE_COORDINATOR_MODE`
4. 返回提示字符串（如 `'Entered coordinator mode to match resumed session.'`），并上报分析事件

**用户上下文生成流程**

1. 非协调器模式：直接返回空对象 `{}`，零开销
2. 协调器模式：
   - 判断是否为简单模式（`CLAUDE_CODE_SIMPLE`），简单模式仅提供 Bash/Read/Edit 三工具
   - 正常模式：从 `ASYNC_AGENT_ALLOWED_TOOLS` 集合中过滤掉内部工具（TeamCreate、TeamDelete、SendMessage、SyntheticOutput），排序后拼接工具名
   - 若有 MCP 客户端，附加 MCP 服务器名称列表
   - 若暂存目录已启用（Feature Gate 通过），附加 scratchpad 路径说明
   - 以 `workerToolsContext` 为键返回

#### 3.2 重要源码片段（带中文注释）

**模式检测（`src/coordinator/coordinatorMode.ts:36-41`）**

```typescript
export function isCoordinatorMode(): boolean {
  // feature() 是 Bun Bundle 级别的标志，编译时决定是否包含本模块
  if (feature('COORDINATOR_MODE')) {
    // isEnvTruthy 检查环境变量是否为 '1'/'true'/'yes' 等
    return isEnvTruthy(process.env.CLAUDE_CODE_COORDINATOR_MODE)
  }
  return false
}
```

**工具清单构建（`src/coordinator/coordinatorMode.ts:88-108`）**

```typescript
// 非协调器模式直接返回空，零开销
if (!isCoordinatorMode()) return {}

// 简单模式 vs 完整模式工具集选择
const workerTools = isEnvTruthy(process.env.CLAUDE_CODE_SIMPLE)
  ? [BASH_TOOL_NAME, FILE_READ_TOOL_NAME, FILE_EDIT_TOOL_NAME].sort().join(', ')
  : Array.from(ASYNC_AGENT_ALLOWED_TOOLS)
      .filter(name => !INTERNAL_WORKER_TOOLS.has(name)) // 过滤内部控制工具
      .sort()
      .join(', ')

let content = `Workers spawned via the ${AGENT_TOOL_NAME} tool have access to: ${workerTools}`
// ... 追加 MCP 服务器、scratchpad 描述
return { workerToolsContext: content }
```

**会话模式翻转（`src/coordinator/coordinatorMode.ts:64-78`）**

```typescript
// 原地修改进程环境变量来切换模式——isCoordinatorMode() 实时读取，无缓存
if (sessionIsCoordinator) {
  process.env.CLAUDE_CODE_COORDINATOR_MODE = '1'
} else {
  delete process.env.CLAUDE_CODE_COORDINATOR_MODE
}
logEvent('tengu_coordinator_mode_switched', { to: sessionMode })
return sessionIsCoordinator
  ? 'Entered coordinator mode to match resumed session.'
  : 'Exited coordinator mode to match resumed session.'
```

#### 3.3 设计模式分析

**策略模式（Strategy Pattern）**：`getCoordinatorSystemPrompt()` 根据 `CLAUDE_CODE_SIMPLE` 环境变量选择不同的工作者能力描述字符串，将"简单模式"与"完整模式"的行为策略分支内联在同一函数中，易于扩展新策略。

**依赖注入（Dependency Injection）**：`scratchpadDir` 参数由 `QueryEngine` 在调用时传入，而非 `coordinatorMode.ts` 内部解析。这一设计专门用于打破模块间循环依赖——`filesystem.ts` 处于依赖链下游，无法被本模块直接引用。

**特性标志门控（Feature Flag Gating）**：`feature('COORDINATOR_MODE')` 是 Bun 打包时的编译期常量，未启用时整个模块在外部发行版中被树摇（tree-shaking）消除，做到"按需包含"。

**内部工具集合（Set Exclusion）**：用 `INTERNAL_WORKER_TOOLS` 集合从工作者工具清单中排除协调器专有工具（`team_create`、`send_message` 等），防止工作者调用只应由协调器使用的控制平面工具，体现"最小权限"原则。

#### 3.4 协调循环（Coordination Loop）机制详解

`coordinator` 模块并不直接实现事件循环，但它通过系统提示词向 LLM 定义了协调循环的行为规则。理解这一"软性循环"与 `QueryEngine` 硬性循环的关系，是掌握整个多 Agent 架构的关键。

**QueryEngine 的硬性循环**

`QueryLoop`（`src/query/QueryLoop.ts`）是处理多轮工具调用的迭代框架：
1. 向 Anthropic API 发送 `messages` 数组，获取 SSE 流式响应
2. 若响应包含 `tool_use` 块，依次执行每个工具调用
3. 将工具执行结果（`tool_result`）追加到 `messages`，重新发起 API 请求
4. 直到响应中不再包含 `tool_use`（或遇到 `stop_reason: end_turn`），循环结束

**协调器的"软性协调循环"**

在协调器模式下，`QueryLoop` 的每次迭代对应"协调器-工作者"交互的一轮：
1. 协调器 LLM 输出含多个 `AgentTool` 调用的响应
2. `AgentTool` 异步启动工作者，每个工作者运行独立的 `QueryLoop`
3. 工作者完成后，以 `<task-notification>` XML 格式向主会话发送 `tool_result`
4. 协调器 LLM 读取所有工作者结果，决策下一步动作（继续派发或收口汇总）

```mermaid
sequenceDiagram
    participant U as 用户
    participant QE as QueryEngine（主）
    participant COORD as 协调器 LLM
    participant AT as AgentTool
    participant W1 as 工作者1 QueryLoop
    participant W2 as 工作者2 QueryLoop

    U->>QE: 发送任务
    QE->>COORD: messages + 协调器系统提示词
    COORD->>AT: tool_use: AgentTool(task1, task2)
    AT->>W1: 启动（独立上下文）
    AT->>W2: 启动（独立上下文）
    par 并行执行
        W1-->>AT: task-notification XML
    and
        W2-->>AT: task-notification XML
    end
    AT-->>QE: tool_result（含两个通知）
    QE->>COORD: 追加 tool_result 重新请求
    COORD->>QE: 汇总报告 / 继续派发
```

**关键细节：单次输出多工具调用实现并发**

LLM 的并发实际上是"单次 API 响应中包含多个 `tool_use` 块"。`QueryLoop` 检测到这种情况后，会并发执行所有工具调用（`Promise.all` 或并发队列），而非串行。这意味着协调器的"并发能力"受限于 LLM 愿意在单次输出中生成多少个 `AgentTool` 调用，而非运行时线程池大小。系统提示词中明确要求协调器"批量发起工具调用"，就是为了利用这一机制。

#### 3.5 协调器与工具层、UI 层的中介关系

`coordinatorMode.ts` 是一个纯"配置生产者"，它不直接操作工具或 UI，但通过注入系统提示词和用户上下文间接影响二者：

**与工具层的关系**

```
coordinatorMode.ts
  ↓ getCoordinatorUserContext()
QueryEngine
  ↓ 注入 workerToolsContext 到 userTurn
LLM（知道工作者有哪些工具）
  ↓ 生成 AgentTool 调用（含适当子任务描述）
AgentTool
  ↓ 按 ASYNC_AGENT_ALLOWED_TOOLS 初始化工作者工具池
工作者工具池（Bash、Read、Write 等）
```

`getCoordinatorUserContext()` 的输出直接决定了协调器 LLM 如何分配任务——它列出了工作者可用的工具集，使 LLM 能够判断"这个子任务需要文件写操作，工作者有 Write 工具，可以派发"。若工作者工具集描述缺失或错误，LLM 会产生不合理的任务分解（如将需要网络访问的子任务分配给没有 `WebFetch` 工具的工作者）。

**与 UI 层的关系**

协调器模式下的 UI 展示与普通模式略有不同：
- 每个 `AgentTool` 调用对应一个独立的 `TaskView` 组件，实时展示子工作者的进度
- `task-notification` 消息以特殊样式渲染（有别于普通助手消息），清晰标示来源
- `SendMessageTool` 的调用在 UI 中显示为"向工作者 X 发送后续消息"的操作记录

**`coordinatorMode.ts` 不负责的部分**

| 职责 | 实际负责模块 |
|------|-------------|
| 并发工具调用执行 | `QueryLoop.ts` |
| 工作者生命周期管理 | `AgentTool.ts` |
| task-notification 消息路由 | `SendMessageTool.ts` + `AppState` |
| 工作者工具权限白名单 | `ASYNC_AGENT_ALLOWED_TOOLS`（`constants/tools.ts`） |
| 子 Agent UI 渲染 | `TaskView.tsx` |

#### 3.6 并发工具调用的处理细节

**为何协调器不直接"调度"并发**

`coordinatorMode.ts` 的系统提示词教导 LLM"尽量在单次输出中发起多个 AgentTool"，但实际的并发调度由 `QueryLoop` 负责。这种设计分离了"意图表达"（LLM 决定并行什么）和"机制实现"（QueryLoop 决定如何并行执行）。

**并发工具调用的执行顺序保证**

`QueryLoop` 对同一轮 `tool_use` 块的处理策略：
- 多个工具调用共享同一个 `AbortController`，任一工具被用户中止则全部中止
- 工具结果按原始调用顺序追加到 `messages`，即使工具完成顺序不同（保证 LLM 输入的确定性）
- `AgentTool` 返回时，其 `tool_result` 包含完整的工作者输出 XML，不做截断

**工作者通信的背压机制**

若主协调器在工作者仍在运行时收到新消息（用户中断），`abortController.abort()` 信号会级联传播：
1. 主 QueryLoop 的 abort → 终止当前 API 流
2. 所有已启动的 AgentTool 收到 abort 信号 → 向子工作者的 QueryLoop 发送 abort
3. 子工作者的 Bash 进程收到 SIGTERM

这种级联中止是通过 `AbortController` 父子关联实现的，`coordinatorMode.ts` 不参与此逻辑。

---

### 四、高频面试 Q&A

#### 设计决策题

**Q1：为什么 `matchSessionMode()` 选择原地修改 `process.env`，而非使用内存变量记录模式？**

A：`isCoordinatorMode()` 在整个系统多处被调用（QueryEngine、工具逻辑等），若只修改内存变量，所有调用点都需要持有对该变量的引用或经过单例访问。直接写 `process.env` 利用 Node/Bun 进程全局共享的特性，使 `isCoordinatorMode()` 保持"无参数、无缓存、即时读取"的简单签名，调用方无需任何改动。代价是对全局状态的副作用，但由于该函数只在会话恢复时触发一次，副作用范围可控。

**Q2：`isScratchpadGateEnabled()` 为何在 `coordinatorMode.ts` 中重复实现，而不复用 `filesystem.ts` 中的同名函数？**

A：`filesystem.ts` 位于依赖链路 `filesystem → permissions → … → coordinatorMode`，若直接引用会形成循环依赖，导致模块无法加载。通过在本模块内直接调用底层 `checkStatsigFeatureGate_CACHED_MAY_BE_STALE('tengu_scratch')`，跳过 `filesystem.ts` 这一中间层，以少量代码重复换取依赖图的无环性。注释中明确标注了重复的原因，属于有意为之的权衡。

#### 原理分析题

**Q3：协调器如何保证工作者"看不到"主会话的对话历史？**

A：`getCoordinatorSystemPrompt()` 明确指出"Workers can't see your conversation"，并要求每个工作者提示词必须"self-contained"。在实现层面，`AgentTool` 以独立的上下文启动子 Agent 查询（独立的 `query()` 调用链），工作者的消息历史与主会话相互隔离。主协调器必须在工作者提示词中显式注入所需的文件路径、行号、错误信息等，而不能依赖共享记忆。

**Q4：`INTERNAL_WORKER_TOOLS` 集合包含哪些工具，设计动机是什么？**

A：集合包含 `team_create`、`team_delete`、`send_message`、`synthetic_output` 四个工具。这些工具属于协调器"控制平面"：`send_message` 用于主协调器向工作者发送后续消息；`team_create/delete` 管理工作者团队；`synthetic_output` 生成结构化输出。若工作者也能调用这些工具，将打破协调拓扑（工作者向另一工作者发消息，形成自组织网络），导致协调语义失控。过滤该集合实现了工作者工具权限的最小化。

**Q5：系统提示词中的并发策略规则是什么？**

A：提示词将任务分为三类：只读任务（研究类）可无限并行；写密集任务（实现类）同一文件集同时只能一个工作者操作；验证任务在不同文件区域时可与实现并行。并发的核心机制是"单次消息多工具调用"——协调器在同一 LLM 输出中发起多个 `AgentTool` 调用，每个工具调用异步启动一个工作者，所有工作者并行执行，结果通过 `<task-notification>` 逐一回流。

#### 权衡与优化题

**Q6：协调器系统提示词非常长（数百行），这会带来什么性能影响？如何缓解？**

A：长系统提示词增加每次请求的输入 token 数，直接影响延迟和成本。Claude Code 通过 **Prompt Cache**（`skipCacheWrite` 等参数）将系统提示词缓存在 API 侧，后续请求只需支付 cache read 费用（约为全量输入的 1/10），大幅减轻重复开销。此外，提示词内容仅在协调器模式激活时注入，普通会话的调用路径完全跳过。

**Q7：`feature('COORDINATOR_MODE')` 这种编译期标志如何影响发布策略？**

A：Bun Bundle 在打包时将 `feature()` 调用替换为布尔常量。内部版本（ant 构建）启用该标志，协调器相关代码被包含；外部发行版标志为 false，整个 `coordinator/` 模块被树摇消除，不出现在最终产物中。这使团队可以在生产内部测试新协调能力而不影响外部用户，同时保证二进制体积最小化。

#### 实战应用题

**Q8：如果要为协调器添加"预算控制"功能（限制所有工作者的总 token 用量），你会在哪里接入？**

A：最自然的接入点是 `getCoordinatorUserContext()`——在返回的 `workerToolsContext` 字符串中追加预算说明，告知模型当前剩余预算；同时在 `QueryEngine` 层面通过 `taskBudget` 参数传递给每个子 Agent 的 `query()` 调用。`coordinatorMode.ts` 不直接管理运行时状态，预算计数器应放在 `AppState` 中，由 `setAppState` 在每个工作者完成时更新。

**Q9：用户反馈"/resume 后协调器模式丢失"，如何排查？**

A：排查路径如下：1）确认会话存档中 `sessionMode` 字段是否为 `'coordinator'`（存档可能来自旧版本，缺少该字段）；2）检查 `matchSessionMode()` 是否被调用（QueryEngine 启动时应调用）；3）确认 `process.env.CLAUDE_CODE_COORDINATOR_MODE` 在 `matchSessionMode()` 返回后的值；4）检查是否有其他代码在之后清除了该环境变量。若 `sessionMode` 为 `undefined`（旧格式），`matchSessionMode()` 提前返回 `undefined`，模式不会被恢复，这是最常见原因。

**Q10：`getCoordinatorSystemPrompt()` 中的并发策略规则对 LLM 有约束力吗？如果 LLM 违反了怎么办？**

A：系统提示词对 LLM 是"软约束"——语言模型无法被强制执行规则，只能通过提示词引导行为。若 LLM 违反并发规则（如将写密集任务并行分配到同一文件），`QueryLoop` 层面没有锁机制防止两个工作者同时写入同一文件，可能导致竞态条件（后完成的工作者覆盖前者的修改）。实践中的缓解手段：1）Bash 工具的文件写操作是原子 IO，最小粒度不会出现字节级交错；2）工作者任务描述中要求明确的文件所有权边界；3）协调器系统提示词强调"验证并发"而非"写并发"，降低冲突概率。根本解决需要在 `AgentTool` 层引入文件级别的分布式锁，但当前实现未包含此机制。

**Q11：协调器模式下，scratchpad（临时文件目录）的作用是什么？为何需要 Feature Gate？**

A：Scratchpad 是工作者之间共享中间结果的机制：工作者可以将分析报告、部分代码片段写入 scratchpad 目录，协调器（或其他工作者）通过读取该目录来聚合信息。`getCoordinatorUserContext()` 在 scratchpad 启用时，向 LLM 注入目录路径说明，使 LLM 能够在提示词中指示工作者"将结果写入 `$SCRATCHPAD/analysis.md`"。Feature Gate（`tengu_scratch`）的存在是因为 scratchpad 引入了工作者间的隐式依赖——若工作者 A 在工作者 B 开始前未完成写入，B 读到的数据可能不完整。该功能尚在 Statsig 灰度验证阶段，Gate 允许逐步扩量并在发现问题时快速回滚，而无需发布新版本。

#### 权衡与优化题（补充）

**Q12：若协调器需要管理 100 个并发工作者，当前架构的瓶颈在哪里？**

A：当前架构存在三个主要瓶颈：
1. **LLM 单次输出的工具调用上限**：Anthropic API 对单次响应中 `tool_use` 块的数量有隐性限制（约 20-50 个），超出则需要多轮协调循环，失去真正的并发优势。
2. **进程资源消耗**：每个工作者运行独立的 `QueryLoop`，持有独立的 API 连接、消息历史缓冲区和 Node.js 事件循环。100 个工作者并行时，内存和文件描述符消耗显著。
3. **task-notification 消息合并**：100 个工作者的通知全部堆积在主协调器的下一轮 `tool_result` 中，单次 `messages` 追加的 token 数激增，可能触发上下文溢出。
优化方向：引入"工作者池"上限（通过系统提示词约束或 `AgentTool` 并发限制），以及分层协调结构（子协调器管理子工作者组）。

**Q13：`isCoordinatorMode()` 每次调用都读取 `process.env`，在高频调用场景下会有性能影响吗？**

A：`process.env` 的读取在 Node.js/Bun 中是同步的原生调用，单次耗时约 0.01-0.1 微秒，远低于任何 I/O 操作。`isCoordinatorMode()` 在 `QueryLoop` 每次迭代时调用（约每秒数次），累计开销可以忽略不计。相比使用模块级缓存变量，不缓存的设计避免了"缓存失效"问题（`matchSessionMode()` 可能在任何时刻修改 `process.env`），换来的是代码简单性。若未来出现性能问题，可在 `matchSessionMode()` 调用处加入版本号，`isCoordinatorMode()` 只有在版本号变化时才读取环境变量。

---

> 源码版权归 [Anthropic](https://www.anthropic.com) 所有，本笔记仅供学习研究使用。文档内容采用 [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) 协议。

---

## 16.2　tasks 任务分派与编排

### 一、模块概述

`tasks/` 模块是 Claude Code 后台任务管理的基础设施层。它并非单一类，而是一组针对不同任务类型的**具体实现目录**，通过共享的 `TaskState` 联合类型和 `Task` 接口统一抽象。

截至 v2.1.88，系统共有七种任务类型：

| 类型标识 | 实现目录 | 含义 |
|----------|----------|------|
| `local_bash` | `LocalShellTask/` | 本地 Shell 命令 / 监控进程 |
| `local_agent` | `LocalAgentTask/` | 本地子 Agent（协调器派发的工作者）|
| `remote_agent` | `RemoteAgentTask/` | 云端远程 Agent 会话（Ultraplan 等）|
| `in_process_teammate` | `InProcessTeammateTask/` | 进程内团队协作 Agent |
| `local_workflow` | `LocalWorkflowTask/` | 本地工作流（后台任务序列）|
| `monitor_mcp` | `MonitorMcpTask/` | MCP 服务器监控 |
| `dream` | `DreamTask/` | 预测性后台推理（实验性）|

所有任务的状态通过 `AppState.tasks` 字典（以 `taskId` 为键）集中存储，由 React 状态管理驱动 UI 更新。

---

### 二、架构设计

#### 2.1 核心类/接口/函数

**`TaskState`（`types.ts`）**：所有具体任务状态类型的联合类型，是组件层操作任务的统一入口类型。

**`TaskStateBase`（`Task.ts`）**：所有具体任务状态的公共基类，包含 `taskId`、`type`、`status`、`startTime`、`endTime`、`notified` 等公共字段。

**`LocalAgentTaskState`（`LocalAgentTask/`）**：本地 Agent 任务的完整状态，包括 `agentId`、`prompt`、`progress`（工具调用计数、token 计数）、`pendingMessages`（排队中的后续消息）、`isBackgrounded`（是否已被后台化）等关键字段。

**`stopTask()`（`stopTask.ts`）**：统一的任务终止入口，被 `TaskStopTool`（LLM 调用）和 SDK `stop_task` 控制请求共用。

**`getPillLabel()`（`pillLabel.ts`）**：将后台任务集合渲染为紧凑的 UI 标签字符串（如 "2 local agents"、"◇ ultraplan"）。

#### 2.2 模块依赖关系图

```mermaid
graph TD
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    classDef c3 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    classDef c4 fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    classDef c5 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    classDef c3 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    classDef c4 fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    classDef c5 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    classDef c3 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    classDef c4 fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    classDef c5 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a
    A[AppState.tasks 字典]:::c1 --> B[tasks/ 模块]:::c2
    B --> C[types.ts\nTaskState 联合类型]:::c3
    C --> C1[LocalAgentTaskState]:::c4
    C --> C2[RemoteAgentTaskState]:::c5
    C --> C3[LocalShellTaskState]:::c1
    C --> C4[InProcessTeammateState]:::c2
    C --> C5[LocalWorkflowState]:::c3
    C --> C6[MonitorMcpState]:::c4
    C --> C7[DreamTaskState]:::c5
    D[TaskStopTool LLM 调用]:::c1 --> E[stopTask.ts]:::c2
    F[SDK stop_task 控制请求]:::c3 --> E
    B --> G[pillLabel.ts\n渲染 UI 标签文本]:::c4
    E -- 调用 kill --> H[各任务实现\nLocalAgentTask / LocalShellTask...\n通过 AbortController 终止底层进程/Agent]:::c5



```

```mermaid
flowchart TD
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    classDef c3 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    classDef c4 fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    classDef c5 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    classDef c3 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    classDef c4 fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    classDef c5 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    classDef c3 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    classDef c4 fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    classDef c5 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a
    A[AgentTool 调用]:::c1 --> B[registerTask\n写入 AppState.tasks taskId]:::c2
    B --> C[query 流式循环\n工作者执行]:::c3
    C --> D[updateProgressFromMessage\n更新 progress 字段\n每轮结束]:::c4
    D --> E[enqueueAgentNotification\ntask-notification XML 入队\n完成/失败]:::c5
    E --> F[协调器 Claude 收到通知]:::c1



```

#### 2.3 关键数据流

**任务创建到通知的完整数据流：**

```mermaid
flowchart TD
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    classDef c3 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    classDef c4 fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    classDef c5 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a
    S1[1. 协调器调用 AgentTool\nprompt, subagent_type: worker] --> S2
    S2[2. LocalAgentTask 初始化状态\ntaskId / status: running\nisBackgrounded: false\npendingMessages: 空] --> S3
    S3[3. query 异步生成器启动\n工作者开始执行] --> S4
    S4[4. updateProgressFromMessage 更新 progress\ntoolUseCount++ / latestInputTokens\ncumulativeOutputTokens\n工作者每调用一个工具] --> S5
    S5[5. enqueueAgentNotification 构建 XML 通知\ntask-notification / task-id / status\nresult / usage\n工作者完成] --> S6
    S6[6. 通知入队\n→ 作为用户角色消息推送给协调器]:::c1

```

---

### 三、核心实现走读

#### 3.1 关键流程（编号步骤）

**任务生命周期状态机**

```mermaid
stateDiagram-v2
    [*] --> pending : 可选初始状态
    pending --> running : 开始执行
    running --> running : SendMessage 继续
    running --> completed : query 正常返回
    running --> failed : 抛出未处理异常
    running --> killed : stopTask / killAsyncAgent
    completed --> [*]
    failed --> [*]
    killed --> [*]
```

状态转换规则：
1. **running → completed**：工作者 `query()` 生成器正常返回
2. **running → failed**：`query()` 抛出未处理异常，或工作者主动报告失败
3. **running → killed**：`stopTask()` / `killAsyncAgent()` 被调用，触发 `AbortController.abort()`
4. 任何终态转换后，`notified` 标志被设为 `true`，防止重复推送通知

**`stopTask()` 执行流程**

1. 通过 `taskId` 从 `AppState.tasks` 查找任务
2. 校验 `task.status === 'running'`（非运行状态抛出 `StopTaskError`）
3. 通过 `getTaskByType(task.type)` 查找任务实现对象
4. 调用 `taskImpl.kill(taskId, setAppState)`，触发底层终止
5. 对于 Shell 任务，抑制"exit code 137"通知（减少噪音），但仍通过 SDK 事件队列发出终止信号

**`ProgressTracker` 计数规则**

- `input_tokens`：Claude API 返回的是**累计值**（当前轮次包含所有历史 token），只保留最新值 `latestInputTokens`
- `output_tokens`：每轮新增，累加到 `cumulativeOutputTokens`
- 实际显示 token 数 = `latestInputTokens + cumulativeOutputTokens`（避免重复计算）

#### 3.2 重要源码片段（带中文注释）

**`TaskState` 联合类型定义（`src/tasks/types.ts:12-19`）**

```typescript
// 所有具体任务状态的判别联合，type 字段为判别器
export type TaskState =
  | LocalShellTaskState
  | LocalAgentTaskState
  | RemoteAgentTaskState
  | InProcessTeammateTaskState
  | LocalWorkflowTaskState
  | MonitorMcpTaskState
  | DreamTaskState
```

**后台任务判断（`src/tasks/types.ts:37-46`）**

```typescript
export function isBackgroundTask(task: TaskState): task is BackgroundTaskState {
  // 只有运行中或等待中的任务才显示在后台任务指示器
  if (task.status !== 'running' && task.status !== 'pending') return false
  // isBackgrounded === false 表示当前在前台运行，不在后台指示器中显示
  if ('isBackgrounded' in task && task.isBackgrounded === false) return false
  return true
}
```

**`stopTask()` 核心逻辑（`src/tasks/stopTask.ts:38-99`）**

```typescript
export async function stopTask(taskId, context) {
  const task = getAppState().tasks?.[taskId]
  if (!task) throw new StopTaskError('not_found')
  if (task.status !== 'running') throw new StopTaskError('not_running')

  const taskImpl = getTaskByType(task.type) // 查找对应实现
  await taskImpl.kill(taskId, setAppState)   // 执行终止

  // Shell 任务：抑制 exit code 137 通知，但保留 SDK 事件
  if (isLocalShellTask(task)) {
    let suppressed = false
    setAppState(prev => ({ ...prev,
      tasks: { ...prev.tasks, [taskId]: { ...prev.tasks[taskId], notified: true } }
    }))
    if (suppressed) emitTaskTerminatedSdk(taskId, 'stopped', ...)
  }
}
```

**通知 XML 构建（`src/tasks/LocalAgentTask/LocalAgentTask.tsx:252-257`）**

```typescript
// 构建标准化的 <task-notification> XML，协调器通过解析此格式获取结果
const message = `<${TASK_NOTIFICATION_TAG}>
<${TASK_ID_TAG}>${taskId}</${TASK_ID_TAG}>
<${STATUS_TAG}>${status}</${STATUS_TAG}>
<${SUMMARY_TAG}>${summary}</${SUMMARY_TAG}>
${resultSection}${usageSection}${worktreeSection}
</${TASK_NOTIFICATION_TAG}>`
enqueuePendingNotification({ value: message, mode: 'task-notification' })
```

**`killAsyncAgent()` 终止实现（`src/tasks/LocalAgentTask/LocalAgentTask.tsx:281-298`）**

```typescript
export function killAsyncAgent(taskId: string, setAppState: SetAppState) {
  let killed = false
  updateTaskState<LocalAgentTaskState>(taskId, setAppState, task => {
    if (task.status !== 'running') return task  // 幂等：已终止则跳过
    killed = true
    task.abortController?.abort()    // 中断正在进行的 API 请求
    task.unregisterCleanup?.()        // 清理注册的资源回调
    return {
      ...task,
      status: 'killed',
      endTime: Date.now(),
      evictAfter: task.retain ? undefined : Date.now() + PANEL_GRACE_MS,
      abortController: undefined,    // 释放引用，防止内存泄漏
    }
  })
}
```

**UI 标签渲染（`src/tasks/pillLabel.ts:43-58`）**

```typescript
case 'remote_agent': {
  // Ultraplan 特殊状态使用菱形图标区分
  if (n === 1 && first.isUltraplan) {
    switch (first.ultraplanPhase) {
      case 'plan_ready':   return `${DIAMOND_FILLED} ultraplan ready`
      case 'needs_input':  return `${DIAMOND_OPEN} ultraplan needs your input`
      default:             return `${DIAMOND_OPEN} ultraplan`
    }
  }
  return n === 1 ? `${DIAMOND_OPEN} 1 cloud session` : `${DIAMOND_OPEN} ${n} cloud sessions`
}
```

#### 3.3 设计模式分析

**判别联合（Discriminated Union）**：`TaskState` 以 `type` 字段为判别器，允许 TypeScript 在 `switch (task.type)` 分支内自动收窄类型，无需手动类型断言。`isLocalAgentTask()`、`isLocalShellTask()` 等守卫函数进一步封装了类型检查逻辑。

**命令模式（Command Pattern）**：`Task` 接口（定义 `name`、`type`、`kill()`）将"如何终止一个任务"封装为统一接口，`stopTask()` 无需知道底层是 Shell 进程、Agent 协程还是远程会话——只调用 `taskImpl.kill()`，具体实现各自处理细节。

**不可变状态更新（Immutable State Update）**：所有状态修改均通过 `setAppState(prev => ({ ...prev, tasks: { ...prev.tasks, [taskId]: newState } }))` 模式，确保 React 能检测到引用变化并触发重渲染。`updateTaskState()` 工具函数封装了这一模式，防止直接突变。

**防重放（Idempotent Notification）**：`enqueueAgentNotification()` 在修改 `notified` 标志之前原子性地检查它：若已为 `true`（如 TaskStopTool 已标记），直接返回，防止 LLM 同时收到"completed"和"killed"两条矛盾通知。

---

### 四、高频面试 Q&A

#### 设计决策题

**Q1：为什么任务状态存储在 `AppState` 字典中而非任务对象本身的实例属性？**

A：Claude Code 的 UI 层（React/Ink 组件）基于 `AppState` 进行声明式渲染——任何状态变更必须通过 `setAppState()` 触发重渲染，才能在终端 UI 上反映。若状态存储在对象实例属性中，变更不会通知 React，UI 无法同步。此外，`AppState` 持久化到磁盘后可以恢复，实例属性则随进程退出丢失，无法实现 `/resume` 功能。

**Q2：`isBackgrounded` 字段与任务状态（`running`/`completed` 等）有什么区别，为何需要两套字段？**

A：`status` 反映任务的执行状态（是否在跑），`isBackgrounded` 反映任务的 UI 呈现模式（是否被用户移到后台）。一个任务可以是 `running` 且 `isBackgrounded: false`（前台运行，占据主界面）；也可以是 `running` 且 `isBackgrounded: true`（仍在运行但显示在后台 pill 里）。两套字段解耦了"执行状态"和"UI 位置"，使协调器面板与主 UI 可以独立决定如何呈现任务。

#### 原理分析题

**Q3：`ProgressTracker` 中 `input_tokens` 只保留最新值而 `output_tokens` 累加，这背后的 API 行为是什么？**

A：Anthropic API 对 `input_tokens` 的计算包含本轮所有历史上下文（prompt caching 也反映在此字段的子字段中），因此在同一个多轮 Agent 会话中，每次返回的 `input_tokens` 是**单调递增的累计值**。若将每轮都相加，token 数会被严重高估。而 `output_tokens` 是当前轮次新生成的 token 数，不含历史，需要手动累加才能得到会话总输出量。`ProgressTracker` 的 `latestInputTokens + cumulativeOutputTokens` 设计精确体现了这一差异。

**Q4：`PANEL_GRACE_MS` 是什么？为什么已完成的任务不立即从 `AppState` 中删除？**

A：`PANEL_GRACE_MS` 是任务完成后的面板保留时间（毫秒）。任务结束时，`evictAfter` 被设为 `Date.now() + PANEL_GRACE_MS`，后台 GC 定时任务在超过该时间后才将任务从 `AppState.tasks` 中移除。保留窗口是为了让用户有机会查看任务最终输出——若任务一结束立即清除，协调器面板会闪烁消失，用户来不及阅读结果。`retain: true` 的任务（用户正在查看其转录记录）不设 `evictAfter`，永久保留直到用户离开视图。

**Q5：`pendingMessages` 队列的设计目的是什么？**

A：协调器在工作者执行期间（工作者的 `query()` 循环还在运行）可能通过 `SendMessageTool` 发送后续消息（修正指令、追加信息等）。此时工作者处于某个工具执行的中间轮次，无法立即处理新消息。`pendingMessages` 将这些消息排队，在每个工具执行轮次结束时由 `drainPendingMessages()` 取出，注入到下一轮的上下文中。这实现了协调器和工作者之间的**异步通信**，而不需要中断工作者当前的工具调用。

#### 权衡与优化题

**Q6：七种任务类型共用一个联合类型 `TaskState`，随着类型增加，这种设计有什么扩展性问题？**

A：主要问题是**扩展须修改多处**：每新增一种任务类型，需更新 `TaskState` 联合类型、`isBackgroundTask()` 的 `BackgroundTaskState`、`getPillLabel()` 的 switch 分支、`getTaskByType()` 的查找表。类型越多，这些集中式枚举越难维护，且每处修改都需要跨文件同步。更好的扩展方案是插件注册模式（每种任务类型注册 pill 渲染函数、终止函数等），但当前规模下判别联合的类型安全优势（编译期穷举检查）超过了维护成本。

**Q7：如何权衡 Shell 任务的通知抑制策略（抑制 exit code 137 通知）？**

A：`exit code 137` = SIGKILL，由 `stopTask()` 主动发出，是**预期内的终止**，若向协调器上报"Shell 命令失败: 137"会产生误导性噪音，使协调器误以为工作者遇到了真实错误。抑制后，通过 `emitTaskTerminatedSdk()` 直接向 SDK 消费者发出 `terminated` 信号（不经过通知 XML），满足 SDK 层的监控需求而不干扰 LLM 的决策上下文。Agent 任务则不抑制，因为 AbortError 捕获层会携带 `extractPartialResult()` 的部分结果，是协调器判断下一步的重要信息。

#### 实战应用题

**Q8：调试时发现协调器收到了两条相同任务的完成通知，如何排查原因？**

A：根源通常是 `notified` 标志的原子性问题。排查步骤：1）确认 `enqueueAgentNotification()` 中的 `updateTaskState` 原子检查是否正常工作（检查 `shouldEnqueue` 是否正确设为 `false`）；2）确认 `killAsyncAgent()` 和工作者自然完成路径是否存在竞争——两者都会触发通知构建；3）检查 `AbortController.abort()` 是否被调用两次，导致工作者的 catch 块和正常结束路径都尝试推送通知。核心原则：`notified` 标志必须在 `setAppState` 的不可变更新函数内原子设置，不能在外部先读后写。

**Q9：如果要为 `local_agent` 任务添加"暂停/继续"功能（与"停止"不同），最小化改动方案是什么？**

A：最小改动：1）在 `LocalAgentTaskState` 增加 `status: 'paused'` 状态和 `pausedAt: number` 字段；2）添加 `pauseAsyncAgent()` 函数，向 `AbortController` 发送特定 `reason: 'pause'` 信号（而非默认的中断信号），保存工作者的 `messages` 快照；3）修改 `killAsyncAgent()` 中的 `if (task.status !== 'running')` 守卫，允许对 `paused` 任务调用 `kill()`；4）添加 `resumeAsyncAgent()` 函数，用保存的消息快照重新启动 `query()` 循环。关键挑战是 `query()` 的 `AsyncGenerator` 无法真正"暂停"，必须通过保存消息快照来模拟断点续传。

---

> **版权声明**：源码版权归 [Anthropic](https://www.anthropic.com) 所有，本文档基于 Claude Code v2.1.88 source map 还原版本分析，仅供学习研究使用。文档内容采用 [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) 协议。



---

**上一章**：[第 15 章　Agent 协调：四级上下文压缩流水线](/project/claude-code-annotated-main/15-Agent协调-四级上下文压缩)  
**下一章**：[第 17 章　Agent 协作：Swarm / Fork / 提示词缓存优化](/project/claude-code-annotated-main/17-Agent协作-SwarmFork与PromptCache)
