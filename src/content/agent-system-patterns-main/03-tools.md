# 第 3 章　工具系统

> **本部分**：第二部分：九大模块
> **来源**：综合对比（基于已写完的 5 个项目）
> **覆盖项目**：Claude Code v2.1.88 · OpenCode v1.2.27 · Pi Agent v0.83.0 · DeerFlow 2.0 · OpenClaw
> **阅读时间**：约 8 分钟
> **上一章**：[第 2 章　Agent 循环](/project/agent-system-patterns-main/02-agent-loop)
> **下一章**：[第 4 章　权限与审批](/project/agent-system-patterns-main/04-permissions)

> 工具是 Agent 的双手——自描述对象 + 编排器无知是工程上的必然

### 3.1　共同的契约

5 个项目的工具都遵循一个几乎相同的"自描述对象"契约：

```text
Tool = {
  name: string,              // 唯一标识
  description: string,       // 给模型的描述
  parameters: JSONSchema,    // 参数定义（Zod / TypeBox / JSON Schema）
  execute(args, ctx) =>      // 执行逻辑
    { output, metadata, ... }
}
```

工具对象**自描述**——参数、并发模式、UI 渲染方式、提示词片段都内聚在工具定义里。循环对工具的内部一无所知，只调用 `execute`。

### 3.2　实现对比

| 项目 | 工具定义方式 | 参数校验 | 渲染器 | 自定义扩展 | 并发控制 |
|------|--------------|----------|--------|------------|----------|
| **Claude Code** | `ToolDef<I,O>` 接口 + `buildTool()` 工厂 | `lazySchema()` 懒加载 | `renderToolUseMessage` / `renderToolResultMessage` | 不支持（封闭生态） | `isConcurrencySafe()` 标志 |
| **OpenCode** | `Tool.define(id, init)` | Zod 自动验证 | `metadata()` 实时推送 | **4 个来源**（内置/文件/Plugin/MCP） | "一鼠坏一锅"策略 |
| **Pi Agent** | `AgentTool` / `ToolDefinition` 双接口 | TypeBox schema | 工具自带 TUI `Component` | extension 注入 | `executionMode: parallel\|sequential` + 路径互斥 |
| **DeerFlow** | `@tool` 装饰器 | Pydantic schema | 无（后端） | LangChain 工具 | LangGraph 节点 |
| **OpenClaw** | 自有 Tool 类 | Zod schema | 多通道渲染器 | 插件系统 | Manager 调度 |

### 3.3　OpenCode 的 4 源工具发现

OpenCode 的 `ToolRegistry` 是 5 个项目里**扩展性最完整**的工具注册表：

```typescript
// 4 个来源
1. 内置工具：硬编码在 all() 函数里
   [BashTool, ReadTool, GlobTool, GrepTool, EditTool, WriteTool, TaskTool, ...]

2. 自定义文件：扫描 .opencode/{tool,tools}/*.ts
   // 文件名决定命名空间：loc.ts → "loc"，loc.foo → "loc_foo"

3. Plugin 工具：插件系统通过 fromPlugin() 桥接

4. MCP 工具：MCP 服务器动态发现
```

**动态过滤**：根据模型 ID 切换工具集（GPT 用 `apply_patch` 替代 `edit`/`write`），无需重新配置：

```typescript
// opencode registry.ts
const usePatch = model.modelID.includes("gpt-") && !model.modelID.includes("oss")
if (t.id === "apply_patch") return usePatch
if (t.id === "edit" || t.id === "write") return !usePatch
```

把 4 个来源画成图，能看到"为什么 OpenCode 的扩展性最完整"：

```mermaid
flowchart TB
    Reg["<b>ToolRegistry</b><br/>(统一工具入口)"]

    subgraph Src1["来源 1 · 内置工具"]
        B1[BashTool]
        B2[ReadTool]
        B3[GlobTool]
        B4[GrepTool]
        B5[EditTool]
        B6[WriteTool]
        B7[TaskTool]
    end

    subgraph Src2["来源 2 · 自定义文件<br/>(.opencode/{tool,tools}/*.ts)"]
        C1[loc.ts → 'loc']
        C2[gh.ts → 'gh']
        C3[自定义...]
    end

    subgraph Src3["来源 3 · Plugin"]
        P1[Plugin 通过 fromPlugin 桥接]
    end

    subgraph Src4["来源 4 · MCP"]
        M1["MCP 服务器<br/>(动态发现)"]
    end

    Reg --> Src1
    Reg --> Src2
    Reg --> Src3
    Reg --> Src4

    Reg --> Filter{"动态过滤<br/>by model.modelID"}
    Filter -->|GPT 模型| Out1["暴露 apply_patch<br/>隐藏 edit / write"]
    Filter -->|其他模型| Out2["暴露 edit / write<br/>隐藏 apply_patch"]

    style Reg fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    style Src1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style Src2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    style Src3 fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    style Src4 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a
    style Filter fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    style Out1 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    style Out2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
```

**关键设计**：

- **4 个来源优先级一样**——没有"内置优先"或"插件优先"，合并后一起过滤
- **统一入口** `ToolRegistry`——所有调用都过同一个注册表，循环对工具来源无知
- **动态过滤放在最后**——根据当前模型 ID 决定哪些工具暴露给 LLM

**对比其他项目**：

- Claude Code：**只有来源 1**（内置）——不开放工具生态
- Pi：**没有来源 1**——核心不内置工具，全靠 extension 注入
- OpenClaw：**走来源 3（Plugin）**——每个渠道独立工具集
- DeerFlow：**走来源 1（@tool 装饰器）**——LangChain 风格

OpenCode 是**唯一走全 4 源**的——所以"扩展性最完整"。

### 3.4　Pi 的 prepare / execute / finalize 三段管线

Pi 的工具执行被切成三段，每个阶段都有明确的失败语义：

```typescript
// Pi 工具生命周期
async function executeToolCalls(toolCalls) {
  // 阶段一：prepare
  //   - 查工具
  //   - prepareArguments 预处理
  //   - validateToolArguments schema 校验
  //   - beforeToolCall 钩子（可 block）
  // 失败：返回 { kind: "immediate" }，不抛异常

  // 阶段二：execute
  //   - 调用工具
  //   - onUpdate 进度回调 → tool_execution_update 事件
  //   - 异常捕获 → 转换成 isError: true 的结果
  // 失败：工具执行失败不会炸循环，结果回灌给模型

  // 阶段三：finalize
  //   - afterToolCall 钩子（可覆盖 content/details/usage/terminate）
  //   - createToolResultMessage 打包
}
```

把这段代码画成流程图，三段管线的"每段在做什么"更清楚：

```mermaid
flowchart TB
    Start[工具调用] --> P1["<b>阶段一：prepare</b><br/>查工具 + 参数预处理<br/>+ schema 校验 + beforeToolCall 钩子"]
    P1 --> P2{校验通过?}
    P2 -->|否| R1["返回 kind: 'immediate'<br/>(不抛异常)"]
    P2 -->|是| P3["<b>阶段二：execute</b><br/>调用工具 + onUpdate 进度回调"]
    P3 --> P4{执行成功?}
    P4 -->|否| R2["返回 isError: true<br/>结果回灌给模型"]
    P4 -->|是| P5["<b>阶段三：finalize</b><br/>afterToolCall 钩子<br/>(可覆盖 content / usage / terminate)"]
    P5 --> Pack[createToolResultMessage 打包]
    R2 --> Pack
    R1 --> Pack
    Pack --> Done[返回最终结果]
```

**为什么分三段**：

- **prepare 段管"能不能做"**：权限 + schema + 用户干预都在这一段
- **execute 段管"做得怎么样"**：异常捕获 + 进度回调都在这一段
- **finalize 段管"做完怎么包装"**：钩子可覆盖结果（修改 / 截断 / 标记 terminate）

**关键洞见**：

- 每一段都有独立的**失败语义**——prepare 失败是"immediate"、execute 失败是"isError"、finalize 失败是 hook 自己处理
- 失败**不抛异常**——三段都用 return 值传递结果
- **beforeToolCall 可 block**——这是 Pi 区别于其他项目的关键能力（OpenCode 的 `tool.definition` 只能改描述）

### 3.5　共同的设计要点

1. **失败是数据，不抛异常**：所有 5 个项目都把工具失败编码为返回值（`{ isError: true }` 或 `{ kind: "immediate" }`），而不是抛异常。理由是抛异常会破坏循环的事件流契约。
2. **工具自描述**：参数 schema、并发模式、提示词片段、UI 渲染都内聚在工具对象里。"加一个工具"对系统其他部分的改动是零。
3. **并发控制**：在"循环层"允许并行（提速）+ 在"工具层"按共享资源互斥（安全），而不是粗暴地全串行。Pi 的"按规范化路径的 promise 链互斥"是这点的经典实现：

   ```typescript
   // pi-agent-core
   const withFileMutationQueue = (path) => {
     const canonical = canonicalPath(path)
     const prev = queues.get(canonical) ?? Promise.resolve()
     const next = prev.then(() => doWrite())
     queues.set(canonical, next)
     return next
   }
   ```

4. **"一鼠坏一锅"策略**：如果同一批工具调用里有一个声明了 `sequential`，整批就串行（Pi / OpenCode）。保守但正确——串行工具的副作用顺序要求，与它并行的工具可能踩到它。

5. **生命周期钩子**：所有项目都有 `before*` / `after*` 钩子，区别在于钩子的能力——Pi 的 `beforeToolCall` 可以 block，OpenCode 的 `tool.definition` 钩子可以修改工具描述，Claude Code 的 hook 是 standalone 配置文件。

### 3.6　实战陷阱：工具系统最常踩的 5 个坑

工具是"Agent 的双手"——坑也最多：

1. **工具的 `description` 写得太烂 → 模型不调用**  
   工具的 description 是**给模型看的接口文档**。写得太技术（"使用 Node.js fs API 读取文件"）→ 模型不确定什么时候用；写得太模糊（"读文件"）→ 模型过度调用。  
   **好 description 的 4 个要素**（Pi 的 AGENTS.md 写得很明确）：  
   - **何时用**（"当你需要查看文件内容时"）  
   - **何时不用**（"不要用它修改文件"）  
   - **关键参数说明**（"file_path 必须是绝对路径"）  
   - **返回格式**（"返回 { content, lines }"）  
   
   **反例**：OpenCode 早期版本的 `webfetch` 工具 description 只写"Fetch a URL"——模型在 50% 的场景下不知道要不要用。改为"Fetch the HTML content of a URL. Use this when the user provides a URL or asks to look up information from a website"后调用率翻倍。

2. **工具结果超长 → 父上下文炸**  
   `grep` 命中 10000 行、`read` 一个 5MB 日志、`webfetch` 抓整个网页——这些工具的结果**经常超过 10000 tokens**。  
   **坑**：模型把整个结果塞进上下文，下一次 LLM 调用就触发压缩。  
   **对策**：  
   - Pi：`result_preview` 模式——工具返回 `{ content, fullContent, preview }`，循环默认用 preview，需要时再调 `read_full` 工具  
   - OpenCode：工具自带 `MAX_OUTPUT_TOKENS` 截断（默认 5000），超出打 warning  
   - Claude Code：4 级压缩的第 1 层就是"工具结果截断"  
   - 关键：**截断要让模型知道被截了**——`[truncated at 5000 tokens, use offset/limit to read more]` 提示词

3. **工具异常 vs 失败：抛异常 vs 返回 isError**  
   这是 5 个项目里**最容易让新贡献者犯错**的地方。  
   - **返回 `isError: true`**：工具本身"正常返回了"，但结果告诉模型"我做不了"。例子：`webfetch` 抓 404、`grep` 找不到匹配  
   - **抛异常**：工具代码本身崩了，**不应该被循环捕获为正常流程**。例子：Zod schema 解析失败、文件权限拒绝  
   
   5 个项目都把"工具失败"建模为返回值（`isError: true`），但**真正的代码异常**仍然抛——区别在于"是不是工具的预期失败模式"。  
   **测试技巧**：用 `expect(result.isError).toBe(true)` 而不是 `expect(() => tool.execute()).toThrow()`。

4. **并发工具的"读后写"竞态**  
   `read file → modify → write file` 是最常见的 agent 模式。如果让"读"和"写"在不同批并发执行，会出现：  
   - 批 1：`read foo.ts` → 拿到版本 A  
   - 批 2：`write foo.ts` → 写入版本 B（基于版本 A 的内容）  
   - 批 3：`read foo.ts` → 拿到版本 B（但模型还以为是 A）  
   
   **对策**：  
   - Pi 的 `withFileMutationQueue`：同文件的写串行  
   - OpenCode 的"一鼠坏一锅"：批里有 sequential 工具就整批串行  
   - Claude Code 的 `isConcurrencySafe()`：工具自己声明是否能并发  
   - 关键：**"读 - 写"是有依赖的**，必须视为 atomic unit

5. **工具的 schema 演化：旧工具调用新版本 schema 失败**  
   工具定义是数据，schema 改了之后**旧的 tool call 还在历史里**——下次重放会话就会失败。  
   **坑**：v1 版本的 `bash` 工具接受 `command: string`，v2 改成 `{ command: string, timeout?: number }`，旧 session 里的 tool call 没 `timeout` 字段。  
   **对策**：  
   - Pi：schema 加默认值的迁移层（`legacySchema()`）  
   - OpenCode：工具 schema 用 Zod `.default()` 让旧调用兼容  
   - Claude Code：消息 schema 升级时跑一遍历史 session，自动补默认值  
   - 关键：**schema 演化必须有"向前兼容"策略**，否则升级就是数据破坏

### 3.7　源码定位：5 个项目的工具实现在哪里

| 项目 | 核心文件 | 关键类型 / 函数 |
|------|----------|-----------------|
| **Claude Code** | `src/tools/{Tool,BashTool,ReadTool,EditTool,WriteTool}.ts` + `src/tools/registry.ts` | `ToolDef<I,O>` / `buildTool()` / `renderToolUseMessage()` / `isConcurrencySafe()` |
| **OpenCode** | `packages/opencode/src/tool/{bash,read,edit,write,grep,glob,webfetch,plan,task,apply_patch}.ts` + `tool/registry.ts` | `Tool.define()` / `all()` 内置集合 / 4 源发现 / `apply_patch` 动态过滤 |
| **Pi Agent** | `packages/pi-agent-core/src/tools/{tool,types}.ts` + `packages/coding-agent/src/core/tools/built-in/*.ts` | `AgentTool` / `ToolDefinition` 双接口 / `executeToolCalls` 三段管线 / `withFileMutationQueue` |
| **DeerFlow** | `src/tools/builtins/*.py` + `src/tools/decorator.py` + `src/tools/base.py` | `@tool` 装饰器 / Pydantic schema / LangChain 兼容 |
| **OpenClaw** | `packages/agent/src/tools/registry.ts` + `packages/agent/src/tools/builtins/*` | `Tool` 抽象 / 多通道渲染器 / 插件系统桥接 |

**快速读法建议**：
- 想看"工具自描述契约" → 读 Pi 的 `tools/types.ts` 的 `ToolDefinition` 接口
- 想看"4 源工具发现" → 读 OpenCode 的 `tool/registry.ts` 的 `init()` 函数
- 想看"三段管线" → 读 Pi 的 `tools/tool.ts` 的 `executeToolCalls()`，注意 prepare/execute/finalize 三段
- 想看"工具结果截断" → 读 OpenCode 的 `tool/output-truncator.ts` 或 Pi 的 `tools/result-preview.ts`
- 想看"withFileMutationQueue" → 读 Pi 的 `tools/file-mutation.ts`
- 想看"@tool 装饰器" → 读 DeerFlow 的 `tools/decorator.py`，对比 OpenCode 的 `Tool.define()`

### 3.8　决策记录：3 种工具定义方式的取舍

5 个项目用了 3 种工具定义方式。理解每种的"为什么"能帮你快速选型：

**方式 1：接口 + 工厂函数（Claude Code / Pi Agent）**
```typescript
interface ToolDef<I, O> { name, description, schema, execute }
// Claude Code: buildTool() 工厂包装
// Pi: AgentTool / ToolDefinition 双接口
```
- **优势**：TypeScript 类型最强、参数和返回值都被卡住
- **劣势**：学习曲线陡，`buildTool()` 工厂的 generics 经常让新人懵

**方式 2：链式 API（OpenCode）**
```typescript
Tool.define("bash", init => ({
  description: "...",
  parameters: z.object({...}),
  execute: async (args, ctx) => {...}
}))
```
- **优势**：Zod schema 自动生成 JSON Schema、IDE 提示友好
- **劣势**：`init` 参数的 lazy 求值语义需要理解

**方式 3：装饰器（DeerFlow）**
```python
@tool
def web_search(query: str) -> str:
    """Search the web for query."""
    return ...
```
- **优势**：Pythonic、最直观
- **劣势**：装饰器对静态分析不友好、参数 schema 靠类型注解推断

**关键判断**：选工具定义方式时，问自己 3 个问题：

1. **主力语言是 TS 还是 Python？**  
   TS → 方式 1 或 2  
   Python → 方式 3

2. **团队对 TypeScript generics 熟吗？**  
   熟 → 方式 1（最强类型）  
   不熟 → 方式 2（Zod 友好）

3. **工具有多少个？**  
   少（< 10）→ 方式 3（最简洁）  
   多（> 20）→ 方式 1 或 2（类型保护必要）

**为什么不都用 Zod**：Claude Code 没用 Zod 的原因是它要兼容 Anthropic 内部的 schema 工具链——Anthropic 用自己的 schema 描述工具，传给 Claude。Pi 用了 TypeBox + 自定义 schema 生成器也是类似考虑。

**OpenClaw 为什么"看起来什么都不是"**：它内部其实**混合了方式 1 和方式 2**——核心工具用类风格（`class BashTool`），扩展工具用 Zod 风格（`defineTool()`）。这种混合在大型代码库很常见，但**学习成本翻倍**——新人要学两套 API。

---

**上一章**：[第 2 章　Agent 循环](/project/agent-system-patterns-main/02-agent-loop)
**下一章**：[第 4 章　权限与审批](/project/agent-system-patterns-main/04-permissions)
