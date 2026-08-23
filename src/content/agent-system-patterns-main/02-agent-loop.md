# 第 2 章　Agent 循环

> **本部分**：第二部分：九大模块
> **来源**：综合对比（基于已写完的 5 个项目）
> **覆盖项目**：Claude Code v2.1.88 · OpenCode v1.2.27 · Pi Agent v0.83.0 · DeerFlow 2.0 · OpenClaw
> **阅读时间**：约 10 分钟
> **上一章**：[第 1 章　Provider / LLM 抽象层](/project/agent-system-patterns-main/01-provider)
> **下一章**：[第 3 章　工具系统](/project/agent-system-patterns-main/03-tools)

> 200 行 vs 1700 行——综合体和最小化路线的根本分歧在这里

### 2.1　共同的骨架

无论代码量是 200 行（Pi）还是 1700+ 行（Claude Code），5 个项目的核心循环形状几乎一样：

```text
while (true) {
  // 1. 预处理：上下文压缩、内存注入、checkpointer 加载
  state = await preprocess(state)

  // 2. 调用模型（流式）
  for await (const event of callModel(state)) {
    yield event  // 流式输出
    if (hasToolUse(event)) toolCalls.push(event.toolUse)
  }

  // 3. 检查终止条件
  if (noToolUse || hasError) {
    if (hasFollowUp(state)) continue
    break
  }

  // 4. 并发执行工具
  results = await Promise.all(toolCalls.map(execute))
  state.messages.push(...results)
}
```

把这 4 步画成流程图，就是 5 个项目共同的循环形状：

```mermaid
flowchart TD
    Start([开始]) --> Prep["<b>1. 预处理</b><br/>压缩 · 内存注入 · 加载 checkpoint"]
    Prep --> CallModel["<b>2. 调用模型</b><br/>流式响应 for await event"]
    CallModel --> StreamCheck{"流式输出中?"}
    StreamCheck -->|"增量 token"| Yield["yield 给消费者<br/>(TUI/SDK 实时渲染)"]
    Yield --> StreamCheck
    StreamCheck -->|"tool_use 出现"| Collect["累积 tool_calls"]
    StreamCheck -->|"流结束 / end_turn"| StopCheck{"无工具调用<br/>或 end_turn?"}
    StopCheck -->|"是"| FollowupCheck{"有 follow-up?"}
    FollowupCheck -->|"是"| Prep
    FollowupCheck -->|"否"| Done(["结束"])
    StopCheck -->|"否 + 错误"| HandleErr["处理错误<br/>扣留 / 重试 / 降级"]
    HandleErr --> CallModel
    StopCheck -->|"否 + 有工具"| ExecTools["<b>3. 并发执行工具</b><br/>Promise.all execute"]
    ExecTools --> Append["<b>4. 结果回灌 context</b><br/>messages.push results"]
    Append --> Prep

    style Prep fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    style CallModel fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    style ExecTools fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    style Append fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style Start fill:#ece9f7,stroke:#5a4d8a,color:#2d264a
    style Done fill:#ece9f7,stroke:#5a4d8a,color:#2d264a
```

### 2.2　五种实现的差异

| 项目 | 循环容器 | 状态管理 | 决策外推 | 复杂度 |
|------|----------|----------|----------|--------|
| **Claude Code** | `async function* query()` 生成器 | `State` 对象整体替换 + `transition` 字段 | 10 个 `continue` 站点 + 7 级压缩 + 5 类错误恢复 | **潜艇式**（1700+ 行） |
| **OpenCode** | `Processor` 事件驱动 + `prompt.ts` | `MessageV2` + `Part` | `finish-step` 事件触发后续 + `doom_loop` 检测 | 中等 |
| **Pi Agent** | `runAgentLoop` 同步函数 + `EventStream` 包装 | `Agent` 类的可变状态 + 防御性复制 | **6 个"must not throw"回调** 全部外推 | **最简**（核心 ~200 行） |
| **DeerFlow** | LangGraph `StateGraph`（图） | `ThreadState` TypedDict + Reducer | 节点 = 函数，条件边 = 路由 | 中等（图抽象吸收复杂度） |
| **OpenClaw** | Manager 调度 + 消息总线 | `SessionEntry` JSON + 内存缓存 | 事件总线 + Bus.publish | 高（多通道耦合） |

### 2.3　Pi 的最小化哲学 vs Claude Code 的综合体哲学

这是 5 个项目里**最值得讨论**的差异。

**Pi Agent 的设计**（核心循环 200 行）：

```typescript
// Pi 的核心循环，简化
async function runLoop(config) {
  while (true) {                              // 外层：follow-up
    let currentContext = config.context
    let hasMoreToolCalls = true
    while (hasMoreToolCalls || hasPending()) {  // 内层：工具调用
      emit("turn_start")
      const response = await streamAssistantResponse(currentContext)
      const toolBatch = await executeToolCalls(response.toolCalls)
      hasMoreToolCalls = !toolBatch.terminate
      emit("turn_end")
      if (config.shouldStopAfterTurn()) break
    }
    if (!config.getFollowUpMessages().length) break
  }
}
```

Pi 把所有复杂性都外推到**回调合约**：
- `transformContext`：负责压缩（默认实现是个 pass-through）
- `convertToLlm`：负责把内部消息翻译成 provider 协议
- `shouldStopAfterTurn`：决定何时优雅停止
- `getSteeringMessages` / `getFollowUpMessages`：处理用户插入和续接
- `prepareNextTurn`：轮间换模型/上下文

合约规定"**must not throw or reject**"——所有失败编码进返回值。循环内部几乎没有 `try/catch`。

**Claude Code 的设计**（核心循环 1700+ 行）：

```typescript
// Claude Code 的核心循环，简化
async function* queryLoop(params) {
  let state: State = initializeState(params)
  while (true) {
    state = applyToolResultBudget(state)         // ① 工具结果截断
    state = snipCompactIfNeeded(state)           // ② 片段压缩
    state = microcompact(state)                  // ③ 单条工具结果压缩
    state = contextCollapse(state)               // ④ 渐进折叠
    state = await autocompact(state)             // ⑤ 自动完整压缩
    if (isOverLimit(state)) { ... }

    let withheld = false
    for await (const message of callModel(state)) {
      if (reactiveCompact?.isWithheldPromptTooLong(message)) {
        withheld = true                          // 扣留模式
      }
      if (isWithheldMaxOutputTokens(message)) {
        state = handleMaxTokensRecovery(state)   // 恢复机制
        break                                    // 续接
      }
      if (!withheld) yield message
    }

    if (hasFollowUp) continue
    if (exhausted) break
  }
}
```

循环内部直接处理 4 级压缩、2 类错误恢复、输出 token 上限 3 次重试、断路器……

**对比的意义**：

- **Pi 的优势**：核心循环极易理解、测试、扩展。修改行为只需要替换回调，不需要碰循环本体。代价是"循环外的人"必须有纪律——所有协作者必须遵守"永不抛出"契约。
- **Claude Code 的优势**：所有保护机制都内聚在循环里，"一个地方看完所有边界情况"。代价是循环成了"潜艇"——1700 行加上恢复阶梯、扣留模式、断路器，加上 7 级压缩、10 种终止原因，普通人读不完。
- **OpenCode 走中间路线**：用 Effect 框架 + Processor 事件模型把决策外推到事件处理函数。
- **DeerFlow 走最外推路线**：用 LangGraph 的图抽象把决策外推到"条件边的路由函数"，循环本身被框架接管。
- **OpenClaw 走多通道扩展路线**：循环不是单体的，而是被"通道"分发到不同入口。

**为什么 Pi 能这么"小"？** 关键在于它把"压缩"理解为"上下文视图的转换"而不是"循环内部的步骤"——压缩不在循环里发生，而是在 `transformContext` 回调里作用于"下一次模型调用前的快照"。Claude Code 把压缩放在循环内部、还要和"调用模型""处理响应"交错，就复杂了。

把两边的循环形状分别画出来，"内聚 vs 外推"的区别一眼可见——**先看 Pi**：

```mermaid
flowchart TB
    P1(["开始"]) --> P2["外层 while<br/>(follow-up)"]
    P2 --> P3["内层 while<br/>(工具调用)"]
    P3 --> P4["emit turn_start"]
    P4 --> P5["streamAssistantResponse<br/>(调 transformContext 压缩)"]
    P5 --> P6["executeToolCalls<br/>(三段管线)"]
    P6 --> P7{"toolBatch.terminate?"}
    P7 -->|"否"| P3
    P7 -->|"是"| P8{"follow-up?"}
    P8 -->|"是"| P2
    P8 -->|"否"| PEnd(["结束"])

    P5 -.->|"6 个 must-not-throw 回调"| P9["convertToLlm<br/>shouldStopAfterTurn<br/>prepareNextTurn<br/>getSteeringMessages"]
    P4 -.->|"压缩 / 协议转换"| P9

    style P1 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a
    style PEnd fill:#ece9f7,stroke:#5a4d8a,color:#2d264a
    style P2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    style P3 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    style P5 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    style P6 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    style P9 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
```

**再看 Claude Code**——同样的入口、完全不同的形状：

```mermaid
flowchart TB
    C1(["循环开始"]) --> C2["① 工具结果截断<br/>(零成本)"]
    C2 --> C3["② snip compact"]
    C3 --> C4["③ micro compact"]
    C4 --> C5["④ context collapse"]
    C5 --> C6["⑤ auto compact<br/>+ 断路器"]
    C6 --> C7{"溢出?"}
    C7 -->|"是"| C8["reactive compact<br/>(扣留模式)"]
    C7 -->|"否"| C9["callModel 流式"]
    C8 --> C9
    C9 --> C10{"withheld?"}
    C10 -->|"max_output"| C11["3 步降级恢复"]
    C11 --> C9
    C10 -->|"否"| C12["yield 给消费者"]
    C12 --> C13["执行工具"]
    C13 --> C14{"继续?"}
    C14 -->|"是"| C2
    C14 -->|"否"| CEnd(["结束"])

    style C1 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a
    style CEnd fill:#ece9f7,stroke:#5a4d8a,color:#2d264a
    style C2 fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    style C3 fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    style C4 fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    style C5 fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    style C6 fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    style C8 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    style C11 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    style C12 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style C13 fill:#dce4f5,stroke:#3860a8,color:#1f335e
```

**看图说话**：

- **Pi 走"骨架 + 回调"路线**（上图）：循环本体只做"调用 → 执行 → 检查"，4 个绿色节点；所有压缩/协议转换/停止判断都在黄色回调里完成，循环完全不知道有这些事。**8 个节点**就能表达完。
- **Claude Code 走"潜艇 + 阶梯"路线**（下图）：循环内部 5 步压缩（红色）+ 2 类错误恢复（黄色），所有边界情况都在循环里处理——蓝色节点（yield / 工具执行）是唯一的"业务逻辑"，其余都是"保护机制"。**14 个节点**。
- **同样的输入、完全不同的形状**：节点数 8 vs 14 = 复杂度差异的**直接证据**。这是"哲学 → 架构 → 代码"因果链的典型案例。

### 2.4　共同的设计要点

1. **流式响应**：`async iterator` 是 4/5 的选择（Pi 用 `EventStream` 包装，OpenCode 用 Effect stream，DeerFlow 用 LangGraph stream）。
2. **工具并发**：3/5 支持并行执行工具（Pi / OpenCode / DeerFlow）。Claude Code 通过 `StreamingToolExecutor` 在流式响应过程中提前开始工具。
3. **可注入依赖**：`deps` 对象（Claude Code）、Effect ServiceMap（OpenCode）、LangGraph runtime（DeerFlow）——让测试能 mock 模型调用。
4. **断路器**：仅 Claude Code 显式实现（连续 3 次 AutoCompact 失败后停止），但其他项目都有等价机制（Pi 的 `consecutiveFailures` 计数、OpenCode 的 `doom_loop` 检测）。

### 2.5　实战陷阱：Agent 循环最常踩的 5 个坑

循环是 Agent 系统的"心脏"——坑也最致命：

1. **流式响应中处理"并发工具调用"的顺序**  
   当 LLM 在一次响应里**同时**返回 3 个 tool_call（`grep`、`read`、`bash`），循环开始执行它们。但：  
   - 这些 tool_call 的**语义顺序**是什么？模型生成时的顺序？还是执行时的完成顺序？  
   - 5 个项目的处理：  
     - Claude Code：`StreamingToolExecutor` 保持原始顺序，即使它们并发完成  
     - OpenCode：`Promise.all` + `Map<toolCallId, ToolPart>`，按 ID 保留顺序  
     - Pi：`executeToolCalls` 严格按 toolCalls 数组顺序串行调用 `tool.execute()`  
     - DeerFlow：LangGraph 节点并行但 Reducer 按 message 顺序合并  
   
   **坑**：如果消费者依赖"完成顺序"判断逻辑（比如"看 bash 结果再决定下一步"），并发执行就**破坏了语义**。  
   **对策**：工具调用结果**必须按模型生成的顺序**回灌到 context，不能按完成顺序。

2. **循环的"早退"语义不统一**  
   什么时候循环应该"提前结束"？5 个项目的判断标准不同：  
   - 模型 `stopReason: "end_turn"` → 全都结束  
   - 模型 `stopReason: "max_tokens"` → 全都触发恢复而非结束  
   - 用户按 Ctrl+C → 4/5 优雅退出（保留状态），1/5 硬终止（Pi 选了优雅）  
   - 工具返回 `{ terminate: true }` → 全都退出  
   - 但**工具结果包含特殊指令**（如 `<system-reminder>task complete</system-reminder>`）→ 4/5 通过 SystemPrompt 解析，1/5（DeerFlow）通过 Middleware  
   
   **坑**：用户按 Ctrl+C 中断后，下次启动会"重放"未完成的步骤——因为循环没正确记录"中断点"。  
   **对策**：循环必须**显式记录 `lastCompletedTurn`**，中断时 flush 到 session，重启时从 `lastCompletedTurn + 1` 开始。

3. **中断后恢复：context 中断时的状态**  
   长任务跑 30 分钟后用户按 Ctrl+C——`for await` 循环被中止，但：  
   - 已经发给 LLM 的部分响应 → 在不在 context 里？  
   - 已经在执行的工具 → 等它完成还是直接 kill？  
   - 已经完成但没回灌到 context 的工具结果 → 怎么办？  
   
   5 个项目的处理：  
   - Pi：循环对**外部中断透明**——下一次启动时根据 `LeafEntry` 重新构建 context，**已经执行的工具结果已经在持久层**  
   - Claude Code：依赖外部 `AbortController`，中断后下次启动"重放"已完成的工具  
   - OpenCode：Effect runtime 的 `Scope` 管理——所有副作用绑定到 scope，scope 关闭时清理  
   - OpenClaw：通道级中断——`Ctrl+C` 在 Discord 渠道是"停止回复这条消息"，不影响其他渠道  
   
   **关键洞见**：循环的"中断恢复"是**持久层决定的，不是循环本身**——这印证了 9 章"持久化可插拔"的价值。

4. **状态机的可测试性**  
   循环是 5 个项目里**最难测试**的部分——因为它依赖 LLM、流式响应、工具执行。  
   5 个项目的测试策略：  
   - Pi：循环只测"骨架"——mock 6 个回调，验证调用顺序  
   - Claude Code：用 `deps` 注入 mock `callModel`，断言 `state.transition` 字段  
   - OpenCode：用 Effect TestClock 模拟时间、用 `ServiceMap` 替换 service  
   - DeerFlow：LangGraph 自带 `graph.compile()` 测试模式  
   - OpenClaw：通道级 mock——`MockChannel` 替换 Discord/Telegram 适配器  
   
   **黄金法则**：循环的测试**不验证 LLM 输出**——只验证"循环在 X 输入下到达 Y 状态"。LLM 输出靠 eval 测，不靠单测。

5. **性能：流式 + 并发 + 压缩的协同**  
   "流式 + 工具并发 + 压缩"三者协同能让循环跑得很快，但**协同错了反而更慢**：  
   - **场景 A**：流式响应已经开始 + 工具结果还没回灌 + 上下文已经满了  
     → 必须等流结束才能压缩，但压缩本身是阻塞 LLM 调用，**整个循环卡住**  
   - **场景 B**：4 个并发工具中 1 个慢，其他 3 个早完成  
     → 早完成的结果**闲置等慢的那个**，浪费 token 预算  
   - **场景 C**：压缩触发后旧消息被砍，但 LLM 正在流式生成基于旧消息的工具调用  
     → LLM 看到"context mismatch"错误，重试浪费配额  
   
   **对策**（Pi 最优雅）：  
   - `transformContext` 回调在**每次 LLM 调用前**触发，不在循环内部触发  
   - 工具并发**按批次**——同一批一起发，结果一起收  
   - 压缩和 LLM 调用**用同一个锁**——避免压缩和响应互相打架

### 2.6　源码定位：5 个项目的循环实现在哪里

| 项目 | 核心文件 | 关键类型 / 函数 |
|------|----------|-----------------|
| **Claude Code** | `src/services/query.ts` + `src/services/queryEngine.ts` | `query()` async generator / `queryEngine` / `state.transition` / 10 个 `continue` 站点 |
| **OpenCode** | `packages/opencode/src/session/processor.ts` + `session/prompt.ts` + `session/loop.ts` | `Processor` / `Prompt` / `finish-step` 事件 / `doom_loop` 检测 |
| **Pi Agent** | `packages/pi-agent-core/src/agent/loop.ts` + `agent/event-stream.ts` | `runAgentLoop` / `runAgentLoopStream` / `EventStream` / 6 个回调 |
| **DeerFlow** | `src/agents/lead_agent.py` + `src/graph/state_graph.py` + `src/graph/nodes/*` | `LeadAgent` / `StateGraph` / 节点函数 / 条件边 |
| **OpenClaw** | `packages/agent/src/manager.ts` + `packages/agent/src/agent-loop.ts` | `AgentManager` / `runAgentLoop` / Bus 事件订阅 |

**快速读法建议**：
- 想看"综合体循环" → 读 Claude Code 的 `query.ts`，重点看 7 个 `continue` 站点和 4 级压缩
- 想看"最小化循环" → 读 Pi 的 `loop.ts`，注意循环本体只 ~200 行
- 想看"事件驱动循环" → 读 OpenCode 的 `processor.ts` 的 `Event` 流
- 想看"图抽象循环" → 读 DeerFlow 的 `state_graph.py` 的 `add_node` / `add_conditional_edges`
- 想看"多通道循环" → 读 OpenClaw 的 `manager.ts` 的 `dispatch` 函数

### 2.7　决策记录：综合体 vs 最小化 vs 中间路线的具体权衡

第 14 章会展开讨论"综合体 vs 最小化"的路线分歧——这里先给**做选型时**的判断标准：

**综合体（Claude Code 路线）适合：**

- 单一团队维护的旗舰产品
- 用户量 > 100 万 + SLA 承诺
- 不需要其他人扩展核心循环
- 团队有专门的"循环 owner"角色

**最小化（Pi Agent 路线）适合：**

- 教学 / 库 / 框架
- 团队规模小（< 5 人）
- 协作者有能力遵守"must not throw"契约
- 需要快速演化

**中间路线（OpenCode / DeerFlow）适合：**

- 团队规模中等（5-20 人）
- 需要支持第三方扩展
- 不想承担综合体的高维护成本
- 不想承担最小化的"必须靠纪律"风险

**为什么不都走中间路线**：中间路线的"效果"取决于**抽象层（Effect / LangGraph）的成熟度**——这两个框架都有自己的学习曲线和坑。Claude Code 选综合体是因为它不想被框架绑架；Pi 选最小化是因为它**自己就是抽象层**。

**判断你该选哪条路**的 3 个问题：

1. **谁会修改循环？**  
   只有核心团队 → 综合体可行  
   第三方会扩展 → 中间路线或最小化

2. **你愿意承担"循环大而全"还是"协作者必须有纪律"？**  
   承担前者 → 综合体  
   承担后者 → 最小化  
   都不想 → 中间路线

3. **有没有现成的图/Effect 框架适合你的语言？**  
   有 → 中间路线  
   没有 → 综合体或最小化

---

**上一章**：[第 1 章　Provider / LLM 抽象层](/project/agent-system-patterns-main/01-provider)
**下一章**：[第 3 章　工具系统](/project/agent-system-patterns-main/03-tools)
