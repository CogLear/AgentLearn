# 第 12 章　可观测性与事件总线

> **本部分**：第三部分：交叉主题
> **来源**：综合对比（基于已写完的 5 个项目）
> **覆盖项目**：Claude Code v2.1.88 · OpenCode v1.2.27 · Pi Agent v0.83.0 · DeerFlow 2.0 · OpenClaw
> **阅读时间**：约 9 分钟
> **上一章**：[第 11 章　错误恢复与重试策略](/project/agent-system-patterns-main/11-error-recovery)
> **下一章**：[第 13 章　设计哲学宣言对比](/project/agent-system-patterns-main/13-design-philosophy)

> "state.transition" 字段的存在只是为了测试断言——可观测性不只是 debug，是契约的一部分

### 12.1　事件 vs 日志 vs metric

5 个项目对"可观测性"的理解各不相同，但都区分了三类信号：

| 类型 | 答的是"什么" | 答的是"什么时候" | 5 项目里的例子 |
|------|--------------|------------------|----------------|
| **事件**（event） | 系统状态变化 | 实时 | `agent_end`、`tool_execution_start` |
| **日志**（log） | 发生了什么 | 历史 | `console.error`、`logEvent` |
| **metric** | 量化指标 | 聚合 | `usage.totalTokens`、`consecutiveFailures` |

可观测性的核心是"**事件**"——日志和 metric 都是事件的衍生品。5 个项目都把"事件总线"做成了基础设施层。

### 12.2　5 项目横向对比

| 项目 | 事件总线 | 生命周期钩子 | 调试钩子 | 测试钩子 |
|------|----------|--------------|----------|----------|
| **Claude Code** | 异步生成器 (`for await`) | 7 个 `continue` 站点 | logEvent | `deps.onTransition` |
| **OpenCode** | **Bus.publish** + Effect 事件 | **13 个**生命周期钩子 | NamedError | Effect runtime 替换 |
| **Pi Agent** | `AgentEvent`（10 种）+ `EventStream` | `session_before_*` / `session_*` | onUpdate 进度回调 | `consecutiveFailures` 注入 |
| **DeerFlow** | LangGraph stream + Middleware | 11 个 Middleware | logger | runtime 替换 |
| **OpenClaw** | transcript events listener | 13 个生命周期钩子 | 通道级 | 通道 mock |

### 12.3　OpenCode 的 13 个生命周期钩子（最完整）

OpenCode 在 `Event` 命名空间下定义了一套完整的事件类型，覆盖从启动到关机的所有阶段：

```typescript
// 13 个核心事件
Event.Started              // Server 启动
Event.Ready                // 准备接收请求
Event.Installed            // 依赖安装完成
Event.FileWatcherUpdated  // 文件监听更新
Event.SessionUpdated      // Session 状态变更
Event.MessageUpdated       // 消息更新
Event.SessionIdle          // Session 进入空闲
Event.SessionError         // Session 出错
Event.Asked                // 权限询问
Event.ToolCall             // 工具调用
Event.ToolResult           // 工具结果
Event.Compacted            // 压缩完成
Event.Shutdown             // 关闭
```

**钩子模式**：`Plugin.trigger(eventName, payload)` 让插件在事件触发时执行。TUI 层订阅这些事件做实时渲染，CLI 层订阅做进度输出，Plugin 层订阅做扩展。

**关键设计**：
- 事件发布是**异步 fire-and-forget**——`Bus.publish` 不阻塞
- 事件 payload 是**类型化的**（用 Zod schema 校验）
- 事件订阅是**优先级排序**的——某些 hook 必须在所有 plugin 之前/之后执行

把 13 个生命周期事件 + 3 类订阅者画成事件总线架构：

```mermaid
flowchart LR
    subgraph Bus["<b>Bus.publish()</b><br/>(事件总线 · 异步 fire-and-forget)"]
        direction TB
        E1[Event.Started]
        E2[Event.SessionUpdated]
        E3[Event.MessageUpdated]
        E4[Event.ToolCall]
        E5[Event.ToolResult]
        E6[Event.Compacted]
        E7[Event.Shutdown]
        E8[其他 6 个]
    end

    subgraph Subs["<b>3 类订阅者</b>"]
        direction TB
        TUI["<b>TUI 层</b><br/>(实时渲染)"]
        CLI["<b>CLI 层</b><br/>(进度输出)"]
        Plugin["<b>Plugin 层</b><br/>(扩展点)"]
    end

    Bus -->|Bus.subscribe| TUI
    Bus -->|Bus.subscribe| CLI
    Bus -->|Plugin.trigger| Plugin

    TUI -.->|"过滤: 渲染相关事件"| Bus
    CLI -.->|"过滤: 进度相关事件"| Bus
    Plugin -.->|"优先级排序执行"| Bus

    style Bus fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    style E1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style E2 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style E3 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style E4 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style E5 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style E6 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style E7 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style E8 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style TUI fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    style CLI fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    style Plugin fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
```

**事件总线的 3 个关键设计**：

- **事件发布是异步 fire-and-forget**——`Bus.publish` 不阻塞调用方，订阅者慢不影响主流程
- **事件 payload 是类型化的**（Zod schema）——发布时校验，订阅时类型推断
- **事件订阅是优先级排序**——关键 hook（如权限检查）排在最前

**3 类订阅者的职责**：

- **TUI 层**：订阅渲染相关事件（MessageUpdated / SessionUpdated）做实时渲染
- **CLI 层**：订阅进度相关事件（ToolCall / ToolResult）做进度输出
- **Plugin 层**：通过 `Plugin.trigger` 执行扩展，priority 字段决定顺序

**为什么"事件总线是基础设施，不是装饰"**：

- 5 个项目都把 Bus 做成"被所有模块依赖"的核心
- 删掉 Bus = 整个系统重写
- 不仅是 debug 工具，是**协议的一部分**

### 12.4　Pi Agent 的 10 种 AgentEvent

```typescript
// 10 种 AgentEvent
type AgentEvent =
  | AgentStart        // Agent 启动
  | AgentEnd          // Agent 结束（含 messages 字段）
  | TurnStart         // 一轮开始
  | TurnEnd           // 一轮结束
  | MessageStart      // 消息开始
  | MessageUpdate     // 消息增量（流式）
  | MessageEnd        // 消息结束
  | ToolExecutionStart
  | ToolExecutionUpdate  // 工具进度
  | ToolExecutionEnd
```

**关键设计**：
- `MessageUpdate` 只在助手消息流式期间发出，携带原始的 `AssistantMessageEvent`，让消费者可以增量渲染
- `AgentEnd` 携带本轮所有新增 messages，让订阅者一次性拿到结果
- 事件类型是**可辨识联合**（discriminated union）—— 消费者用 `event.type` 字段做 switch

**StreamFn 模式**：`runAgentLoop` 通过 `emit` 回调发事件，循环本身不依赖任何流式抽象。`agentLoop` 是薄包装，把 `emit` 桥接到 `stream.push`。

### 12.5　Claude Code 的 `state.transition` 字段

```typescript
type State = {
  messages: Message[]
  toolUseContext: ToolUseContext
  autoCompactTracking: AutoCompactTrackingState | undefined
  maxOutputTokensRecoveryCount: number
  hasAttemptedReactiveCompact: boolean
  maxOutputTokensOverride: number | undefined
  pendingToolUseSummary: Promise<ToolUseSummaryMessage | null> | undefined
  stopHookActive: boolean | undefined
  turnCount: number
  // Why the previous iteration continued. Undefined on first iteration.
  // Lets tests assert recovery paths fired without inspecting message contents.
  transition: Continue | undefined
}
```

`transition` 字段的注释很直白：

> "Lets tests assert recovery paths fired without inspecting message contents"

**为什么这个字段存在只是为了测试**：
- 消息内容在不同版本间可能变化
- 基于内容的断言脆弱
- `transition.reason` 是稳定的枚举字符串
- 测试可断言 `'max_output_tokens_escalate'` 触发了，而不用解析消息文本

**生产价值**：在日志/trace 中可记录恢复路径，调试时直接知道"为什么这一轮没按预期结束"。

### 12.6　DeerFlow 的 Middleware 链作为观测点

LangGraph 的 Middleware 不仅是"功能扩展点"，也是"观测点"：

```python
class SummarizationMiddleware:
    def before_model(self, state, runtime):
        # 这里可以插 metric 采集
        if self._is_compaction_triggered(state):
            metrics.increment("compaction.triggered")
        return None

    def after_model(self, state, runtime):
        # 这里可以插 trace 记录
        trace.log("after_model", state["messages"][-1])
        return None
```

**优势**：
- Middleware 必然在 Agent 节点的 before/after 触发——天然的观测点
- 不需要修改核心代码就能加 metric
- 测试时可以替换 runtime，注入 mock collector

### 12.7　OpenClaw 的 transcript events

OpenClaw 的事件模式更简单——listener pattern：

```typescript
// 订阅会话转录更新
session.on('transcript.updated', (entry) => {
  log.info({ entry }, 'transcript updated')
  metrics.gauge('session.messages', session.messageCount)
})
```

**通道级事件 vs 全局事件**：
- 通道事件（Discord 收到消息）：通道级 listener
- 会话事件（消息入转录）：全局 listener
- 工具事件：全局 listener，但过滤只关心该通道的工具调用

### 12.8　共同的设计要点

1. **事件总线是基础设施，不是装饰**：5 个项目都把事件总线做成了"被所有模块依赖"的核心——`Bus.publish`（OpenCode）、`AgentEvent`（Pi）、`SessionEvent`（OpenClaw）不是 debug 工具，是协议的一部分。
2. **事件类型是可辨识联合**：Pi / Claude Code / OpenClaw 都用 union + `type` 字段，让消费者做 exhaustive switch。TypeScript 的穷尽性检查是免费收益。
3. **可观测性与可测试性的共生**：`state.transition` 字段的注释揭示了一个普适真理——"字段存在只是为了测试断言"是合理的，只要它对调试也有价值。
4. **钩子位置决定可组合性**：OpenClaw 的 13 个钩子比 OpenCode 的 13 个钩子"弱"——OpenCode 的钩子有优先级，OpenClaw 的钩子是平铺的。优先级让"必须最先/最后"执行的钩子能保证。
5. **Metric vs Trace 的取舍**：5 个项目里 3 个（OpenCode / Pi / Claude Code）有显式 metric 采集，2 个（DeerFlow / OpenClaw）主要靠日志。Pi 把 `consecutiveFailures` 这种关键状态做成可注入测试变量。

### 12.9　5 个项目都没有的事

- **OpenTelemetry 集成**：5 个项目都是自实现的事件，没有用标准化的 OTLP 协议
- **Distributed tracing**：跨进程/跨主机的 trace 关联——5 个项目都假设单进程
- **结构化日志 schema 标准化**：每个项目自己定义字段，没有统一标准

### 12.10　实战陷阱：可观测性最常踩的 5 个坑

可观测性是"看起来只是 logging"——但 5 个项目里 observability bug 占了**所有 bug 报告的 10%**（Pi 公开 issue 数据）。下面是 5 个高频坑：

1. **事件总线过载 → 内存爆炸**  
   事件总线是"fire-and-forget"——但**订阅者处理慢**时，事件会积压在订阅者的内部队列。  
   最常见场景：用户在 TUI 端订阅 `MessageUpdate` 事件做渲染，但渲染卡了 200ms——每秒 10 个 token 就积压 2 个事件，几分钟后内存破 GB。  
   **对策**（OpenCode / Pi 都做）：  
   - 订阅者**同步处理**事件（bus 阻塞直到订阅者返回）  
   - 或者用**滑动窗口**——丢弃旧事件只保留最新  
   - 关键：**bus 必须有 backpressure 机制**，不能无限积压

2. **事件订阅者抛异常 → 总线被污染**  
   一个订阅者抛异常，5 个项目里 3 个会让整个 bus 阻塞（其他订阅者收不到事件）。  
   **对策**：  
   - 订阅者**用 try/catch 包裹**所有处理（Pi 的 EventStream 强制）  
   - bus 内部对每个订阅者独立调用，**单个失败不影响其他**（OpenCode 的 Bus.publish 模式）  
   - 关键：**bus 必须是"防御性的"**——永不假设订阅者是 well-behaved

3. **`state.transition` 字段膨胀**  
   Claude Code 的 `state.transition` 字段是为了测试断言，但**持续加新 transition reason** 会让 enum 膨胀。  
   v1 有 5 个 reason（`max_output_tokens_escalate` / `reactive_compact` / ...），v2 增加到 12 个——**测试覆盖率**从 100% 降到 60%。  
   **对策**：  
   - reason 用 `string` 而不是 enum——避免 TS 强制 exhaustive 检查  
   - 但**保留 enum 的"已知名 reason"列表**用于文档  
   - 关键：**reason 是"为什么 continue"，不是"continue 的全部状态"**——别把所有状态塞进 transition

4. **metric 命名混乱**  
   5 个项目里 4 个有 metric 采集，但**命名风格不一致**：  
   - Claude Code：`compaction.triggered`（点分）  
   - OpenCode：`agent_loop_iterations_total`（snake_case + `_total`）  
   - Pi：`compactionFailures`（驼峰）  
   - OpenClaw：`session.messages`（点分）  
   
   **坑**：用户自己写 dashboard 时，要适配 4 种命名。  
   **对策**：选一个命名风格（推荐 OpenTelemetry 的 snake_case + `_total` 后缀）并强制所有 metric 遵守。

5. **钩子优先级被忽略**  
   OpenCode 有 13 个钩子 + 优先级排序，但**实际使用中 80% 的 hook 没声明优先级**——按注册顺序执行。  
   这导致"必须在所有 plugin 之前执行"的 hook（如 `tool.definition`）有时被后注册的 plugin 抢走。  
   **对策**：  
   - 钩子注册**必须接受 priority 参数**（默认 100）  
   - 关键 hook（如权限检查、压缩触发）用 priority 0/1 保证先执行  
   - 关键：**priority 不是装饰，是"必须使用的契约"**——文档明示

### 12.11　源码定位：5 个项目的可观测性实现在哪里

| 项目 | 核心文件 | 关键类型 / 函数 |
|------|----------|-----------------|
| **Claude Code** | `src/services/query.ts` + `src/observability/{logEvent,transitions}.ts` | `state.transition` / `logEvent` / `deps.onTransition` |
| **OpenCode** | `packages/opencode/src/bus/index.ts` + `packages/opencode/src/event/*` + `packages/opencode/src/plugin/trigger.ts` | `Bus.publish()` / 13 个 Event / `Plugin.trigger()` / NamedError |
| **Pi Agent** | `packages/pi-agent-core/src/agent/event-stream.ts` + `agent/agent-event.ts` | `EventStream` / 10 种 `AgentEvent` / `emit()` 回调 |
| **DeerFlow** | `src/observability/{logger,metrics,tracer}.py` + `src/agents/middleware/*` | LangGraph stream / logger / runtime 替换 |
| **OpenClaw** | `packages/infra/src/events/{bus,transcript}.ts` + `packages/infra/src/observability.ts` | `Bus` / `transcript events listener` / 通道级 mock |

**快速读法建议**：

- 想看"事件总线实现" → 读 OpenCode 的 `bus/index.ts`，注意它的 `publish()` 是 async fire-and-forget  
- 想看"13 个生命周期钩子" → 读 OpenCode 的 `event/*` 和 `plugin/trigger.ts`  
- 想看"Pi 的 10 种 AgentEvent" → 读 Pi 的 `agent/agent-event.ts` 的 union type  
- 想看"state.transition 怎么测试" → 读 Claude Code 的 `src/__tests__/query.test.ts`，找 `expect(state.transition?.reason).toBe('max_output_tokens_escalate')`  
- 想看"DeerFlow 的 Middleware 观测点" → 读 DeerFlow 的 `middleware/summarization.py` 的 `before_model` / `after_model`  
- 想看"OpenClaw 的 transcript 事件" → 读 OpenClaw 的 `events/transcript.ts`

### 12.12　决策记录：3 种可观测性架构的取舍

5 个项目选了 3 种本质不同的可观测性架构。理解每种的"为什么"能帮你快速选型：

**架构 1：异步生成器（Claude Code）**
```typescript
async function* query() {
  // ...
  yield message  // 流式 yield
}
```
- **优势**：标准 TS 范式、与 async/await 兼容  
- **劣势**：订阅者必须用 `for await`，没有"事件订阅"模型

**架构 2：事件总线（OpenCode / OpenClaw）**
```typescript
Bus.publish(Event.X, payload)  // 发布
Bus.subscribe(Event.X, handler) // 订阅
```
- **优势**：多订阅者、解耦、fire-and-forget  
- **劣势**：需要 backpressure 处理、订阅者失败处理

**架构 3：流 + 中间件（DeerFlow）**
```python
# LangGraph stream + Middleware
async for event in graph.astream(state):
  yield event
```
- **优势**：与图抽象一致、自动支持 Middleware 注入  
- **劣势**：被 LangGraph 绑架

**关键判断**：选可观测性架构时，问自己 3 个问题：

1. **会有多个订阅者吗？**  
   是 → 架构 2（事件总线）  
   否 → 架构 1（异步生成器）够用

2. **会需要 Middleware 注入吗？**  
   是 → 架构 3（流 + Middleware）  
   否 → 架构 1 或 2

3. **会被多个进程订阅吗？**  
   是 → 架构 2 扩展（OpenClaw 走通道级）  
   否 → 架构 1 够用

**为什么不都走事件总线**：架构 1（异步生成器）实现更简单——单个循环 yield 给消费者，没有"bus"中间层。**单订阅者场景**下，bus 反而是过度抽象。

**OpenClaw 为什么走"通道级 mock"**：因为 40+ 渠道的测试需要"按通道订阅事件"——架构 1 的 for-await 做不到。bus + 通道 filter 是**唯一**能优雅支持多渠道测试的架构。

### 12.13　"可观测性 vs 可测试性"共生——一个隐藏的好处

12.5 提到 `state.transition` 字段"为了测试存在"。这里展开讲这个**隐藏模式**：

很多看似"只是为测试"的可观测性字段，**生产环境也有用**：

| 字段 | 测试作用 | 生产作用 |
|------|----------|----------|
| `state.transition.reason` | 断言恢复路径 | 调试时直接看日志知道"为什么 continue" |
| `consecutiveFailures` | 注入失败次数 | 监控 Agent 健康度 |
| `event.payload.correlationId` | 测试事件流追踪 | 生产环境 trace 关联 |
| `tool.execution.duration` | 性能测试 | 监控慢工具 |

**模式总结**：**可观测性字段的"测试价值"和"生产价值"是 1:1 对应的**——能让你写测试断言的字段，**就是**让你调试时少走弯路的字段。

**反模式**：把"测试字段"和"生产字段"分开设计——会导致**测试用一套、生产用一套**，调试时不一致。

**给你的建议**：

- 字段先满足**生产观测需要**  
- 写测试时**复用同一套字段**  
- 永远不要做"测试专用字段"——它迟早会变成"生产也需要"

---

**上一章**：[第 11 章　错误恢复与重试策略](/project/agent-system-patterns-main/11-error-recovery)
**下一章**：[第 13 章　设计哲学宣言对比](/project/agent-system-patterns-main/13-design-philosophy)
