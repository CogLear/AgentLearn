# 第 08 章　启动流水线——从 cli.ts 到模式分发

> **本部分**：第四部分：编码 Agent 产品
> **来源**：[_inbox/pi-agent-from-source-main/book/ch08-bootstrap.html](https://kuwii.xyz/pi-agent-from-source/ch08-bootstrap.html)
> **版本**：Pi Agent v0.83.0 · **许可**：CC BY 4.0（[原书许可](https://github.com/kuwii/pi-agent-from-source/blob/main/LICENSE)）
> **阅读时间**：约 7 分钟

> **[真源引用 · pi-agent-src v0.84.2（Sprint 2 校准）]**
> 核心真源文件: `packages/coding-agent/src/{cli,main,config,index,rpc-entry}.ts`
>
> 1. **CLI 入口** — `cli.ts` L1-17: `process.title = APP_NAME` + 设置 `PI_CODING_AGENT` / `AI_AGENT` 环境变量,然后调用 `main(argv.slice(2))`。
>    ```typescript
>    process.title = APP_NAME;
>    process.env.PI_CODING_AGENT = "true";
>    process.env.AI_AGENT = "pi";
>    configureHttpDispatcher();
>    main(process.argv.slice(2));
>    ```
> 2. **HTTP 拦截** — `cli.ts` L9 / `core/http-dispatcher.ts`: 在 provider SDK 发起请求前配置 undici 全局 dispatcher(用于拦截/记录/重定向)。
> 3. **三种模式入口** — `rpc-entry.ts` 处理 RPC 模式,`main.ts` 处理交互模式 + print/headless,所有路径最终都进入 `AgentSession`(第 9 章)。

*从进程级设置到三种运行形态的完整启动旅程：子命令提前退出、TTY 自动降级，一切为了不加载任何用不到的东西*

## 8.1　一个命令的诞生 {#birth}

前面三部分，我们自底向上走完了 `pi-ai`（模型层）、`pi-agent-core`（运行时层）。现在进入产品层 `pi-coding-agent`——`pi` 命令本身。本章追踪一个最日常的动作：你在终端敲下 `pi` 回车，到屏幕上出现那个等待输入的提示符之间，发生了什么。

启动流水线看似琐碎，实则暴露了一个产品的核心架构决策。Pi Agent 的启动要在极短时间内回答一连串问题：进哪种模式？用哪个模型？信任这个项目吗？加载哪些扩展？激活哪些工具？而这些决策必须在**不加载任何用不到的东西**的前提下完成——回忆第 2 章的惰性加载，启动速度是 Pi Agent 的执念。

我们会看到，这条流水线如何把"一个 CLI 命令"分流成三种截然不同的运行形态：交互式 TUI、headless print、以及给 IDE 用的 RPC。

---

## 8.2　入口 shim：cli.ts {#shim}

一切从一个极简的入口文件开始（`packages/coding-agent/src/cli.ts`）：

这个文件只做四件事，每件都有讲究：

- **`process.title = APP_NAME`**：把进程名设成 `pi`，这样 `ps` 里看到的是 `pi` 而不是 `node`。
- **`process.env.PI_CODING_AGENT = "true"`**：打一个环境标记。子进程（比如工具启动的 shell）可以通过它知道自己跑在 pi 里。
- **`process.emitWarning = () => {}`**：静默 Node 的警告输出。一个面向用户的 CLI 不应该被 DeprecationWarning 刷屏。
- **`configureHttpDispatcher()`**：在任何提供商 SDK 发请求**之前**配置 undici（Node 的 HTTP 客户端）的全局 dispatcher——这是设置 HTTP 代理的地方。注释强调了时机：必须赶在第一个请求之前。

>

然后调用真正的引导函数 `main(process.argv.slice(2))`。入口 shim 与引导逻辑分离，让 `main` 可以被程序化调用（SDK 用户、测试、守护进程都可以直接调 `main` 或更底层的 `createAgentSession`），而不必经过这个 shim。

---

## 8.3　main()：引导序列 {#bootstrap}

`main()`（`packages/coding-agent/src/main.ts`，约 918 行）是真正的引导。它的签名透露了一个扩展点：

`extensionFactories` 允许调用方注入内联扩展——内置的 llama.cpp 扩展就是通过这个机制加入的（第 14 章详述）。

引导序列大致是这样的（按顺序）：

几个关键节点值得展开。

**子命令提前退出。** `pi install/remove/update/list`（包管理）和 `pi auth print-api-key`（凭证打印）这些子命令在引导早期就被处理并退出——它们不需要完整的 Agent 会话。这避免了"只想看个版本号却要等整个会话装配"的浪费。

**`createRuntime` 工厂闭包。** `main` 不直接创建会话，而是构建一个**工厂闭包** `createRuntime`，传给 `createAgentSessionRuntime`：

为什么是工厂而非直接创建？因为会话可能需要被**重新创建**——`/reload` 命令、切换会话、fork 都会触发重建。`AgentSessionRuntime` 这个宿主持有工厂，需要时调用它重新装配一个全新的会话。第 9 章会看到这个 runtime 宿主。

**项目信任在引导期决策。** `resolveProjectTrusted`（第 1 章提到的信任模型）在引导期被调用，决定要不要加载这个项目的扩展/skills/AGENTS.md。这个决策影响后续装配——不信任就跳过项目资源。

---

## 8.4　模式解析：resolveAppMode {#appmode}

引导的核心决策是"进哪种模式"。这个决策出奇地简单（`packages/coding-agent/src/main.ts`）：

四种模式，按优先级：

| 模式 | 触发条件 | 用途 |
| ------ | ------ | ------ |
| `rpc` | `--mode rpc` | JSON-RPC over stdin/stdout，给 IDE/守护进程 |
| `json` | `--mode json` | headless，把所有事件流式输出为 JSON 行 |
| `print` | `--print`/`-p`，或 stdin/stdout 不是 TTY | headless，只输出最终文本 |
| `interactive` | 默认（两个 TTY 都在） | 完整的 TUI REPL |

注意第三个分支的精妙：`!stdinIsTTY || !stdoutIsTTY`。这意味着 `echo "fix the bug" | pi` 会**自动降级**到 print 模式——因为 stdin 被管道占用，不是交互式终端。同样，`pi > out.txt` 也会降级。这是 Unix 哲学的体现：程序应该根据自己是否连接到终端来调整行为，让管道组合自然工作。`--print` 是显式强制，TTY 检测是隐式推断。

`toPrintOutputMode` 把 `json` 和 `print` 都归到 print 路径，只是输出格式不同（`json` vs `text`）：

于是 `json` 和 `print` 共享 `runPrintMode` 实现，只是输出模式参数不同。RPC 则走完全独立的 `runRpcMode`。

---

## 8.5　参数解析：parseArgs {#parseargs}

`parseArgs`（`packages/coding-agent/src/cli/args.ts`）把命令行参数解析成一个 `Args` 对象。它的字段覆盖了产品的全部可配置面：

几个设计值得注意。

**工具与扩展的精细控制。** `--tools`/`--exclude-tools`/`--no-tools`/`--no-builtin-tools` 提供了对工具集的精确控制——这是 Pi Agent "工具允许/拒绝清单取代逐工具审批"安全模型（第 1 章）的 CLI 表面。`--extensions`/`--no-extensions` 同理控制扩展加载。

**`@file` 参数。** `fileArgs` 收集 `@path/to/file` 形式的参数，由 `file-processor.ts` 处理——把文件内容附加到提示词。这是"把文件喂给 agent"的便捷语法。

**`unknownFlags` 留给扩展。** 任何 pi 自己不认识的 `--flag` 不会被报错，而是收集进 `unknownFlags`，传给扩展系统。扩展可以注册自己的 CLI flag（第 14 章），然后通过这个机制接收参数。这是核心 CLI 对扩展开放的方式——核心不拒绝未知 flag，而是把它们转交给可能认识它们的人。

`printHelp` 生成的帮助文本会列出内置工具名（`read`、`bash`、`edit`、`write`、`grep`、`find`、`ls`）和所有 flag，并动态加入扩展注册的 flag。

---

## 8.6　分发：三条路径 {#dispatch}

引导的最后一步是按模式分发（`packages/coding-agent/src/main.ts`）：

三条路径共享同一个 `runtime`（`AgentSessionRuntime`），但消费方式完全不同：

- **`runRpcMode(runtime)`**：进入一个 JSON-RPC 循环，从 stdin 读命令、往 stdout 写响应/事件，直到对端关闭。它不渲染任何 UI——它是给机器（IDE、守护进程）用的。
- **`new InteractiveMode(runtime).run()`**：构建一个 `pi-tui` 的 TUI，进入交互式 REPL。这是给人用的。
- **`runPrintMode(runtime, ...)`**：跑一轮（或几轮）对话，把最终文本或 JSON 事件流写到 stdout，然后退出，返回 exit code。这是给脚本和管道用的。

>

注意 `printTimings()` 在每条路径前都被调用——如果设置了 `PI_STARTUP_BENCHMARK`，它会打印启动各阶段的耗时。Pi Agent 对启动速度的重视，体现在这种随时可开的性能 instrumentation 上。

还有一个 `startupBenchmark` 特判：交互模式下如果设置了启动基准测试，会 `init()` TUI、等 150ms 让 stdin 处理器消费终端查询的回复（Kitty 键盘协议、设备属性、cell size——第 13 章详述），然后立即 `stop()` 并退出。这是用来精确测量"从启动到 TUI 就绪"的耗时的。

---

## 8.7　装配的枢纽：createAgentSession {#assembly}

无论哪种模式，最终都需要一个 `AgentSession`。它的创建在 `packages/coding-agent/src/core/sdk.ts` 的 `createAgentSession`：

这个函数是三个包相遇的枢纽。它解析 cwd/agentDir，创建 `ModelRuntime`（来自 `pi-ai`）、`SettingsManager`、`SessionManager`、`DefaultResourceLoader`，解析初始模型和 thinking 级别，计算激活工具集，然后实例化核心 `Agent`：

看这个 `streamFn`：它是一个闭包，把核心 `Agent` 的 `StreamFn` 槽位接到 `pi-ai` 的 `modelRuntime.streamSimple`。但它不是简单转发——它在中间注入了**设置**（从 `SettingsManager` 读超时、重试策略）和**扩展 hook**（`transformHeaders` 触发扩展的 `before_provider_headers` 事件）。这就是产品层"坐在核心 Agent 上自建编排"（第 6 章）的具体体现：核心只认识一个 `streamFn`，产品层在这个槽位里塞进了设置管理和扩展系统。

`convertToLlmWithBlockImages` 则是消息桥的产品版——它在 `convertToLlm` 基础上，根据 `settingsManager.getBlockImages()` 动态决定是否把图片替换成 "Image reading is disabled." 占位文本。注意注释："Check setting dynamically so mid-session changes take effect"——设置是每次调用动态读的，所以运行中途改设置也能生效。

`Agent` 创建后，被包装进 `AgentSession`（第 9 章的主角）。`createAgentSession` 返回 `{ session, extensionsResult, modelFallbackMessage }`——`extensionsResult` 是扩展加载的结果，`modelFallbackMessage` 是"你请求的模型不可用，回退到了另一个"的提示。

---

## 实践应用 {#practice}

Pi Agent 的启动流水线为"如何设计一个 CLI 产品的启动"提供了四条可迁移的模式。

**入口 shim 与引导逻辑分离。** `cli.ts` 只做进程级设置（title、env、HTTP dispatcher）然后调 `main`；引导逻辑在 `main` 里，可被程序化调用。它解决的问题是：CLI 入口和可复用逻辑耦合，导致 SDK 用户和测试无法绕过 shim。分离后，同一个 `main`/`createAgentSession` 能服务 CLI、SDK、守护进程。

**用 TTY 检测让模式自动降级。** `!stdinIsTTY || !stdoutIsTTY` 自动切到 headless 模式，让管道组合自然工作。它解决的问题是：用户必须记住加 `--print` 才能在脚本里用。当程序根据自己是否连接终端自动调整，`echo ... | pi` 和 `pi | grep ...` 就"刚好能用"——这是 Unix 可组合性的精髓。

**用工厂闭包延迟并支持重建。** `main` 不直接建会话，而是传一个 `createRuntime` 工厂给 runtime 宿主，需要时重建。它解决的问题是：会话需要被重新创建（reload、切换、fork），但创建逻辑散落各处。把创建封装成工厂，重建就成了"再调一次工厂"。

**对未知输入开放，转交给能处理的人。** 核心 CLI 不拒绝未知 `--flag`，而是收集进 `unknownFlags` 传给扩展。它解决的问题是：核心 CLI 被迫认识所有扩展的参数，或扩展无法拥有自己的参数。当核心把未知输入转交出去，扩展就能拥有自己的 CLI 表面，而核心保持稳定。

---

## 总结 {#summary}

`pi` 命令的启动是一条精心设计的流水线：`cli.ts` 做进程级设置后调用 `main`；`main` 合并扩展、解析参数、用 `resolveAppMode`（结合显式 flag 和 TTY 检测）决定进哪种模式、在引导期做项目信任决策、构建 `createRuntime` 工厂、创建 `AgentSessionRuntime` 宿主，最后分发到 `runRpcMode`/`InteractiveMode`/`runPrintMode` 三条路径。三条路径共享同一个 runtime，但消费方式各异——给机器、给人、给脚本。而 `createAgentSession` 是三个包相遇的枢纽，它把核心 `Agent` 的 `streamFn` 槽位接到 `pi-ai`，并在中间注入设置管理与扩展 hook。

启动流水线的所有设计——子命令提前退出、惰性加载、TTY 自动降级、startup benchmark——都指向同一个执念：快，且不加载用不到的东西。

下一章，我们深入三条路径共享的那个枢纽对象 `AgentSession`——这个 3,333 行的中央编排器如何驱动一轮对话。

---

## 原始插图

本章共 1 张原创插图（流程图 / 依赖图 / 时序图 / 类图），本站不重画，请访问下方原书查看：

- [图 1：启动引导的完整决策链。从 main(args) 到按模式分发，三个决策点（子命令、版本/导出、help/模型列表）各带一条提前退出的旁路。](https://kuwii.xyz/pi-agent-from-source/ch08-bootstrap.html)

> 📊 [查看原书第 08 章全部插图](https://kuwii.xyz/pi-agent-from-source/ch08-bootstrap.html)

---

**上一章**：[第 07 章　上下文压缩与分支摘要](07-上下文压缩与分支摘要)
**下一章**：[第 09 章　AgentSession——中央编排器](09-AgentSession——中央编排器)
