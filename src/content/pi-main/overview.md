# Pi Agent 源码解析

> **项目**：PI AGENT FROM SOURCE
> **副题**：一个最小化 AI 编程 Agent 的架构、模式与内部机制
> **来源**：[_inbox/pi-agent-from-source-main/book/index.html](https://kuwii.xyz/pi-agent-from-source/)
> **版本**：Pi Agent v0.84.2 · **许可**：CC BY 4.0

> **[v0.83.0 → v0.84.2 校准说明（Sprint 2）]**
> 本书原稿基于 Pi Agent **v0.83.0**(2025-09 前后),现已在 Sprint 2 校准到 **v0.84.2**(2026-08)。
> **主要变化**(详见 17 章各小节开头的"真源引用"块):
> - workspace 数量从 9 个增加到 **10 个**:`packages/telemetry/` 是 v0.84 新增(原 plan 提及,已在 Sprint 0 落地)
> - Provider 数量从"约 38"增加到 **46 个**:`minimax` / `minimax-cn` / `opencode-go` / `kimi-coding` 等是 v0.84 新增
> - Agent 循环入口 `agentLoop()` 仍然是 `runAgentLoop` + `EventStream` 桥接,但 types.ts 中 `AgentLoopConfig` 接口稳定
> - `Session implements SessionTree` 的设计未变,idGenerator 默认用 uuidv7
> - compaction 触发判断仍是 `contextTokens > contextWindow - reserveTokens`,但 `compaction.ts` 拆出 `utils.ts`(computeFileLists / serializeConversation 等辅助函数)
> - pi-ai 使用 typebox(不是 zod)描述 schema,46 个 provider 全部基于 `Api` 协议适配
> - 17 章每章都已加"**[真源引用 · pi-agent-src v0.84.2]**"块,含 3-5 个文件:行号 + 真源码片段

*一个最小化 AI 编程 Agent 的架构、模式与内部机制*

## 这本书想回答什么问题 {#q1}

市面上大多数生产级 AI 编程 Agent 都是庞然大物。以 Claude Code 为例，它是一个包含近两千个 TypeScript 文件的单体应用：内置七种权限模式、四十多个工具、分叉自研的终端渲染器、四层上下文压缩、二十七种生命周期钩子。它的复杂性是一艘潜艇式的复杂性——每一个 `if` 分支背后都站着一个曾经在生产环境里造成过事故的故障模式。

Pi Agent 选择了相反的方向。它的 `CONTRIBUTING.md` 开篇第一句话就是：

> **pi's core is minimal.** If your feature does not belong in the core, it should be an extension.

这不是营销话术，而是贯穿整个代码库的组织原则。Pi Agent 没有内置的逐工具权限审批系统——它把隔离交给容器；它没有 MCP，也没有 Claude Code 式的生命周期钩子——它把扩展性交给一个 TypeScript 扩展系统；它的核心 Agent 循环不是上千行的"潜艇"，而是一个干净的两层嵌套状态机。整个产品被拆成九个职责单一、可独立复用的 npm 包，从最底层的统一 LLM API（`pi-ai`），到 Agent 运行时（`pi-agent-core`），到终端 UI 库（`pi-tui`），再到组装一切的 CLI（`pi-coding-agent`）。

这本书要回答的核心问题是：

我们会沿着依赖栈自底向上拆解这个系统。每一章都聚焦一个抽象，讲清楚它*是什么*、*为什么这样设计*，以及*如果换一种设计会失去什么*。

## 与 Claude Code 的对照 {#contrast}

本书的写作参考了《Claude Code 源码解析》一书的结构与叙事方法，但二者分析的对象在设计哲学上几乎是对立面，因此章节结构也做了相应调整。下表是两条路线的粗略对照，可以作为阅读本书时的心智锚点：

| 维度 | Claude Code（综合体路线） | Pi Agent（最小化路线） |
| ------ | ------ | ------ |
| 代码组织 | 近两千文件的单体 | 九个职责单一的包 |
| Agent 循环 | `query.ts`，约 1,730 行的单一 `while(true)` | `agent-loop.ts`，干净的两层嵌套循环 |
| 权限 | 七种内置权限模式 + 逐工具审批 | 无内置审批；项目信任 + 容器化隔离 |
| 扩展性 | 生命周期钩子（27 事件）+ MCP | TypeScript 扩展系统 + skills + 模板 |
| 终端 UI | 分叉的 Ink/React 渲染器 | 完全自研的字符串差分渲染器 |
| 会话存储 | 消息数组 + 压缩 | 可追加、可分支的**会话树** |
| 多提供商 | 四种基础设施路径，同一 SDK | `Api`（协议）/`Provider`（端点）二层抽象，约 38 个提供商 |

需要强调：最小化不等于简陋。Pi Agent 把"综合性"从核心挪到了**边缘**——挪进扩展、挪进容器、挪进可选的守护进程。核心因此保持小而干净，而系统整体的能力边界并未收缩。理解这种"复杂性守恒"是如何做到的，是本书的主线。

## 九个包，一张依赖图 {#packages}

Pi Agent 是一个 monorepo。理解这九个包各自的职责与依赖方向，是理解整个系统的前提。全书的章节基本沿着这张图自底向上展开：

| 包 | npm 名 | 一句话职责 | 对应章节 |
| ------ | ------ | ------ | ------ |
| `packages/ai` | `@earendil-works/pi-ai` | 把约 38 个 LLM 提供商统一到一套流式 API 之后 | 第 2 章 |
| `packages/agent` | `@earendil-works/pi-agent-core` | Agent 循环、工具执行、状态、可选的持久化 Harness | 第 3–7 章 |
| `packages/tui` | `@earendil-works/pi-tui` | 完全自研的终端 UI 库，差分渲染 | 第 12–13 章 |
| `packages/coding-agent` | `@earendil-works/pi-coding-agent` | `pi` 命令本体，组装一切的 CLI 产品 | 第 8–11、14 章 |
| `packages/protocol` | `@earendil-works/pi-protocol` | 传输无关的 CBOR 远程会话协议 | 第 15 章 |
| `packages/client` | `@earendil-works/pi-client` | 运行时无关的远程会话客户端 | 第 15 章 |
| `packages/server` | `@earendil-works/pi-server` | 监督多个无头 Agent 子进程的守护进程 | 第 15 章 |
| `packages/storage/sqlite-node` | `@earendil-works/pi-storage-sqlite-node` | 会话树的 SQLite 存储后端 + 全文搜索 | 第 5 章 |
| `packages/evals` | `@earendil-works/pi-evals` | 模型驱动的行为评估框架 | 第 16 章 |

## 黄金路径：从一次按键到一次输出 {#golden}

和参考书一样，我们先建立一条贯穿全书的"黄金路径"。当你在终端里敲下 `pi` 并输入"修复 auth.ts 里的空指针 bug"，请求会这样流过整个系统：

这条路径上的每一段都对应后续某一章的放大：

- `pi` 命令如何启动、如何决定进入哪种模式 → [第 8 章](ch08-bootstrap.html)
- `AgentSession` 如何编排一轮对话、如何展开 skill 与模板 → [第 9 章](ch09-agent-session.html)、[第 10 章](ch10-system-prompt.html)
- `Agent` 核心循环如何流式调用模型、执行工具、决定停止 → [第 3 章](ch03-agent-loop.html)、[第 4 章](ch04-tools.html)
- `pi-ai` 如何把请求送到正确的提供商并解析流式响应 → [第 2 章](ch02-ai-layer.html)
- `InteractiveMode` 如何把事件流渲染成终端画面 → [第 11 章](ch11-modes.html)、[第 12 章](ch12-tui-rendering.html)
- 这一轮对话如何被持久化进会话树 → [第 5 章](ch05-state-and-session-tree.html)

>

一旦你把这条路径内化，后续每一章都只是对其中某一段的深入放大。

## 全书结构 {#structure}

全书七个部分。第一部分建立全景；第二部分是系统的心跳——核心循环、工具与状态；第三部分讲可选的持久化编排与压缩；第四部分讲 `pi` 命令这个产品如何组装一切；第五部分讲终端界面；第六部分讲扩展与连接；第七部分是质量与结语。

### 第一部分 · 基础

在 Agent 能够思考之前，必须先有一个能跟模型对话的层。

1. [01架构总览：最小化 Agent 的设计哲学九个包的依赖栈、核心/Harness 二分、项目信任、与单体路线的对照](ch01-architecture.html)
2. [02与模型对话：pi-ai 统一 LLM 层Api/Provider 二层抽象、统一消息格式、EventStream、SSE 解析、惰性加载、模型元数据生成、双层重试、成本核算](ch02-ai-layer.html)
### 第二部分 · Agent 核心

系统的心跳：流式输出、执行工具、观察结果、重复。

1. [03Agent Loop：两层嵌套循环runLoop 状态机、StreamFn 边界、AgentEvent 事件流、续接/停止决策、截断保护](ch03-agent-loop.html)
2. [04工具系统：从定义到执行AgentTool 接口、prepare/execute/finalize 三阶段、sequential vs parallel、文件互斥队列、七个内置工具](ch04-tools.html)
3. [05状态、消息与会话树可变 AgentState、AgentMessage 与声明合并、convertToLlm、可追加可分支的会话树、JSONL/SQLite 存储后端](ch05-state-and-session-tree.html)
### 第三部分 · 持久化编排

让 Agent 拥有跨轮次、跨会话的记忆与结构。

1. [06AgentHarness：可持久化的编排器核心/Harness 分层、phase 状态机、turn 快照、hook 系统、写缓冲、ExecutionEnv 依赖反转](ch06-harness.html)
2. [07上下文压缩与分支摘要shouldCompact、切点选择、摘要生成、分支摘要、token 估算](ch07-compaction.html)
### 第四部分 · 编码 Agent 产品

`pi` 命令如何把上述一切组装成一个可用的产品。

1. [08启动流水线：从 cli.ts 到模式分发入口 shim、main() 引导序列、resolveAppMode、参数解析、三种运行模式](ch08-bootstrap.html)
2. [09AgentSession：中央编排器createAgentSession 的装配点、事件系统、prompt() 生命周期、steering/follow-up 队列](ch09-agent-session.html)
3. [10系统提示词与资源装配buildSystemPrompt、skills、prompt 模板、项目上下文文件、斜杠命令](ch10-system-prompt.html)
4. [11三种运行模式交互式 TUI REPL、print/headless 模式、RPC 模式如何消费同一条事件流](ch11-modes.html)
### 第五部分 · 终端界面

用户看到的一切都经过这一层——而这一层是从零写的。

1. [12pi-tui：自研渲染器组件即 render(width) => string[]、逐行差分、主屏/备屏双渲染器、帧调度、同步输出](ch12-tui-rendering.html)
2. [13输入、按键与编辑器Kitty 键盘协议协商、StdinBuffer 序列重组、按键解析、快捷键、Editor 组件](ch13-input-and-editor.html)
### 第六部分 · 扩展与连接

最小化核心如何向外延伸，而不被复杂性淹没。

1. [14扩展系统：最小化核心的延伸ExtensionAPI、注册工具/命令/快捷键/flag、skills/模板/主题、为什么没有 MCP 与钩子](ch14-extensions.html)
2. [15远程控制：守护进程、RPC 与协议pi-server 监督器、无头 RPC 子进程、Radius 中继、pi-protocol/pi-client 的 CBOR 通道](ch15-remote.html)
### 第七部分 · 质量与结语

如何验证一个 Agent 真的变好了，以及我们从中学到了什么。

1. [16行为评估：pi-evals模型驱动的端到端评估、harness 对照表、pass-rate lift、token/延迟/成本配对差](ch16-evals.html)
2. [17结语：最小化的赌注六个架构赌注、可迁移的经验、最小化与综合性的权衡](ch17-epilogue.html)
## 贯穿全书的十个模式 {#patterns}

如果你只读这些：

1. **分层即防火墙** —— 把系统拆成 `ai → agent → coding-agent` 的依赖栈，每一层只依赖下一层的抽象，复杂性被层与层之间的接口挡住。
2. **`Api` 与 `Provider` 分离** —— 用约 10 种"线缆协议"适配器统一约 38 个提供商；协议是少的，端点是多的。
3. **流即契约** —— `EventStream` 异步可迭代原语贯穿全栈；失败不抛出，而是编码进流的终止事件。
4. **两层嵌套循环** —— 内层处理工具调用与 steering，外层处理 follow-up；续接与停止的每个决策都显式可见。
5. **工具是自描述对象** —— 并发模式、参数 schema、UI 渲染都内聚在工具定义里，循环本身对工具一无所知。
6. **会话是一棵树** —— 转录不是扁平数组，而是可追加、可分支、可压缩的不可变条目树，`leaf` 标记当前位置。
7. **核心与 Harness 二分** —— 同一个包里既有纯净的最小循环，也有可选的持久化编排器；产品可以二选一。
8. **项目信任取代逐工具审批** —— 不在每个工具调用前弹窗，而是问一次"你信任这个项目里的资源吗"，把隔离交给容器。
9. **渲染即字符串差分** —— 组件输出 `string[]`，渲染器只做逐行相等扫描 + 同步输出，没有虚拟 DOM。
10. **扩展是类型化的** —— 扩展性不靠运行时钩子字符串，而靠一个约 40 种事件、强类型的 `ExtensionAPI`。

## 代码引用约定 {#conventions}

- 书中所有文件路径均**相对于 `pi-agent-src/` 目录**（即 Pi Agent 仓库的根）。例如 `packages/agent/src/agent-loop.ts` 指 `pi-agent-src/packages/agent/src/agent-loop.ts`。
- 代码片段为便于讲解可能省略了部分类型标注或分支，但函数名、类型名、字段名与文件位置均与源码一致，可直接检索核对。
- 分析基于的版本为 monorepo 各包 `v0.84.2`(Sprint 2 校准自 `v0.83.0`)。

>

## 适用人群 {#audience}

- **构建 Agentic 系统的工程师** —— 想看看"最小化"路线如何落地，借鉴可迁移的模式。
- **评估架构的技术负责人** —— 在"综合体"与"最小化核心 + 扩展"两条路线之间做权衡。
- **对生产级 AI 工具底层运作感兴趣的任何人** —— 尤其是想理解一个开源 Agent 如何组织其代码与边界。

>

## 免责声明 {#disclaimer}

本书为独立的技术分析，纯属教育目的。Pi Agent 是其各自维护者的产品，本书与其无关，未获背书或赞助。书中观点为作者基于源码的解读，如有错漏，以源码为准。

---

## 全书结构

### 第一部分：基础

- [第 01 章　架构总览——最小化 Agent 的设计哲学](01-架构总览——最小化 Agent 的设计哲学)
- [第 02 章　与模型对话——pi-ai 统一 LLM 层](02-与模型对话——pi-ai 统一 LLM 层)

### 第二部分：Agent 核心

- [第 03 章　Agent 循环——两层嵌套的状态机](03-Agent 循环——两层嵌套的状态机)
- [第 04 章　工具系统——从定义到执行](04-工具系统——从定义到执行)
- [第 05 章　状态、消息与会话树](05-状态、消息与会话树)

### 第三部分：持久化编排

- [第 06 章　AgentHarness——可持久化编排器](06-AgentHarness——可持久化编排器)
- [第 07 章　上下文压缩与分支摘要](07-上下文压缩与分支摘要)

### 第四部分：编码 Agent 产品

- [第 08 章　启动流水线——从 cli.ts 到模式分发](08-启动流水线——从 cli.ts 到模式分发)
- [第 09 章　AgentSession——中央编排器](09-AgentSession——中央编排器)
- [第 10 章　系统提示词与资源组装](10-系统提示词与资源组装)
- [第 11 章　三种运行模式](11-三种运行模式)

### 第五部分：终端界面

- [第 12 章　pi-tui——自研的差分渲染器](12-pi-tui——自研的差分渲染器)
- [第 13 章　输入、键位与编辑器](13-输入、键位与编辑器)

### 第六部分：扩展与连接

- [第 14 章　扩展系统——扩展最小化核心](14-扩展系统——扩展最小化核心)
- [第 15 章　远程控制——守护进程、RPC 与协议](15-远程控制——守护进程、RPC 与协议)

### 第七部分：质量与结语

- [第 16 章　行为评估——pi-evals](16-行为评估——pi-evals)
- [第 17 章　结语——最小化赌注](17-结语——最小化赌注)

---

## 原始插图

序言共 2 张原创插图：

- [图 1：九个包的依赖栈。上三层构成「模型层 → 运行时层 → 产品层」的单向依赖链，持久化与连接、质量是独立的旁支。](https://kuwii.xyz/pi-agent-from-source/)
- [图 2：一次 prompt 的黄金路径。模型调用永不抛出、循环是事件流、工具执行与模型边界正交——这三条性质决定了整条路径的形状。](https://kuwii.xyz/pi-agent-from-source/)

---

**下一章**：[第 1 章　架构总览——最小化 Agent 的设计哲学](01-架构总览——最小化 Agent 的设计哲学)

> **本平台定位**：本站是 AgentLearn 整合区，把 [pi-agent-from-source](https://github.com/kuwii/pi-agent-from-source) 这本 17 章书原文导入。插图请到原书查看。

---

## Pi Agent 全景地图（v0.84.2）

> **本图主图源**：`package.json` 的 workspaces 字段（9 个包）+ 第 1.4 节 6 个核心抽象 + 第 1.7 节章节地图

Pi Agent 全书可以浓缩为"**3 视角 × 1 哲学**"：3 视角 = **9 个包**（物理结构）+ **6 个抽象**（接口约定）+ **17 章**（论述顺序）；1 哲学 = 复杂性守恒（每个选择都是权衡，不是免费的午餐）。这张图给读者一张"导航图"——任何时候迷失，看一眼就能找到当前位置。

```mermaid
flowchart TD
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    classDef c3 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    classDef c4 fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    classDef c5 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a

    %% ===== 入口 / 出口 =====
    Reader([<b>读者</b><br/>17 章浏览]):::c1
    Book([<b>Pi Agent 源码解析</b><br/>v0.84.2<br/>3 视角 × 1 哲学]):::c1

    %% ===== 9 个包 =====
    subgraph PACKAGES["<b>9 个 workspace 包（按依赖层级）</b>"]
        direction TB
        TUI[tui<br/>差分渲染<br/>第 12 章]:::c2
        AI[ai<br/>~38 协议<br/>第 2 章]:::c2
        Agent[agent<br/>核心循环<br/>第 3-5 章]:::c2
        Backend[session-backends<br/>JSONL / SQLite]:::c2
        Protocol[protocol<br/>CBR-RPC<br/>第 15 章]:::c2
        Client[client<br/>远程客户端<br/>第 15 章]:::c2
        Server[server<br/>守护进程<br/>第 15 章]:::c2
        Coding[coding-agent<br/>AgentSession<br/>第 8-11 章]:::c2
        Telemetry[telemetry<br/>v0.84 新增<br/>遥测]:::c2
    end

    %% ===== 6 个抽象 =====
    subgraph ABSTRACTIONS["<b>6 个核心抽象（第 1.4 节）</b>"]
        direction LR
        A1[<b>StreamFn</b><br/>LLM 边界]:::c3
        A2[<b>AgentEvent</b><br/>循环输出]:::c3
        A3[<b>AgentTool</b><br/>自描述工具]:::c3
        A4[<b>AgentMessage</b><br/>消息联合]:::c3
        A5[<b>SessionTree</b><br/>会话树]:::c3
        A6[<b>SessionStorage</b><br/>存储接口]:::c3
    end

    %% ===== 17 章按 7 部分 =====
    subgraph CHAPTERS["<b>17 章按 7 个 part 分布</b>"]
        direction TB
        P1[<b>Part 1 基础</b><br/>ch01 架构 + ch02 LLM 层<br/>入门]:::c5
        P2[<b>Part 2 Agent 核心</b><br/>ch03 循环 + ch04 工具 + ch05 状态<br/>理解最小化核心]:::c5
        P3[<b>Part 3 持久化编排</b><br/>ch06 Harness + ch07 压缩<br/>离开运行时层]:::c5
        P4[<b>Part 4 编码 Agent 产品</b><br/>ch08 启动 + ch09 Session<br/>ch10 提示词 + ch11 三模式<br/>进入产品层]:::c5
        P5[<b>Part 5 终端界面</b><br/>ch12 pi-tui + ch13 输入<br/>理解 TUI 体验]:::c5
        P6[<b>Part 6 扩展与连接</b><br/>ch14 扩展 + ch15 远程<br/>可定制面]:::c5
        P7[<b>Part 7 质量与结语</b><br/>ch16 evals + ch17 6 押注<br/>回到哲学]:::c5
    end

    %% ===== 1 哲学 =====
    Philosophy[<b>1 哲学</b><br/>复杂性守恒<br/>第 17 章 6 个押注]:::c3

    %% ===== 流程 =====
    Book --> PACKAGES
    Book --> ABSTRACTIONS
    Book --> CHAPTERS
    Book --> Philosophy

    PACKAGES --> Reader
    ABSTRACTIONS --> Reader
    CHAPTERS --> Reader
    Philosophy --> Reader
```

**色彩分组**：

- 🟣 **紫色 入口/出口**：`Pi Agent 源码解析 v0.84.2` 中央节点（4 个视角的汇合）+ `读者 17 章浏览` 出口 —— 2 个紫色节点形成"全景图 → 读者"的端到端
- 🟢 **绿色 9 个包**：tui / ai / agent / session-backends / protocol / client / server / coding-agent / telemetry —— 9 个绿框是"物理结构"层
- 🟡 **黄色 6 个抽象 + 1 哲学**：StreamFn / AgentEvent / AgentTool / AgentMessage / SessionTree / SessionStorage + 复杂性守恒 7 节点 —— 7 个黄框是"接口约定 + 哲学"层
- 🟣 **紫色 5 号 17 章按 7 part**：Part 1-7 7 个紫 5 号聚合节点 —— 17 章是"论述顺序"层
- 🔴 **红色 错误**：本图无 —— 全景图是中性导航，不表达"对/错"

**5 个关键观察**：

1. **3 视角是 Pi Agent 的"立体投影"**。`PACKAGES`（物理结构）+ `ABSTRACTIONS`（接口约定）+ `CHAPTERS`（论述顺序）—— 这 3 个 sub-graph 各自独立，但都从 `Book` 节点出发。**任何单一视角都不足以理解 Pi Agent**——只知道包名不知道抽象，会迷失在文件树里；只知道抽象不知道包，会变成"理论派"；只知道章节不知道包和抽象，会变成"故事派"。**完整理解 = 3 视角都看一遍**。

2. **9 个包按"依赖层级"分 4 层**。`tui / ai` 是最底层（被所有上层依赖），`agent` 是核心层（被产品层依赖），`session-backends / protocol / client / server / coding-agent` 是产品层，`telemetry` 是 v0.84 新增的旁支。**注意 `coding-agent` 是最右 / 最下**——因为它依赖前面所有包，是"产品层的具体形态"。`session-backends` / `protocol` / `client` / `server` 4 个独立包是"连接"维度，表达了 Pi Agent 的可插拔设计（存储可换、协议可换、客户端可换、服务器可换）。

3. **6 个核心抽象 = 第 1.4 节直接复用**。StreamFn / AgentEvent / AgentTool / AgentMessage / SessionTree / SessionStorage 6 个黄框逐字引用——这张图把第 1.4 节的接口清单视觉化。**6 抽象是"Pi Agent 的词汇表"**——任何想参与 Pi Agent 的人必须先掌握这 6 个词。后续 17 章每章都在反复使用这些词（流 → 事件 → 工具 → 消息 → 树 → 存储）。

4. **7 个 part 描述了"推荐阅读路径"**。`P1 基础 → P2 核心 → P3 持久化 → P4 产品 → P5 TUI → P6 扩展 → P7 质量` —— 这是从"基础"到"哲学"的递进，每部分 2-4 章。**这是原书作者的"教学顺序"**——读者可以按这个顺序读，也可以按自己兴趣跳读（比如只关心 TUI 可以从 P5 开始）。紫 5 号 7 节点让"地图"更友好——读者随时知道"我现在在哪、还有什么没看"。

5. **`Philosophy 复杂性守恒` 在右下，单条线连到 Reader**。`Book --> Philosophy --> Reader` 这条单线（与 3 个 sub-graph 的 4-5 条并行线形成对比）—— 表达"哲学是 3 视角之后的总结"，不是与 3 视角平行的另一个视角。**这是 Pi Agent 全书的"压轴"**——读者读完 17 章，看完 3 视角的图，最终要回到"复杂性守恒"这个起点。**首尾呼应**：第 1 章提出哲学，17 章用 6 个押注回答。

**与第 17 章 6 押注的对应**：

| 本图节点 | 第 17 章 | 关键点 |
| -------- | -------- | ------ |
| `PACKAGES 9 个包` | 押注 1：单层抽象是墙 | 9 包分层就是"单层抽象"的具体落地 |
| `ABSTRACTIONS 6 抽象` | 押注 2：复杂性推到边界 | 6 抽象把复杂度推到边界，核心只认识接口 |
| `CHAPTERS 17 章` | 押注 5：扩展是基本单位 | 17 章里 ~5 章讲扩展机制 |
| `Philosophy 复杂性守恒` | 17.2 节 | 6 押注的哲学根基 |

**与"读法指南"的对应**：

P1 入口 → P2-P3 核心 → P4-P5 产品 → P6 扩展 → P7 质量 → 6 押注——这就是原书作者的"理想读法"。**这张图不能替代章节本身**，但能让读者在"迷失时刻"快速定位："我现在在 Pi Agent 的哪一层？" 然后回到章节。

---

**下一章**：[第 1 章　架构总览——最小化 Agent 的设计哲学](01-架构总览——最小化 Agent 的设计哲学)

> **本平台定位**：本站是 AgentLearn 整合区，把 [pi-agent-from-source](https://github.com/kuwii/pi-agent-from-source) 这本 17 章书原文导入。插图请到原书查看。
