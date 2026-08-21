// build script: 给 src/content/claude-code-annotated-main/*.md 的每个章节追加「## 源码深挖」section
// 一次性脚本，跑完产物可直接 typecheck + build。
// CHAPTER_SOURCE_MAP 只放元数据（file + line ranges），实际代码由脚本运行时从源文件读。
// 用途：保持"代码绝对准确（基于实际文件）+ 数据简洁（不复制代码）"的平衡。
//
// 用法：node enrich-claude-content.cjs [chapterId1 chapterId2 ...]
// 不传参数：处理所有在 CHAPTER_SOURCE_MAP 里出现过的章节
// 已存在「## 源码深挖」的章节默认跳过（除非传 --force）

const fs = require('fs')
const path = require('path')

const ROOT = __dirname
const CONTENT_DIR = path.join(ROOT, 'src', 'content', 'claude-code-annotated-main')
const SRC_BASE = path.join(ROOT, '_inbox', 'claude-code-reverse-main', 'src', 'src')

// ========== 8 个 Turn A 章节的源码摘要 ==========
// 每个 entry:
//   location: 源码定位表行
//   types: [{ file, line, head, tail }]  — 头/尾行号，决定摘取范围
//   functions: [{ file, lineStart, lineEnd }]  — 函数代码范围
//   diagram: mermaid classDiagram 源码（手写）
const CHAPTER_SOURCE_MAP = {
  // ============ Ch 1 全局架构总览 ============
  '01-全局架构总览': {
    location: [
      { file: 'src/main.tsx', lines: 4684, role: 'CLI 主控、prefetch、双路径分流', exports: 'main, run, startDeferredPrefetches, runMigrations' },
      { file: 'src/QueryEngine.ts', lines: 1295, role: '会话级持久对象（消息历史 / 权限拒绝 / 用量统计）', exports: 'QueryEngine, QueryEngineConfig' },
      { file: 'src/query.ts', lines: 1729, role: 'query 循环内核（async generator）', exports: 'query, queryLoop, QueryParams' },
      { file: 'src/services/compact/', lines: 0, role: '四级上下文压缩（auto / reactive / contextCollapse）', exports: 'autoCompact, compact, reactiveCompact' },
      { file: 'src/Tool.ts', lines: 792, role: 'ToolDef 契约（所有工具的抽象基类）', exports: 'Tool, ToolDef, buildTool, ToolUseContext' },
    ],
    types: [
      { file: 'src/query.ts', line: 181, head: 181, tail: 199,
        desc: 'QueryParams：单次 query 调用的全部入参（消息 / system prompt / 工具使用上下文 / 模型回退 / 任务预算等）' },
      { file: 'src/query.ts', line: 204, head: 204, tail: 217,
        desc: 'State：跨循环迭代的可变状态（消息 / 压缩追踪 / 输出 token 恢复计数 / 已尝试反应式压缩标志）' },
    ],
    functions: [
      { file: 'src/query.ts', lineStart: 219, lineEnd: 239, name: 'query()',
        desc: '异步生成器入口；调用 queryLoop 并在退出时通知已消费的 command uuid' },
      { file: 'src/query.ts', lineStart: 241, lineEnd: 280, name: 'queryLoop() 状态初始化',
        desc: '循环初始化：解构 params、建 budget tracker、做 pendingMemoryPrefetch、建 State' },
      { file: 'src/main.tsx', lineStart: 585, lineEnd: 620, name: 'main() 启动入口',
        desc: 'profileCheckpoint → Windows 防 PATH 劫持 → SIGINT 注册 → cc:// URL 协议改写' },
    ],
    diagram: `classDiagram
  class Main {
    +main() Promise~void~
    +run() Promise~Commander~
    +startDeferredPrefetches() void
    +runMigrations() void
  }
  class QueryEngine {
    -mutableMessages: Message[]
    -abortController: AbortController
    -permissionDenials: SDKPermissionDenial[]
    -totalUsage: NonNullableUsage
    +submitMessage() AsyncGenerator
  }
  class Query {
    +query(params) AsyncGenerator
    -queryLoop(params) AsyncGenerator
  }
  class ToolDef {
    +name: string
    +call(args, ctx) Promise
    +description() string
    +checkPermissions() PermissionResult
  }
  class Compact {
    +autoCompact() void
    +reactiveCompact() void
    +contextCollapse() void
  }
  Main --> Query : 调用
  Main --> QueryEngine : 持有
  Query --> QueryEngine : 操作 messages
  Query --> Compact : 触发压缩
  Query --> ToolDef : 调工具
  QueryEngine --> ToolDef : 装配到 toolUseContext`,
  },

  // ============ Ch 2 main 启动管线 ============
  '02-核心入口-main启动管线': {
    location: [
      { file: 'src/main.tsx', lines: 4684, role: 'CLI 主控：prefetch + run() + runMigrations + 启动分流', exports: 'main, run, startDeferredPrefetches, runMigrations' },
      { file: 'src/entrypoints/cli.tsx', lines: 1000, role: 'Commander.js 命令树（60+ 选项 / defaultAction）', exports: 'cli' },
      { file: 'src/entrypoints/init.ts', lines: 0, role: '认证 / 配置 / 代理初始化（被 main 异步加载）', exports: 'init' },
    ],
    types: [
      { file: 'src/main.tsx', line: 555, head: 555, tail: 584,
        desc: '默认 argv 改写（如果 argv 缺失时填入 [\'-p\', ...]）' },
    ],
    functions: [
      { file: 'src/main.tsx', lineStart: 326, lineEnd: 360, name: 'runMigrations()',
        desc: '运行配置迁移（旧版 settings → 新版结构）。日志汇聚器初始化' },
      { file: 'src/main.tsx', lineStart: 388, lineEnd: 420, name: 'startDeferredPrefetches()',
        desc: '把非关键后台预取（initUser / getUserContext / tips / 文件计数）推迟到 REPL 首次渲染后，掩盖 ~135ms 模块加载延迟' },
      { file: 'src/main.tsx', lineStart: 585, lineEnd: 625, name: 'main() 启动体',
        desc: 'profileCheckpoint + Windows NoDefaultCurrentDirectoryInExePath + SIGINT + cc:// 协议改写' },
      { file: 'src/main.tsx', lineStart: 884, lineEnd: 910, name: 'run() Commander 程序对象',
        desc: '构建 Commander 程序对象，注册所有选项和默认 action handler（最重量级函数，含完整 CLI 选项树）' },
    ],
    diagram: `classDiagram
  class Main {
    +main() Promise~void~
    +run() Promise~Commander~
    +startDeferredPrefetches() void
    +runMigrations() void
  }
  class CLIEntrypoint {
    +cli: CommanderCommand
    +parse(argv)
  }
  class Init {
    +init() Promise~InitState~
    +loadAuth() Auth
    +loadConfig() Config
  }
  class AppState {
    +cwd: string
    +permissionMode: string
    +model: string
  }
  Main --> CLIEntrypoint : 加载
  Main --> Init : 异步 import
  Main --> AppState : 初始化后注入
  CLIEntrypoint --> AppState : 写入参数`,
  },

  // ============ Ch 6 工具系统总览与 ToolDef 契约 ============
  '06-工具系统-总览与ToolDef契约': {
    location: [
      { file: 'src/Tool.ts', lines: 792, role: 'ToolDef 契约 + buildTool 工厂 + ToolUseContext + PermissionContext', exports: 'Tool, ToolDef, buildTool, ToolUseContext, ValidationResult, findToolByName' },
      { file: 'src/tools/ToolRegistry.tsx', lines: 0, role: '40+ 工具的注册中心（assembleToolPool）', exports: 'assembleToolPool, getAllTools' },
    ],
    types: [
      { file: 'src/Tool.ts', line: 15, head: 15, tail: 21,
        desc: 'ToolInputJSONSchema：暴露给 LLM 的 JSON Schema（仅 type=object）' },
      { file: 'src/Tool.ts', line: 95, head: 95, tail: 101,
        desc: 'ValidationResult：工具 validateInput 的返回（allow / deny + reason）' },
      { file: 'src/Tool.ts', line: 158, head: 158, tail: 217,
        desc: 'ToolUseContext：工具执行时的所有上下文（消息 / 系统 prompt / 工具池 / MCP 客户端 / 状态 getter/setter）' },
      { file: 'src/Tool.ts', line: 362, head: 362, tail: 401,
        desc: 'Tool<I,O,P>：工具抽象类型（call / description / checkPermissions / isEnabled / isReadOnly / isConcurrencySafe / isDestructive）' },
      { file: 'src/Tool.ts', line: 721, head: 721, tail: 727,
        desc: 'ToolDef<I,O,P>：工具的部分定义（用 Omit 排除 defaultable 键）' },
    ],
    functions: [
      { file: 'src/Tool.ts', lineStart: 358, lineEnd: 380, name: 'findToolByName / toolMatchesName',
        desc: '按主名 + aliases 在 Tools 数组里查工具（支持 renamed tool 的向后兼容）' },
      { file: 'src/Tool.ts', lineStart: 757, lineEnd: 792, name: 'TOOL_DEFAULTS + buildTool()',
        desc: 'fail-closed 默认值（isConcurrencySafe=false, isReadOnly=false, isDestructive=false）；buildTool 合并 defaults + def 返回 BuiltTool<D>' },
    ],
    diagram: `classDiagram
  class ToolDef~I,O,P~ {
    +name: string
    +aliases: string[]
    +searchHint: string
    +call(args, ctx, canUseTool) Promise
    +description(input) string
  }
  class ToolUseContext {
    +messages: Message[]
    +systemPrompt: SystemPrompt
    +tools: Tools
    +mcpClients: MCPServerConnection[]
    +setAppState: SetAppState
    +getAppState: GetAppState
  }
  class ValidationResult {
    +result: ALLOW|DENY
    +message: string
    +errorCode: number
  }
  class ToolDefaults {
    +isEnabled() true
    +isConcurrencySafe() false
    +isReadOnly() false
    +isDestructive() false
  }
  ToolDef ..> ToolUseContext : 调用时传入
  ToolDef ..> ValidationResult : 返回
  ToolDef --> ToolDefaults : buildTool 合并`,
  },

  // ============ Ch 8 执行类 BashTool（纵深防御） ============
  '08-工具系统-执行类BashTool': {
    location: [
      { file: 'src/tools/BashTool/BashTool.tsx', lines: 1144, role: 'BashTool 主类（call / description / 后台任务 / 沙箱 / 权限）', exports: 'BashTool, isSearchOrReadBashCommand' },
      { file: 'src/tools/BashTool/bashSecurity.ts', lines: 2592, role: '23 项语法安全检查（CONTROL_CHARACTERS / OBFUSCATED_FLAGS / IFS_INJECTION 等）', exports: 'bashCommandIsSafe_DEPRECATED, BASH_SECURITY_CHECK_IDS, hasShellQuoteSingleQuoteBug' },
      { file: 'src/tools/BashTool/shouldUseSandbox.ts', lines: 153, role: '沙箱决策（fixed-point iteration 处理复合命令）', exports: 'shouldUseSandbox' },
      { file: 'src/tools/BashTool/commandSemantics.ts', lines: 140, role: '命令语义分类（search / read / list / silent）', exports: 'interpretCommandResult' },
      { file: 'src/tools/BashTool/bashPermissions.ts', lines: 0, role: '权限规则匹配（wildcard / prefix / commandHasAnyCd）', exports: 'bashToolHasPermission' },
      { file: 'src/tools/BashTool/sedEditParser.ts', lines: 0, role: 'sed -i 编辑解析（_simulatedSedEdit 内部字段防权限绕过）', exports: 'parseSedEditCommand' },
    ],
    types: [
      { file: 'src/tools/BashTool/shouldUseSandbox.ts', line: 13, head: 13, tail: 16,
        desc: 'SandboxInput：{ command?: string, dangerouslyDisableSandbox?: boolean }' },
      { file: 'src/tools/BashTool/bashSecurity.ts', line: 77, head: 77, tail: 101,
        desc: 'BASH_SECURITY_CHECK_IDS：1-23 编号的检查项（INCOMPLETE_COMMANDS=1, CONTROL_CHARACTERS=17, QUOTED_NEWLINE=23）' },
    ],
    functions: [
      { file: 'src/tools/BashTool/BashTool.tsx', lineStart: 60, lineEnd: 80, name: 'isSearchOrReadBashCommand()',
        desc: 'Bash 命令分类（isSearch / isRead / isList）。支持 pipeline（cat | bq 所有 part 都必须是 read/search 才行）' },
      { file: 'src/tools/BashTool/bashSecurity.ts', lineStart: 2257, lineEnd: 2310, name: 'bashCommandIsSafe_DEPRECATED()',
        desc: '23 项安全检查的主入口：control chars → shell-quote bug → heredoc → 各类正则匹配' },
      { file: 'src/tools/BashTool/shouldUseSandbox.ts', lineStart: 60, lineEnd: 90, name: 'shouldUseSandbox() 内部 containsExcludedCommand()',
        desc: '动态 disabled 列表（仅 ants）+ 用户配置 excludedCommands + fixed-point 拆分复合命令' },
    ],
    diagram: `classDiagram
  class BashTool {
    +name: string
    +call(input, ctx, canUseTool) Promise
    +isReadOnly(input) boolean
    +isConcurrencySafe(input) boolean
  }
  class BashSecurity {
    +bashCommandIsSafe_DEPRECATED(cmd) PermissionResult
    +BASH_SECURITY_CHECK_IDS: 1-23
    +hasShellQuoteSingleQuoteBug(cmd) boolean
    +extractHeredocs(cmd) Heredocs
  }
  class ShouldUseSandbox {
    +shouldUseSandbox(input) boolean
    -containsExcludedCommand(cmd) boolean
  }
  class CommandSemantics {
    +interpretCommandResult(result) string
  }
  class BashPermissions {
    +bashToolHasPermission(input, rules) boolean
    +matchWildcardPattern(rule, cmd) boolean
  }
  BashTool --> BashSecurity : call 前调
  BashTool --> ShouldUseSandbox : call 前调
  BashTool --> BashPermissions : call 前调
  BashTool --> CommandSemantics : call 后调`,
  },

  // ============ Ch 13 query 循环内核 ============
  '13-Agent协调-query循环内核': {
    location: [
      { file: 'src/query.ts', lines: 1729, role: 'query 循环内核（async generator 实现 LLM ↔ 工具双向流）', exports: 'query, queryLoop, QueryParams' },
      { file: 'src/services/compact/autoCompact.ts', lines: 0, role: '自动压缩（context 占用 > 80% 时触发）', exports: 'autoCompact, calculateTokenWarningState' },
      { file: 'src/services/api/claude.ts', lines: 3419, role: 'API 请求构建 + 流式响应 + 重试', exports: 'createQueryRequest, configureTaskBudgetParams' },
    ],
    types: [
      { file: 'src/query.ts', line: 181, head: 181, tail: 199,
        desc: 'QueryParams：messages + systemPrompt + userContext + toolUseContext + fallbackModel + taskBudget 等' },
      { file: 'src/query.ts', line: 204, head: 204, tail: 217,
        desc: 'State：循环间可变状态（messages / toolUseContext / autoCompactTracking / maxOutputTokensRecoveryCount / turnCount）' },
    ],
    functions: [
      { file: 'src/query.ts', lineStart: 219, lineEnd: 239, name: 'query()',
        desc: '异步生成器入口。yield* queryLoop 委托；返回时通知 consumedCommandUuids 全部 completed（throw 不通知）' },
      { file: 'src/query.ts', lineStart: 241, lineEnd: 280, name: 'queryLoop() 初始化段',
        desc: '解构 params、buildQueryConfig（env/statsig/session 快照）、startRelevantMemoryPrefetch' },
      { file: 'src/query.ts', lineStart: 280, lineEnd: 340, name: 'queryLoop() 循环体头部',
        desc: 'taskBudgetRemaining 跨压缩边界追踪（remaining 告诉 server 压缩前的 final window）；while(true) + yield stream_request_start' },
      { file: 'src/query.ts', lineStart: 306, lineEnd: 340, name: 'while(true) 主循环 + state 解构',
        desc: '// eslint-disable-next-line no-constant-condition。state 在迭代顶部解构；toolUseContext 内部可重赋值' },
    ],
    diagram: `classDiagram
  class QueryParams {
    +messages: Message[]
    +systemPrompt: SystemPrompt
    +userContext: object
    +systemContext: object
    +canUseTool: CanUseToolFn
    +toolUseContext: ToolUseContext
    +fallbackModel: string
    +querySource: QuerySource
    +maxOutputTokensOverride: number
    +maxTurns: number
    +skipCacheWrite: boolean
    +taskBudget: object
    +deps: QueryDeps
  }
  class State {
    +messages: Message[]
    +toolUseContext: ToolUseContext
    +autoCompactTracking: AutoCompactTrackingState
    +maxOutputTokensRecoveryCount: number
    +hasAttemptedReactiveCompact: boolean
    +maxOutputTokensOverride: number
    +pendingToolUseSummary: Promise
    +stopHookActive: boolean
    +turnCount: number
    +transition: Continue
  }
  class Query {
    +query(params) AsyncGenerator
    -queryLoop(params, uuids) AsyncGenerator
  }
  QueryParams ..> Query : 入参
  State ..> Query : 内部状态
  Query --> State : 跨迭代持有`,
  },

  // ============ Ch 14 QueryEngine 会话层 ============
  '14-Agent协调-QueryEngine会话层': {
    location: [
      { file: 'src/QueryEngine.ts', lines: 1295, role: '会话级持久对象（消息历史 / 权限拒绝 / token 用量 / readFileState）', exports: 'QueryEngine, QueryEngineConfig' },
      { file: 'src/QueryEngine.ts', lines: 130, head: 130, tail: 183, role: 'QueryEngineConfig 类型定义', exports: 'QueryEngineConfig' },
    ],
    types: [
      { file: 'src/QueryEngine.ts', line: 130, head: 130, tail: 183,
        desc: 'QueryEngineConfig：cwd / commands / tools / mcpClients / canUseTool / customSystemPrompt / appendSystemPrompt / fallbackModel / agents 等 50+ 字段' },
    ],
    functions: [
      { file: 'src/QueryEngine.ts', lineStart: 184, lineEnd: 207, name: 'QueryEngine 构造',
        desc: '持有 8 个私有字段：config / mutableMessages / abortController / permissionDenials / totalUsage / readFileState / discoveredSkillNames / loadedNestedMemoryPaths' },
      { file: 'src/QueryEngine.ts', lineStart: 209, lineEnd: 270, name: 'submitMessage() 异步生成器',
        desc: '接收 prompt（string | ContentBlockParam[]），返回 SDKMessage 流；初始清 discoveredSkillNames；用 wrappedCanUseTool 跟踪权限拒绝' },
    ],
    diagram: `classDiagram
  class QueryEngine {
    -config: QueryEngineConfig
    -mutableMessages: Message[]
    -abortController: AbortController
    -permissionDenials: SDKPermissionDenial[]
    -totalUsage: NonNullableUsage
    -hasHandledOrphanedPermission: boolean
    -readFileState: FileStateCache
    -discoveredSkillNames: Set~string~
    -loadedNestedMemoryPaths: Set~string~
    +submitMessage(prompt) AsyncGenerator
  }
  class QueryEngineConfig {
    +cwd: string
    +commands: Command[]
    +tools: Tool[]
    +mcpClients: MCPClient[]
    +canUseTool: CanUseToolFn
    +customSystemPrompt: string
    +appendSystemPrompt: string
    +fallbackModel: string
    +agents: AgentDefinition[]
    +maxTurns: number
    +maxBudgetUsd: number
    +taskBudget: object
  }
  QueryEngine --> QueryEngineConfig : 持有引用`,
  },

  // ============ Ch 18 API 客户端与多云 ============
  '18-服务-API客户端与多云': {
    location: [
      { file: 'src/services/api/client.ts', lines: 389, role: 'Anthropic SDK 客户端实例化 + custom headers + fetch', exports: 'createStderrLogger, buildFetch, getCustomHeaders' },
      { file: 'src/services/api/claude.ts', lines: 3419, role: '请求构建 + 流式响应 + task_budget 配置', exports: 'createQueryRequest, configureTaskBudgetParams' },
      { file: 'src/services/api/withRetry.ts', lines: 822, role: '重试策略（指数退避 + 529 错误 + 模型回退）', exports: 'withRetry, getRetryDelay, FallbackTriggeredError, is529Error' },
    ],
    types: [
      { file: 'src/services/api/withRetry.ts', line: 160, head: 160, tail: 170,
        desc: 'FallbackTriggeredError：当主模型持续失败时抛出，触发 fallbackModel 切换' },
    ],
    functions: [
      { file: 'src/services/api/withRetry.ts', lineStart: 530, lineEnd: 570, name: 'getRetryDelay()',
        desc: '指数退避（BASE_DELAY_MS=500）+ 抖动 + 根据 error.type 区分（rate_limit_error / overloaded_error / api_error）' },
      { file: 'src/services/api/withRetry.ts', lineStart: 610, lineEnd: 640, name: 'is529Error()',
        desc: '识别 Anthropic 529 overloaded 错误（触发 fallback）' },
      { file: 'src/services/api/withRetry.ts', lineStart: 789, lineEnd: 822, name: 'getDefaultMaxRetries()',
        desc: '根据错误类型返回最大重试次数（overloaded 5 次，rate_limit 10 次，普通 3 次）' },
    ],
    diagram: `classDiagram
  class APIClient {
    -options: ClientOptions
    -fetch: typeof fetch
    -logger: ClientOptions[logger]
    +send() Promise
  }
  class QueryRequest {
    +model: string
    +messages: Message[]
    +system: SystemPrompt
    +tools: Tool[]
    +max_tokens: number
    +stream: boolean
  }
  class WithRetry {
    +withRetry(fn, options) Promise
    +getRetryDelay(error, attempt) number
    +is529Error(error) boolean
    +getDefaultMaxRetries(error) number
  }
  class FallbackTriggeredError {
    +originalError: APIError
    +fallbackModel: string
  }
  APIClient --> QueryRequest : 发送
  WithRetry --> APIClient : 包装调用
  WithRetry ..> FallbackTriggeredError : 抛出`,
  },

  // ============ Ch 28 实战：从零搭轻颗粒 Agent ============
  '28-实战-从零搭建轻颗粒Agent': {
    location: [
      { file: 'src/services/api/client.ts', lines: 389, role: 'API 客户端（最小可运行 client 的核心）', exports: 'createStderrLogger, buildFetch' },
      { file: '_inbox/claude-code-reverse-main/THIRD_PARTY_CLIENT_GUIDE.md', lines: 600, role: '完整 OAuth + API Key 客户端代码示例', exports: 'minimal-client.mjs §8.1' },
    ],
    types: [
      { file: 'THIRD_PARTY_CLIENT_GUIDE.md', line: 0, head: 0, tail: 0,
        desc: '（无 TS 类型，文档示例用 plain JS + tools JSON Schema）' },
    ],
    functions: [
      { file: 'THIRD_PARTY_CLIENT_GUIDE.md', lineStart: 17874, lineEnd: 17874, name: 'minimal-client.mjs §8.1',
        desc: '15 行：import + 3 个 tool 定义 + loop 调 API + 处理 tool_use + 递归调用' },
      { file: 'THIRD_PARTY_CLIENT_GUIDE.md', lineStart: 0, lineEnd: 0, name: 'OAuth 客户端 §8.2',
        desc: '完整 PKCE flow：code_verifier → code_challenge → authorize URL → token 交换 → 存到 keychain' },
    ],
    diagram: `classDiagram
  class MinimalClient {
    +API_KEY: string
    +API_URL: string
    +MODEL: string
    +tools: Tool[]
    +loop() Promise
  }
  class Tool~I,O~ {
    +name: string
    +description: string
    +input_schema: JSONSchema
  }
  class Message {
    +role: "user"|"assistant"
    +content: string|ContentBlock[]
  }
  class ContentBlock {
    +type: "text"|"tool_use"|"tool_result"
    +text: string
    +id: string
    +name: string
    +input: object
  }
  MinimalClient --> Tool : 定义
  MinimalClient --> Message : 维护历史
  Message --> ContentBlock : 包含`,
  },
}

// ========== 工具函数 ==========

function readSource(relPath) {
  // CHAPTER_SOURCE_MAP 里的 path 形如 "src/Tool.ts"（含 src/ 前缀）或 "tools/BashTool/BashTool.tsx"（不含）
  // SRC_BASE 已经指向 _inbox/.../src/src
  // 先尝试原样拼接，再尝试去掉 src/ 前缀
  const cleanRel = relPath.replace(/^src\//, '')
  const candidates = [
    path.join(SRC_BASE, relPath),
    path.join(SRC_BASE, cleanRel),
  ]
  for (const p of candidates) {
    if (fs.existsSync(p)) return fs.readFileSync(p, 'utf8')
  }
  throw new Error(`源文件不存在: 尝试了 ${candidates.join(', ')}`)
}

function extractLines(text, lineStart, lineEnd) {
  const lines = text.split('\n')
  // 1-indexed 转 0-indexed
  const start = Math.max(0, lineStart - 1)
  const end = Math.min(lines.length, lineEnd)
  return lines.slice(start, end).join('\n')
}

// 给一个代码片段自动加缩进感知的 ```ts 围栏 + 头注释
function fenceCode(code, headerComment) {
  // 防止 ``` 围栏嵌套：先检测 code 里是否含 ```，有则用 ~~~~ 围栏
  const fence = code.includes('```') ? '~~~~' : '```'
  return `${fence}ts\n// ${headerComment}\n${code}\n${fence}`
}

function buildDigestSection(chapterId, digest) {
  const lines = []
  lines.push('')
  lines.push('## 源码深挖')
  lines.push('')

  // --- 源码定位表 ---
  lines.push('### 源码定位')
  lines.push('')
  lines.push('本节对应的核心源文件（来自 `_inbox/claude-code-reverse-main/src/src/`）：')
  lines.push('')
  lines.push('| 文件 | 行数 | 核心职责 | 关键导出 |')
  lines.push('|------|------|----------|----------|')
  for (const loc of digest.location) {
    lines.push(`| \`${loc.file}\` | ${loc.lines || '—'} | ${loc.role} | \`${loc.exports}\` |`)
  }
  lines.push('')

  // --- 关键类型 ---
  if (digest.types && digest.types.length) {
    lines.push('### 关键类型')
    lines.push('')
    for (const t of digest.types) {
      if (t.file.startsWith('THIRD_PARTY') || t.file.startsWith('_inbox/')) {
        // 文档类来源，无 TS 类型
        lines.push(`**${t.desc}**`)
        lines.push('')
        continue
      }
      try {
        const src = readSource(t.file)
        const code = extractLines(src, t.head, t.tail)
        lines.push(`**${t.desc}**`)
        lines.push('')
        lines.push(fenceCode(code, `${t.file}:${t.head}-${t.tail}`))
        lines.push('')
      } catch (e) {
        lines.push(`**${t.desc}** *(提取失败: ${e.message})*`)
        lines.push('')
      }
    }
  }

  // --- 关键函数 ---
  if (digest.functions && digest.functions.length) {
    lines.push('### 关键函数')
    lines.push('')
    for (const f of digest.functions) {
      if (f.file.startsWith('THIRD_PARTY') || f.file.startsWith('_inbox/')) {
        lines.push(`**${f.name}** — ${f.desc}`)
        lines.push('')
        lines.push(`> 完整代码见 \`${f.file}\` ${f.lineStart ? `第 ${f.lineStart}+ 行` : ''}`)
        lines.push('')
        continue
      }
      try {
        const src = readSource(f.file)
        const code = extractLines(src, f.lineStart, f.lineEnd)
        lines.push(`**${f.name}** — ${f.desc}`)
        lines.push('')
        lines.push(fenceCode(code, `${f.file}:${f.lineStart}-${f.lineEnd}`))
        lines.push('')
      } catch (e) {
        lines.push(`**${f.name}** — ${f.desc} *(提取失败: ${e.message})*`)
        lines.push('')
      }
    }
  }

  // --- mermaid classDiagram ---
  lines.push('### 类型/模块关系')
  lines.push('')
  lines.push('```mermaid')
  lines.push(digest.diagram)
  lines.push('```')
  lines.push('')
  lines.push('> **源码版本**：v2.1.88（反编译 source map 还原）。所有行号基于 `claude-code-reverse-main` 仓库。')
  lines.push('')

  return lines.join('\n')
}

// 找到 .md 里 prev/next nav 的 marker 位置（**上一章** 之前紧跟 --- 那一行）
// 返回插入点（= --- 那一行的行首 offset）
function findInsertionPoint(content) {
  const m = content.match(/\n---\n\n\*\*上一章\*\*/)
  if (!m) return null
  // 找到这个 --- 的开始 offset
  // m.index 指向 \n（在 --- 之前），所以插入点 = m.index + 1
  return m.index + 1
}

function insertDigest(content, digest) {
  const pt = findInsertionPoint(content)
  if (pt === null) {
    throw new Error('找不到 prev/next nav marker（**上一章**）')
  }
  const section = buildDigestSection('', digest) // 第一个参数保留作未来 id 用
  return content.slice(0, pt) + section + '\n' + content.slice(pt)
}

// 删除已有的 "## 源码深挖" section（用于 --force 重写）
// 范围：从 "## 源码深挖\n" 到下一个 "\n---\n\n**上一章**" marker 之前
function removeExistingDigest(content) {
  const headerRe = /\n## 源码深挖\n/
  const headerMatch = content.match(headerRe)
  if (!headerMatch) return content
  const headerStart = headerMatch.index // 包含前导 \n
  // 找 header 之后的 prev/next marker
  const afterHeader = content.slice(headerStart)
  const markerMatch = afterHeader.match(/\n---\n\n\*\*上一章\*\*/)
  if (!markerMatch) {
    // 没有 marker 说明 section 后面没东西了，截掉到结尾
    return content.slice(0, headerStart)
  }
  // 删除范围：headerStart .. headerStart + markerMatch.index
  return content.slice(0, headerStart) + content.slice(headerStart + markerMatch.index)
}

// ========== 主流程 ==========

function main() {
  const args = process.argv.slice(2)
  const force = args.includes('--force')
  const targets = args.filter((a) => !a.startsWith('--'))

  const ids = targets.length ? targets : Object.keys(CHAPTER_SOURCE_MAP)

  let written = 0
  let skipped = 0
  let failed = 0

  for (const id of ids) {
    const digest = CHAPTER_SOURCE_MAP[id]
    if (!digest) {
      console.error(`  SKIP ${id}: 不在 CHAPTER_SOURCE_MAP 中`)
      failed++
      continue
    }
    const file = path.join(CONTENT_DIR, id + '.md')
    if (!fs.existsSync(file)) {
      console.error(`  SKIP ${id}: 文件不存在 ${file}`)
      failed++
      continue
    }
    let content = fs.readFileSync(file, 'utf8')
    if (force && content.includes('## 源码深挖')) {
      content = removeExistingDigest(content)
    }
    if (!force && content.includes('## 源码深挖')) {
      console.log(`  skip ${id}: 已有源码深挖 section（用 --force 重写）`)
      skipped++
      continue
    }
    try {
      const newContent = insertDigest(content, digest)
      fs.writeFileSync(file, newContent, 'utf8')
      const added = newContent.length - content.length
      console.log(`  ✓ ${id}.md  +${(added / 1024).toFixed(1)}KB`)
      written++
    } catch (e) {
      console.error(`  FAIL ${id}: ${e.message}`)
      failed++
    }
  }

  console.log(`\nDone: wrote=${written} skipped=${skipped} failed=${failed}  total=${ids.length}`)
}

main()
