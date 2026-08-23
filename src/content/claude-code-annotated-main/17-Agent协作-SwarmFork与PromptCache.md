# 第 17 章　Agent 协作：Swarm / Fork / 提示词缓存优化

> 本章基于 [claude-code-notes-main v0.1](https://github.com/shareAI-lab/learn-claude-code)（CC BY-NC 4.0）与 `05-多Agent协作与Swarm.md`、`06-Fork与提示词缓存优化.md` 整理。
> 涉及源码版本：v2.1.88（反编译 source map 还原）。所有引用不构成 Anthropic 官方文档。

> **版权声明**：本章内容来自第三方对 Claude Code 公开 source map 的分析（CC BY-NC 4.0），与 Anthropic 官方文档无关。Claude Code 是 Anthropic 的注册商标。

> 阅读时间：10 分钟。


## 17.1　多 Agent 协作与 Swarm

---

### 一、模块概述

Claude Code 的多 Agent 系统是整个产品最复杂的子系统之一。它解决的核心问题是：**如何让多个 AI 实例在同一个任务上安全、有效地协作，同时保证权限边界清晰、资源开销可控？**

系统的设计哲学可以用一句话概括：**通过统一的工具接口（AgentTool）触发多种协作模式，通过文件系统邮箱解耦通信，通过三层权限继承规则保证安全边界**。

本文涵盖：三层协作架构、AgentTool 路由设计、Agent 定义体系、子 Agent 执行引擎、Team/Swarm 后端选择、进程内 Teammate 运行器、Leader Permission Bridge、Coordinator 模式、Task 基础设施，以及多 Agent 场景下的权限传递规则。

---

### 二、架构设计

#### 2.1 三层协作架构

Claude Code 将多 Agent 协作组织为三个层次，层次越高，协作越复杂，管控成本越大：

```
┌─────────────────────────────────────────────────────────────┐
│  Layer 3 — Coordinator（协调器）                            │
│  纯编排，不直接操作文件。工具集 ~6 个：                       │
│  TeamCreate / TeamDelete / SendMessage / Agent              │
│  TaskStop / SyntheticOutput                                 │
├─────────────────────────────────────────────────────────────┤
│  Layer 2 — Team / Swarm（蜂群）                             │
│  成员互相通信，有 leader / teammate 角色分工。               │
│  两种后端：Pane-based（独立进程）/ In-process（共享进程）     │
├─────────────────────────────────────────────────────────────┤
│  Layer 1 — Subagent（子代理）                               │
│  最轻量。父 Agent 同步或异步派生子 Agent，                   │
│  子 Agent 运行独立上下文，完成后通知父 Agent                 │
└─────────────────────────────────────────────────────────────┘
```

**为何分三层？** 层次越高的协作模式能力越强，但资源开销、权限复杂度和调试难度也成倍增长。简单并行任务只需 Subagent；需要持续交互和角色分工的长期工作流需要 Team；纯任务分发且不需要直接执行能力的编排者使用 Coordinator。分层设计让调用方按需选择最轻量的协作方式。

#### 2.2 AgentTool：统一入口的路由设计

所有多 Agent 协作都通过同一个工具触发——`AgentTool`。这是一个**策略路由器**，通过参数组合决定实际执行路径：

```
AgentTool.call(input)
    │
    ├─ isForkSubagentEnabled() && subagent_type?
    │   └─ forkSubagent()              ← Fork 模式（共享已初始化上下文）
    │
    ├─ isolation === 'remote'?
    │   └─ registerRemoteAgentTask()   ← CCR 远程执行（完全隔离）
    │
    ├─ isolation === 'worktree'?
    │   └─ createAgentWorktree()       ← Git Worktree 文件隔离
    │       └─ runAgent()
    │
    ├─ isAgentSwarmsEnabled() && name?
    │   └─ spawnTeammate()             ← Swarm Teammate 模式
    │
    ├─ run_in_background === true?
    │   └─ registerAsyncAgent()        ← 后台异步代理
    │       └─ return { status: 'async_launched', agentId }
    │
    └─ 同步默认路径
        └─ runAgent()                  ← 等待完成后返回结果
```

**统一入口的好处**：LLM 只需学习一个工具的语义，通过参数组合触发不同行为。对 Claude 而言，"创建子任务"和"启动蜂群成员"是同一个认知动作，降低了提示词工程的复杂度。

#### 2.3 Agent 定义体系：三层联合类型

每个 Agent 的行为由 `AgentDefinition` 描述，采用三层联合类型：

```typescript
// src/tools/AgentTool/loadAgentsDir.ts
type AgentDefinition =
  | BuiltInAgentDefinition      // 内置 Agent，代码中硬编码
  | CustomAgentDefinition       // 用户自定义，从 ~/.claude/agents/ 加载
  | PluginAgentDefinition       // 插件提供，通过插件系统注册

// 每个 AgentDefinition 包含以下字段：
interface AgentDefinitionBase {
  type: string                          // 类型标识符（如 'general-purpose'）
  allowedTools?: string[]               // 工具白名单
  disallowedTools?: string[]            // 工具黑名单
  getSystemPrompt: () => string         // 系统 prompt 生成函数
  model?: ModelAlias                    // 模型选择（可为 'inherit'）
  permissionMode?: PermissionMode       // 权限模式覆盖
  memoryScope?: MemoryScope             // 持久记忆范围
  isolationMode?: IsolationMode         // 隔离模式
  hooks?: AgentLifecycleHooks           // 生命周期钩子
}
```

**覆盖优先级**（从低到高）：

```
built-in < plugin < userSettings < projectSettings < flagSettings < policySettings
```

这是典型的策略叠加（Policy Layering）设计：组织策略（`policySettings`）永远能覆盖用户配置，但用户配置能覆盖内置默认值，保证了企业部署场景下的合规管控能力。

#### 2.4 内置 Agent 类型的设计哲学

Claude Code 内置了四种 Agent 类型，每种都针对特定场景做了精准优化：

| 类型 | 模型 | 工具集 | 设计意图 |
|------|------|--------|----------|
| `general-purpose` | 继承父 Agent | 全部工具 | 万能工人，最大能力 |
| `Explore` | Haiku（外部） | 只读工具 | 省略 CLAUDE.md 和 gitStatus，减少 token 消耗 |
| `Plan` | 继承父 Agent | 只读工具，无执行能力 | 制定计划，不产生副作用 |
| `verification` | 继承父 Agent | 只读工具 | 专门对抗 LLM 验证逃避模式，总是异步运行 |

**Explore Agent 的成本优化细节**：注释中记录了一个真实数据——"saves ~5-15 Gtok/week across 34M+ Explore spawns"。仅仅省略 CLAUDE.md 和 gitStatus 两项上下文，每周节省数吨 token。这体现了"在正确的地方做减法"的工程哲学。

**verification Agent 的对抗设计**：其系统提示词约 120 行，专门针对 LLM 的验证逃避模式。典型的逃避模式包括：代码看起来正确但实际上有逻辑错误、测试覆盖率高但未覆盖边界条件、改动量小就认为风险低。verification Agent 通过结构化检查清单强制模型逐项验证，而非依赖直觉判断。

#### 2.5 模块依赖关系图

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
    AT[AgentTool.tsx\n统一入口]:::c1 --> RA[runAgent.ts\n子 Agent 执行引擎]:::c2
    AT --> FS[forkSubagent.ts\nFork 子代理]:::c3
    AT --> SM[spawnMultiAgent.ts\nSwarm Teammate 生成]:::c4
    AT --> WK[utils/worktree.ts\nGit Worktree 隔离]:::c5
    AT --> LAT[tasks/LocalAgentTask\n异步代理任务]:::c1
    AT --> RAT[tasks/RemoteAgentTask\nCCR 远程任务]:::c2

    SM --> IPT[tasks/InProcessTeammateTask\n进程内 Teammate 运行器]:::c3
    SM --> PBT[tasks/PaneTeammateTask\nTmux/iTerm2 独立进程]:::c4

    IPT --> LPB[LeaderPermissionBridge\n权限桥接]:::c5
    IPT --> MB[utils/teammateMailbox.ts\n文件系统邮箱]:::c1

    SendMsg[SendMessageTool.ts]:::c2 --> MB
    SendMsg --> PA[utils/peerAddress.ts\n对等地址解析]:::c3

    COORD[coordinator/coordinatorMode.ts\n协调器模式]:::c4 --> QE[QueryEngine.ts]:::c5
    QE --> AT

    subgraph Task 系统
        LAT --> AppState[bootstrap/state.ts\nAppState.tasks]:::c1
        RAT --> AppState
        IPT --> AppState
        DT[DreamTask\n自动记忆整理]:::c2 --> AppState
    end



```

#### 2.6 关键数据流

**Coordinator 编排一次并行任务的完整流程：**

```mermaid
sequenceDiagram
    participant U as 用户
    participant QE as QueryEngine（协调器）
    participant AT as AgentTool
    participant W1 as Worker 1
    participant W2 as Worker 2

    U->>QE: 发送复杂任务
    QE->>QE: 注入 coordinatorSystemPrompt\n+ workerToolsContext
    QE->>AT: tool_use: Agent(task1)
    QE->>AT: tool_use: Agent(task2)  ← 同一次输出中的两个调用
    AT->>W1: runAgent()（独立上下文）
    AT->>W2: runAgent()（独立上下文）
    par 并行执行
        W1-->>AT: 完成，返回结果
    and
        W2-->>AT: 完成，返回结果
    end
    AT-->>QE: tool_result（含 task-notification XML）
    QE->>QE: 追加 tool_result，重新请求
    QE->>U: 汇总报告
```

---

### 三、核心实现走读

#### 3.1 子 Agent 执行引擎：runAgent()

`runAgent()` 是所有子 Agent 执行路径的核心，它是一个 `AsyncGenerator`，复用主 Agent 的 `query()` 函数：

```typescript
// src/tools/AgentTool/runAgent.ts（简化）
export async function* runAgent(
  params: RunAgentParams
): AsyncGenerator<AgentEvent> {
  // 1. 解析 Agent 定义（内置 / 自定义 / 插件）
  const agentDef = resolveAgentDefinition(params.subagentType)

  // 2. 构建子 Agent 工具池（三层过滤）
  const tools = filterToolsForAgent(agentDef, params.parentContext)

  // 3. 复用主 Agent 的 query() 函数，传入独立上下文
  for await (const event of query({
    prompt: params.prompt,
    tools,
    systemPrompt: agentDef.getSystemPrompt(),
    model: resolveTeammateModel(params.model, params.leaderModel),
    permissionContext: buildChildPermissionContext(params),
  })) {
    yield event  // 向父 Agent 流式转发事件
  }
}
```

**工具过滤三层规则**（按优先级从高到低）：

1. `ALL_AGENT_DISALLOWED_TOOLS`：所有子 Agent 都不能使用的工具（如 `TeamCreate`、`TeamDelete`，防止工作者递归建立控制结构）
2. `CUSTOM_AGENT_DISALLOWED_TOOLS`：自定义 Agent 额外的黑名单（防止第三方 Agent 定义滥用高权限工具）
3. `ASYNC_AGENT_ALLOWED_TOOLS`：异步 Agent 的白名单（后台 Agent 工具集更保守）
4. MCP 工具（`mcp__` 前缀）始终放行——MCP 工具的权限由 MCP 服务器自身管控

**清理阶段 8 项操作**：Agent 完成后，`finalizeAgentTool()` 依次执行：截断超长输出、提取最终结果、生成进度摘要、更新 AppState.tasks 状态、触发 PostTask 钩子、释放 AbortController、清理 worktree（如有）、记录 token 消耗。

#### 3.2 Team/Swarm 两种后端的权衡

Swarm 模式提供两种运行后端，通过运行环境自动选择：

```typescript
// src/shared/spawnMultiAgent.ts（简化选择逻辑）
function selectTeammateBackend(): TeammateBackend {
  if (isSDKMode()) {
    return new InProcessBackend()   // SDK 模式强制进程内运行
  }
  if (hasTmux()) {
    return new TmuxPaneBackend()    // 首选：tmux 独立 pane
  }
  if (hasITerm2()) {
    return new ITerm2PaneBackend()  // 备选：iTerm2 独立窗格
  }
  if (isExternalTmux()) {
    return new TmuxBackend()        // 外部 tmux 会话
  }
  throw new Error('No supported terminal backend for Swarm mode')
}
```

两种后端的核心权衡：

| 维度 | Pane-based（独立进程） | In-process（共享进程） |
|------|----------------------|----------------------|
| 隔离性 | 强（独立进程，崩溃不传播） | 弱（共享堆，异常可能相互影响） |
| 资源开销 | 高（独立 V8 实例 + 内存） | 低（共享 Node.js 进程） |
| 可视化 | 每个 Teammate 独立终端窗格 | 日志聚合到主进程输出 |
| 通信延迟 | 高（文件系统邮箱 + 轮询） | 低（内存直接调用） |
| 适用场景 | 长期交互，需要人工观察 | 短期任务，SDK 集成 |

**统一接口 TeammateExecutor**：两种后端都实现同一接口，调用方无需关心底层实现：

```typescript
interface TeammateExecutor {
  spawn(config: TeammateConfig): Promise<void>
  sendMessage(message: StructuredMessage): Promise<void>
  terminate(): Promise<void>   // 优雅关闭（等待当前轮次完成）
  kill(): Promise<void>        // 强制关闭
  isActive(): boolean
}
```

#### 3.3 进程内 Teammate 运行器：最复杂的协作引擎

`InProcessTeammateRunner`（约 1400 行）是整个多 Agent 系统中代码量最大、逻辑最复杂的模块。其复杂性来源于三个方面：权限降级策略、Idle 生命周期管理、内存防护机制。

**Idle 生命周期**：Teammate 完成分配的任务后不退出，而是进入 idle 状态等待新任务。通过 Stop hook 向 leader 发送 idle 通知，Leader 可以分配新任务或发送 shutdown 消息关闭 Teammate。这避免了反复启动新进程的开销。

**内存防护机制**：`TEAMMATE_MESSAGES_UI_CAP = 50`。这个常量背后有真实的生产事故——有用户在 2 分钟内启动了 292 个 Agent，会话达到 36.8GB 内存（被称为"鲸鱼会话"）。通过限制 UI 层保留的消息数量上限，防止单个 Teammate 的消息历史无限增长。

```typescript
// src/tasks/InProcessTeammateTask/InProcessTeammateRunner.ts（简化）
const TEAMMATE_MESSAGES_UI_CAP = 50  // 防止"鲸鱼会话"内存爆炸

// 两个独立的 AbortController，精确控制中止粒度
class InProcessTeammateRunner {
  private killController: AbortController    // 终止整个 Teammate
  private roundController: AbortController   // 仅取消当前对话轮次

  kill() { this.killController.abort() }
  cancelCurrentRound() { this.roundController.abort() }
}
```

#### 3.4 Leader Permission Bridge：权限桥接的精妙设计

进程内 Teammate 在执行工具时，有时需要用户确认（如写入文件、执行 shell 命令）。由于 Teammate 没有自己的 UI，它通过 **Leader Permission Bridge** 将权限请求转发给 leader 的 UI：

```
Teammate 请求执行工具
    │
    ├─ 1. hasPermissionsToUseTool() 标准权限检查 → 通过则直接执行
    │
    ├─ 2. classifier 自动审批（bash 命令模式匹配）→ 可信命令自动允许
    │
    ├─ 3. leaderPermissionBridge.requestApproval()
    │       → leader REPL 注册的 setToolUseConfirmQueue 弹框
    │       → 弹框携带 worker badge（显示来源 Teammate 名称）
    │       → 用户在 leader 终端点击 Allow/Deny
    │
    └─ 4. 降级：通过邮箱发送权限请求消息，轮询等待响应
           （当 leader REPL 不可用时的兜底策略）
```

**为何不让 Teammate 直接弹出自己的权限对话框？** 在 Pane-based 模式下，每个 Teammate 有独立窗格，可以自己处理权限；但在 In-process 模式（尤其是 SDK 集成场景），没有多个独立 UI 窗格，所有 Teammate 共享 leader 的 UI 线程。Permission Bridge 将所有子 Agent 的权限请求聚合到同一个 UI 入口，用户不需要同时监看多个窗格。

**REPL 注册机制**：

```typescript
// Leader REPL 启动时注册两个回调
// src/ink/REPL.tsx（简化）
registerLeaderPermissionBridge({
  // 工具确认队列：Teammate 调用此函数触发 leader UI 弹框
  setToolUseConfirmQueue: (queue) => setConfirmQueue(queue),
  // 权限上下文：传递 leader 当前的权限配置给 Teammate
  setToolPermissionContext: (ctx) => setPermCtx(ctx),
})
```

#### 3.5 Teammate 通信：文件系统邮箱

所有跨 Agent 消息传递都通过文件系统邮箱实现，路径规则：

```
~/.claude/teams/<teamName>/mailbox/<agentName>/
    ├── inbox/
    │   ├── 1699000000000_msg_abc123.json   ← 待处理消息（时间戳命名）
    │   └── 1699000000001_msg_def456.json
    └── outbox/
        └── ...
```

**消息路由逻辑（SendMessageTool）**：

```typescript
// src/tools/SendMessageTool/SendMessageTool.ts（简化）
async function routeMessage(to: string, message: StructuredMessage) {
  if (to === 'leader') return writeToMailbox(TEAM_LEAD_NAME, message)
  if (to === 'broadcast') {
    for (const mate of getAllTeammates()) {
      await writeToMailbox(mate.agentId, message)
    }
    return
  }
  // peer DM：按名称或 AgentId 路由
  const targetId = to.startsWith('@')
    ? resolveNameToAgentId(to.slice(1))
    : to  // 直接使用 AgentId
  return writeToMailbox(targetId, message)
}
```

**结构化消息类型**（判别联合类型保证类型安全）：

- `shutdown_request`：请求 Teammate 关闭（可附带原因）
- `shutdown_response`：批准或拒绝关闭请求
- `plan_approval_request`：提交计划请求 leader 审批
- `plan_approval_response`：leader 批准或拒绝计划

**为什么选择文件系统邮箱而非内存队列？** 文件系统邮箱的关键优势是**持久性**——进程崩溃后重启，未处理的消息仍然存在。对于可能运行数分钟甚至数小时的 Swarm 任务，这种可靠性至关重要。代价是读写延迟（毫秒级轮询），但对于 AI 对话场景（每轮几秒），这个延迟可以接受。

#### 3.6 Coordinator 模式：纯编排者

Coordinator 是一种特殊的运行模式（通过 `CLAUDE_CODE_COORDINATOR_MODE=1` 激活），将 Claude 限制为**纯编排者**：只能创建和管理 Worker，不能直接操作文件或执行命令。

**Coordinator 工具集（约 6 个，刻意受限）**：

```
TeamCreate      — 创建工作者团队
TeamDelete      — 解散工作者团队
SendMessage     — 向工作者发送后续消息
Agent           — 派发任务给新工作者
TaskStop        — 终止偏离方向的工作者
SyntheticOutput — 生成结构化汇总输出
```

**四阶段工作流**（由系统提示词定义）：

```
1. Research（研究）
   → 派发只读 Agent，并行收集信息
   → 多个研究 Agent 可以无限并行

2. Synthesis（综合）
   → Coordinator 自身分析研究结果
   → 制定详细的实施计划

3. Implementation（实施）
   → 派发写操作 Agent，同一文件集串行执行
   → 不同文件区域的 Agent 可并行

4. Verification（验证）
   → 派发 verification Agent 验证结果
   → 可与其他文件区域的实施并行
```

**核心原则：永远不要委派理解**

这是 Coordinator 系统提示词中最重要的规则，值得专门分析：

```
坏的做法（委派理解）：
  Agent({ prompt: "Based on your findings, fix the auth bug" })
  ← Worker 不知道"findings"是什么

好的做法（注入完整上下文）：
  Agent({
    prompt: "Fix the null pointer in src/auth/validate.ts:42.
             The user field on Session is undefined when sessions
             expire due to missing null check in getSessionUser()"
  })
  ← Worker 有足够信息独立完成任务
```

这条规则背后的原因：Worker 的上下文与 Coordinator 完全隔离，Worker 无法访问 Coordinator 的对话历史。每个工作者提示词必须是 self-contained 的完整任务描述。

**Coordinator 与 Fork 互斥的原因**：Fork 机制共享父 Agent 的对话历史和上下文，这与 Coordinator 的"工作者上下文完全独立"原则相矛盾。若 Fork 的子 Agent 能看到 Coordinator 的完整历史，会破坏隔离边界，也会将 Coordinator 的大量上下文（可能包含所有工作者的结果汇总）注入每个工作者，造成巨大的 token 浪费。

**Scratchpad 共享存储**：在 Coordinator 模式下，通过 Feature Gate（`tengu_scratch`）启用的共享目录允许工作者将中间结果写入 Scratchpad，其他工作者可以读取。Coordinator 在系统提示词中注入 Scratchpad 路径，使 LLM 能够指示工作者通过共享目录传递大型中间结果，避免将结果全量传回 Coordinator 再转发。

#### 3.7 Task 系统：异步工作的统一基础设施

所有异步工作（shell 命令、Agent 任务、Teammate、记忆整理）都注册到 `AppState.tasks`，形成统一的任务注册表：

```typescript
// src/bootstrap/state.ts（简化）
interface AppState {
  tasks: Map<string, Task>   // 全局任务注册表
  // ...
}

// 所有任务类型实现统一接口
interface Task {
  id: string
  type: 'local-agent' | 'remote-agent' | 'in-process-teammate' | 'dream'
  status: 'running' | 'completed' | 'failed' | 'idle'
  kill(): Promise<void>
}
```

**LocalAgentTask**（本地异步 Agent）追踪以下指标：
- 工具调用次数
- token 消耗（input + output 分别统计）
- 最近 5 个工具调用描述（用于 UI 进度展示）

**InProcessTeammateTask** 持有两个 AbortController：
- `killController`：终止整个 Teammate（包括 kill 所有挂起的工具调用）
- `roundController`：仅取消当前对话轮次（Teammate 进入 idle，等待新任务）

**DreamTask（自动记忆整理）**：

```typescript
// src/tasks/DreamTask（简化）
class DreamTask implements Task {
  kill() {
    this.abortController.abort()
    // 关键：回滚文件锁的 mtime
    // 防止因中途中止导致锁文件 mtime 不一致
    rollbackLockMtime(this.lockPath)
  }
}
```

DreamTask 在进程空闲时运行，对记忆文件进行整理和压缩。由于记忆文件上有基于 mtime 的乐观锁，中途中止必须回滚 mtime，否则下次整理会因为认为文件已被修改而跳过。

#### 3.8 多 Agent 场景下的权限传递规则

权限传递是多 Agent 系统中最微妙的安全问题。Claude Code 实现了以下 6 条规则：

**规则 1 — 权限只能向下传递，不能提升**
子 Agent 的权限不能超过父 Agent。父 Agent 只能将自己拥有的权限子集授予子 Agent。

**规则 2 — bypassPermissions 父 Agent 的子 Agent 不自动获得 bypassPermissions**
即使父 Agent 处于 `bypassPermissions` 模式（自动通过所有权限检查），子 Agent 默认在标准权限模式下运行，除非明确在 `AgentTool` 调用中传入 `mode: 'bypassPermissions'`。

**规则 3 — 父 Agent 权限模式的保护性继承**
当父 Agent 处于 `bypassPermissions`、`acceptEdits` 或 `auto` 模式时，子 Agent 不能将父 Agent 降级为更严格的权限模式。这防止了"子 Agent 要求用户确认，打断了自动化工作流"的情况。

**规则 4 — MCP 工具白名单穿透**
`mcp__` 前缀的工具始终从工具过滤中豁免。MCP 工具的权限边界由 MCP 服务器自身定义，AgentTool 不做二次过滤。

**规则 5 — 工具黑名单的合并语义**
子 Agent 的工具黑名单 = `ALL_AGENT_DISALLOWED_TOOLS` ∪ `agentDef.disallowedTools` ∪ `父 Agent 黑名单`。三个集合取并集，而非任何一个单独生效。

**规则 6 — Coordinator 工作者的工具隔离**
在 Coordinator 模式下，工作者工具集由 `ASYNC_AGENT_ALLOWED_TOOLS` 定义，并过滤掉 `INTERNAL_WORKER_TOOLS`（`team_create`、`team_delete`、`send_message`、`synthetic_output`）。工作者无法调用协调器专属的控制平面工具，防止工作者建立新的协调拓扑。

---

### 四、高频面试 Q&A

#### 设计决策题

**Q1：为什么 AgentTool 使用统一入口而非多个工具（如 SpawnSubagent、SpawnTeammate、SpawnCoordinator）？**

A：统一入口有两个核心优势。第一是**LLM 认知负担最小化**：LLM 需要记忆的工具名称越少越好，更少的工具意味着更少的提示词 token 用于工具描述，也减少了模型选择工具时的歧义。第二是**向后兼容性**：新的协作模式（如 Fork、Remote）可以作为新参数追加到现有工具，而无需模型学习全新的工具语义。代价是 `AgentTool` 的参数组合复杂，但这种复杂性被封装在工具内部，不暴露给 LLM。

**Q2：Coordinator 为何要与 Fork 机制互斥？**

A：Fork 机制通过共享父 Agent 的已初始化上下文（对话历史、工具池快照）来加速子 Agent 启动，子 Agent 可以"看到"父 Agent 的对话历史。但 Coordinator 的核心安全假设是"Worker 上下文完全独立，无法看到 Coordinator 的历史"。若两者结合，Forked Worker 将看到 Coordinator 的完整历史，包括其他所有 Worker 的结果汇总，这会：1）破坏隔离边界（Worker 可能根据其他 Worker 的结果做出不一致的决策）；2）将大量不相关上下文注入每个 Worker，token 浪费严重；3）在 Coordinator 历史包含敏感中间结果时，可能导致信息泄露（如一个 Worker 的凭证被另一个 Worker 看到）。

#### 原理分析题

**Q3：进程内 Teammate 如何实现"权限请求转发给 leader"？这中间经历了哪些步骤？**

A：完整路径有四级降级：1）`hasPermissionsToUseTool()` 标准检查，若工具在 Teammate 的权限模式下本就允许，直接执行，无需转发；2）bash 命令模式匹配（`classifier` 自动审批），对已知安全的命令模式（如只读的 `ls`、`cat` 等）自动批准，无需用户介入；3）`leaderPermissionBridge.requestApproval()` 触发 leader REPL 注册的 `setToolUseConfirmQueue` 回调，在 leader 的终端 UI 中弹出带有 worker badge（显示来源 Teammate 名称）的确认对话框，等待用户点击 Allow/Deny；4）若 leader REPL 不可用（如 headless SDK 模式），降级为通过文件系统邮箱发送 `plan_approval_request` 消息，Teammate 轮询等待 `plan_approval_response`。

**Q4：文件系统邮箱如何保证消息不丢失？其原子性是如何实现的？**

A：原子性通过写临时文件 + rename 实现。发送方先将消息序列化写入同目录的 `.tmp` 临时文件，再通过 `fs.rename()` 重命名为最终文件名（时间戳命名的 `.json`）。rename 在同一文件系统内是原子操作（POSIX 保证），接收方要么看到完整的消息文件，要么看不到该文件，不会看到半写状态。消息文件在接收方处理后删除，若 Agent 崩溃重启，未删除的消息文件会在重启后继续被处理，保证了 at-least-once 投递语义。接收方通过 `request_id` 字段实现幂等性检查。

**Q5：verification Agent 的系统提示词为什么要专门对抗"LLM 验证逃避模式"？这些逃避模式是什么？**

A：LLM 在验证自己或他人生成的代码时，存在系统性的"确认偏误"——倾向于认为代码是正确的，因为代码在语法和表面逻辑上看起来合理。典型的逃避模式包括：1）**外观正确性陷阱**：代码结构合理、命名规范，但存在偏差一的边界错误；2）**测试覆盖幻觉**：测试用例存在且通过，但未覆盖关键边界条件（如空指针、溢出、并发竞态）；3）**改动量最小化偏见**：认为"改动少 = 风险低"，忽视了小改动也可能破坏全局不变量；4）**成功路径偏见**：只验证正常路径，忽略错误处理和回滚路径。verification Agent 的系统提示词通过结构化检查清单，强制模型逐项验证这些易被忽略的维度，而非依赖整体直觉判断。

**Q6：Task 系统中 InProcessTeammateTask 持有两个 AbortController，分别在什么场景下使用？**

A：`killController` 和 `roundController` 对应两种不同的中止语义。`kill()` 调用 `killController.abort()`，终止整个 Teammate 的生命周期：停止当前轮次的 API 调用、取消所有挂起的工具执行、触发清理钩子并从 `AppState.tasks` 中移除。这是不可恢复的终止。`cancelCurrentRound()` 调用 `roundController.abort()`，仅中止当前对话轮次：终止当前 API 流和工具执行，但 Teammate 本身不退出，而是回到 idle 状态，等待下一条消息。典型场景：用户修改了对 Teammate 的任务描述，需要取消正在执行的过时任务，但不想销毁 Teammate 进程（避免重启开销）。

#### 权衡与优化题

**Q7：Pane-based 和 In-process 两种 Swarm 后端的选择标准是什么？在什么场景下每种后端会成为瓶颈？**

A：选择标准由运行环境决定（SDK 模式强制 In-process，交互式终端按 tmux/iTerm2 可用性决定），但理解各自瓶颈有助于架构决策。**Pane-based 的瓶颈**：每个 Teammate 是独立的 Node.js 进程，持有独立的 V8 堆、事件循环和 Anthropic API 连接池。10 个 Teammate 意味着 10 个独立进程，内存开销约 10× 单进程，且文件系统邮箱的轮询延迟会随 Teammate 数量线性增长（每个 Teammate 独立轮询自己的邮箱）。**In-process 的瓶颈**：所有 Teammate 共享同一个 Node.js 事件循环。CPU 密集的工具执行（如大文件读写、正则匹配）会阻塞其他 Teammate 的 Promise 执行。极端情况（292 个 Agent，36.8GB 内存）说明 In-process 在 Teammate 数量爆炸时内存问题同样严峻，需要 `TEAMMATE_MESSAGES_UI_CAP` 等机制限制每个 Teammate 的内存上限。

**Q8：如果要将多 Agent 系统扩展到支持跨机器的分布式协作，当前架构的哪些部分需要改造？**

A：当前架构有四个核心假设需要打破：1）**文件系统邮箱**（`~/.claude/teams/`）假设所有 Agent 在同一台机器上，跨机器需要将邮箱替换为网络消息队列（如 Redis Pub/Sub 或 NATS）；2）**AppState.tasks**（内存 Map）假设所有 Task 在同一进程内可见，跨机器需要持久化任务注册表（如 Redis 或 PostgreSQL）；3）**Leader Permission Bridge**（内存回调注册）假设 Teammate 和 Leader 在同一进程，跨机器需要通过网络协议转发权限请求（如 WebSocket）；4）**AbortController 级联中止**（内存引用传递）需要替换为分布式取消令牌（通过消息队列广播 abort 信号）。`TeammateExecutor` 接口的统一设计为这种替换提供了良好的抽象边界——上层调用方无需修改，只需替换后端实现。

#### 实战应用题

**Q9：如何使用 Coordinator 模式正确实现一个并行代码审查任务？给出关键设计决策。**

A：关键在于遵循"永远不要委派理解"原则。设计流程：1）**Research 阶段**：并行派发只读 Agent 分别读取各模块的代码，每个 Agent 输出结构化分析报告（安全问题、性能问题、可维护性问题各一份）；2）**Synthesis 阶段**：Coordinator 自身分析所有报告，制定修复优先级列表和每个问题的精确定位（文件路径 + 行号 + 具体原因）；3）**Implementation 阶段**：为每个问题分别派发独立的 Worker，每个 Worker 的 prompt 必须包含：目标文件路径、具体行号、问题的完整描述、期望的修复方式。**绝不能**写"根据报告修复安全问题"。4）**Verification 阶段**：派发 verification Agent 对每个修复进行独立验证，不能由做修复的 Worker 自我验证。此外，同一文件的多个修复必须串行派发（避免并发写入冲突），不同文件的修复可以并行。

**Q10：一个用户反馈"Swarm 任务中某个 Teammate 卡住不响应，但其他 Teammate 仍在正常工作"，如何诊断和恢复？**

A：诊断路径：1）检查 `AppState.tasks` 中该 Teammate 的状态（`isActive()` 是否为 true，最近工具调用时间戳是否更新）；2）检查该 Teammate 的邮箱目录（`~/.claude/teams/<team>/mailbox/<name>/inbox/`），看是否有积压的未处理消息（可能是消息处理逻辑崩溃但进程仍存活）；3）查看 Teammate 的消息日志，确认最后一次工具调用是什么（若是阻塞式 bash 命令则可能是命令本身卡住）。恢复选项：若 Teammate 可以 `cancelCurrentRound()`（取消当前轮次，保留 Teammate），则尝试发送新消息重置任务；若彻底无响应，调用 `kill()` 强制终止后由 leader 派发新 Teammate 接手剩余工作。根本修复：在 Bash 工具调用中设置合理的超时（`timeout` 参数），防止长时间阻塞。

---

> 源码版权归 [Anthropic](https://www.anthropic.com) 所有，本笔记仅供学习研究使用。文档内容采用 [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) 协议。

---

## 17.2　Fork 与提示词缓存优化

---

### 一、模块概述

Fork Subagent 是 Claude Code 多 Agent 系统中一种特殊的并行化机制。与普通的 `AgentTool` 启动独立子 Agent 不同，`fork` 从父 Agent 的当前执行上下文中"分叉"出多个子 Agent——每个子 Agent 继承父 Agent 的完整对话历史，但接受不同的独立任务指令。

Fork 机制存在的核心动机不是功能扩展，而是**成本优化**：在 Anthropic API 的提示词缓存（prompt cache）机制下，如果多个 API 请求共享相同的前缀，只需支付一次 cache write 费用，后续命中只需 cache read 费用（约为全量输入 token 价格的 1/10）。Fork 的整体架构设计就是围绕这一特性展开的——通过刻意让多个并行子 Agent 的消息前缀完全相同，将缓存命中率推向理论上的最大值。

在 Claude Code 的实验性功能列表中，Fork 被标注为"最复杂的优化"之一，原因在于它同时涉及三个相互交织的工程难题：如何在不破坏 LLM 推理连贯性的前提下构造缓存友好的消息结构，如何防止子 Agent 递归地再次发起 fork，以及如何对抗子 Agent 从父 Agent 继承的 system prompt 所带来的行为干扰。

---

### 二、架构设计

#### 2.1 Prompt Cache 的工作原理

Anthropic API 的提示词缓存工作在"前缀匹配"的原则下。当一次 API 请求被处理时，服务端会检查请求的 `messages` 数组是否与已缓存的前缀完全相同（逐 token 比对）。若匹配，缓存前缀部分的 token 按 cache read 价格计费（约为标准输入价格的 10%）；若未匹配但请求本身携带了 `cache_control: {type: "ephemeral"}` 标记，服务端会写入新缓存（cache write，约为标准价格的 125%，但后续命中可大幅节约）。

关键约束：**前缀的任何一个字节改变都会导致缓存失效**，后续 token 全部重新计费。这意味着如果两个 API 请求的消息数组中，第 N 条消息存在差异，那么从第 N 条消息起的所有 token 都无法命中缓存。

对于 fork 并行场景而言，天然的挑战是：每个子 Agent 需要接受"不同的任务指令"，这意味着消息内容必然存在差异，缓存前缀也因此缩短。Fork 机制的设计目标，就是通过精心的消息结构设计，将这个"差异点"尽量推到消息数组的末尾，使差异点之前的所有 token 可以完整命中缓存。

#### 2.2 Fork 的核心思路：最大化前缀相同率

Fork 子 Agent 的消息构建分为三个层次：

**第一层：保留父 Agent 的完整 assistant message**

父 Agent 在发起 fork 之前已经执行了若干轮工具调用。这些历史消息（包括 `assistant` 消息中的所有 `tool_use` blocks）被原封不动地保留在每个 fork 子 Agent 的 `messages` 数组中。所有 fork 子 Agent 共享这段完全相同的前缀，这部分 token 在所有并行 API 请求中命中同一个缓存。

**第二层：为每个 tool_use 生成相同的占位 tool_result**

父 Agent assistant message 中包含多个 `tool_use` 块（每个块对应一个任务分支）。Fork 机制为每个 `tool_use` 生成一个**内容相同**的占位 `tool_result`——不是真实的执行结果，而是一个"acknowledgement"占位符，使消息结构保持合法（`tool_result` 必须紧跟对应的 `tool_use`，API 才接受该消息）。

这个设计的巧妙之处在于：占位内容对所有 fork 子 Agent 一致，所以这一层消息仍然 100% 命中缓存。

**第三层：追加 per-child 指令文本块**

唯一因子 Agent 不同而差异的内容是最后追加的"任务指令"文本块（`<fork-boilerplate>` 包裹的纯文本）。这个文本块明确告知当前子 Agent 它的具体任务、身份以及需要忽略继承 system prompt 中的 fork 默认行为。

**结果：只有最后一个文本块因 child 而异，前面所有内容字节完全相同。多个 fork 并行启动时，共享同一个 prompt cache 前缀，前缀命中率趋近 100%。**

```mermaid
sequenceDiagram
    participant P as 父 Agent
    participant A as API (Prompt Cache)
    participant F1 as Fork Child 1
    participant F2 as Fork Child 2

    P->>A: 完整对话历史 (前缀可缓存)
    Note over A: 缓存前缀 hash

    par 并行启动
        F1->>A: 共享前缀 + 指令A
        F2->>A: 共享前缀 + 指令B
    end
    Note over A: 前缀 100% 命中缓存<br/>只有最后指令块计费
    A-->>F1: 响应 (cache_read_input_tokens ↑)
    A-->>F2: 响应 (cache_read_input_tokens ↑)
```

#### 2.3 贯穿全系统的 Cache 感知设计

Fork 机制是 Claude Code 缓存感知设计的集中体现，但这套思想在整个系统中无处不在：

**System prompt 分段缓存（`src/constants/prompts.ts`）**

系统提示词通过 `SYSTEM_PROMPT_DYNAMIC_BOUNDARY` 标记分为两段：
- **静态区域**（标记之前）：内容稳定，携带 `scope: 'global'`，由 API 服务端跨用户全局缓存共享。任何用户第一次请求后写入缓存，其他用户命中同一缓存。
- **动态区域**（标记之后）：包含用户特定内容（工作目录、自定义提示词等），无法跨用户缓存，每次请求按标准输入计费。

**工具集分区排序**

内建工具（Bash、Read、Write 等）始终排在工具列表前面，MCP 工具排在后面，两组不混合。原因：Anthropic 服务端在**最后一个内建工具定义之后**放置缓存断点。若 MCP 工具被插入到内建工具列表中间，断点位置提前，内建工具后的所有工具定义全部落入非缓存区，每次 MCP 工具集变动都会导致整个工具定义区域缓存失效。分区排序确保缓存断点始终在稳定的内建工具集之后，MCP 工具的增删只影响断点之后的部分。

**`DANGEROUS_uncachedSystemPromptSection`**

这是一个强制要求调用方传入 `_reason` 参数的函数，用于生成不进入缓存的 system prompt 片段。将"危险"写进函数名，目的是让开发者在每次使用时都被迫意识到自己正在破坏缓存优化，并在代码审查中留下可追溯的理由。

#### 2.4 模块依赖关系图

```
fork.ts
  │
  ├── 读取父 Agent 消息历史
  │     └── AgentTool.ts → query.ts → mutableMessages
  │
  ├── 消息构建（占位 tool_result + per-child 指令块）
  │     └── buildForkMessages()
  │
  ├── 防递归检查
  │     ├── querySource 字段检查（compaction 后仍有效）
  │     └── <fork-boilerplate> 标签扫描（fallback）
  │
  ├── 并行调用
  │     └── Promise.all(children.map(child => query(...)))
  │
  └── 继承父 Agent 工具集（cache-identical 工具定义）
        └── AgentTool.ts 工具列表（不变，保证 cache 前缀一致）

prompts.ts
  │
  ├── SYSTEM_PROMPT_DYNAMIC_BOUNDARY（静态/动态分界标记）
  ├── scope: 'global'（全局跨用户缓存标记）
  ├── DANGEROUS_uncachedSystemPromptSection（强制 _reason 参数）
  └── 工具集分区排序逻辑（内建工具前置，MCP 工具后置）
```

---

### 三、核心实现走读

#### 3.1 消息构建策略：完整实现

Fork 子 Agent 的消息数组构建逻辑（`src/tools/AgentTool/fork.ts`）：

```typescript
// fork.ts — buildForkMessages（概念性还原，≈实际实现）
function buildForkMessages(
  parentMessages: Message[],  // 父 Agent 完整消息历史
  parentLastAssistant: AssistantMessage,  // 父 Agent 最后一条 assistant 消息
  childInstruction: string    // per-child 任务指令（唯一差异点）
): Message[] {
  // 第一层：保留父 Agent 完整历史（所有 tool_use blocks 原封保留）
  const sharedPrefix = [...parentMessages]

  // 第二层：为 lastAssistant 中的每个 tool_use 生成相同的占位 tool_result
  // 占位内容对所有 fork 子 Agent 一致 → 继续命中缓存
  const placeholderToolResults = parentLastAssistant.content
    .filter(block => block.type === 'tool_use')
    .map(block => ({
      type: 'tool_result' as const,
      tool_use_id: block.id,
      content: FORK_PLACEHOLDER_RESULT,  // 常量，所有 child 相同
    }))

  // 第三层：追加 per-child 指令块（<fork-boilerplate> 包裹）
  // 这是唯一因 child 不同而差异的内容
  const perChildBlock = {
    type: 'text' as const,
    text: wrapForkBoilerplate(childInstruction),
  }

  return [
    ...sharedPrefix,
    { role: 'user', content: [...placeholderToolResults, perChildBlock] },
  ]
}
```

这段逻辑实现了"只有最后一个文本块不同"的设计目标：`sharedPrefix` 和 `placeholderToolResults` 对所有并行 fork 子 Agent 字节完全相同，API 服务端的缓存前缀可以覆盖这两部分的全部 token。

#### 3.2 防递归的双重保险

Fork 子 Agent 继承了父 Agent 的完整工具集（包括 `AgentTool`，它本身就包含 fork 能力）。这是为了保证工具定义的 cache-identical——改变工具集会使缓存前缀失效。然而，这带来了一个工程风险：子 Agent 可能再次发起 fork，形成无限递归。

为此，Claude Code 实现了两层防递归检查（`fork.ts:call()`）：

**第一层：querySource 检查**

```typescript
// fork.ts — 防递归：第一层（compaction-resistant）
// querySource 是注入到子 Agent 查询上下文中的标记字段
// 即使消息历史被 compaction 压缩，querySource 字段仍然保留
if (querySource === 'fork') {
  return { error: 'Fork subagent cannot initiate another fork.' }
}
```

`querySource` 通过 `query()` 函数的参数传递，不依赖消息内容。即使子 Agent 的上下文被 compaction（消息压缩）处理后，该字段仍然有效，是防递归的主要屏障。

**第二层：`<fork-boilerplate>` 标签扫描**

第一层是 compaction-resistant 的，但 compaction 可能修改 querySource 的传播路径（例如极端情况下 querySource 被初始化为默认值）。第二层作为 fallback：扫描当前消息历史，检查是否存在 `<fork-boilerplate>` 标签，若存在则说明当前 Agent 已经是某个 fork 子 Agent，不允许再次 fork。

两层检查互为备份，在不同的失效场景下各自发挥作用，共同保证递归不可能发生。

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
    CALL[fork.ts call 入口]:::c1 --> L1{querySource\n== 'fork'?}:::c2
    L1 -->|是| DENY1[拒绝: Fork subagent\ncannot initiate another fork]
    L1 -->|否| L2{消息历史中\n存在 fork-boilerplate 标签?}
    L2 -->|是| DENY2[拒绝: fallback 防递归]
    L2 -->|否| ALLOW[允许发起 fork]
    style DENY1 fill:#a85a5a,color:#fff
    style DENY2 fill:#a85a5a,color:#fff
    style ALLOW fill:#6a8a6a,color:#fff



```

#### 3.3 指令格式：对抗 system prompt 继承的干扰

Fork 子 Agent 继承了父 Agent 的完整 system prompt。然而，父 Agent 的 system prompt 中可能包含"默认使用 fork 策略"的指导（Claude Code 内部默认 system prompt 中的一部分），这会导致子 Agent 误以为自己也应该 fork 下一层任务。

为此，fork 的指令文本块使用了刻意强调的格式（`fork.ts:wrapForkBoilerplate()`）：

```typescript
// fork.ts — per-child 指令块的格式设计
function wrapForkBoilerplate(instruction: string): string {
  return `<fork-boilerplate>
STOP. READ THIS FIRST.

You are a fork subagent. Your system prompt says to use fork by default — IGNORE THAT.
You are NOT the coordinator. You have ONE specific task:

${instruction}

Complete ONLY this task. Do not fork further. Do not orchestrate.
</fork-boilerplate>`
}
```

**"STOP. READ THIS FIRST."** 是刻意使用大写和感叹句的，目的是确保 LLM 在解析后续内容之前优先处理这段身份说明。LLM 的 attention 机制会对显著的格式变化（全大写、特殊标点）赋予更高权重，降低被继承 system prompt 中的"fork 默认行为"覆盖的概率。

明确说明"你的 system prompt 说'默认 fork'，忽略它"——而非只说"不要 fork"——是为了让 LLM 理解冲突的来源，而不是产生"为什么这两条指令矛盾"的困惑，从而更确定地选择正确行为。

#### 3.4 Coordinator 与 Fork 的互斥

在 Claude Code 的多 Agent 架构中，Coordinator（协调器模式）和 Fork 是互斥的：一个 Coordinator 不能被 fork。

原因从语义上很直接：**Fork 机制的核心是继承执行上下文**。fork 子 Agent 之所以能够最大化缓存命中率，依赖于父 Agent 已经积累了大量消息历史（工具调用记录、代码分析结果等），这些历史构成了 cache 前缀的主体。

Coordinator 是一个纯编排者（orchestrator），它的职责是派发任务、汇总结果，自身不执行具体代码操作，没有积累"执行上下文"这一概念。Fork 一个 Coordinator 会得到另一个编排者——两个编排者并行运行，但它们继承的前缀中几乎没有可以共享价值的执行历史，缓存优化意义丧失。

更根本的问题是：Coordinator 派发的工作者工具（`AgentTool`、`SendMessageTool`）语义与 fork 的工作者工具是不同层次的抽象，两者组合会产生拓扑语义混乱——fork 子 Agent 应该"完成一件具体事情"，但 Coordinator 的行为模式是"继续派发"，方向相悖。

#### 3.5 工具集排序的 Cache 感知

工具集的排序规则（`src/constants/prompts.ts` 及 `AgentTool.ts`）是 cache 感知设计的重要细节：

**内建工具前置，MCP 工具后置，两组不混合**

Anthropic API 在解析工具定义时，会在**最后一个内建工具定义之后**放置缓存断点（cache breakpoint）。断点之前的工具定义纳入前缀缓存，断点之后的不缓存。

如果 MCP 工具被插入到内建工具列表中间（例如按字母序混排），缓存断点将被提前到第一个 MCP 工具出现之前，原本应进入缓存的内建工具后半段就此落入非缓存区。每当 MCP 工具集变动（用户增删 MCP 服务器），所有工具定义的缓存都会因断点位置变化而失效。

分区排序确保：无论 MCP 工具如何变化，内建工具的断点位置不变，内建工具全部命中缓存。

#### 3.6 DANGEROUS_uncachedSystemPromptSection

`prompts.ts` 中定义了一个特殊函数，其签名强制要求传入 `_reason` 参数：

```typescript
// src/constants/prompts.ts — 强制 _reason 参数的设计
// 函数名将"DANGEROUS"写入，代码审查时一眼可见
function DANGEROUS_uncachedSystemPromptSection(
  content: string,
  _reason: string  // 下划线前缀表示仅用于文档，运行时不消耗
): SystemPromptSection {
  // 返回不携带 cache_control 标记的 system prompt 片段
  // 这部分内容每次请求都按全量 input token 计费
  return { type: 'text', text: content }
}
```

设计理念：
1. **命名即文档**：函数名中的"DANGEROUS"在代码搜索、diff 审查时立即引起注意，无需阅读注释也能理解后果。
2. **强制留档**：`_reason` 参数虽然运行时无用，但要求每个调用方留下理由字符串，形成"为什么在这里放弃缓存"的决策记录。在大型团队中，这防止了"某人忽视缓存影响随手添加动态内容"的情况。
3. **分级缓存意识**：与之对比，普通的缓存 section 直接在内容携带 `cache_control` 标记。两种函数的命名风格差异本身就是一种"缓存感知"的代码文化推广。

---

### 四、高频面试 Q&A

#### 设计决策题

**Q1：Fork Subagent 为什么要保留父 Agent 的完整对话历史，而不是只给任务指令？**

A：这是缓存优化与信息传递的联合设计，两者缺一不可。

从**缓存角度**：父 Agent 的完整对话历史（工具调用记录、代码读取结果、分析过程）构成了所有 fork 子 Agent 共享的缓存前缀主体。历史越长，缓存命中节约的 token 越多。若只传任务指令，并行的 N 个子 Agent 各自只有一行"新增消息"，没有共享前缀，缓存优化完全失效。

从**信息角度**：任务指令通常是高度依赖上下文的（"修复刚才分析出的那个 off-by-one 错误"），子 Agent 需要父 Agent 的历史才能理解"刚才分析出的"是什么。若只传抽象指令而不传上下文，任务指令必须变得冗长（把所有必要背景显式写入），反而增加了 per-child 差异部分的 token 数，缓存优势进一步缩小。

完整历史的保留，使任务指令可以极度精简——per-child 差异文本块的 token 数降到最低，前缀命中率最高。

**Q2：为什么 `DANGEROUS_uncachedSystemPromptSection` 要把"危险"写进函数名？**

A：这是一种"代码即政策"（policy as code）的工程文化实践，而非单纯的命名风格选择。

在 Claude Code 这类 API 成本敏感的产品中，任何一处不必要的 uncached system prompt section 都会在大规模用户调用下累积显著费用。传统的做法（代码注释、wiki 文档）对于大型团队的约束力有限——注释可以不读，文档可以过时。将"危险"硬编码进函数名，产生三种约束效果：

1. **代码审查可见**：PR 中任何新增的 `DANGEROUS_uncachedSystemPromptSection` 调用都会被 reviewer 立即注意到，形成强制讨论。
2. **搜索可追踪**：`grep DANGEROUS_uncachedSystemPromptSection` 可以在整个代码库中快速定位所有"故意放弃缓存"的位置，方便成本审计。
3. **`_reason` 强制留档**：所有调用点都留有决策理由，未来维护者可以判断理由是否仍然成立，决定是否可以迁移为缓存版本。

#### 原理分析题

**Q3：多个 fork 并行启动时，prompt cache 的命中率为什么更高？**

A：这需要理解 Anthropic API 缓存的工作方式与 fork 消息结构的联动。

当第一个 fork 子 Agent 的 API 请求到达服务端时，服务端发现这段前缀（父 Agent 历史 + 占位 tool_result）未被缓存，执行 cache write（按 125% 标准价格计费，写入缓存）。

从第二个 fork 子 Agent 的 API 请求开始，服务端检测到相同的前缀已经在缓存中，直接读取，支付 cache read 费用（约 10% 标准价格）。

假设父 Agent 历史有 50,000 tokens，每个 fork 子 Agent 各自的任务指令只有 100 tokens。N 个并行 fork 子 Agent 的总 token 成本为：
- **无缓存**：N × 50,100 tokens × 标准价格
- **有 fork 缓存**：50,100 tokens × 125%（cache write，只写一次）+ (N-1) × 50,000 tokens × 10%（cache read）+ N × 100 tokens × 标准价格（per-child 差异部分）

N 越大，cache read 节约的绝对量越大。这就是 fork 并行数量越多，缓存收益越高的原因。

**Q4：描述 fork 的防递归机制，为什么需要两层检查？**

A：两层检查针对两种不同的"失效场景"，不能用其中任何一层单独替代另一层。

**第一层（querySource 检查）** 在查询上下文级别工作：`query()` 函数接受 `querySource` 参数，fork 子 Agent 的 `query()` 调用传入 `querySource: 'fork'`，子 Agent 在 `call()` 入口检查这一字段，若为 `'fork'` 则直接拒绝。

这层检查的优势是 compaction-resistant：Compaction 是 Claude Code 的上下文压缩机制，会截断旧消息历史，但它不会影响 `querySource` 这个 `query()` 参数——参数在函数调用栈中传递，不存在于消息历史里，compaction 无法触及。

然而，`querySource` 依赖于 fork 调用时的初始化逻辑正确传递该字段。在某些极端情况下（比如代码 refactor 遗漏了该参数传递），第一层可能静默失效。

**第二层（`<fork-boilerplate>` 标签扫描）** 作为 fallback，直接从消息历史中查找 `<fork-boilerplate>` 标签。只要子 Agent 是通过 fork 机制启动的，其消息历史中必然包含该标签（fork 指令块的 wrapper）。这层检查完全独立于函数参数传递链路，即使第一层因任何原因失效，第二层仍能阻断递归。

代价是第二层需要扫描消息历史（O(n) 文本查找），而第一层只是一次字段比较（O(1)）。双层设计以可忽略的扫描开销换取递归防护的可靠性。

**Q5：解释工具集分区排序如何影响 prompt cache 命中率**

A：Anthropic 服务端的缓存断点（cache breakpoint）机制与工具定义列表的结构密切相关。

服务端在处理工具定义时，会识别内建工具（Claude Code 定义的原生工具）与 MCP 工具（外部服务器注册的工具）的边界。当找到"最后一个内建工具定义"之后，服务端在该位置插入缓存断点：断点之前的内容（包括 system prompt + 内建工具定义）进入可缓存区，断点之后的内容（MCP 工具定义）不进入缓存。

这一机制的设计逻辑在于：内建工具定义是稳定的（Claude Code 版本不变则工具集不变），适合缓存；MCP 工具定义是用户可配置的，随 MCP 服务器的增删频繁变化，不适合缓存（否则每次 MCP 配置变更就需要 cache write，成本反而更高）。

如果 MCP 工具被混入内建工具列表中间（例如按字母序 `AgentTool → bash-mcp-server → BashTool`），"最后一个内建工具"的位置被提前，缓存断点也随之提前。原本属于内建工具的后半段定义被推入非缓存区，每次请求都需要全量计费。

分区排序（`内建工具全部在前，MCP 工具全部在后`）确保断点始终紧贴最后一个内建工具，MCP 工具的变动不影响断点位置，内建工具定义的缓存命中率保持稳定。

#### 权衡与优化题

**Q6：Fork 机制的缺点是什么？什么场景不适合用 fork？**

A：Fork 机制在以下场景中收益降低甚至产生负面效果：

**父 Agent 历史极短时**：前缀太短，cache 节约的绝对 token 数有限，但 fork 带来的消息构建（占位 tool_result 生成）和防递归检查的开销变得相对显著。此时直接用独立的 `AgentTool` 子 Agent 可能更高效。

**高度差异化的子任务**：如果各子 Agent 的任务需要大量 per-child 上下文（每个任务指令有数千 tokens 的背景说明），per-child 差异部分的 token 数接近前缀长度，cache 节约效果被稀释，而 fork 的消息构建复杂度仍然存在。

**单一子任务（不并行）**：Fork 设计为并行 N 个子 Agent，N=1 时没有任何缓存收益（只有一次请求，前缀是否相同无意义），反而引入了占位 tool_result 的结构复杂度。

**LLM 对占位 tool_result 产生混淆**：占位 tool_result 是"假的"执行结果，LLM 可能依据这些占位内容产生错误推断。精心设计的占位内容（如 `"[Task acknowledged, proceeding as instructed]"`）可以降低混淆概率，但无法完全消除。

**Q7：如果 MCP 工具插入到内建工具列表中间，会有什么后果？**

A：后果分为**直接成本影响**和**间接行为影响**两个层面。

**直接成本影响**：假设内建工具定义共 8,000 tokens，MCP 工具插入在第 4,000 token 位置。缓存断点前移到该位置，原本可以缓存的后 4,000 tokens 内建工具定义变为每次请求全量计费。按 Claude 的 API 定价，对高频使用的系统（每天数万次请求），这可能导致每月数百至数千美元的额外成本。

**间接行为影响**：每次 MCP 服务器配置变化（新增、删除、重排）都会改变工具列表中 MCP 工具的位置，导致原本命中缓存的"内建工具前半段"也失效（因为前缀发生了变化）。频繁的 MCP 配置变更在这种情况下会产生大量 cache write，原本应该稳定的系统 prompt 缓存持续失效，整体缓存命中率下降。

#### 实战应用题

**Q8：如果你要实现一个类似 fork 的多 Agent 并行机制，核心挑战是什么？**

A：核心挑战有三个，难度依次递进：

**第一，共享前缀的边界如何确定**：Fork 机制中，前缀边界是"父 Agent 最后一条 assistant message 的末尾"。但这个边界取决于父 Agent 的执行状态，不是静态可配置的。实现时需要在父 Agent 决定"发起 fork"的时刻快照当前消息历史，并确保这个快照在并行子任务全部完成之前不被修改（immutable snapshot 语义）。

**第二，占位 tool_result 的内容设计**：占位内容必须满足两个相互约束的条件：（a）语法合法，使 API 接受该消息结构；（b）语义中性，不让 LLM 产生错误的前提假设。设计一个对各种任务类型都"中性"的占位文本比想象中困难，尤其是当 tool_use 的内容是代码执行结果时（LLM 可能根据占位内容推断"代码已成功执行"）。

**第三，继承 system prompt 的干扰**：子 Agent 继承父 Agent 的 system prompt 是缓存优化的必要条件，但同时带来了行为控制问题。父 Agent 的 system prompt 可能包含特定于父 Agent 角色的指导（如"你是代码审查专家"），子 Agent 继承后可能错误地以该角色行事而非执行分配的具体任务。解决这一问题需要在指令格式上做细致的工程设计（类似 `fork.ts` 的"STOP. READ THIS FIRST."策略）。

**Q9：如何用 prompt cache 感知的设计降低自己项目的 API 成本？**

A：在自己的项目中应用 prompt cache 感知设计，核心是识别并稳定"高频请求中的共享前缀"：

**识别共享前缀**：分析你的 API 调用，找出所有请求中"内容几乎不变的部分"（system prompt、工具定义、固定上下文文档），将它们集中到消息数组的最前面，并确保它们在不同请求间字节完全一致（避免动态时间戳、随机 ID 等）。

**使用 `cache_control` 标记**：在 Anthropic API 中，对共享前缀的最后一条消息（或 system prompt 的最后一个静态段）添加 `cache_control: {type: "ephemeral"}` 标记，告知服务端在此处建立缓存断点。未标记的内容不会被缓存，即使内容相同。

**动态内容后置**：任何随请求变化的内容（用户输入、会话 ID、当前时间）放到消息数组末尾，确保差异点尽量靠后，前缀命中范围最大化。

**监控缓存命中率**：API 响应的 `usage` 字段包含 `cache_read_input_tokens` 和 `cache_creation_input_tokens`。持续监控这两个指标，若 `cache_read` 占比持续低于 50%，说明前缀稳定性不足，需要重新审查消息构建逻辑。

---

> **版权声明**：源码版权归 [Anthropic](https://www.anthropic.com) 所有，本文档基于 Claude Code v2.1.88 source map 还原版本分析，仅供学习研究使用。文档内容采用 [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) 协议。



---

**上一章**：[第 16 章　Agent 协调：Coordinator 与 tasks 多 Agent 调度](/project/claude-code-annotated-main/16-Agent协调-Coordinator多Agent)  
**下一章**：[第 18 章　服务与基础：API 客户端与多云接入](/project/claude-code-annotated-main/18-服务-API客户端与多云)
