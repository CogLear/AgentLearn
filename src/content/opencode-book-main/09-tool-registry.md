# 第 9 章　工具注册机制与权限模型

> **短标题**：工具注册
> **本部分**：第三部分：工具集
> **来源**：[_inbox/opencode-book-main/chapters/09-tool-registry.md](https://github.com/anomalyco/opencode)
> **在线阅读**：[https://opencode-book.myhubs.dev](https://opencode-book.myhubs.dev)
> **版本**：OpenCode v1.2.27 · **许可**：CC BY-NC-SA 4.0
> **阅读时间**：约 7-8 分钟


前两章分析了 OpenCode 的具体工具实现。本章向上一层，剖析工具系统的基础架构：`Tool.define()` 定义 API、类型体系、执行上下文、权限模型，以及工具注册表。理解这些机制后，你将能够编写自定义工具来扩展 OpenCode 的能力。

> **[v1.18.20 校准 #20, #21]**：v1.18 中 `Tool.define()` 仍存在但参数已用 Effect Schema 描述，且 execute 返回 `Effect<Output, Error>`。权限层从"三级 allow/deny/ask"扩展为 v1.18 的多维规则：新增 `doom_loop: "ask"`（循环检测）、`plan_enter: "deny"` / `plan_exit: "deny"`（plan 模式边界），以及基于 `external_directory` 的外部目录白名单（skill / reference 目录默认 allow）。
>
> 真源片段（`packages/opencode/src/agent/agent.ts` L119-128）：
> ```typescript
> const defaults = Permission.fromConfig({
>   "*": "allow",
>   doom_loop: "ask",          // v1.18 新增
>   external_directory: { "*": "ask", ...whitelistedDirs 映射为 "allow" },
>   question: "deny",
>   plan_enter: "deny",        // v1.18 新增
>   plan_exit: "deny",         // v1.18 新增
> })
> ```

> **[v1.18.20 校准 #22]**：v1.18 权限模块分裂为 v0/v1 兼容层，旧名 `Permission` 仍可用但内部指向 `PermissionV1`。`packages/opencode/src/permission/` 下三个文件：`arity.ts`（参数元数校验）、`evaluate.ts`（规则求值）、`index.ts`（入口）。

## 9.1 Tool.define()：工具定义 API

> **源码位置**：packages/opencode/src/tool/tool.ts

`Tool.define()` 是所有工具的入口点。它的签名支持两种初始化模式：

```typescript
// 文件: packages/opencode/src/tool/tool.ts L49-52
export function define<Parameters extends z.ZodType, Result extends Metadata>(
  id: string,
  init: Info<Parameters, Result>["init"] | Awaited<ReturnType<Info<Parameters, Result>["init"]>>,
): Info<Parameters, Result>
```

第二个参数 `init` 既可以是一个异步工厂函数（延迟初始化），也可以直接传入工具配置对象（立即初始化）。例如 Read 工具使用立即模式：

```typescript
// 文件: packages/opencode/src/tool/read.ts L21-27
export const ReadTool = Tool.define("read", {
  description: DESCRIPTION,
  parameters: z.object({
    filePath: z.string().describe("The absolute path to the file or directory to read"),
    offset: z.coerce.number().describe("The line number to start reading from").optional(),
    limit: z.coerce.number().describe("The maximum number of lines to read").optional(),
  }),
  async execute(params, ctx) { ... },
})
```

而 Bash 工具使用工厂模式，因为它需要在初始化时检测可用的 Shell：

```typescript
// 文件: packages/opencode/src/tool/bash.ts L55-60
export const BashTool = Tool.define("bash", async () => {
  const shell = Shell.acceptable()
  return {
    description: DESCRIPTION.replaceAll("${directory}", Instance.directory)
      .replaceAll("${maxLines}", String(Truncate.MAX_LINES))
      .replaceAll("${maxBytes}", String(Truncate.MAX_BYTES)),
    parameters: z.object({ ... }),
    async execute(params, ctx) { ... },
  }
})
```

### 9.1.1 自动参数验证

`Tool.define()` 在 `execute` 外层包装了一层 Zod 参数验证。当模型传入的参数不合法时，自动生成清晰的错误消息：

```typescript
// 文件: packages/opencode/src/tool/tool.ts L58-69
toolInfo.execute = async (args, ctx) => {
  try {
    toolInfo.parameters.parse(args)
  } catch (error) {
    if (error instanceof z.ZodError && toolInfo.formatValidationError) {
      throw new Error(toolInfo.formatValidationError(error), { cause: error })
    }
    throw new Error(
      `The ${id} tool was called with invalid arguments: ${error}.\n` +
      `Please rewrite the input so it satisfies the expected schema.`,
      { cause: error },
    )
  }
  // ...执行实际逻辑
}
```

工具可以通过 `formatValidationError` 钩子自定义验证错误格式。错误消息中包含了 `cause` 属性，将原始的 `ZodError` 保留在错误链中，便于上层代码在需要时提取详细的字段级验证信息。

### 9.1.2 自动输出截断

参数验证之后，`define()` 还包装了输出截断逻辑：

```typescript
// 文件: packages/opencode/src/tool/tool.ts L70-85
const result = await execute(args, ctx)
// skip truncation for tools that handle it themselves
if (result.metadata.truncated !== undefined) {
  return result
}
const truncated = await Truncate.output(result.output, {}, initCtx?.agent)
return {
  ...result,
  output: truncated.content,
  metadata: {
    ...result.metadata,
    truncated: truncated.truncated,
    ...(truncated.truncated && { outputPath: truncated.outputPath }),
  },
}
```

当工具的 `metadata` 中已包含 `truncated` 字段时，框架不会再次截断，避免双重处理。Read 工具就是自行处理截断的例子——它有更精细的按行截断逻辑。

## 9.2 Tool.Info 类型体系

`Tool.Info` 是工具的类型定义核心：

```typescript
// 文件: packages/opencode/src/tool/tool.ts L28-44
export interface Info<
  Parameters extends z.ZodType = z.ZodType,
  M extends Metadata = Metadata
> {
  id: string
  init: (ctx?: InitContext) => Promise<{
    description: string
    parameters: Parameters
    execute(
      args: z.infer<Parameters>,
      ctx: Context,
    ): Promise<{
      title: string
      metadata: M
      output: string
      attachments?: Omit<MessageV2.FilePart, "id" | "sessionID" | "messageID">[]
    }>
    formatValidationError?(error: z.ZodError): string
  }>
}
```

几个关键设计点：

- **双泛型参数**：`Parameters` 控制输入类型，`M` 控制元数据类型，确保端到端类型安全
- **延迟初始化**：`init` 是异步函数，工具的 `description` 和 `parameters` 可以根据运行时环境动态生成
- **结构化返回**：`execute` 返回的 `title` 用于 UI 展示，`output` 传给模型，`metadata` 传给前端，`attachments` 支持文件附件
- **InitContext**：初始化时可以访问当前 Agent 信息（L13-15），用于条件化工具行为

## 9.3 Tool.Context：执行上下文

每次工具调用都会收到一个 `Context` 对象：

```typescript
// 文件: packages/opencode/src/tool/tool.ts L17-27
export type Context<M extends Metadata = Metadata> = {
  sessionID: SessionID
  messageID: MessageID
  agent: string
  abort: AbortSignal
  callID?: string
  extra?: { [key: string]: any }
  messages: MessageV2.WithParts[]
  metadata(input: { title?: string; metadata?: M }): void
  ask(input: Omit<Permission.Request, "id" | "sessionID" | "tool">): Promise<void>
}
```

两个最重要的方法：

**`ctx.metadata()`**：允许工具在执行过程中实时推送状态更新。Bash 工具用它来流式展示命令输出，Task 工具用它来更新子任务的 Session ID 和模型信息。

**`ctx.ask()`**：发起权限请求。这是一个异步阻塞操作——调用后工具会暂停执行，等待用户在 UI 中批准或拒绝。权限请求包含 `permission`（权限类型）、`patterns`（匹配模式）、`always`（记忆模式）三个关键字段。`extra` 字段用于传递特殊标记——例如 Read 工具设置 `bypassCwdCheck` 来跳过外部目录检查。

## 9.4 工具注册表：ToolRegistry

> **源码位置**：packages/opencode/src/tool/registry.ts

ToolRegistry 是连接工具定义与 LLM 调用的中枢。它负责在运行时收集所有可用工具，将它们转换为 LLM 能理解的格式，并在工具调用时路由到正确的实现。

### 9.4.1 工具来源与自动发现

ToolRegistry 从四个来源收集工具。其中内置工具通过 `all()` 函数硬编码注册：

```typescript
// 文件: packages/opencode/src/tool/registry.ts L99-126
async function all(): Promise<Tool.Info[]> {
  const custom = await state().then((x) => x.custom)
  const config = await Config.get()
  return [
    InvalidTool,
    ...(question ? [QuestionTool] : []),
    BashTool, ReadTool, GlobTool, GrepTool,
    EditTool, WriteTool, TaskTool,
    WebFetchTool, TodoWriteTool, WebSearchTool,
    CodeSearchTool, SkillTool, ApplyPatchTool,
    ...(Flag.OPENCODE_EXPERIMENTAL_LSP_TOOL ? [LspTool] : []),
    ...(config.experimental?.batch_tool === true ? [BatchTool] : []),
    ...(Flag.OPENCODE_EXPERIMENTAL_PLAN_MODE && Flag.OPENCODE_CLIENT === "cli" ? [PlanExitTool] : []),
    ...custom,
  ]
}
```

注意工具列表中 `InvalidTool` 排在第一位——这是一个特殊工具，当 LLM 调用了不存在的工具 ID 时作为兜底处理。`ApplyPatchTool` 是为 OpenAI GPT 系列模型准备的替代编辑工具，使用 diff patch 格式而非 search-replace 格式。

自定义工具通过扫描配置目录发现：

```typescript
// 文件: packages/opencode/src/tool/registry.ts L38-53
export const state = Instance.state(async () => {
  const custom = [] as Tool.Info[]
  const matches = await Config.directories().then((dirs) =>
    dirs.flatMap((dir) =>
      Glob.scanSync("{tool,tools}/*.{js,ts}", { cwd: dir, absolute: true, dot: true, symlink: true }),
    ),
  )
  if (matches.length) await Config.waitForDependencies()
  for (const match of matches) {
    const namespace = path.basename(match, path.extname(match))
    const mod = await import(process.platform === "win32" ? match : pathToFileURL(match).href)
    for (const [id, def] of Object.entries<ToolDefinition>(mod)) {
      custom.push(fromPlugin(id === "default" ? namespace : `${namespace}_${id}`, def))
    }
  }
  // ...加载 Plugin 工具
})
```

`Config.directories()` 返回多个配置目录——包括项目级目录（如 `.opencode/`）和用户级目录（如 `~/.config/opencode/`）。文件名决定了工具的命名空间：`tools/loc.ts` 的默认导出注册为 `loc`，命名导出 `foo` 则注册为 `loc_foo`。Windows 平台上使用路径字符串直接 import，其他平台则转换为 `file://` URL，这是 Node.js ESM 加载器的跨平台兼容性要求。

### 9.4.2 Plugin 工具的 fromPlugin() 转换

插件工具的定义格式（`ToolDefinition`）与内部工具格式（`Tool.Info`）不同。`fromPlugin()` 函数负责桥接：

```typescript
// 文件: packages/opencode/src/tool/registry.ts L65-87
function fromPlugin(id: string, def: ToolDefinition): Tool.Info {
  return {
    id,
    init: async (initCtx) => ({
      parameters: z.object(def.args),
      description: def.description,
      execute: async (args, ctx) => {
        const pluginCtx = {
          ...ctx,
          directory: Instance.directory,
          worktree: Instance.worktree,
        } as unknown as PluginToolContext
        const result = await def.execute(args as any, pluginCtx)
        const out = await Truncate.output(result, {}, initCtx?.agent)
        return {
          title: "",
          output: out.truncated ? out.content : result,
          metadata: { truncated: out.truncated, outputPath: out.truncated ? out.outputPath : undefined },
        }
      },
    }),
  }
}
```

插件定义中的 `args` 字段是一个扁平的 Zod schema 字典，`fromPlugin()` 将其包装为 `z.object()` 以符合内部格式。插件的 `execute` 函数返回简单字符串，`fromPlugin()` 将其包装为标准的 `{ title, output, metadata }` 格式并自动处理截断。

### 9.4.3 LLM 调用时的工具解析

当 LLM Provider 需要构建工具列表时，`ToolRegistry.tools()` 执行模型特定的过滤和初始化：

```typescript
// 文件: packages/opencode/src/tool/registry.ts L132-173
export async function tools(model: { providerID: ProviderID; modelID: ModelID }, agent?: Agent.Info) {
  const tools = await all()
  const result = await Promise.all(
    tools.filter((t) => {
      // GPT 模型使用 apply_patch 而非 edit/write
      const usePatch = model.modelID.includes("gpt-") && !model.modelID.includes("oss")
        && !model.modelID.includes("gpt-4")
      if (t.id === "apply_patch") return usePatch
      if (t.id === "edit" || t.id === "write") return !usePatch
      return true
    }).map(async (t) => {
      const tool = await t.init({ agent })
      const output = { description: tool.description, parameters: tool.parameters }
      await Plugin.trigger("tool.definition", { toolID: t.id }, output)
      return { id: t.id, ...tool, description: output.description, parameters: output.parameters }
    }),
  )
  return result
}
```

这里有两个值得关注的设计。第一，工具列表根据模型进行动态过滤——GPT 模型使用 `apply_patch`（diff 格式）替代 `edit`/`write`（search-replace 格式），因为 OpenAI 的 Codex 模型对 diff 格式有更好的训练优化。第二，每个工具初始化后都会触发 `tool.definition` 插件钩子，允许插件修改工具的描述和参数 schema——这使得第三方插件可以增强内置工具的行为。

### 9.4.4 动态注册

`ToolRegistry.register()` 支持运行时动态注册和替换工具：

```typescript
// 文件: packages/opencode/src/tool/registry.ts L89-97
export async function register(tool: Tool.Info) {
  const { custom } = await state()
  const idx = custom.findIndex((t) => t.id === tool.id)
  if (idx >= 0) {
    custom.splice(idx, 1, tool)
    return
  }
  custom.push(tool)
}
```

当注册的工具 ID 已存在时，新工具会替换旧工具（`splice`），而非追加。这使得插件可以在运行时覆盖自定义工具的行为。

## 9.5 权限模型：三级权限控制

> **源码位置**：packages/opencode/src/permission/evaluate.ts

### 9.5.1 规则求值

OpenCode 的权限求值核心是一个简洁的 15 行函数：

```typescript
// 文件: packages/opencode/src/permission/evaluate.ts L1-15
import { Wildcard } from "@/util/wildcard"

type Rule = {
  permission: string
  pattern: string
  action: "allow" | "deny" | "ask"
}

export function evaluate(permission: string, pattern: string, ...rulesets: Rule[][]): Rule {
  const rules = rulesets.flat()
  const match = rules.findLast(
    (rule) => Wildcard.match(permission, rule.permission) && Wildcard.match(pattern, rule.pattern),
  )
  return match ?? { action: "ask", permission, pattern: "*" }
}
```

多个 Ruleset 通过 `flat()` 拼接为一个数组。由于 `findLast` 从数组末尾向前搜索，后传入的 Ruleset 优先级更高。调用方按 Config -> Agent -> Session 的顺序传入规则集，使得 Session 级规则（最具体的上下文）优先于 Config 级规则（最通用的配置）。

默认行为是 `ask`——当没有任何规则匹配时，工具会请求用户授权。

### 9.5.2 Wildcard.match() 实现

```typescript
// 文件: packages/opencode/src/util/wildcard.ts L4-20
export function match(str: string, pattern: string) {
  if (str) str = str.replaceAll("\\", "/")
  if (pattern) pattern = pattern.replaceAll("\\", "/")
  let escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*")
    .replace(/\?/g, ".")
  // If pattern ends with " *" (space + wildcard), make the trailing part optional
  if (escaped.endsWith(" .*")) {
    escaped = escaped.slice(0, -3) + "( .*)?"
  }
  const flags = process.platform === "win32" ? "si" : "s"
  return new RegExp("^" + escaped + "$", flags).test(str)
}
```

实现基于正则表达式而非手写的双指针算法。`*` 被转换为 `.*`，`?` 转换为 `.`，其他特殊字符被转义。一个巧妙的细节：当模式以 ` *`（空格加星号）结尾时，尾部被转换为可选匹配 `( .*)?`。这意味着 `ls *` 不仅匹配 `ls -la`，还匹配不带参数的 `ls`。Windows 上使用大小写不敏感匹配（`i` 标志），兼容文件系统的大小写不敏感特性。

### 9.5.3 三级规则来源

1. **配置文件级**（Config）：项目的 `opencode.json` 中定义的全局权限规则
2. **Agent 级**（Agent.permission）：每个 Agent 定义中携带的权限规则集
3. **Session 级**（Session.permission）：创建 Session 时注入的临时规则，Task 工具用它来限制子 Agent 的能力

### 9.5.4 与 Claude Code / Cursor 的工具系统对比

| 维度 | OpenCode | Claude Code | Cursor |
|------|----------|-------------|--------|
| 工具定义 | `Tool.define()` + Zod schema | 内部硬编码 | 内部硬编码 |
| 自定义工具 | 支持（文件/插件） | 不支持 | 不支持 |
| 参数验证 | Zod 自动验证 | 内部验证 | 内部验证 |
| 权限模型 | 三级规则 + 通配符 | 二级（配置 + 运行时） | 简单确认 |
| 输出截断 | 统一 Truncate 模块 | 工具各自处理 | 内部处理 |
| 子 Agent | Task 工具 + 独立 Session | 不支持 | 不支持 |
| LSP 集成 | 暴露为工具 | 内部使用 | 内部使用 |
| 模型适配 | 按 modelID 切换工具集 | 固定工具集 | 固定工具集 |

OpenCode 的关键优势在于开放性：工具系统完全可扩展，用户可以通过在项目的 `tools/` 目录下放置 TypeScript 文件来注册自定义工具，也可以通过插件系统或 MCP 协议注册。`Plugin.trigger("tool.definition", ...)` 钩子更是允许插件在不修改源码的情况下增强内置工具。

## 9.6 实战：编写一个自定义 Tool

假设我们要为 OpenCode 添加一个统计代码行数的工具。在项目根目录创建 `tools/loc.ts`：

```typescript
// 文件: tools/loc.ts（用户自定义工具示例）
import { z } from "zod"
import type { ToolDefinition } from "@opencode-ai/plugin"

const tool: ToolDefinition = {
  description: "Count lines of code in the specified directory",
  args: {
    directory: z.string().describe("The directory to count lines in"),
    extension: z.string().optional().describe("File extension filter, e.g. '.ts'"),
  },
  async execute(args, ctx) {
    const { directory, extension } = args
    const { execSync } = await import("child_process")
    const ext = extension ? `-name '*${extension}'` : ""
    const cmd = `find ${directory} ${ext} -type f | xargs wc -l 2>/dev/null | tail -1`
    const result = execSync(cmd, { cwd: ctx.directory, encoding: "utf-8" }).trim()
    return `Lines of code: ${result}`
  },
}

export default tool
```

这个工具会被 ToolRegistry 自动发现，注册为 `loc` 工具（取自文件名）。框架会通过 `fromPlugin()` 自动将 `args` 包装为 `z.object()`，输出经过自动截断处理，权限按照默认的 `ask` 规则弹出用户确认。

## 9.7 本章要点

- **Tool.define()** 支持立即初始化和工厂函数两种模式，自动包装参数验证（Zod）和输出截断（Truncate），工具可通过 `metadata.truncated` 标记来跳过框架截断
- **Tool.Info** 使用双泛型（Parameters + Metadata）实现端到端类型安全，`init` 的异步设计支持运行时动态配置
- **Tool.Context** 提供 `metadata()` 实时推送和 `ask()` 权限请求两个核心方法，是工具与框架交互的唯一通道
- **ToolRegistry** 从四个来源（内置、自定义文件、Plugin、MCP）收集工具，根据模型 ID 动态过滤工具集（GPT 用 apply_patch，其他用 edit/write），通过 `tool.definition` 钩子支持插件增强
- **三级权限模型**通过 `Wildcard.match()` 正则转换和 `findLast` 的"最后匹配胜出"规则实现灵活的权限控制，默认行为是 `ask`

---

## ToolRegistry 4 来源 + 三级权限（v1.18.20）

> **本图主图源**：`packages/opencode/src/tool/registry.ts` 的 `ToolRegistry` + `permission.ts` 的 `Wildcard.match()`

ToolRegistry 从 **4 个来源**（内置 / 自定义 / Plugin / MCP）收集工具，按模型 ID 动态过滤。**三级权限**用 `findLast` "最后匹配胜出"规则——同一工具可以被多层规则覆盖。

```mermaid
flowchart TD
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    classDef c3 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    classDef c4 fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    classDef c5 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a

    Model([<b>模型</b><br/>GPT / Claude / Gemini]):::c1
    Agent([<b>Agent</b><br/>build / plan / explore]):::c1

    subgraph SOURCES["<b>4 个工具来源</b>"]
        direction TB
        Builtin[<b>内置 13 工具</b><br/>InvalidTool 排第一]:::c2
        CustomFile[<b>自定义 .opencode/tools/*.ts</b><br/>项目级用户工具]:::c2
        Plugin[<b>Plugin 工具</b><br/>plugin.json 注册]:::c2
        Mcp[<b>MCP 工具</b><br/>外部工具服务器]:::c2
    end

    Registry[<b>ToolRegistry</b><br/>合并 + 过滤 + 注册]:::c2

    Filter{<b>模型过滤</b><br/>GPT → apply_patch<br/>其他 → edit/write}:::c3

    subgraph PERM["<b>三级权限（Wildcard.match）</b>"]
        direction TB
        L1[<b>默认 → ask</b><br/>问用户]:::c3
        L2[<b>Agent 规则</b><br/>build: * allow<br/>plan: edit * deny]:::c3
        L3[<b>用户覆盖</b><br/>项目 .opencode/permission.json]:::c3
        L1 --> L2 --> L3
    end

    Result{<b>最后胜出</b><br/>findLast 规则}:::c3
    Allow([<b>执行</b>]):::c1
    Deny([<b>拒绝</b>]):::c4
    Ask([<b>询问</b>]):::c3

    Model --> Filter
    Agent --> Filter
    SOURCES --> Registry --> Filter
    Filter --> PERM
    PERM --> Result
    Result -->|allow| Allow
    Result -->|deny| Deny
    Result -->|ask| Ask
```

**3 个关键观察**：

1. **`Filter` 黄菱形让"模型决定工具集"**。GPT 检测后用 `apply_patch`（patch 格式编辑），其他模型用 `edit` / `write`——这是 8 章"ApplyPatchTool 为 GPT-5 准备"的具体落地。`Agent` 也走 Filter 决定权限（plan 拒绝 edit）。
2. **三级权限 = 默认 → Agent → 用户**。`L1 默认 ask → L2 Agent 规则 → L3 用户覆盖`——`L3` 在最上但 `findLast` 决定胜负。这是 pi-main 4 章"工具自描述"在 OpenCode 中的具象：权限规则和工具定义一起自描述。
3. **`Allow` 紫 1 / `Deny` 红 4 / `Ask` 黄 3 三色对应三种结果**。**红 4 (Deny) 唯一标红**——表达"拒绝"是危险路径吗？更准确说，**红 4 在 OpenCode 中表示"用户的明确禁止"**，是 5 种颜色里**有态度**的一种。

### 9 实践应用

OpenCode 的 ToolRegistry 为"如何设计可扩展的工具/插件机制"提供了四条可迁移的模式。

**4 来源解耦。** 内置 / 自定义 / Plugin / MCP 各自独立注册——内置工具代码内置在 `tool/` 目录，自定义工具由用户写在 `.opencode/tools/*.ts`，Plugin 工具由 `plugin.json` 声明，MCP 工具由 `convertMcpTool` 动态转换。ToolRegistry 只做"合并 + 过滤 + 注册"，不关心工具从哪里来。它解决的问题是：每加一个工具来源都要改中央代码。当 4 来源各自独立，**新增第 5 个来源（比如远程 gRPC）对现有代码的改动是零**。

**`findLast` 最后胜出。** 权限规则用 JavaScript 数组的 `findLast` 实现"声明顺序 = 优先级"——用户在 `config.json` 里写的规则，后写的覆盖先写的，**不需要单独的"优先级字段"**。它解决的问题是：要么用数字优先级（要排序、要解释），要么用命名冲突（要 namespace）。**`findLast` 把"优先级"编码成"声明顺序"，配置即代码**。

**模型驱动工具集。** 黄菱形 `Filter` 让"模型决定用什么工具集"——GPT-5 自动切换到 `apply_patch`（patch 格式编辑），其他模型用 `edit` / `write`。**这个分支不写在用户配置里，写在 OpenCode 内部**——它对用户透明，但实际生效。它解决的问题是：要么为每个模型定制工具集（要写很多份 prompt），要么用一个通用工具（GPT-5 性能不佳）。**让模型驱动工具选择 = 让 LLM 决定什么工具适合它自己**。

**拒绝是数据不是异常。** `Allow` / `Deny` / `Ask` 三种结果都编码进结果对象，**不抛异常**。循环收到 `Deny` 就像收到 `isError: true` 的工具结果一样处理——重新决策（让模型自己改 prompt 重试）。它解决的问题是：异常处理路径会让循环中断（必须有 try/catch），结果对象处理路径让循环统一（只需要 if 判断）。**5 色图中红 4 的 Deny 节点就是这种"数据化拒绝"的视觉表达**。

### 9 总结

OpenCode 的工具系统是"**注册中心**"模式：4 个来源各自贡献，ToolRegistry 合并，Filter 按模型过滤，三级权限用 `findLast` 排序，三种结果（`Allow` / `Deny` / `Ask`）编码进结果对象而非抛异常。整套设计把"工具的多源 + 权限的多层 + 模型的多样"三个复杂度隔离到 3 个独立阶段，每阶段只做一件事。

13 个内置工具 + 自定义 + Plugin + MCP = 4 来源。所有来源在 `ToolRegistry` 之前是各自独立的"小生态"，合并后才进入统一的"大生态"。这种"小-大-小"嵌套是 OpenCode 处理扩展性的核心模式。下一章我们看 4 来源之一的"Skill"——它是 OpenCode 对"渐进式加载"的具体实现。

### 9 与其他章对应

- [pi-main 第 4 章　工具系统——从定义到执行](/project/pi-main/04-工具系统——从定义到执行) — pi-main 的"工具自描述"是 ToolRegistry 的设计哲学源头
- [pi-main 第 9 章　AgentSession——中央编排器](/project/pi-main/09-AgentSession——中央编排器) — 8 个公开方法（含 `setActiveTools`）写 ActiveToolsChangeEntry，类似 OpenCode 的 Filter
- [openclaw 第 8 章　插件开发系统](/project/openclaw-analysis-main/08-插件开发系统) — 4 注册面 `tool/command/event/flag` 与 OpenCode 的"内置+自定义+Plugin+MCP"是同构
- [openclaw 第 9 章　API 与 Web 模块](/project/openclaw-analysis-main/09-API 与 Web 模块) — `use: pkg.mod:Class` 反射 vs OpenCode 的 `Tool.define()` 工厂是两种工具声明风格
- [agent-system-patterns 第 3 章　工具系统](/project/agent-system-patterns-main/03-tools) — 5 项目的工具抽象横比

---

---

**上一节**：[第 08 章　执行与集成工具：Bash / Task / LSP](08-exec-tools.md)
**下一节**：[第 10 章　Skill 架构与加载机制](10-skill-arch.md)
