# 第 06 章　AgentHarness——可持久化编排器

> **本部分**：第三部分：持久化编排
> **来源**：[_inbox/pi-agent-from-source-main/book/ch06-harness.html](https://kuwii.xyz/pi-agent-from-source/ch06-harness.html)
> **版本**：Pi Agent v0.83.0 · **许可**：CC BY 4.0（[原书许可](https://github.com/kuwii/pi-agent-from-source/blob/main/LICENSE)）
> **阅读时间**：约 7 分钟

> **[真源引用 · pi-agent-src v0.84.2（Sprint 2 校准）]**
> 核心真源文件: `packages/agent/src/harness/agent-harness.ts` + `harness/{events,reducer,system-prompt,skills,types}.ts`
>
> 1. **AgentHarness 入口** — `agent-harness.ts` L20+: `export class LaneBusy extends TaggedError("LaneBusy")<{ lane, operationId, ... }>`,harness 用 `TaggedError` 显式给错误打标签,而不是字符串。
> 2. **依赖注入** — `agent-harness.ts` L1-19: 从 `@earendil-works/pi-ai` 导入 `Api` / `AssistantMessage` / `Model` / `Usage` 等,严格分两层(ai vs agent core vs harness)。
> 3. **Hook 系统** — `harness/types.ts` + `harness/events.ts` 联合定义 hook 协议;`reducer.ts` 把事件流折叠成状态;`system-prompt.ts` / `skills.ts` 是 prompt 装配钩子。

*一个可持久化、由 hook 驱动的编排器：IO 依赖倒置、22 种类型化 hook、安全点落盘——以及产品层为什么最终绕开了它*

## 6.1　核心故意留下的空白 {#hook}

第 3 章的核心循环是纯净的：它只认识一个 `emit` 回调和一组"永不抛出"的配置槽位，不碰文件系统，不做持久化，不管压缩。这是刻意的设计——但也是不完整的。一个真实可用的 Agent 需要：把转录存到磁盘、上下文太长时压缩、在工具调用前后插入逻辑、管理 skills 和提示词模板、提供内置的文件/Shell 工具。

`pi-agent-core` 把这些"电池"装在一个独立的层里：Harness（`packages/agent/src/harness/**`）。它的核心是 `AgentHarness` 类（`packages/agent/src/harness/agent-harness.ts`，约 1,186 行），一个**可持久化、由 hook 驱动的编排器**，直接建立在 `runAgentLoop` 之上。

本章拆解这个层。但更重要的是，我们要回答一个架构问题：**为什么同一个包里既有最小核心、又有这个"电池齐全"的 Harness？** 以及一个更尖锐的问题：**为什么产品层 `pi-coding-agent` 最终没有用它，而是自建了编排器？** 这两个问题的答案，恰恰是"最小化核心"哲学最精微的体现。

---

## 6.2　Harness 在核心之上加了什么 {#additions}

核心 `Agent` 类（第 5 章）是一个内存里的循环包装器。`AgentHarness` 在它之上增加了一整套持久化与编排能力：

逐项说：

- **持久会话树**：Harness 持有一个 `Session`（第 5 章的树），把每一轮的消息持久化进去。
- **Hook 系统**：22 种类型化的 hook 事件，让外部代码在循环的关键节点插入逻辑。
- **压缩与分支摘要**：上下文太长时自动生成摘要，分支切换时生成分支摘要。
- **内置工具**：`bash`、`read`、`edit`、`write`，建立在 `ExecutionEnv` 抽象之上。
- **Skills 与提示词模板**：加载 `SKILL.md`、格式化提示词模板。
- **phase 状态机**：跟踪 harness 当前在做什么（idle/turn/compaction/...）。

>

关键在于：这些能力**都不在核心循环里**。核心循环依然纯净——Harness 是通过往核心的配置槽位里塞回调、订阅核心的事件流来实现这一切的。Harness 是核心的*消费者*，不是核心的*修改者*。

---

## 6.3　`ExecutionEnv`：把 IO 倒置出去 {#exec-env}

Harness 的内置工具要读写文件、执行命令。但它不直接用 `node:fs` 和 `node:child_process`——那会让它绑死在 Node 环境。它定义了一个 IO 抽象 `ExecutionEnv`（`packages/agent/src/harness/types.ts`）：

`FileSystem` 是一组文件操作，每个都返回 `Result` 而非抛出：

这里有两个设计决策值得注意。

**第一，`Result` 类型取代异常。** `Result` 是一个简单的可辨识联合：

`FileSystem` 和 `Shell` 的文档明确要求：**所有失败都编码进返回的 `Result`，实现必须保持这个不变量，绝不抛出。** 这是第 3 章"失败是数据"契约在 IO 层的延续。工具的执行逻辑因此可以写成直白的 `if (result.ok) ... else ...`，而不需要 `try/catch` 包裹每个文件操作。`cleanup()` 甚至要求"必须尽力而为且不得抛出"——资源释放永远不能炸。

**第二，依赖倒置让工具跨环境。** 因为工具依赖的是 `ExecutionEnv` 接口而非具体实现，同一个 `createBashTool` 可以跑在不同的环境上。Node 环境用 `NodeExecutionEnv`（`packages/agent/src/harness/env/nodejs.ts`，基于 `node:fs`/`node:child_process`）；但理论上你可以提供一个把操作转发到远程 SSH、容器、或浏览器的实现。第 4 章提到的工具可插拔 `operations`（委托文件 IO 给远程系统）正是建立在这个抽象上。

`withFileMutationQueue`（第 4 章的文件互斥）也以 `ExecutionEnv` 为键——`WeakMap`——所以不同执行环境有各自独立的互斥队列。IO 抽象与并发安全在这里自然地咬合。

---

## 6.4　phase 状态机：harness 现在在做什么 {#phase}

`AgentHarness` 用一个 phase 字段跟踪自己的宏观状态：

- `idle`：空闲，可以接受新操作
- `turn`：正在跑一轮对话
- `compaction`：正在压缩上下文
- `branch_summary`：正在生成分支摘要
- `retry`：正在重试

>

这个状态机的一个实际用途是**互斥保护**。比如 `navigateTree`（分支导航）开头就检查：

`compact()` 同样要求空闲。这避免了"一边在跑对话、一边在改会话树"这种危险的并发。phase 不是 UI 状态（那个由事件流驱动），而是 harness 自身的"我在忙什么"的内部账本。

Harness 还用一个 `activeTasks: Map` 跟踪所有进行中的异步工作，区分"操作"和"变更"，以便在关闭时能等待它们完成。

---

## 6.5　`createTurnState`：每轮一个快照 {#turn-state}

每一轮对话开始时，Harness 会拍一个快照 `createTurnState()`（`packages/agent/src/harness/agent-harness.ts`）：

它从 `Session` 重新构建上下文（`buildSessionContext`），把当前的模型、thinking 级别、激活工具、系统提示词、资源等全部冻结成一个不可变的轮次状态。这一轮就用这个快照。

为什么要每轮重新快照？因为运行期间状态可能被修改——用户可能在 agent 工作时切换了模型、改了激活工具。如果循环一直用启动时的旧状态，这些修改就不会生效。快照机制让"轮间变更"有了明确的生效时机。

这与第 3 章的 `prepareNextTurn` 钩子咬合。Harness 的 `createLoopConfig` 这样实现它：

每轮结束、下一轮开始前：先把缓冲的写操作落盘，再重新从会话树构建快照，把新的 context/model/thinkingLevel 返回给循环。于是运行中途的 `setModel()` 等修改，会在下一个轮次边界生效。这是一个干净的"变更在安全点生效"的模型。

---

## 6.6　`createLoopConfig`：从核心槽位到 Harness hook {#loop-config}

这是 Harness 最核心的适配工作。核心循环只有少数几个配置槽位（`transformContext`、`beforeToolCall`、`afterToolCall`、`prepareNextTurn`、`getSteeringMessages`、`getFollowUpMessages`），而 Harness 有一个丰富得多的 hook 系统。`createLoopConfig` 就是把前者映射到后者的适配器：

看这个映射：核心的 `transformContext` 槽位被接到 harness 的 `context` hook，核心的 `beforeToolCall` 接到 `tool_call` hook，核心的 `afterToolCall` 接到 `tool_result` hook。核心提供**机制**（"这里有一个可以拦截的槽位"），Harness 提供**策略**（"拦截时具体触发哪些 hook、怎么聚合结果"）。

这个适配方向很重要：是 Harness 适配核心，而不是核心迁就 Harness。核心循环对 hook 系统一无所知——它只是调用 `transformContext`，至于那个回调内部是不是触发了一个 22 种事件的 hook 系统，它不关心。这就是分层的意义：下层稳定，上层自由演进。

---

## 6.7　Hook 系统：22 种类型化事件 {#hooks}

Harness 的 hook 系统由 `AgentHarnessEventResultMap`（`packages/agent/src/harness/types.ts`）定义，列出所有 hook 事件及其返回值类型：

22 种事件，分两类：

- **可影响行为的**（返回值非 `undefined`）：`before_agent_start`、`context`、`before_provider_request`、`before_provider_payload`、`tool_call`、`tool_result`、`session_before_compact`、`session_before_tree`。这些 hook 的处理器可以返回一个结果来改变行为——比如 `tool_call` 返回 `{ block: true }` 阻止工具，`context` 返回修改后的消息列表。
- **通知性的**（返回值 `undefined`）：`after_provider_response`、`session_compact`、`retry_scheduled`、`model_update`、`tools_update`、`abort`、`settled` 等。这些只是告知"某事发生了"，供外部记录或同步状态。

>

`emitHook` 是触发器：

它按注册顺序调用处理器，返回**最后一个非 `undefined` 的结果**。这个"last-wins"语义让多个处理器可以叠加，后面的覆盖前面的。

注意这套 hook 系统是**强类型**的：每个事件的 payload 和返回值类型都由 `AgentHarnessEventResultMap` 精确约束。注册一个 `tool_call` 处理器时，你能在编译期得到完整的类型检查。这与"运行时钩子字符串"（`hooks.on("PreToolUse", ...)`）形成鲜明对比——后者要到运行时才知道事件名拼对了没、payload 长什么样。第 14 章会看到，产品层的扩展系统继承了这个"类型化扩展"的品味。

---

## 6.8　持久化：在安全点落盘 {#persistence}

Harness 把消息持久化进会话树，但不是每条消息都立即写盘——它用一个写缓冲 `pendingSessionWrites`，在安全点统一刷新。

`handleAgentEvent` 是 harness 的事件处理器（对应核心 `Agent` 的 `processEvents`）。它在 `message_end` 时把消息记入缓冲，在 `turn_end`/`agent_end` 时刷新：

为什么缓冲而非立即写？因为运行中途可能发生变更（`setModel()`、`setThinkingLevel()`），这些变更如果立即写进会话树，可能与正在进行的消息流交错，产生不一致的中间状态。把它们缓冲到 `turn_end`/`agent_end`/`prepareNextTurn` 这些安全点统一落盘，保证了会话树的写入是有序的、原子的。

`handleAgentEvent` 也处理失败兜底——和核心 `Agent` 一样，意外错误会被转换成一个正常的失败事件序列（`message_start` → `message_end` → `turn_end` → `agent_end`），再交给 `handleRunFailure` 持久化。"失败也是正常事件序列"的契约，从核心一路贯彻到了 Harness。

---

## 6.9　压缩与分支导航 {#compaction}

Harness 把第 5 章提到的两个会话树操作暴露为方法：`compact()` 和 `navigateTree()`。

`compact(customInstructions?)`（第 7 章详述）触发上下文压缩：生成摘要、追加一个 `CompactionEntry`、之后上下文构建用"摘要 + 尾部"。它在前后触发 `session_before_compact` 和 `session_compact` hook，并把 phase 切到 `compaction`。

`navigateTree(...)` 在会话树上导航（分支、回溯）：它可能生成一个分支摘要（`BranchSummaryEntry`），然后 `moveTo` 到目标节点。它在前后触发 `session_before_tree` 和 `session_tree` hook，phase 切到 `branch_summary`。两者都要求 harness 处于 `idle`——不能在对话进行中改树。

这两个方法是"会话树"设计的能力出口。因为转录是树而非数组，压缩可逆、分支免费——Harness 只是把这些底层能力包装成两个带 hook、带 phase 保护的高层操作。

---

## 6.10　为什么产品层没有用它 {#why-not}

现在回答那个尖锐的问题：既然 `AgentHarness` 提供了这么完整的持久化编排，为什么 `pi-coding-agent` 不用它，反而自建了一个 3,333 行的 `AgentSession`？

答案在于**关注点的错位**。`AgentHarness` 是一个*通用的*持久化编排器——它关心会话树、压缩、hook、内置工具、skills。但产品层需要的远不止这些：

- 三种运行模式（交互 TUI / print / RPC）
- 扩展系统（约 40 种事件、注册工具/命令/快捷键/flag）
- 项目信任决策
- 斜杠命令、模型切换 UI、主题
- 设置管理、认证、OAuth
- HTML 导出、会话分享

>

这些产品级的关注点，与 `AgentHarness` 的通用编排关注点并不重合。如果产品层硬用 `AgentHarness`，要么把产品逻辑塞进 harness 的 hook（污染通用层），要么在 harness 外面再包一层（那 harness 就成了多余的中间层）。

于是产品层做了一个清醒的选择：**直接坐在核心 `Agent` 上，自建编排。** 回忆第 1 章的 `sdk.ts:294`：`agent = new Agent({...})`——产品层实例化的是核心 `Agent`，不是 `AgentHarness`。它复用核心的循环和事件流，但用自己的 `AgentSession` 处理产品编排，用自己的 `SessionManager`（JSONL）处理持久化。

这揭示了 `pi-agent-core` 内部两层设计的真正意图：

核心提供**机制**（循环、事件流、工具执行、消息桥）。`AgentHarness` 是官方提供的**一种策略**——"如果你想要一个开箱即用的持久化 Agent"。`AgentSession` 是产品层的**另一种策略**——"如果你要做一个完整的 CLI 产品"。SDK 用户完全可以写**自己的策略**。

核心不强迫任何人在 `AgentHarness` 和 `AgentSession` 之间二选一，因为它根本不知道这两者的存在——它只暴露机制。这才是"最小化核心"的完整含义：**核心小到可以被任何一种编排策略复用，包括官方没想到的策略。**

---

## 实践应用 {#practice}

`AgentHarness` 与核心的关系，为"如何设计可扩展的框架"提供了四条可迁移的模式。

**机制与策略分离，且机制不知道策略。** 核心循环提供槽位（机制），Harness 和产品各自往槽位里塞自己的逻辑（策略），核心对策略一无所知。它解决的问题是：框架把某一种使用方式焊死在核心里，导致其他使用方式被迫迁就。当核心只暴露机制，策略就能百花齐放——通用 Harness、产品 Session、自定义 SDK 各得其所。

**用依赖倒置把环境隔离出去。** 工具的 IO 依赖 `ExecutionEnv` 接口而非 `node:fs`，且所有操作返回 `Result` 不抛异常。它解决的问题是：业务逻辑绑死在某个运行环境，且 `try/catch` 散落。当 IO 是接口、失败是 `Result`，同一套工具就能跑在 Node、远程、容器里，且执行逻辑保持直白。

**用适配器连接不同抽象层次。** `createLoopConfig` 把核心的少数槽位映射到 Harness 的丰富 hook 系统，方向是"上层适配下层"。它解决的问题是：为了上层的需求改动下层接口，破坏下层的稳定。当适配方向正确，下层（核心循环）可以长期稳定，上层（hook 系统）自由演进。

**变更在安全点生效。** 运行中途的状态修改被缓冲，在轮次边界（`prepareNextTurn`）或运行结束（`turn_end`）统一落盘/生效。它解决的问题是：运行中途的修改与进行中的工作交错，产生不一致的中间状态。当变更有明确的生效时机，状态一致性就有了保障。

---

## 总结 {#summary}

`AgentHarness` 是 `pi-agent-core` 在最小核心之上提供的"电池齐全"层：它用 `ExecutionEnv` 倒置 IO、用 phase 状态机保护并发、用每轮快照承接运行中途的变更、用 `createLoopConfig` 把核心槽位适配到 22 种类型化 hook、用写缓冲在安全点持久化、用 `compact()`/`navigateTree()` 暴露会话树的能力。

但它最深刻的教训不在它自己，而在它*没被产品使用*这件事。核心提供机制，`AgentHarness` 是一种策略，产品的 `AgentSession` 是另一种策略——核心因为小到不偏袒任何策略，才能被所有策略复用。这是"最小化核心"哲学的完整闭环。

下一章，我们深入 Harness 的压缩与分支摘要——看 Pi Agent 如何在不删除历史的前提下，把膨胀的上下文压回模型的窗口之内。

---

## 原始插图

本章共 2 张原创插图（流程图 / 依赖图 / 时序图 / 类图），本站不重画，请访问下方原书查看：

- [图 1：AgentHarness 把一整套持久化与编排能力加在最小核心之上。核心循环保持纯净，Harness 是核心的消费者而非修改者。](https://kuwii.xyz/pi-agent-from-source/ch06-harness.html)
- [图 2：核心提供机制，AgentHarness 与 AgentSession 是两种并行的编排策略，SDK 用户也可以自建自己的策略。](https://kuwii.xyz/pi-agent-from-source/ch06-harness.html)

> 📊 [查看原书第 06 章全部插图](https://kuwii.xyz/pi-agent-from-source/ch06-harness.html)

---

## Harness 22 种类型化 Hook 事件（v0.84.2）

> **本图主图源**：`packages/agent/src/harness/types.ts` 的 `AgentHarnessEventResultMap`（22 种事件类型定义）+ `createLoopConfig` 函数（核心槽位 → Harness hook 映射）+ `emitHook` 函数（last-wins 触发器）

Harness 在核心循环之上加了一整套 hook 系统：6 个核心槽位经过 `createLoopConfig` 桥接后，能触发 22 种**强类型**的 hook 事件。22 种事件分两组——8 种**可影响行为**（返回值可改变执行）和 14 种**通知性**（仅告知，handler 返回 `undefined`）。

```mermaid
flowchart TD
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    classDef c3 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    classDef c4 fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    classDef c5 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a

    %% ===== 入口 =====
    Loop([第 3 章核心循环<br/>runAgentLoop]):::c1

    %% ===== 桥接 =====
    Bridge[<b>createLoopConfig</b><br/>核心槽位 → Harness hook 适配器]:::c1

    %% ===== 6 个核心槽位（按 6.6 文本）=====
    subgraph CORE["<b>6 个核心回调槽位</b><br/><i>4 个来自核心循环（ch3）+ 2 个来自工具系统（ch4）</i>"]
        direction TB
        C1[transformContext<br/><i>来自 ch3</i>]:::c5
        C2[beforeToolCall<br/><i>来自 ch4 工具</i>]:::c5
        C3[afterToolCall<br/><i>来自 ch4 工具</i>]:::c5
        C4[prepareNextTurn<br/><i>来自 ch3</i>]:::c5
        C5[getSteeringMessages<br/><i>来自 ch3</i>]:::c5
        C6[getFollowUpMessages<br/><i>来自 ch3</i>]:::c5
    end

    %% ===== 类型契约 =====
    TypeMap[<b>AgentHarnessEventResultMap</b><br/>22 种事件<br/>payload + 返回值精确类型约束]:::c5

    %% ===== 触发器 =====
    Emit([emitHook<br/>last-wins<br/>最后一个非 undefined 胜出]):::c1

    %% ===== 22 事件分两组（聚合 node）=====
    Influential[<b>8 种可影响行为</b><br/>• before_agent_start<br/>• context<br/>• before_provider_request<br/>• before_provider_payload<br/>• tool_call （block: true 阻止执行）<br/>• tool_result<br/>• session_before_compact<br/>• session_before_tree]:::c3

    Notify[<b>14 种通知性</b><br/>• after_provider_response<br/>• session_compact<br/>• retry_scheduled<br/>• model_update<br/>• tools_update<br/>• abort<br/>• settled<br/>• 其他 7 种]:::c2

    %% ===== 出口 =====
    Outcome([handler 链<br/>last-wins 合并<br/>返回值影响后续行为]):::c1

    %% ===== 流程 =====
    Loop --> Bridge
    Bridge --> C1
    Bridge --> C2
    Bridge --> C3
    Bridge --> C4
    Bridge --> C5
    Bridge --> C6

    TypeMap -.类型约束.-> Emit
    C1 -.-> Emit
    C2 -.-> Emit
    C3 -.-> Emit
    C4 -.-> Emit
    C5 -.-> Emit
    C6 -.-> Emit

    Emit --> Influential
    Emit --> Notify
    Influential --> Outcome
    Notify --> Outcome
```

**色彩分组**：

- 🟣 **紫色 入口/出口 + 桥接**：`核心循环` 入口、`createLoopConfig` 桥接、`emitHook` 触发器、`handler 链 last-wins` 出口 —— 4 个紫色节点把图串成"循环 → 桥接 → 触发 → 出口"的主干
- 🟢 **绿色 通知性事件**：14 种通知性事件聚合为 1 个 node（`after_provider_response` / `session_compact` / `retry_scheduled` / `model_update` / `tools_update` / `abort` / `settled` + 7 种）—— 这类事件"说完就忘"，不参与决策
- 🟡 **黄色 可影响行为事件**：8 种可影响行为聚合为 1 个 node —— 这类事件"返回值能改变执行"（`tool_call` 返 `{ block: true }` 阻止工具，`context` 返新消息列表等）
- 🟣 **紫色 契约/槽位**（紫 5 号）：6 个核心回调槽位（`transformContext` / `beforeToolCall` / `afterToolCall` / `prepareNextTurn` / `getSteeringMessages` / `getFollowUpMessages`） + `AgentHarnessEventResultMap` 类型映射 —— 这 7 个节点是"Harness 视角下的所有可被填充的接缝"
- 🔴 **红色 错误路径**：本图无 —— hook 系统是"声明式的"，没有"丢消息"或"超时"等危险路径

**5 个关键观察**：

1. **`createLoopConfig` 是核心与 Harness 之间的唯一桥**。核心循环对 harness 一无所知——它只是调用 6 个回调。Harness 在桥接处把 6 个核心槽位"翻译"成 22 种 hook 事件。这意味着：**核心稳定，Harness 可独立演进**。6 个槽位的形状永远不会变（核心契约），但 22 种事件可以随 Harness 需求任意增减（5.6 节会看到 6.10 节"为什么产品层没用它"）。

2. **6 个核心槽位 = 4 + 2 的拼合**。其中 4 个（`transformContext` / `prepareNextTurn` / `getSteeringMessages` / `getFollowUpMessages`）直接来自第 3 章核心循环的 6 个槽位，2 个（`beforeToolCall` / `afterToolCall`）来自第 4 章工具系统的三段管线。这反映了 6.6 的精确文本——harness 把循环和工具的关键拦截点统一吸收到 hook 系统中。`convertToLlm` / `shouldStopAfterTurn` 不在 6 个里，因为前者是 LLM 边界过滤（harness 视图下不需要），后者是停止决策（被 `session_before_compact` / `session_before_tree` 等更高层的 hook 替代）。

3. **`AgentHarnessEventResultMap` 是 22 种事件的"类型表"**。紫 5 号的 `TypeMap` 节点用虚线（`.->`）约束 `emitHook`——意思是"22 种事件的 payload + 返回值类型在编译期就被这张表锁定了"。注册 `tool_call` handler 时，TypeScript 编译器能立刻告诉你 `block: true` / `block: false` 是合法返回值，event payload 里有哪些字段可用。这与"运行时钩子字符串"（`hooks.on("PreToolUse", ...)`）形成鲜明对比——后者要到运行时才知道事件名拼对了没。

4. **8 种可影响行为 = "返回非 undefined 才有意义"**。黄色 `Influential` node 列出的 8 种事件，handler 都可以返回非 `undefined` 值来**改变执行**。最典型的：`tool_call` 返 `{ block: true, reason }` 阻止工具执行；`context` 返新消息列表替换原上下文；`session_before_compact` 返 `false` 取消压缩。注意 last-wins 语义：多个 handler 叠加时，最后一个非 undefined 胜出——这让产品层和扩展可以"在 harness 默认行为之上叠加自定义拦截"。

5. **14 种通知性 = "只记录不干预"**。绿色 `Notify` node 列出的 14 种事件（包括已知 7 种 + 其他 7 种），handler 一律返回 `undefined`——它们只是"告知某事发生了"，让外部系统记录日志、同步 UI、刷新状态。`last-wins` 语义对通知性事件是退化的（所有 handler 都返 undefined，结果就是 undefined）。

**与 6.10 节"为什么产品层没用它"的呼应**：

6.10 会揭示一个有趣的事：产品层（`pi-coding-agent`）实际上**没用** `AgentHarness` 抽象，而是直接在核心循环之上自建了 `AgentSession` 编排器（第 9 章详述）。原因之一是 harness 的 hook 形态"对产品层太底层"——产品需要的是"UI 渲染钩子"、"提示词组装钩子"等更上层的扩展点，harness 提供的 22 种是核心级的。这反过来也说明：harness 是"核心 + 持久化"之间的中间层，是给"想要核心但不想用产品"的 SDK 用户准备的——产品层有自己的 33 种 `ExtensionAPI` 事件（第 14 章详述）。

**与 5.4 节会话树的呼应**：

`session_before_compact` 和 `session_before_tree` 是 22 种中**唯二**与"会话持久化"相关的 hook——它们拦截压缩和分支操作，让 harness 可以在不删除树节点的前提下，决定哪些节点在"上下文视图"中可见。这与 5.4 的"压缩是上下文视图的属性"形成对应：压缩是数据，hook 是策略。

---

**上一章**：[第 05 章　状态、消息与会话树](05-状态、消息与会话树)
**下一章**：[第 07 章　上下文压缩与分支摘要](07-上下文压缩与分支摘要)
