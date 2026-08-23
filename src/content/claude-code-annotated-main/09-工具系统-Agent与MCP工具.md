# 第 9 章　工具系统：Agent / MCP / 搜索 / 会话控制 / 其他

> 本章基于 [claude-code-notes-main v0.1](https://github.com/shareAI-lab/learn-claude-code)（CC BY-NC 4.0）与 `04-Agent任务类工具.md`、`05-MCP类工具.md`、`06-搜索与信息类工具.md`、`07-会话控制类工具.md`、`08-其他专用工具.md` 整理。
> 涉及源码版本：v2.1.88（反编译 source map 还原）。所有引用不构成 Anthropic 官方文档。

> **版权声明**：本章内容来自第三方对 Claude Code 公开 source map 的分析（CC BY-NC 4.0），与 Anthropic 官方文档无关。Claude Code 是 Anthropic 的注册商标。

> 阅读时间：8 分钟。


## 9.1　Agent 任务类工具

### 一、模块概述

Agent 任务类工具是 Claude Code 多代理（multi-agent）协作能力的基础设施，分为两个层次：

**Agent 层（AgentTool/SendMessageTool）** — 控制 Agent 的生命周期与通信
- `AgentTool` — 创建并运行子代理，支持同步/异步/后台模式，支持 worktree 隔离和远程执行
- `SendMessageTool` — 在 Agent 之间传递结构化消息（关闭请求、计划批准、任意文本）

**任务层（TaskCreate/Get/List/Output/Stop/Update）** — TodoV2 任务管理系统
- 对应 `isTodoV2Enabled()` 特性标志，是 TodoWriteTool 的下一代替代品
- 提供持久化的任务状态跟踪，支持任务间依赖（blocks/blockedBy）

两层设计分离了"Agent 执行"（AgentTool）和"任务状态管理"（Task 工具），前者是计算层，后者是数据层。

### 二、架构设计

#### 2.1 核心类/接口/函数

**`AgentTool`** — 子代理编排工具

输入模式支持 `prompt`（任务描述）、`subagent_type`（代理类型）、`model`（模型覆盖）、`run_in_background`（异步模式）、`isolation`（隔离模式：`worktree` 或 `remote`）、`cwd`（工作目录覆盖）、`name`（代理命名）、`mode`（权限模式）。多代理参数（`name`、`team_name`、`mode`）仅在 Agent 蜂群（swarm）模式下可用。

**`resolveTeammateModel(inputModel, leaderModel)`** — 模型继承解析

处理 `'inherit'` 模型别名：子代理继承父代理的模型，若 leader 模型尚未确定则回退到默认模型（`getHardcodedTeammateModelFallback()`）。

**`SendMessageTool`** — Agent 间消息传递工具

消息使用 `StructuredMessage` 判别联合类型（discriminated union）：`shutdown_request`（请求关闭）、`shutdown_response`（批准/拒绝关闭）、`plan_approval_response`（计划批准响应）。消息通过 `writeToMailbox()` 写入目标 Agent 的邮箱目录，目标 Agent 轮询读取。

**`TaskCreateTool`** — 任务创建工具（TodoV2）

创建带状态（`pending`/`in_progress`/`completed`）、依赖关系（`blocks`/`blockedBy`）的持久任务。`shouldDefer: true` 表示工具调用需要用户确认后才执行（延迟确认模式）。`isEnabled()` 检查 `isTodoV2Enabled()` 特性标志，在旧系统（TodoWriteTool）和新系统（Task 工具组）之间互斥。

**`getTask(id, taskListId)`** — 任务查询（`src/utils/tasks.js`）

TaskGet/Update/Stop 的共同底层函数，基于任务列表 ID 和任务 ID 检索任务状态。

#### 2.2 模块依赖关系图

```
AgentTool.tsx
    │
    ├─ tasks/LocalAgentTask/     ← 本地异步代理任务
    │  LocalAgentTask.ts
    ├─ tasks/RemoteAgentTask/    ← 远程 CCR 执行
    │  RemoteAgentTask.ts
    ├─ utils/worktree.ts         ← Git worktree 隔离
    ├─ utils/agentContext.ts     ← 代理上下文管理
    ├─ shared/spawnMultiAgent.ts ← Teammate 生成（swarm 模式）
    ├─ runAgent.ts               ← 代理执行循环
    ├─ forkSubagent.ts           ← Fork 子代理实现
    └─ loadAgentsDir.ts          ← 自定义代理定义加载

SendMessageTool.ts
    ├─ utils/teammateMailbox.ts  ← 邮箱读写
    ├─ utils/peerAddress.ts      ← 对等地址解析
    └─ tasks/InProcessTeammateTask/ ← 进程内 Teammate 查找

TaskCreateTool.ts ─────────────────────┐
TaskGetTool.ts    ──────────────────── ├─ utils/tasks.ts
TaskListTool.ts   ──────────────────── │  (createTask, getTask,
TaskUpdateTool.ts ──────────────────── │   listTasks, updateTask,
TaskStopTool.ts   ──────────────────── │   stopTask, isTodoV2Enabled)
TaskOutputTool.ts ─────────────────────┘
```

#### 2.3 关键数据流

**AgentTool 执行路径决策树：**

```
AgentTool.call()
    │
    ├─ isForkSubagentEnabled() && subagent_type?
    │   └─ forkSubagent() → 在当前进程中 fork 子代理
    │
    ├─ isolation === 'remote'?
    │   └─ registerRemoteAgentTask() → 远程 CCR 执行（后台）
    │
    ├─ isolation === 'worktree'?
    │   └─ createAgentWorktree() → git worktree 创建
    │       └─ runAgent() in worktree context
    │
    ├─ isAgentSwarmsEnabled() && name?
    │   └─ spawnTeammate() → 启动 Swarm Teammate
    │
    ├─ run_in_background?
    │   └─ registerAsyncAgent() → 后台异步代理
    │       └─ 返回 { status: 'async_launched', agentId, outputFile }
    │
    └─ 同步执行
        └─ runAgent() → 等待完成
            └─ 返回 { status: 'completed', result }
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
    A[AgentTool.call 入口]:::c1 --> B{isForkSubagentEnabled\n且有 subagent_type?}:::c2
    B -- "是" --> C[forkSubagent\n当前进程 fork 子代理]:::c3
    B -- "否" --> D{isolation === remote?}:::c4
    D -- "是" --> E[registerRemoteAgentTask\n远程 CCR 后台执行]:::c5
    D -- "否" --> F{isolation === worktree?}:::c1
    F -- "是" --> G[createAgentWorktree\ngit worktree 隔离]:::c2
    G --> H[runAgent in worktree\n完成后清理 worktree]:::c3
    F -- "否" --> I{isAgentSwarmsEnabled\n且有 name?}:::c4
    I -- "是" --> J[spawnTeammate\n启动 Swarm Teammate]:::c5
    I -- "否" --> K{run_in_background?}:::c1
    K -- "是" --> L[registerAsyncAgent\n后台异步代理]:::c2
    L --> M[返回 async_launched\n含 agentId 和 outputFile]:::c3
    K -- "否" --> N[同步 runAgent\n等待完成]:::c4
    N --> O[finalizeAgentTool\n返回 completed + result]:::c5



```

**SendMessageTool 消息路由：**

```
SendMessageTool.call({ to, message })
    │
    ├─ to === 'leader' → TEAM_LEAD_NAME
    ├─ to === 'broadcast' → 所有 teammates
    ├─ to === '@agent-name' → 按名称查找 AgentId
    └─ to 是 AgentId → 直接路由
    │
    └─ writeToMailbox(targetAgentId, message)
        → 写入 ~/.claude/mailboxes/{agentId}/inbox/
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
    S[SendMessageTool.call\nto + message]:::c1 --> R{to 目标解析}:::c2
    R -- "leader" --> T1[TEAM_LEAD_NAME\n领队代理]:::c3
    R -- "broadcast" --> T2[所有 Teammates\n群发]:::c4
    R -- "@agent-name" --> T3[按名称查找 AgentId\nInProcessTeammateTask]:::c5
    R -- "AgentId" --> T4[直接路由\n已知目标]:::c1
    T1 --> W[writeToMailbox\n写入目标邮箱]:::c2
    T2 --> W
    T3 --> W
    T4 --> W
    W --> MB["~/.claude/mailboxes<br/>/{agentId}/inbox/<br/>带时间戳的 JSON 文件":::c3]
    MB --> P["目标 Agent 轮询读取<br/>按时间戳顺序处理":::c4]



```

### 三、核心实现走读

#### 3.1 关键流程

**AgentTool 的多模式执行：**

1. `call()` 首先检查是否满足各种特殊执行路径条件（fork、remote、worktree、swarm）
2. 若需要 worktree 隔离：调用 `createAgentWorktree()` 创建 git worktree，在 worktree 路径下运行代理，完成后通过 `removeAgentWorktree()` 清理（无论成功失败）
3. 若是后台模式：`registerAsyncAgent()` 创建异步代理任务，立即返回 `async_launched` 状态，包含 `outputFile` 路径供后续检查进度
4. 同步模式：`runAgent()` 在当前线程中运行完整的代理对话循环，等待完成后返回结果
5. 代理完成后，调用 `finalizeAgentTool()` 处理输出截断、结果提取、进度摘要生成

**TaskCreateTool 生命周期：**

1. `call()` 检查 `isTodoV2Enabled()` — 只在新任务系统下激活
2. 调用 `createTask({ subject, description, activeForm, metadata })` 在任务列表中创建记录
3. 执行 `executeTaskCreatedHooks()` — 触发任务创建钩子（可自定义回调）
4. 返回 `{ task: { id, subject } }`，调用者可用 `id` 后续查询/更新任务
5. `shouldDefer: true` 意味着此工具调用在主线程中需要用户确认

#### 3.2 重要源码片段

**AgentTool 输入模式分层设计（`src/tools/AgentTool/AgentTool.tsx`）**

```typescript
// 基础模式：同步代理参数
const baseInputSchema = lazySchema(() => z.object({
  description: z.string().describe('A short (3-5 word) description of the task'),
  prompt: z.string().describe('The task for the agent to perform'),
  subagent_type: z.string().optional(),
  model: z.enum(['sonnet', 'opus', 'haiku']).optional(),
  run_in_background: z.boolean().optional(),
}))

// 完整模式：合并多代理参数与隔离模式
const fullInputSchema = lazySchema(() => {
  const multiAgentInputSchema = z.object({
    name: z.string().optional(),
    team_name: z.string().optional(),
    mode: permissionModeSchema().optional(),
  })
  return baseInputSchema().merge(multiAgentInputSchema).extend({
    isolation: z.enum(['worktree']).optional(),
    cwd: z.string().optional(),
  })
})
```

**SendMessageTool 结构化消息类型（`src/tools/SendMessageTool/SendMessageTool.ts`）**

```typescript
// 使用判别联合类型确保消息结构完整性
const StructuredMessage = lazySchema(() =>
  z.discriminatedUnion('type', [
    z.object({ type: z.literal('shutdown_request'), reason: z.string().optional() }),
    z.object({ type: z.literal('shutdown_response'),
      request_id: z.string(), approve: semanticBoolean(), reason: z.string().optional() }),
    z.object({ type: z.literal('plan_approval_response'),
      request_id: z.string(), /* ... */ }),
  ])
)
```

**TaskGetTool 的 TodoV2 特性门控（`src/tools/TaskGetTool/TaskGetTool.ts`）**

```typescript
export const TaskGetTool = buildTool({
  shouldDefer: true,
  // 仅在 TodoV2 启用时激活（与 TodoWriteTool 互斥）
  isEnabled() { return isTodoV2Enabled() },
  async call({ taskId }, context) {
    const taskListId = getTaskListId(context)
    const task = await getTask(taskId, taskListId)
    return { data: { task } }
  },
})
```

#### 3.3 设计模式分析

**策略模式（Strategy）**

AgentTool 的执行路径是策略模式：fork、remote、worktree、swarm、async、sync 六种策略，根据输入参数和特性标志在运行时选择。每种策略有独立的实现模块，AgentTool 作为上下文（Context）选择合适的策略执行。

**邮箱模式（Mailbox / Actor Model）**

SendMessageTool 实现了简化的 Actor 模型：每个 Agent 有独立的邮箱（文件系统目录），发送者通过邮箱写入消息，接收者轮询读取。这种异步、解耦的通信方式避免了直接引用（不需要持有目标 Agent 的引用），支持跨进程、跨主机通信。

**特性开关（Feature Toggle）**

Task 工具组使用 `isTodoV2Enabled()` 特性开关控制启用，`TodoWriteTool` 在 `isEnabled()` 中检查 `!isTodoV2Enabled()`，两者严格互斥。这种设计支持渐进式迁移——在特性标志翻转前，系统行为完全不变。

### 四、高频面试 Q&A

#### 设计决策题

**Q1：AgentTool 为什么提供 worktree 隔离模式？**

A：worktree 隔离解决了并发代理写入冲突问题。当主代理让多个子代理并行工作（如同时修改前端和后端代码）时，不隔离的情况下所有代理共享同一个工作目录，文件修改相互干扰，可能产生无法预期的合并冲突。worktree 模式为每个子代理创建独立的 git worktree（同一仓库的独立检出目录），子代理的修改只在自己的 worktree 中进行，完成后由主代理决定是否将修改合并回主分支。远程执行（`isolation: 'remote'`）则更进一步，在完全独立的 CCR 环境中运行，适合风险较高的操作。

**Q2：TodoV2（Task 工具组）相比 TodoWriteTool 有什么优势？**

A：设计理念的根本差异。TodoWriteTool 是"全量替换"模式——每次更新必须传入完整的 todo 列表，无法做细粒度操作（如只更新单个任务的状态）。Task 工具组提供 CRUD 操作：`TaskCreate`（创建单个任务）、`TaskUpdate`（更新单个任务状态）、`TaskStop`（停止任务）、`TaskGet`（查询单个任务）、`TaskList`（列出所有任务），各操作原子独立。同时 Task 系统支持任务依赖关系（`blocks`/`blockedBy`），表达"A 完成前 B 不能开始"的约束，TodoWriteTool 无此能力。

#### 原理分析题

**Q3：AgentTool 的 `run_in_background` 如何实现异步通知？**

A：后台代理通过 `registerAsyncAgent()` 注册，立即返回 `{ status: 'async_launched', agentId, outputFile }`，`outputFile` 是代理输出写入的磁盘路径。代理在独立任务（`LocalAgentTask`）中运行，完成时调用 `completeAsyncAgent()` 或 `failAsyncAgent()` 更新任务状态，并通过 `enqueueAgentNotification()` 将完成通知加入主循环的消息队列。主循环在下一次迭代中看到通知，将其作为新的用户消息注入对话，触发模型继续处理。

**Q4：SendMessageTool 的邮箱目录在哪里？如何防止消息丢失？**

A：邮箱目录在 `~/.claude/mailboxes/{agentId}/inbox/`，每条消息是一个带时间戳的 JSON 文件。写入使用原子操作（写临时文件 → rename），避免读取端看到半写状态。Agent 轮询邮箱时按文件名（时间戳）顺序处理，处理后删除文件。若 Agent 崩溃，未处理的消息文件留在磁盘，重启后可以继续处理（持久性）。接收端会检查消息中的 `request_id` 进行关联，避免重复处理相同请求（幂等性）。

**Q5：`subagent_type` 如何路由到不同的代理定义？**

A：`subagent_type` 对应 `loadAgentsDir.ts` 中加载的代理定义（`AgentDefinition`），包括内置代理（`GENERAL_PURPOSE_AGENT` 等）和用户自定义代理（从 `~/.claude/agents/` 目录加载）。路由逻辑：先检查是否匹配 `ONE_SHOT_BUILTIN_AGENT_TYPES`（一次性内置代理）；再通过 `filterAgentsByMcpRequirements()` 过滤出满足 MCP 需求的代理；若为自定义代理，解析 frontmatter 获取模型、系统提示等配置。特性标志 `isForkSubagentEnabled()` 开启时，`subagent_type` 会通过 fork 机制启动，而非完整的 Agent 对话循环。

#### 权衡与优化题

**Q6：Agent 蜂群（swarm）模式和异步后台代理有什么区别？**

A：两者面向不同协作场景。**蜂群模式**（`isAgentSwarmsEnabled()`）使用 tmux pane 或进程间通信（IPC），每个 Teammate 在独立的终端 pane 中运行，有独立的视觉标识（颜色），通过 SendMessageTool 通信，适合需要持续交互的长期并行任务（如多个 Agent 共同开发一个项目）。**异步后台代理**（`run_in_background`）是轻量的一次性并行任务，在主进程内以 `LocalAgentTask` 运行，完成后通知主代理，适合独立的短时并行子任务（如同时分析多个模块）。前者更重但更灵活，后者更轻量但功能受限。

**Q7：worktree 创建和清理是否有异常安全保证？**

A：是的，通过 try-finally 保证。`call()` 中使用如下模式：`const worktreePath = await createAgentWorktree(...)；try { result = await runAgent(worktreePath) } finally { await removeAgentWorktree(worktreePath) }`。即使代理执行中抛出异常，worktree 也会被清理。`hasWorktreeChanges()` 函数在清理前检查 worktree 是否有未合并的修改，若有则先通知主代理是否保留修改。这确保了不会在系统中留下孤立的 worktree 目录。

#### 实战应用题

**Q8：如何使用 AgentTool 实现并行代码分析任务？**

A：对独立模块的分析任务，使用后台代理并行执行：同时调用多个 `AgentTool`（设 `run_in_background: true`），每个代理分析不同模块，主代理继续处理其他工作或等待通知。通知到达后，通过 `outputFile` 读取各代理的分析结果并汇总。关键点：各后台代理的 `description` 应简洁清晰（3-5 词），`prompt` 要明确分析范围和输出格式，避免各代理结果格式不统一导致汇总困难。若各分析涉及写入操作，使用 `isolation: 'worktree'` 避免文件冲突。

**Q9：TaskCreate 和 TodoWriteTool 在实际使用中如何迁移？**

A：TodoWriteTool 使用全局 `todos` 数组（按 `sessionId` 或 `agentId` 分区），一次调用替换全部 todo 列表。TaskCreateTool 使用持久化的任务列表（`taskListId` 基于上下文），通过 CRUD 操作管理。迁移时：不再需要在每次更新时传递完整列表；可以通过 `TaskUpdate` 单独更新某个任务的状态而不影响其他任务；新增了任务间依赖表达能力。两个系统通过 `isTodoV2Enabled()` 特性标志互斥，系统内不会同时存在两个 todo 系统，迁移过程中用户体验无断层。

---
> **版权声明**：源码版权归 [Anthropic](https://www.anthropic.com) 所有，本文档基于 Claude Code v2.1.88 source map 还原版本分析，仅供学习研究使用。文档内容采用 [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) 协议。

---

## 9.2　MCP 类工具

### 一、模块概述

MCP（Model Context Protocol）是 Anthropic 提出的开放协议，允许第三方服务器向 AI 模型暴露工具、资源和提示词。Claude Code 的 MCP 类工具是这一协议的客户端实现：

- **MCPTool** — MCP 工具的基础模板，每个动态 MCP 工具都是 MCPTool 的实例（在 `mcpClient.ts` 中用实际工具名/参数/调用逻辑覆盖）
- **ListMcpResourcesTool** — 列出所有已连接 MCP 服务器提供的资源（URI 列表）
- **ReadMcpResourceTool** — 读取指定 URI 的 MCP 资源内容
- **McpAuthTool** — 处理 MCP 服务器的 OAuth 认证流程

这四个工具协同工作，形成完整的 MCP 生命周期：认证（McpAuth） → 发现资源（ListMcpResources） → 读取资源（ReadMcpResource） → 调用工具（MCPTool 实例）。

### 二、架构设计

#### 2.1 核心类/接口/函数

**`MCPTool`** — MCP 工具基础模板

定义了 MCP 工具的通用骨架：`isMcp: true` 标志、`passthrough` 权限策略（权限由 MCP 客户端层管理）、透传的输入/输出模式（`z.object({}).passthrough()`，允许任意 MCP 自定义参数）。`name`、`description`、`call()` 等核心方法在 `mcpClient.ts` 中用实际 MCP 工具定义覆盖。

**`mcpClient.ts` 中的动态工具注册**（`src/services/mcp/mcpClient.ts`）

每个 MCP 服务器连接后，`mcpClient.ts` 为其每个工具创建 MCPTool 的定制实例：覆盖 `name`（格式为 `mcp__{serverName}__{toolName}`）、`description()`、`call()`（委托给 MCP 服务器执行）。这些动态工具通过 `assembleToolPool()` 注入主循环，与内置工具无缝混合。

**`ListMcpResourcesTool`** — 资源列举工具

调用 `ensureConnectedClient()` 确认服务器已连接，再通过 `fetchResourcesForClient()` 获取资源列表。`isReadOnly()` 和 `isConcurrencySafe()` 均为 `true`，可安全并发调用。`shouldDefer: true` 需要用户确认（MCP 资源访问是外部操作）。

**`McpAuthTool`** — OAuth 认证工具

处理 MCP 服务器的 OAuth 2.0 认证流程，引导用户完成浏览器授权 → 获取 code → 换取 token 的完整流程。

#### 2.2 模块依赖关系图

```
MCPTool（基础模板）
    │
    └─ services/mcp/mcpClient.ts  ← 动态覆盖 name/description/call
        ├─ MCP SDK (@modelcontextprotocol/sdk)
        ├─ services/mcp/client.ts    ← 连接管理
        └─ services/mcp/mcpTypes.ts  ← 协议类型定义

ListMcpResourcesTool
    └─ services/mcp/client.ts
        ├─ ensureConnectedClient()   ← 连接保障
        └─ fetchResourcesForClient() ← 资源获取

ReadMcpResourceTool
    └─ services/mcp/client.ts
        └─ readResource(uri)         ← 资源内容读取

McpAuthTool
    └─ services/mcp/oauth.ts         ← OAuth 流程
        └─ browser auth → code → token

ToolSearchTool（协同工具）
    └─ 在 deferred tools 中搜索 mcp__ 前缀工具
       在模型需要特定 MCP 工具时，从延迟加载池中激活
```

#### 2.3 关键数据流

**MCP 工具调用完整流程：**

```
模型决定调用 mcp__github__create_issue
    ↓
ToolSearchTool（若工具为延迟加载状态）
    → 解析 mcp__github__ 前缀，激活 github 服务器工具
    ↓
MCPTool 实例（由 mcpClient.ts 定制）
    ├─ checkPermissions() → MCPTool 基类返回 passthrough
    │   → mcpClient.ts 层处理实际权限（用户 allowlist）
    ↓
call() → MCP SDK 发送工具调用请求到 GitHub MCP 服务器
    ↓
MCP 服务器响应（JSON-RPC over stdio/HTTP）
    ↓
mcpClient.ts 解析响应 → 返回字符串结果
    ↓
renderToolResultMessage() → UI 展示
```

```mermaid
sequenceDiagram
    participant 模型 as 模型（主循环）
    participant TST as ToolSearchTool
    participant MCP客户端 as mcpClient.ts
    participant MCP服务器 as MCP Server（外部）

    模型->>TST: 搜索 mcp__github__create_issue
    TST-->>模型: 返回 tool_reference（激活工具定义）
    模型->>MCP客户端: 调用 mcp__github__create_issue(参数)
    MCP客户端->>MCP客户端: checkPermissions → passthrough\n检查 allowlist/denylist
    MCP客户端->>MCP服务器: JSON-RPC callTool 请求\n（stdio / HTTP）
    MCP服务器-->>MCP客户端: JSON-RPC 响应（工具结果）
    MCP客户端->>MCP客户端: formatMcpResult 解析响应
    MCP客户端-->>模型: 返回字符串结果
    模型->>模型: renderToolResultMessage UI 展示
```

### 三、核心实现走读

#### 3.1 关键流程

**MCPTool 的"空实现 + 运行时覆盖"模式：**

`MCPTool` 在源码中是一个占位符（placeholder），`call()` 返回 `{ data: '' }`，`description()` 返回占位描述，`name` 是 `'mcp'`。真正的工具在 `mcpClient.ts` 中动态创建：

```typescript
// mcpClient.ts（概念性）
const dynamicTool = {
  ...MCPTool,  // 继承基础骨架
  name: `mcp__${serverName}__${toolName}`,
  description: async () => mcpToolDef.description,
  inputSchema: buildZodSchema(mcpToolDef.inputSchema),
  call: async (input) => {
    const result = await mcpServer.callTool(toolName, input)
    return { data: formatMcpResult(result) }
  }
}
```

**延迟加载（Deferred Tools）与 ToolSearchTool 协同：**

MCP 工具数量可能很大（一个 GitHub MCP 服务器有 30+ 工具），全部注入工具池会显著增加每次 API 调用的提示词 token 消耗。通过延迟加载机制，MCP 工具在未被引用时以 `isDeferredTool()` 形式存在（只有名称，无完整描述）。模型需要特定工具时，先调用 `ToolSearchTool` 搜索并激活，然后使用完整的工具定义。

**ListMcpResourcesTool 的连接保障：**

调用 `ensureConnectedClient(serverName)` 而非直接假设连接存在，处理 MCP 服务器可能断开重连的情况。若服务器未连接，尝试重新连接；若连接失败，返回明确的错误信息而非静默失败。

#### 3.2 重要源码片段

**MCPTool 基础骨架（`src/tools/MCPTool/MCPTool.ts`）**

```typescript
export const MCPTool = buildTool({
  isMcp: true,
  isOpenWorld() { return false },  // 实例化后由具体工具覆盖
  name: 'mcp',                     // 运行时被覆盖为实际工具名
  maxResultSizeChars: 100_000,
  // passthrough 策略：权限由 mcpClient.ts 层处理
  async checkPermissions(): Promise<PermissionResult> {
    return { behavior: 'passthrough', message: 'MCPTool requires permission.' }
  },
  // 允许任意 MCP 自定义参数（passthrough schema）
  get inputSchema(): InputSchema { return inputSchema() },  // z.object({}).passthrough()
  async call() { return { data: '' } },  // 实例化后由具体调用逻辑覆盖
} satisfies ToolDef<InputSchema, Output>)
```

**ListMcpResourcesTool 资源列举（`src/tools/ListMcpResourcesTool/ListMcpResourcesTool.ts`）**

```typescript
export const ListMcpResourcesTool = buildTool({
  isConcurrencySafe() { return true },
  isReadOnly() { return true },
  shouldDefer: true,
  async call({ server }, { getAppState }) {
    // 支持按服务器名过滤
    const clients = server
      ? [getAppState().mcp.clients.find(c => c.name === server)].filter(Boolean)
      : getAppState().mcp.clients.filter(c => c.type === 'connected')

    const allResources = await Promise.allSettled(
      clients.map(async client => {
        await ensureConnectedClient(client.name)
        return fetchResourcesForClient(client.name)
      })
    )
    // 聚合各服务器资源，每项附加 server 字段
    return { data: allResources.flatMap(r => r.status === 'fulfilled' ? r.value : []) }
  }
})
```

**MCP 工具名解析（`src/tools/ToolSearchTool/ToolSearchTool.ts`）**

```typescript
// MCP 工具名解析：mcp__server__action → { parts: ['server', 'action'], isMcp: true }
function parseToolName(name: string) {
  if (name.startsWith('mcp__')) {
    const withoutPrefix = name.replace(/^mcp__/, '').toLowerCase()
    const parts = withoutPrefix.split('__').flatMap(p => p.split('_'))
    return { parts: parts.filter(Boolean), full: withoutPrefix, isMcp: true }
  }
  // 普通工具的 CamelCase 解析...
}
```

#### 3.3 设计模式分析

**代理模式（Proxy）**

MCPTool 是 MCP 服务器工具的代理——它拦截工具调用，将其转发给外部 MCP 服务器，将响应包装后返回给调用者，调用者（模型）感知不到底层是本地工具还是远程 MCP 工具。

**模板方法模式（Template Method）**

MCPTool 定义了执行骨架（权限 passthrough、输出截断、UI 渲染），各字段（name、description、call）由 `mcpClient.ts` 在运行时填充，形成完整工具实例。

**注册表模式（Registry）**

MCP 服务器连接时，将动态工具注册到 `AppState.mcp` 中；工具池装配时（`assembleToolPool()`）从注册表读取 MCP 工具列表。注册表提供工具的统一存储和检索，避免了硬编码工具集合。

### 四、高频面试 Q&A

#### 设计决策题

**Q1：为什么 MCP 工具使用 passthrough 权限而不是标准权限检查？**

A：MCP 工具的权限由两层机制共同保障，不需要 `checkPermissions()` 做工具级权限检查。第一层是 `mcpClient.ts` 在调用 MCP 服务器前检查用户的 allowlist（`alwaysAllowRules`）和 denylist（`alwaysDenyRules`），根据服务器名和工具名决定是否需要用户确认；第二层是工具调用记录（`shouldDefer: true`）要求用户批准高风险操作。passthrough 策略意味着"我不检查，但上一层已经检查过"，避免了双重权限检查造成的用户体验摩擦。

**Q2：为什么 MCP 工具名采用 `mcp__{server}__{tool}` 格式而非其他格式？**

A：这个命名约定解决了命名空间冲突和来源追溯两个问题。`mcp__` 前缀使 ToolSearchTool 能快速识别 MCP 工具（`name.startsWith('mcp__')`），双下划线分隔符支持服务器名和工具名本身包含单下划线（如 `mcp__github__create_pull_request`），不与内置工具命名（如 `FileReadTool`、`BashTool`）冲突。模型和用户都能从工具名直观理解工具的来源（哪个 MCP 服务器）和功能。

#### 原理分析题

**Q3：延迟加载（Deferred Tools）机制是如何工作的？**

A：延迟工具在工具池中以轻量形式存在——只有名称（`name`），没有完整的 `description`、`inputSchema`、`call` 等实现。`isDeferredTool(tool)` 检查工具是否处于延迟状态（`tool.isDeferred === true`）。当模型需要使用特定工具时，先调用 `ToolSearchTool`（使用 `select:toolName` 或关键词搜索），ToolSearchTool 在 `mapToolResultToToolResultBlockParam()` 中返回 `tool_reference` 内容块；API 服务器端看到 `tool_reference` 后，将对应工具的完整定义注入到模型的可用工具上下文中，模型随后可以正常调用该工具。整个过程对模型透明，降低了大型 MCP 集成场景的 token 消耗。

**Q4：ReadMcpResourceTool 和 FileReadTool 的读取有什么本质区别？**

A：两者的读取对象和协议完全不同。FileReadTool 通过文件系统 API 读取本地磁盘文件，操作同步（或异步文件 I/O），资源是本地的。ReadMcpResourceTool 通过 MCP 协议向远程服务器请求资源，资源由 MCP 服务器管理（可能是数据库记录、API 响应、内存中的数据结构等），通过 URI 寻址（格式如 `github://repos/owner/repo/issues`）。MCP 资源的语义由服务器定义，Claude Code 对资源内容格式无预设，只负责转发请求和显示响应。

**Q5：McpAuthTool 的 OAuth 流程如何在命令行环境中工作？**

A：Claude Code 作为 CLI 工具，通过 "Device Authorization Grant" 或 "Authorization Code with PKCE" 等适合命令行的 OAuth 流程：显示授权 URL → 用户在浏览器中打开 → 完成授权 → 服务器重定向到本地 callback（`http://localhost:{port}`）→ McpAuthTool 在本地启动临时 HTTP 服务器监听 callback → 提取 authorization code → 通过 MCP 服务器换取 access token → 存储 token 供后续调用使用。整个流程通过 `McpAuthTool` 的 `call()` 实现，对用户显示进度提示，失败时给出明确错误信息。

#### 权衡与优化题

**Q6：ToolSearchTool 的评分算法如何权衡精确匹配和语义相关性？**

A：评分权重设计体现了对工具名称结构的信任优先级。工具名精确部分匹配得分最高（MCP 工具 12 分，内置工具 10 分），因为工具名是开发者有意设计的，高度信息密集；子字符串匹配次之（MCP 6 分，内置 5 分）；`searchHint`（策划的能力短语，信号质量高于提示词）得 4 分；工具完整名的子字符串匹配 3 分；提示词（描述）中的词边界匹配最低（2 分），因为描述文本可能包含噪声词。支持 `+term` 强制包含语法，确保特定服务器或功能词必须出现。这种加权设计在实际测试中对 `slack send` → `mcp__slack__send_message` 等典型查询表现良好。

**Q7：MCP 服务器断开重连时，已注册的动态工具如何处理？**

A：通过 `AppState.mcp.clients` 中的客户端状态管理。断开的服务器状态变为 `pending`（重连中）或 `disconnected`（永久断开）。已注册的动态工具仍然存在于工具池中，但 `call()` 会先调用 `ensureConnectedClient()` 检查连接，失败时返回明确错误（"MCP server disconnected"），而非崩溃。ToolSearchTool 在搜索无结果时，会返回 `pending_mcp_servers` 字段提示哪些服务器正在重连，引导模型稍后重试。

#### 实战应用题

**Q8：如何在 Claude Code 中配置和使用自定义 MCP 服务器？**

A：在 Claude Code 配置文件（`~/.claude/settings.json` 或项目级 `.claude/settings.json`）中添加 MCP 服务器配置：`{ "mcpServers": { "my-server": { "command": "node", "args": ["path/to/server.js"] } } }`。Claude Code 启动时自动连接配置的 MCP 服务器，工具以 `mcp__my-server__tool-name` 形式出现在工具池中（延迟加载）。首次使用时，模型会自动调用 ToolSearchTool 激活所需工具。如果服务器需要认证，McpAuthTool 会引导完成 OAuth 流程。

**Q9：如何排查 MCP 工具调用失败的问题？**

A：诊断步骤：首先检查 MCP 服务器是否正常运行（Claude Code 启动日志中应有连接成功信息）；其次调用 `ListMcpResourcesTool` 验证服务器是否正确连接并暴露资源；再用 ToolSearchTool 的 `select:mcp__server__tool` 语法检查工具是否可发现；若工具可找到但调用失败，查看 stderr 中的 MCP 协议错误（通常是参数格式错误或服务器端业务逻辑错误）；若是认证问题，使用 McpAuthTool 重新完成认证流程。MCP 协议使用 JSON-RPC，错误响应有标准的 `code` 和 `message` 字段，便于定位问题根源。

---
> **版权声明**：源码版权归 [Anthropic](https://www.anthropic.com) 所有，本文档基于 Claude Code v2.1.88 source map 还原版本分析，仅供学习研究使用。文档内容采用 [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) 协议。

---

## 9.3　搜索与信息类工具

### 一、模块概述

搜索与信息类工具是 Claude Code 获取外部信息的渠道，分为三类来源：

- **WebFetchTool** — 抓取网页内容，转换为 Markdown，再用 prompt 提炼关键信息（二次 LLM 处理）
- **WebSearchTool** — 调用 Anthropic 的 Beta Web Search API，返回搜索结果集合
- **LSPTool** — 通过 Language Server Protocol（LSP）查询代码语义信息（类型、引用、符号等）
- **ToolSearchTool** — 在延迟加载工具池中按关键词或精确名称搜索并激活工具

这四个工具均为只读工具（`isReadOnly()` 返回 `true`），并发安全（`isConcurrencySafe()` 返回 `true`）。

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
    Q[需要搜索/获取信息]:::c1 --> A{信息来源类型?}:::c2
    A -- 本地代码库 --> B{已知文件名/路径模式?}:::c3
    B -- 是 --> C[Glob\n按文件名模式匹配]:::c4
    B -- 否 --> D{需要语义理解\n代码结构?}:::c5
    D -- 是 --> E[LSPTool\ngoto_definition / find_references\n语义级精确查询]:::c1
    D -- 否 --> F[GrepTool\n正则文本搜索\n快速候选定位]:::c2
    A -- 外部网络 --> G{已知目标 URL?}:::c3
    G -- 是 --> H[WebFetchTool\n抓取页面内容\n二阶 LLM 提炼]:::c4
    G -- 否 --> I[WebSearchTool\n搜索返回标题+链接\n再用 WebFetch 深入]:::c5
    A -- 工具发现 --> J{精确工具名?}:::c1
    J -- 是 --> K[ToolSearchTool\nselect:toolName 精确激活]:::c2
    J -- 否 --> L[ToolSearchTool\n关键词评分搜索\n激活延迟加载工具]:::c3



```

### 二、架构设计

#### 2.1 核心类/接口/函数

**`WebFetchTool`** — 网页内容抓取工具

接收 `{ url, prompt }` 输入，先通过 `getURLMarkdownContent()` 将网页转为 Markdown，再调用 LLM（`applyPromptToMarkdown()`）根据用户 `prompt` 提炼关键内容，返回处理后的文本。`isPreapprovedHost()` 检查域名白名单（如 `docs.anthropic.com`），预批准的域名无需用户确认。

**`WebSearchTool`** — Web 搜索工具

调用 `@anthropic-ai/sdk` 的 Beta Web Search API（`BetaWebSearchTool20250305`），支持 `allowed_domains`/`blocked_domains` 过滤。底层通过 `queryModelWithStreaming()` 实现——将搜索请求包装为对话，让模型使用 `web_search_20250305` 内置工具执行搜索，提取工具结果块返回。搜索结果为 `{ title, url }` 数组（标题 + 链接），不含内容摘要。

**`LSPTool`** — 语言服务器协议工具

支持 8 种操作：`goto_definition`（跳转到定义）、`find_references`（查找引用）、`hover`（悬停信息）、`document_symbols`（文档符号）、`workspace_symbols`（工作区符号）、`prepare_call_hierarchy`（调用层次准备）、`incoming_calls`/`outgoing_calls`（调用图）。通过 `getLspServerManager()` 与 TypeScript 语言服务器通信，获取精确的代码语义信息。

**`ToolSearchTool`** — 工具搜索激活器

支持 `select:toolName` 精确选择和关键词搜索两种模式，对 MCP 工具名（`mcp__server__action`）和内置工具名（`CamelCase`）做分别解析。返回 `tool_reference` 内容块，触发 API 服务器端工具激活。

#### 2.2 模块依赖关系图

```
WebFetchTool                    WebSearchTool
    │                               │
    ├─ utils/format.js              ├─ services/api/claude.js
    │  (formatFileSize)             │  queryModelWithStreaming()
    ├─ ./utils.js                   ├─ @anthropic-ai/sdk
    │  (getURLMarkdownContent,      │  BetaWebSearchTool20250305
    │   applyPromptToMarkdown,      └─ utils/model/model.js
    │   isPreapprovedUrl)               getSmallFastModel()
    └─ ./preapproved.js
       (isPreapprovedHost)

LSPTool                         ToolSearchTool
    │                               │
    ├─ services/lsp/manager.js      ├─ lodash-es/memoize
    │  getLspServerManager()        │  getToolDescriptionMemoized
    ├─ services/lsp/                ├─ Tool.js
    │  waitForInitialization()      │  findToolByName
    ├─ vscode-languageserver-types  └─ utils/stringUtils.js
    │  (LSP 类型定义)                   escapeRegExp
    └─ ./formatters.js              (详见文档1/MCP类工具文档)
       (格式化各 LSP 结果)
```

#### 2.3 关键数据流

**WebFetchTool 二阶处理流程：**

```
输入: { url: "https://docs.example.com/api", prompt: "列出所有 API 端点" }
    ↓
权限检查: isPreapprovedHost(hostname)?
    ├─ 预批准域名 → 直接通过
    └─ 其他域名 → getRuleByContentsForTool() 查 allowlist
    ↓
第一阶段: getURLMarkdownContent(url)
    ├─ HTTP GET 请求抓取原始 HTML
    ├─ HTML → Markdown 转换（移除导航/广告等噪音）
    └─ 截断至 MAX_MARKDOWN_LENGTH（防止超大内容）
    ↓
第二阶段: applyPromptToMarkdown(markdown, prompt)
    ├─ 调用 LLM（小模型，如 Haiku）
    ├─ system: "从以下 Markdown 内容中回答用户问题"
    └─ user: markdown + "\n\n" + prompt
    ↓
输出: { result, bytes, code, codeText, durationMs, url }
```

**LSPTool 语义查询流程：**

```
输入: { operation: "goto_definition", file_path, line, column }
    ↓
validateInput()
    ├─ 文件大小检查 (< 10MB)
    ├─ 文件存在检查
    └─ LSP 服务器连接检查
    ↓
waitForInitialization() → 确保 LSP 服务器就绪
    ↓
lspManager.gotoDefinition(fileUri, { line, character: column })
    ↓
格式化结果: formatGoToDefinitionResult(result)
    → "Definition at file:path:line:column"
    ↓
输出: 人类可读的位置字符串
```

### 三、核心实现走读

#### 3.1 关键流程

**WebFetchTool 的权限分层：**

权限检查首先调用 `isPreapprovedUrl(url)` 检查完整 URL 是否在白名单（如 `https://docs.anthropic.com/**`）；若不在则检查 `isPreapprovedHost(hostname)` 检查域名是否预批准；最后 `getRuleByContentsForTool()` 检查用户手动添加的 allowlist 规则。预批准的域名是 Anthropic 维护的可信域名列表，减少了对常用文档站点的重复授权摩擦。

**WebSearchTool 的"委托给模型执行搜索"模式：**

WebSearchTool 不直接调用搜索 API，而是构造一个对话，让一个小模型（`getSmallFastModel()`）使用 Anthropic 的内置 `web_search_20250305` 工具执行搜索。这个设计使 Claude Code 复用了 Anthropic 模型原生的搜索能力，同时支持 `allowed_domains`/`blocked_domains` 过滤（作为搜索指令的一部分传给模型）。搜索结果从模型响应的 `tool_result` 块中提取。

**LSPTool 的等待初始化机制：**

LSP 服务器（如 TypeScript Language Server）启动需要时间索引代码库。`waitForInitialization()` 在查询前等待 LSP 服务器完成初始化（通过 `initialized` 通知检测），最多等待一定超时时间（避免无限等待）。若初始化超时，`validateInput()` 返回友好错误提示，建议用户稍后重试。

#### 3.2 重要源码片段

**WebFetchTool 权限检查（`src/tools/WebFetchTool/WebFetchTool.ts`）**

```typescript
// 从 URL 提取域名作为权限规则匹配内容
function webFetchToolInputToPermissionRuleContent(input) {
  try {
    const parsedInput = WebFetchTool.inputSchema.safeParse(input)
    if (!parsedInput.success) return `input:${input.toString()}`
    const { url } = parsedInput.data
    const hostname = new URL(url).hostname
    return `domain:${hostname}`  // 规则格式：domain:docs.anthropic.com
  } catch {
    return `input:${input.toString()}`
  }
}
```

**WebSearchTool 输入模式（`src/tools/WebSearchTool/WebSearchTool.ts`）**

```typescript
const inputSchema = lazySchema(() =>
  z.strictObject({
    query: z.string().min(2).describe('The search query to use'),
    // 域名过滤：只返回这些域名的结果
    allowed_domains: z.array(z.string()).optional(),
    // 域名排除：不返回这些域名的结果
    blocked_domains: z.array(z.string()).optional(),
  })
)
```

**LSPTool 最大文件大小限制（`src/tools/LSPTool/LSPTool.ts`）**

```typescript
// 10MB 限制：防止超大文件导致 LSP 服务器 OOM
const MAX_LSP_FILE_SIZE_BYTES = 10_000_000

// validateInput 中的检查
const fileStats = await fs.stat(absolutePath)
if (fileStats.size > MAX_LSP_FILE_SIZE_BYTES) {
  return {
    result: false,
    message: `File too large for LSP analysis (${formatFileSize(fileStats.size)})`,
  }
}
```

**ToolSearchTool MCP 工具评分（`src/tools/ToolSearchTool/ToolSearchTool.ts`）**

```typescript
// MCP 工具名称部分精确匹配权重更高（12 vs 内置工具 10）
// MCP 服务器名称是高度信息密集的标识符
if (parsed.parts.includes(term)) {
  score += parsed.isMcp ? 12 : 10
} else if (parsed.parts.some(part => part.includes(term))) {
  score += parsed.isMcp ? 6 : 5
}
// searchHint（策划能力短语）权重 4，高于描述文本（2）
if (hintNormalized && pattern.test(hintNormalized)) { score += 4 }
if (pattern.test(descNormalized)) { score += 2 }
```

#### 3.3 设计模式分析

**中介者模式（Mediator）**

WebSearchTool 是模型搜索能力的中介——它不直接调用搜索 API，而是构造小模型调用，让模型"中间人"执行搜索。这种中介模式使 Claude Code 能复用 Anthropic 模型的原生能力（内置工具），无需维护独立的搜索 API 客户端。

**代理与缓存组合（Proxy + Cache）**

ToolSearchTool 中 `getToolDescriptionMemoized` 是 `memoize()` 缓存装饰的工具描述获取函数，每个工具名只需调用一次 `tool.prompt()` 方法。同时通过 `maybeInvalidateCache()` 在延迟工具集合变化时自动失效缓存，确保缓存一致性。

**适配器模式（Adapter）**

LSPTool 将 LSP 协议（面向编辑器的 JSON-RPC 协议）适配为 AI 工具接口。LSP 使用 URI（`file:///path/to/file`）而 Claude Code 用文件路径；LSP 使用 0-based 行列号而用户通常用 1-based；LSP 响应是 `Location`/`LocationLink` 对象而工具返回人类可读字符串。`formatters.ts` 处理了所有这些适配转换。

### 四、高频面试 Q&A

#### 设计决策题

**Q1：WebFetchTool 为什么要做两阶段处理（先抓取再用 LLM 提炼）？**

A：直接返回原始 Markdown 存在两个问题。第一，原始 Markdown 可能很长（文档页面通常 5000-50000 字），大量 token 消耗在与任务无关的内容（导航、页脚、侧边栏、代码示例等）上。第二，模型在上下文中处理大量原始内容效率低于针对性 prompt 提炼。用小模型（如 Haiku）提炼的原因是：提炼任务（"从文档中提取 X"）相对简单，不需要最强的推理能力，Haiku 成本低 3 倍。代价是额外的 API 调用延迟（约 0.5-2 秒），但通常值得。

**Q2：LSPTool 支持 `find_references` 等操作，但 GrepTool 也能做类似搜索，两者的定位差异是什么？**

A：两者解决不同问题。GrepTool 是文本级搜索（基于正则）：快速但不理解代码语义，会返回注释中的字符串匹配、变量名子串匹配等假阳性。LSPTool 是语义级搜索：通过类型系统理解代码，`find_references` 只返回真正引用了特定符号的位置（考虑作用域、类型推断），不会误报。LSPTool 的代价是需要 LSP 服务器初始化（可能需要几秒）和较高的计算资源（类型检查）。最佳实践是：先用 GrepTool 快速定位候选文件，再用 LSPTool 获取精确语义信息。

#### 原理分析题

**Q3：WebSearchTool 如何通过"委托给小模型"实现搜索？**

A：WebSearchTool 的 `call()` 方法调用 `queryModelWithStreaming()`，向小模型（`getSmallFastModel()`，通常是 Haiku）发送一个对话请求，工具列表只包含 `BetaWebSearchTool20250305`（Anthropic SDK 提供的内置搜索工具）。对话内容是用户的搜索查询加上域名过滤指令。小模型收到请求后自动使用 `web_search_20250305` 工具执行搜索，将结果作为 `tool_result` 返回。WebSearchTool 解析模型响应，从 `web_search_results` 内容块中提取 `{ title, url }` 列表返回给主模型。整个过程对主模型透明，它只看到搜索结果列表。

**Q4：LSPTool 的 8 种操作中，`prepare_call_hierarchy` + `incoming_calls` + `outgoing_calls` 的组合用法是什么？**

A：这是调用图分析的三步流程。`prepare_call_hierarchy` 首先获取指定位置符号的 `CallHierarchyItem`（包含符号名、文件路径、范围）；然后 `incoming_calls` 返回调用此符号的所有上层调用者（谁调用了这个函数？）；`outgoing_calls` 返回此符号调用的所有下层被调用者（这个函数调用了哪些其他函数？）。组合使用可以构建完整的调用链分析：追踪某个关键函数的调用路径，理解代码流程，定位性能瓶颈或安全漏洞的传播路径。

**Q5：ToolSearchTool 的 `select:` 前缀语法有什么特殊处理？**

A：`select:` 前缀是精确选择模式，比关键词搜索更可靠。支持逗号分隔的多工具选择（`select:ToolA,ToolB,ToolC`）。查找逻辑：先在延迟工具列表（deferred tools）中查找，若找到则直接返回；若在延迟列表中找不到，再在完整工具池（包括已激活工具）中查找——若工具已经激活，"选择"它是幂等的无操作，让模型继续而不需要重试。若工具完全不存在，返回空结果并记录调试日志。这种"延迟优先，完整工具兜底"的策略减少了重试链。

#### 权衡与优化题

**Q6：ToolSearchTool 的描述缓存如何平衡命中率和新鲜度？**

A：缓存键是工具名称，通过 `memoize()` 对 `tool.prompt()` 结果缓存（`tool.prompt()` 是异步的，可能有延迟）。`maybeInvalidateCache()` 通过比较延迟工具集合的哈希值（所有工具名排序后 join）来检测集合变化，变化时全量清除缓存。这是"保守失效"策略——任何工具变化都清除所有缓存，而非精确失效单个工具。代价是集合变化后的首次搜索需要重新获取描述；收益是实现简单，不会出现陈旧缓存导致搜索结果不准确的问题。

**Q7：WebFetchTool 的 `MAX_MARKDOWN_LENGTH` 截断发生在什么阶段？**

A：截断在第一阶段（HTML → Markdown 转换后，LLM 提炼前）进行，避免向 LLM 传递超长内容。这是必要的：某些技术文档页面 Markdown 后可能有 100,000+ 字符，若全部传给 LLM（即使是 Haiku）会产生极高的 token 成本，且超过上下文窗口限制。截断策略是取前 `MAX_MARKDOWN_LENGTH` 字符（保留文档开头，因为通常最重要的内容在前面）。副作用是长文档的后半部分内容可能丢失，若 `prompt` 关心的信息在截断区域后，WebFetchTool 会给出不完整的答案。这是必要的性能权衡。

#### 实战应用题

**Q8：如何用 LSPTool 定位复杂 TypeScript 项目中某函数的所有调用者？**

A：标准流程：先用 GrepTool 在工作区中搜索函数名，找到一个定义位置（文件 + 行号）；然后调用 LSPTool 的 `prepare_call_hierarchy` 操作，传入文件路径和行列号，获取该符号的 `CallHierarchyItem`；再调用 `incoming_calls` 操作，传入上一步得到的 item，获取所有调用者列表；最后遍历调用者列表，若需要深层追踪，对每个调用者继续执行 `incoming_calls`，构建完整调用树。注意：LSP 分析需要项目已完成 TypeScript 初始化（`tsconfig.json` 存在），对大型项目可能需要等待 `waitForInitialization()` 超时。

**Q9：WebSearchTool 和 WebFetchTool 的协同使用模式是什么？**

A：两者互补：WebSearchTool 返回搜索结果列表（标题 + URL），不含内容摘要；WebFetchTool 抓取具体页面内容并提炼。典型协同工作流：先用 WebSearchTool 搜索"TypeScript 类型守卫最佳实践"，获取 5-10 个相关链接；从中选择最权威的 2-3 个（如官方文档、知名博客）；再用 WebFetchTool 分别抓取并提炼，prompt 指定"提取类型守卫语法示例和使用规则"；最后综合多源信息生成最终答案。这比直接用 WebFetchTool 盲目抓取更高效，也比只看标题列表更深入。

---
> **版权声明**：源码版权归 [Anthropic](https://www.anthropic.com) 所有，本文档基于 Claude Code v2.1.88 source map 还原版本分析，仅供学习研究使用。文档内容采用 [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) 协议。

---

## 9.4　会话控制类工具

### 一、模块概述

会话控制类工具是 Claude Code 中影响"AI 行为方式"而非"AI 做什么"的元工具。它们不处理具体业务逻辑，而是控制会话状态、权限模式和用户交互：

- **EnterPlanModeTool / ExitPlanModeTool** — 切换计划模式（只读探索）与执行模式（允许写入），形成"先计划后执行"的双阶段工作流
- **EnterWorktreeTool / ExitWorktreeTool** — 创建/销毁 git worktree，使 AI 在隔离的代码副本中工作，主分支不受影响
- **AskUserQuestionTool** — 结构化多选题交互，允许 AI 在关键决策点向用户征求意见（而非单纯自主决策）
- **SleepTool** — 在工作流中插入等待，适用于轮询检查、速率限制等场景

这类工具的共同特征是 `shouldDefer: true`（需要用户确认）和 `isReadOnly()` 为 `true`（不直接修改代码）。

### 二、架构设计

#### 2.1 核心类/接口/函数

**`EnterPlanModeTool`** — 进入计划模式工具

调用 `handlePlanModeTransition()` 记录模式转换分析事件，调用 `prepareContextForPlanMode()` 更新权限上下文（设为只读），通过 `applyPermissionUpdate()` 将模式持久化到会话。`isEnabled()` 检查：当 `--channels` 参数激活时禁用（计划模式需要终端交互，channels 模式下不可用）。

**`EnterWorktreeTool`** — 进入 worktree 工具

接收可选的 `name`（worktree 名称，格式为 `slug/slug`，仅允许字母/数字/点/下划线/连字符）。调用 `createWorktreeForSession()` 创建 git worktree，调用 `setCwd()` 将工作目录切换到 worktree 路径，调用 `setOriginalCwd()` 记录原始目录以便 ExitWorktree 恢复。同时清除系统提示词缓存（`clearSystemPromptSections`）和记忆文件缓存（`clearMemoryFileCaches`）。

**`AskUserQuestionTool`** — 结构化问题工具

接收 1-10 个问题的数组，每个问题包含 `question`（问题文本）、`header`（芯片标签，最多固定字符数）、`options`（2-4 个选项，每选项含 `label`/`description`/`preview`）、`multiSelect`（是否多选）。Zod 约束验证问题唯一性（所有问题文本不重复）和选项唯一性（每题内选项不重复）。

**`SleepTool`** — 等待工具

仅在提示词层（`prompt.ts`）有定义，功能是让 AI 等待一段时间（毫秒），配合轮询、速率限制等场景使用。

#### 2.2 模块依赖关系图

```
EnterPlanModeTool              ExitPlanModeTool
    │                              │
    ├─ bootstrap/state.js          ├─ bootstrap/state.js
    │  handlePlanModeTransition    │  (同样处理模式转换)
    ├─ utils/permissions/          └─ utils/permissions/
    │  applyPermissionUpdate()         applyPermissionUpdate()
    │  prepareContextForPlanMode()
    └─ utils/planModeV2.js
       isPlanModeInterviewPhaseEnabled()

EnterWorktreeTool              ExitWorktreeTool
    │                              │
    ├─ utils/worktree.ts            ├─ utils/worktree.ts
    │  createWorktreeForSession     │  removeWorktree / getWorktreeSession
    ├─ utils/Shell.ts               ├─ utils/Shell.ts
    │  setCwd()                     │  setCwd()（恢复原始目录）
    ├─ bootstrap/state.js           └─ utils/sessionStorage.ts
    │  setOriginalCwd()                clearWorktreeState()
    └─ utils/sessionStorage.ts
       saveWorktreeState()

AskUserQuestionTool
    ├─ bootstrap/state.js
    │  getQuestionPreviewFormat()
    ├─ ink.js（React TUI 渲染）
    └─ components/MessageResponse.js
```

#### 2.3 关键数据流

**计划模式状态转换图：**

```
初始状态: mode = 'auto' / 'default'
    │
    ├─ AI 调用 EnterPlanModeTool
    │   └─ applyPermissionUpdate({ type: 'setMode', mode: 'plan', destination: 'session' })
    │       → toolPermissionContext.mode = 'plan'
    │       → FileWrite/FileEdit 等写操作返回 'denied'
    │
    ├─ [Plan Mode] AI 只能执行只读操作（File/Read/Glob/Grep/Bash 只读命令）
    │
    └─ AI 调用 ExitPlanModeTool（携带计划内容）
        └─ 用户审查计划 → 批准 / 拒绝
            ├─ 批准: mode = 'auto'，AI 开始执行写入操作
            └─ 拒绝: 保持 plan mode，AI 修改计划后再次提交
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
    INIT([会话启动\nmode = auto]:::c1) --> ACTIVE[执行模式\nauto/default\n允许读写操作]:::c2
    ACTIVE -- AI 调用 EnterPlanModeTool --> PLAN[计划模式\nmode = plan\n只读约束]:::c3
    PLAN -- AI 探索代码库\nGlob/Grep/FileRead --> PLAN
    PLAN -- AI 调用 AskUserQuestionTool --> PAUSE[等待用户选择\n关键决策检查点]:::c4
    PAUSE -- 用户回答 --> PLAN
    PLAN -- AI 调用 ExitPlanModeTool\n提交计划 --> REVIEW[用户审查计划\nshouldDefer 确认]:::c5
    REVIEW -- 拒绝 --> PLAN
    REVIEW -- 批准 --> ACTIVE
    ACTIVE -- AI 调用 EnterWorktreeTool --> WORKTREE[Worktree 模式\n隔离工作目录\n主分支不受影响]:::c1
    WORKTREE -- AI 在 worktree 中工作 --> WORKTREE
    WORKTREE -- AI 调用 ExitWorktreeTool --> ACTIVE
    ACTIVE -- AI 调用 SleepTool --> SLEEP[等待中\n轮询/速率限制]:::c2
    SLEEP -- 等待完成 --> ACTIVE



```

**EnterWorktreeTool 工作目录切换：**

```
原始 cwd: /home/user/project
    ↓
EnterWorktreeTool.call({ name: 'feature/my-fix' })
    ├─ findCanonicalGitRoot() → /home/user/project
    ├─ createWorktreeForSession('feature/my-fix')
    │   → git worktree add /tmp/claude-worktrees/feature-my-fix main
    │   → 返回 { worktreePath, worktreeBranch }
    ├─ setOriginalCwd(/home/user/project)  ← 保存原始目录
    ├─ setCwd(/tmp/claude-worktrees/feature-my-fix)  ← 切换工作目录
    ├─ clearSystemPromptSections()  ← 清除缓存的系统提示
    └─ saveWorktreeState(sessionId, worktreeInfo)  ← 持久化状态

[AI 在 worktree 中工作，不影响主分支]

ExitWorktreeTool.call()
    ├─ getCurrentWorktreeSession() → 获取当前 worktree 信息
    ├─ setCwd(originalCwd)  ← 恢复原始目录
    └─ removeWorktree(worktreePath)  ← 删除临时 worktree
```

### 三、核心实现走读

#### 3.1 关键流程

**计划模式的指令差异：**

`EnterPlanModeTool` 的 `mapToolResultToToolResultBlockParam()` 根据 `isPlanModeInterviewPhaseEnabled()` 返回不同的指令文本：

- 标准计划模式：包含 5 步工作流（探索代码库 → 识别模式 → 考虑方案 → 设计策略 → ExitPlanMode 提交）
- 面试阶段计划模式（V2）：更精简的指令，加入"除计划文件外不写入任何文件"的强约束

**AskUserQuestionTool 的 React 渲染：**

这是 Claude Code 中少数使用 React 组件的工具之一（`AskUserQuestionTool.tsx` 而非 `.ts`）。工具调用后，`renderToolUseMessage()` 返回 React 组件，在 Ink（终端 React 渲染库）中渲染交互式多选界面：
- 显示每个问题的 `header` 芯片
- 展示 `options` 列表（支持键盘导航）
- 若 option 有 `preview` 字段，在选中时显示预览内容（代码片段、设计稿等）
- `multiSelect` 模式允许用户选择多个选项后一次性提交

**worktree 名称的严格验证：**

`EnterWorktreeTool` 的输入模式对 `name` 字段使用 `z.string().superRefine()` 自定义验证：调用 `validateWorktreeSlug(s)`，该函数检查每个 `/` 分隔的段只包含 `[a-zA-Z0-9._-]`，总长度不超过 64 字符。这防止了路径遍历攻击（如 `../../etc/passwd`）和 git 不允许的分支名字符。

#### 3.2 重要源码片段

**EnterPlanModeTool 计划模式激活（`src/tools/EnterPlanModeTool/EnterPlanModeTool.ts`）**

```typescript
async call(_input, context) {
  if (context.agentId) {
    // 计划模式只在主会话中有效，子代理不能切换计划模式
    throw new Error('EnterPlanMode tool cannot be used in agent contexts')
  }
  const appState = context.getAppState()
  handlePlanModeTransition(appState.toolPermissionContext.mode, 'plan')

  // 不可变更新 appState，切换权限上下文到计划模式（只读）
  context.setAppState(prev => ({
    ...prev,
    toolPermissionContext: applyPermissionUpdate(
      prepareContextForPlanMode(prev.toolPermissionContext),
      { type: 'setMode', mode: 'plan', destination: 'session' },
    ),
  }))
  return { data: { message: 'Entered plan mode...' } }
}
```

**EnterWorktreeTool 工作目录切换（`src/tools/EnterWorktreeTool/EnterWorktreeTool.ts`）**

```typescript
// 保存原始目录，切换到 worktree，清除缓存
const { worktreePath, worktreeBranch } = await createWorktreeForSession(name)
setOriginalCwd(getCwd())  // 保存当前目录供退出时恢复
setCwd(worktreePath)      // 切换工作目录（影响所有后续 Bash/File 操作）
clearSystemPromptSections()  // 重置系统提示（worktree 中可能有不同的 CLAUDE.md）
clearMemoryFileCaches()      // 重置记忆文件缓存
await saveWorktreeState(getSessionId(), { worktreePath, worktreeBranch })
```

**AskUserQuestionTool 问题唯一性验证（`src/tools/AskUserQuestionTool/AskUserQuestionTool.tsx`）**

```typescript
const UNIQUENESS_REFINE = {
  check: (data) => {
    // 所有问题文本不重复
    const questions = data.questions.map(q => q.question)
    if (questions.length !== new Set(questions).size) return false
    // 每个问题内的选项标签不重复
    for (const question of data.questions) {
      const labels = question.options.map(opt => opt.label)
      if (labels.length !== new Set(labels).size) return false
    }
    return true
  },
  message: 'Question texts must be unique, option labels must be unique within each question'
}
```

#### 3.3 设计模式分析

**状态机模式（State Machine）**

计划模式是一个简单的状态机：`default/auto` ↔ `plan`，通过 EnterPlanModeTool 和 ExitPlanModeTool 转换。每个状态对应不同的权限约束（计划模式只读），模式转换有明确的入口和出口。这确保了"先设计后执行"的工作流完整性。

**命令模式（Command）**

EnterWorktreeTool / ExitWorktreeTool 是可撤销命令的实现：Enter 执行"创建 worktree + 切换目录"，Exit 执行相应的"切换回原目录 + 删除 worktree"撤销操作。配对设计确保了状态的正确恢复。

**中断点模式（Checkpoint）**

AskUserQuestionTool 是工作流中的检查点（checkpoint）——在关键决策点暂停自主执行，收集人类意见后再继续。这平衡了 AI 效率（大部分时候自主执行）和人类控制（关键决策时介入）。

### 四、高频面试 Q&A

#### 设计决策题

**Q1：为什么计划模式（plan mode）要以工具调用方式触发，而不是通过系统提示词直接控制？**

A：工具调用方式有三个关键优势。第一，可审计性——工具调用产生可见的 `tool_use` 记录，用户能在 UI 中看到 AI 何时进入了计划模式，形成透明的状态变化历史；第二，可撤销性——ExitPlanModeTool 作为对称的退出工具，配合用户审查和批准流程，防止 AI 在未经用户确认的情况下自主退出只读约束；第三，条件控制——`isEnabled()` 可根据运行模式（如 `--channels` 参数）动态禁用工具，若通过系统提示词控制则无法在提示词层做条件判断。

**Q2：EnterWorktreeTool 为什么要清除系统提示词缓存和记忆文件缓存？**

A：工作目录（cwd）的变化直接影响 CLAUDE.md 记忆文件的发现路径。Claude Code 在项目根目录、父目录和 `~/.claude/` 中寻找 CLAUDE.md 文件，将其内容注入系统提示词。切换到 worktree 后，新的工作目录可能有不同的 CLAUDE.md（或没有 CLAUDE.md），若不清除缓存，系统提示词会保留切换前的记忆内容，导致 AI 在 worktree 中使用了来自主分支的错误上下文。`clearSystemPromptSections()` 和 `clearMemoryFileCaches()` 强制下次使用时从新目录重新加载。

#### 原理分析题

**Q3：AskUserQuestionTool 的 `preview` 字段如何在终端中渲染？**

A：`preview` 是选项聚焦时显示的预览内容（代码片段、设计稿、配置示例等）。`getQuestionPreviewFormat()` 从 bootstrap 状态读取当前渲染格式（可能是 Markdown 渲染或原始文本）。Ink 组件（React TUI 库）在终端中使用键盘导航，当用户选中某选项时，组件通过 `Box` 和 `Text` 在选项描述下方展开渲染 preview 内容。若 preview 包含代码块，使用语法高亮；若包含 ASCII 表格，保持格式。这为用户提供了在做决策前的可视化参考，特别适用于"展示两种 UI 布局方案让用户选择"的场景。

**Q4：ExitPlanModeTool 的用户批准流程是如何实现的？**

A：ExitPlanModeTool 的 `shouldDefer: true` 标志触发权限对话框（permission dialog），用户在对话框中看到 AI 提交的计划内容，可以选择"批准"或"拒绝"。批准时，主循环调用 `call()`，工具将权限上下文从 `plan` 模式恢复为 `auto`；拒绝时，工具结果包含拒绝信息，AI 收到后了解需要修改计划，继续在 plan mode 中工作。注意：在 `isPlanModeInterviewPhaseEnabled()` 时，Exit 流程还包含计划文件的审查，AI 需要将计划写入指定文件，用户审查文件内容后再批准。

**Q5：`SleepTool` 在实际工作流中有哪些应用场景？**

A：三类主要场景。第一，轮询等待：当 AI 触发了一个需要时间完成的操作（如 CI 构建），可用 Sleep 间隔固定时间后再检查状态，模拟轮询模式而非暴力循环（防止快速连续 API 调用）；第二，速率限制遵守：某些 API 有速率限制（如 GitHub API），连续调用多个接口时 Sleep 可以分散请求，避免 429 错误；第三，等待 external 变化生效：如 DNS 传播、缓存过期、数据库事务提交等需要等待时间的操作后使用。Sleep 的等待时间是 AI 根据场景判断的，不需要用户介入。

#### 权衡与优化题

**Q6：EnterWorktreeTool 的 worktree 隔离与 AgentTool 的 worktree 隔离有何区别？**

A：两者隔离层次不同。`AgentTool` 的 `isolation: 'worktree'` 为**子代理**创建临时 worktree，子代理工作完成后 worktree 自动删除，主会话工作目录不变；`EnterWorktreeTool` 为**当前会话**切换 worktree，主循环后续的所有操作（文件读写、Bash 命令）都在 worktree 中执行，直到 `ExitWorktreeTool` 调用。前者是透明的子任务隔离，后者是主会话级别的环境切换，影响范围更大，需要显式退出。使用 `EnterWorktreeTool` 时，用户对当前会话状态变化有更强的感知需求，因此它是需要用户确认的 `shouldDefer` 工具。

**Q7：AskUserQuestionTool 限制每个问题最多 4 个选项，这个设计有什么依据？**

A：认知负荷研究（米勒定律的变体）表明：人类在决策时处理 2-4 个并列选项最高效，超过 5-7 个选项会导致"选择悖论"（paradox of choice），用户陷入犹豫，决策时间指数增长，满意度反而下降。4 个选项的上限还有实际的 UI 原因：终端宽度有限，选项描述文本需要在合理行数内显示清楚，选项过多会导致滚动或截断。系统会自动在选项末尾添加"Other（其他）"选项，让用户可以输入自由文本，补充了有限选项无法覆盖的边界情况。

#### 实战应用题

**Q8：如何设计一个使用计划模式的完整工作流？**

A：最佳实践的双阶段工作流：第一阶段（探索与计划），AI 调用 EnterPlanModeTool 进入只读模式，使用 GrepTool/GlobTool/FileReadTool 深度理解代码库，调用 AskUserQuestionTool 确认关键设计决策（选择 A 方案还是 B 方案），综合信息生成详细实施计划，调用 ExitPlanModeTool 提交计划等待批准；第二阶段（执行），用户批准计划后，AI 在 `auto` 模式下逐步执行，使用 FileEditTool/FileWriteTool 实施变更，期间使用 BashTool 运行测试验证。若在执行过程中发现计划不可行，AI 可以再次调用 EnterPlanModeTool 回到计划模式修订方案。这种双阶段设计减少了"AI 一边修改一边犯错"的情况。

**Q9：EnterWorktreeTool 创建的 worktree 和主分支的代码如何合并？**

A：worktree 是 git worktree，内部是一个独立的 git 工作区（但共享同一个 `.git` 仓库）。AI 在 worktree 中的文件修改需要在 worktree 内 commit 才能保留（`BashTool` 执行 `git add && git commit`）。退出 worktree（`ExitWorktreeTool`）时，修改保留在 worktree 对应的分支上，不会自动合并到主分支。用户可以之后通过 `git merge` 或 `git rebase` 手动合并，或者 AI 在退出前就执行合并操作。`ExitWorktreeTool` 的 `call()` 会先通过 `hasWorktreeChanges()` 检查是否有未提交的修改，若有则在结果中警告用户，防止意外丢失工作。

---
> **版权声明**：源码版权归 [Anthropic](https://www.anthropic.com) 所有，本文档基于 Claude Code v2.1.88 source map 还原版本分析，仅供学习研究使用。文档内容采用 [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) 协议。

---

## 9.5　其他专用工具

### 一、模块概述

其他专用工具是 Claude Code 工具系统中功能最为分散的一组，每个工具解决一个独立的垂直场景：

- **SkillTool** — 执行用户定义的技能（Skill），通过 fork 代理运行技能提示词
- **ConfigTool** — 读取/写入 Claude Code 配置项（主题、模型、权限等）
- **BriefTool** — 向用户发送带附件的消息（主动通知模式），用于后台任务完成通知
- **NotebookEditTool** — 编辑 Jupyter Notebook（`.ipynb`）文件，专门处理 JSON 格式的 notebook 结构
- **TodoWriteTool** — 会话级任务清单（全量替换模式，旧版 todo 系统）
- **RemoteTriggerTool** — 接收来自外部系统的远程触发事件
- **SyntheticOutputTool** — 在非交互模式（headless）下提供结构化输出格式
- **ScheduleCronTool（CronCreate/Delete/List）** — 管理定时任务（cron 任务创建/删除/列出）
- **TeamCreateTool / TeamDeleteTool** — 管理 Agent 蜂群（swarm）中的团队（Team）

```mermaid
flowchart LR
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    classDef c3 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    classDef c4 fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    classDef c5 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a
    subgraph 代理执行类
        SK[SkillTool\n执行用户定义技能]:::c1
    end
    subgraph 配置与状态类
        CF[ConfigTool\n读写系统配置]:::c2
        TD[TodoWriteTool\n会话任务清单]:::c3
    end
    subgraph 通知与输出类
        BF[BriefTool\n主动通知用户]:::c4
        SO[SyntheticOutputTool\nheadless 结构化输出]:::c5
    end
    subgraph 文件编辑类
        NB[NotebookEditTool\n编辑 .ipynb 文件]:::c1
    end
    subgraph 自动化调度类
        CR[ScheduleCronTool\nCronCreate/Delete/List]:::c2
        RT[RemoteTriggerTool\n接收外部触发事件]:::c3
    end
    subgraph 蜂群管理类
        TC[TeamCreateTool\n创建 Agent 团队]:::c4
        TD2[TeamDeleteTool\n删除 Agent 团队]:::c5
    end
    SK -- fork runAgent --> SK
    CF -- supportedSettings 白名单 --> CF
    TC -- writeTeamFileAsync --> TD2
    CR -- 持久化 cron 配置 --> RT
    BF -- attachments 上传 --> SO

```

### 二、架构设计

#### 2.1 核心类/接口/函数

**`SkillTool`** — 技能执行工具

从 `getCommands()`（本地技能）和 `AppState.commands`（MCP 技能/提示词）中查找匹配的技能，通过 `prepareForkedCommandContext()` 准备 fork 上下文，调用 `runAgent()` 在独立代理上下文中运行技能。支持技能 frontmatter 中的 `model` 覆盖（`resolveSkillModelOverride()`）和递归技能调用（SkillTool 本身可在技能内被调用）。

**`ConfigTool`** — 配置读写工具

统一接口：`{ setting, value? }`——省略 `value` 时读取，提供 `value` 时写入。`supportedSettings.ts` 维护白名单配置项（`theme`、`model`、`permissions.defaultMode` 等），未列入白名单的键名被拒绝（防止 AI 意外修改敏感配置）。底层调用 `getGlobalConfig()`/`saveGlobalConfig()`。

**`BriefTool`** — 用户通知工具

接收 `{ message, attachments?, status }` 输入，`status: 'proactive'` 表示主动推送（用于任务完成、障碍通知等），`status: 'normal'` 表示回复用户。`attachments` 支持文件路径数组，通过 `resolveAttachments()` 上传并包含在消息中。仅在 Kairos 功能（`feature('KAIROS')`）激活时启用。

**`SyntheticOutputTool`** — 结构化输出工具

工具名 `StructuredOutput`，仅在非交互式会话（`isNonInteractiveSession: true`）下启用。使用 AJV（JSON Schema 验证库）动态验证输出内容满足调用者定义的 schema，确保机器可读的输出格式符合预期。输入模式为 `z.object({}).passthrough()`（允许任意字段）。

**`TeamCreateTool`** — 团队创建工具

调用 `writeTeamFileAsync()` 创建团队配置文件（`~/.claude/teams/{teamName}.json`），包含团队名、描述、成员列表、领队配置。调用 `registerTeamForSessionCleanup()` 注册会话清理钩子，确保会话结束时删除临时团队配置。`isEnabled()` 检查 `isAgentSwarmsEnabled()` — 仅在蜂群模式下可用。

#### 2.2 模块依赖关系图

```
SkillTool
    ├─ commands.js           ← 本地技能列表
    ├─ utils/forkedAgent.js  ← fork 代理上下文
    ├─ AgentTool/runAgent.js ← 代理执行循环
    └─ utils/model/model.js  ← 技能模型覆盖

ConfigTool
    ├─ utils/config.js       ← 全局配置读写
    ├─ utils/settings/       ← 设置管理
    └─ ./supportedSettings.ts ← 白名单配置项

BriefTool
    ├─ ./attachments.ts      ← 附件解析/上传
    ├─ ./upload.ts           ← 文件上传逻辑
    └─ bootstrap/state.js    ← Kairos 状态检查

SyntheticOutputTool
    └─ ajv                   ← JSON Schema 动态验证

TeamCreateTool / TeamDeleteTool
    ├─ utils/swarm/teamHelpers.ts   ← 团队文件读写
    ├─ utils/swarm/                  ← 蜂群基础设施
    │  teammateLayoutManager.ts     ← Teammate 颜色分配
    └─ utils/agentSwarmsEnabled.js  ← 蜂群功能门控

ScheduleCronTool (CronCreate/Delete/List)
    └─ utils/cron/           ← cron 任务存储与调度
```

#### 2.3 关键数据流

**SkillTool 执行流程：**

```
输入: { skill: "my-skill", args: "参数文本" }
    ↓
getCommandsWithMcp(appState) → 合并本地+MCP技能列表
    ↓
findCommand(allCommands, "my-skill") → 找到技能定义
    ↓
parseFrontmatter(skillContent) → 提取 model/description 等元数据
    ↓
resolveSkillModelOverride(frontmatter.model) → 决定使用的模型
    ↓
prepareForkedCommandContext(command, args) → 构建 fork 上下文
    ↓
runAgent(forkedContext, ...) → 在独立代理中执行技能
    ↓
extractResultText(agentResult) → 提取最终结果文本
    ↓
输出: { result: "技能执行结果" }
```

**ConfigTool 读写逻辑：**

```
输入: { setting: "theme", value?: "dark" }
    ↓
isSupported(setting) → 检查白名单（theme/model/permissions.defaultMode 等）
    ├─ 不在白名单 → 拒绝（errorCode: 1）
    └─ 在白名单 → 继续
    ↓
value === undefined? → 读模式
    └─ getConfig(setting) → 返回当前值
value 提供? → 写模式
    ├─ getOptionsForSetting(setting) → 获取合法值列表
    ├─ 验证 value 是否在合法列表中
    └─ saveGlobalConfig({ [setting]: value }) → 持久化
    ↓
输出: { current: "dark", options: ["light", "dark", "auto"] }
```

### 三、核心实现走读

#### 3.1 关键流程

**BriefTool 的主动通知设计：**

`status` 字段区分了两种使用场景：`'normal'` 是应答模式（用户问、AI 答），`'proactive'` 是主动推送模式（AI 主动汇报）。`proactive` 状态下，UI 层会使用不同的视觉处理（可能添加通知音/高亮），确保用户注意到这是来自 AI 的主动通知而非对话回复。后台任务完成时、遇到障碍时，AI 通过 `proactive` 状态的 BriefTool 通知用户，即使用户当时未在关注界面也能及时得到提醒。

**SyntheticOutputTool 的动态 schema 验证：**

工具在非交互模式下使用，调用者（API 客户端）通过系统提示词告诉 AI "你的最终输出必须通过 StructuredOutput 工具，使用如下 JSON Schema"。`SyntheticOutputTool` 在 `call()` 中使用 AJV 动态编译并验证输出内容，确保机器可读格式的结构正确性。这使 Claude Code 能作为微服务使用——调用者提供输出 schema，Claude Code 保证输出满足该 schema。

**TeamCreateTool 的蜂群配置写入：**

创建团队时，`writeTeamFileAsync()` 将团队配置写入 JSON 文件（路径 `~/.claude/teams/{teamName}.json`），包含：领队名称（`TEAM_LEAD_NAME`）、团队名称（`sanitizeName(team_name)`）、描述、成员配置（颜色分配通过 `assignTeammateColor()`）、模型配置。团队文件是蜂群模式中 Teammate 发现团队成员的核心数据结构，SendMessageTool 通过读取团队文件找到目标 Teammate 的 Agent ID。

#### 3.2 重要源码片段

**SkillTool 技能模型解析（`src/tools/SkillTool/SkillTool.ts`）**

```typescript
// 技能可在 frontmatter 中指定模型，支持三种别名
// 未指定时继承父代理模型
const resolvedModel = resolveSkillModelOverride(
  frontmatter.model as ModelAlias | undefined
)
// 记录技能使用（分析追踪）
recordSkillUsage(command.name, command.type, sessionId)
addInvokedSkill(command.name)  // 追踪当前会话调用的技能
```

**ConfigTool 白名单保护（`src/tools/ConfigTool/ConfigTool.ts`）**

```typescript
const inputSchema = lazySchema(() =>
  z.strictObject({
    setting: z.string().describe(
      'The setting key (e.g., "theme", "model", "permissions.defaultMode")'
    ),
    value: z.union([z.string(), z.boolean(), z.number()])
      .optional()
      .describe('The new value. Omit to get current value.'),
  })
)
// supportedSettings.ts 维护允许 AI 操作的配置键白名单
// 未在白名单中的键直接返回错误，防止 AI 意外修改敏感配置
```

**BriefTool 主动状态标记（`src/tools/BriefTool/BriefTool.ts`）**

```typescript
const inputSchema = lazySchema(() =>
  z.strictObject({
    message: z.string().describe('The message for the user. Supports markdown.'),
    attachments: z.array(z.string()).optional(),
    status: z.enum(['normal', 'proactive']).describe(
      // 'proactive' = 任务完成/障碍通知等 AI 主动汇报的场景
      "Use 'proactive' when surfacing something the user hasn't asked for"
    ),
  })
)
// attachments 必须保持 optional——恢复会话时会重放旧消息（无附件版本）
// 若设为 required 会导致旧消息无法正确重放
```

**SyntheticOutputTool 非交互模式门控（`src/tools/SyntheticOutputTool/SyntheticOutputTool.ts`）**

```typescript
export function isSyntheticOutputToolEnabled(opts: {
  isNonInteractiveSession: boolean
}): boolean {
  // 仅在非交互式会话（headless/API 调用）中启用
  // 交互式会话不需要结构化输出（用户直接读消息）
  return opts.isNonInteractiveSession
}
```

#### 3.3 设计模式分析

**命令模式（Command）**

SkillTool 是命令模式的实现：技能（Skill）是封装了特定任务逻辑的命令对象，SkillTool 是命令执行器（Invoker），通过技能名称查找并执行命令，调用者（模型）不需要知道技能内部实现。

**白名单策略（Allowlist Pattern）**

ConfigTool 使用显式白名单（`supportedSettings.ts`）而非黑名单保护配置项。黑名单容易出现"遗漏新增配置项"的安全漏洞，白名单则要求开发者主动声明每个 AI 可以访问的配置项，默认拒绝未知项，安全性更高。

**可观察性工厂（Observability）**

所有工具都通过 `logEvent()` 记录关键事件（SkillTool 记录技能使用、ConfigTool 记录配置变更、TeamCreateTool 记录团队操作）。这不是功能需求而是可观察性需求，帮助 Anthropic 了解功能使用模式，指导产品决策。事件名称以 `tengu_` 前缀命名（tengu 是代号），避免与其他系统事件混淆。

### 四、高频面试 Q&A

#### 设计决策题

**Q1：SkillTool 为什么要用 fork 代理（`runAgent()`）而非直接执行技能提示词？**

A：技能（Skill）可能包含需要工具调用的复杂任务（如技能内部调用 BashTool、FileEditTool 等），不只是简单的文本生成。`runAgent()` 提供完整的工具调用循环，技能内可以有多轮 AI 推理 + 工具执行，技能作为一个独立的子代理完成复合任务后返回结果。同时，fork 代理有独立的上下文：技能的执行过程（中间步骤）不污染主会话的对话历史，主会话只看到技能的最终输出结果，保持会话整洁。

**Q2：BriefTool 的 `attachments` 字段为什么注释要求"必须保持 optional"？**

A：会话恢复（session resume）时会重放旧消息，包括历史 BriefTool 调用。如果旧消息中的 BriefTool 调用没有 `attachments` 字段（该版本功能未添加 attachments），但当前版本的 Zod schema 要求 `attachments` 为必填，则重放时 schema 验证会失败，导致会话无法正确恢复。保持 `attachments` 为 `optional` 确保了向前兼容——新旧消息格式都能通过 schema 验证，旧会话依然可以正常恢复。这是 API 版本兼容性设计的重要原则：可以添加可选字段，不可以将字段改为必填。

#### 原理分析题

**Q3：SyntheticOutputTool 的 AJV 动态验证是如何工作的？**

A：AJV（Another JSON Validator）是一个 JSON Schema 编译器，可以将 JSON Schema 编译为高性能的验证函数。`SyntheticOutputTool` 在 `call()` 中接收调用者传入的 `output` 内容（通过 passthrough schema），同时从工具定义（由 main.tsx 创建时传入的 schema 参数）获取预期的 JSON Schema。AJV 编译该 schema，生成验证函数，对 `output` 进行验证。若验证失败，返回包含详细错误路径的 `TelemetrySafeError`，告知调用者哪个字段格式不符合要求。这使 Claude Code 能够作为有类型约束的 headless API 工具使用。

**Q4：TeamCreateTool 的颜色分配如何工作？**

A：`assignTeammateColor()` 从预定义的颜色池中为新 Teammate 分配颜色，颜色用于在 tmux 多窗格布局中区分不同的 Teammate。颜色分配策略是"尽量避免重复"——维护已使用颜色的集合，新成员从未用颜色中选择；若所有颜色都已使用，则循环使用。颜色信息写入团队文件（`~/.claude/teams/{teamName}.json`），Teammate 启动时读取自己的颜色配置，通过 tmux 的 `tmux set-option pane-border-status` 命令设置边框颜色，实现可视化区分。

**Q5：TodoWriteTool 中的 `verificationNudgeNeeded` 是什么机制？**

A：这是一个自动质量保障机制。当 `feature('VERIFICATION_AGENT')` 启用且 `tengu_hive_evidence` 特性标志为 true 时，TodoWriteTool 检测"关闭 3+ 项任务的关闭操作，且其中没有验证步骤"的情况。若检测到，在工具结果中注入提示："建议你在标记任务完成前添加一个验证步骤"。这个"结构性推拨"（structural nudge）不强制 AI 执行，但在 todo 列表关闭时机主动提醒 AI 验证工作质量，减少"完成但未测试"的情况。

#### 权衡与优化题

**Q6：ConfigTool 的白名单设计对可扩展性有什么影响？**

A：白名单带来安全性，但增加了维护成本。每次 Claude Code 新增可配置项时，开发者需要主动将其添加到 `supportedSettings.ts` 白名单，否则 AI 无法通过 ConfigTool 访问该配置。这避免了"遗忘地将敏感配置暴露给 AI"的风险，但需要开发流程中有专门的步骤审查新配置项是否应该加入白名单。实践中，白名单应包含"对使用体验有直接影响但不影响安全性的配置"（如主题、模型），不包含"涉及认证、API 密钥或权限绕过"的配置。

**Q7：CronCreateTool（`ScheduleCronTool`）的定时任务是如何持久化的？**

A：定时任务配置存储在磁盘上（`utils/cron/` 管理），包含任务 ID、cron 表达式、要执行的提示词/命令、触发条件等。Claude Code 进程启动时加载已存储的 cron 配置并注册定时器。`CronDeleteTool` 按任务 ID 删除配置文件并取消对应定时器。`CronListTool` 列出所有当前活跃的定时任务。定时任务通常用于"每小时检查 PR 状态"、"每天汇报进度"等周期性自动化场景，是 Claude Code 作为持久化 AI 代理（而非一次性工具）能力的体现。

#### 实战应用题

**Q8：如何使用 SkillTool 构建可复用的代码审查工作流？**

A：创建技能文件（如 `~/.claude/agents/code-review.md`）定义代码审查提示词：系统提示词描述审查标准和输出格式，必要时加 frontmatter 指定 `model: sonnet`（代码审查需要较强推理）。技能中可以引用其他工具（GrepTool 搜索问题模式、GlobTool 查找待审查文件等）。使用时，模型调用 `SkillTool({ skill: "code-review", args: "审查 src/auth/ 目录的安全性" })`，SkillTool 在独立代理中运行审查，返回结构化的审查报告。技能可以被不同项目、不同会话复用，形成组织级的标准化工作流。

**Q9：在自动化 CI/CD 场景中，SyntheticOutputTool 如何保证输出格式符合下游系统期望？**

A：在 headless 模式（`--output-format json` 等参数）下，调用者在启动 Claude Code 时通过系统提示词注入输出 schema 定义（JSON Schema 格式）。Claude Code 运行任务后，使用 `SyntheticOutputTool` 提交最终结果，AJV 验证结果是否满足 schema。若不满足（如缺少必填字段 `test_results`），工具返回详细错误，模型收到错误后重新生成符合 schema 的输出。这种方式确保了 CI/CD pipeline 的下游系统（如测试报告聚合器、部署决策器）能够可靠地解析 Claude Code 的输出，避免因输出格式不一致导致 pipeline 失败。

---
> **版权声明**：源码版权归 [Anthropic](https://www.anthropic.com) 所有，本文档基于 Claude Code v2.1.88 source map 还原版本分析，仅供学习研究使用。文档内容采用 [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) 协议。



---

**上一章**：[第 8 章　工具系统：执行类 BashTool（纵深防御）](/project/claude-code-annotated-main/08-工具系统-执行类BashTool)  
**下一章**：[第 10 章　命令系统：总览与三路优先级](/project/claude-code-annotated-main/10-命令系统-总览与三路优先级)
