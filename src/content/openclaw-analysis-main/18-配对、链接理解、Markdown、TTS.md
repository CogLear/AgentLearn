# 第 18 章　配对、链接理解、Markdown、TTS

> **短标题**：特性功能
> **本部分**：第三部分：功能模块
> **来源**：[_inbox/openclaw-analysis-main/openclaw-feature-modules-ANALYSIS.md](https://github.com/yourusername/openclaw)
> **版本**：基于 OpenClaw 2,664 个 TS 文件的源码分析 · **许可**：MIT（[OpenClaw](https://github.com/yourusername/openclaw)）
> **阅读时间**：约 5-7 分钟

**生成日期**: 2026-02-11
**项目**: OpenClaw
**分析范围**: 核心功能模块

---

## 18.1　目录

1. [配对功能 (Pairing)](#1-配对功能-pairing)
2. [链接理解 (Link Understanding)](#2-链接理解-link-understanding)
3. [Markdown 处理 (Markdown)](#3-markdown-处理-markdown)
4. [文本转语音 (TTS)](#4-文本转语音-tts)
5. [ACP 功能 (Agent Client Protocol)](#5-acp-功能-agent-client-protocol)
6. [文档 (Docs)](#6-文档-docs)
7. [路由系统 (Routing)](#7-路由系统-routing)

---

## 18.2　1. 配对功能 (Pairing)

### 1.1 核心功能

配对系统提供用户身份验证和授权机制，允许特定用户接入 OpenClaw 机器人。

**关键特性**:
- 安全的配对码生成（8字符，人类友好，排除易混淆字符）
- 基于文件的持久化存储（JSON格式）
- 文件锁机制保证并发安全
- 配对请求过期和自动清理
- 灵活的允许列表管理

### 1.2 配对协议流程

#### 1.2.1 配对码生成

**位置**: `/root/project/openclaw/src/pairing/pairing-store.ts`

```typescript
// 配对码配置
const PAIRING_CODE_LENGTH = 8;
const PAIRING_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const PAIRING_PENDING_TTL_MS = 60 * 60 * 1000; // 1小时
const PAIRING_PENDING_MAX = 3; // 最多3个待处理请求
```

**生成算法**:
1. 从安全字母表中随机选择8个字符
2. 排除易混淆字符：0, O, 1, I
3. 确保配对码唯一性（最多重试500次）
4. 大小写不敏感存储

#### 1.2.2 配对请求存储结构

```typescript
type PairingRequest = {
  id: string;           // 用户ID
  code: string;         // 配对码
  createdAt: string;    // ISO 8601时间戳
  lastSeenAt: string;   // 最后活动时间
  meta?: Record<string, string>; // 元数据
};
```

#### 1.2.3 配对流程

**步骤 1: 用户发起配对**
```
用户消息 → 配对检测 → upsertChannelPairingRequest()
- 生成唯一配对码
- 存储到 {channel}-pairing.json
- 返回配对码给用户
```

**步骤 2: 管理员批准**
```bash
openclaw pairing approve <channel> <code>
```

**步骤 3: 批准处理**
```
approveChannelPairingCode()
├── 验证配对码有效性
├── 检查未过期
├── 从待处理列表移除
└── 添加到允许列表 {channel}-allowFrom.json
```

**步骤 4: 用户消息构建**

```typescript
buildPairingReply({
  channel,
  idLine,     // "userId: 123456789"
  code: "ABC12345"
})
```

输出格式：
```
OpenClaw: access not configured.

userId: 123456789

Pairing code: ABC12345

Ask the bot owner to approve with:
openclaw pairing approve telegram ABC12345
```

### 1.3 安全机制

#### 1.3.1 文件锁
```typescript
const PAIRING_STORE_LOCK_OPTIONS = {
  retries: 10,
  factor: 2,
  minTimeout: 100,
  maxTimeout: 10_000,
  stale: 30_000,
};
```

#### 1.3.2 路径安全
- 防止路径遍历攻击
- 清理文件名中的特殊字符：`\`, `/`, `:`, `*`, `?`, `"`, `<`, `>`, `|`
- 移除 `..` 序列

#### 1.3.3 存储位置
```
~/.openclaw/oauth/{channel}-pairing.json
~/.openclaw/oauth/{channel}-allowFrom.json
```

文件权限：`0o600` (仅所有者可读写)

### 1.4 适配器接口

```typescript
type ChannelPairingAdapter = {
  idLabel: string;                    // "userId", "username", etc.
  normalizeAllowEntry?(id: string): string;
};
```

---

## 18.3　2. 链接理解 (Link Understanding)

### 2.1 核心功能

链接理解模块从用户消息中提取URL，并通过外部CLI工具解析链接内容，增强AI上下文。

**关键能力**:
- 自动检测和提取URL
- 支持多种链接解析工具
- 作用域控制（按频道、会话、聊天类型）
- 超时和错误处理

### 2.2 链接解析机制

#### 2.2.1 链接检测

**位置**: `/root/project/openclaw/src/link-understanding/detect.ts`

```typescript
const MARKDOWN_LINK_RE = /\[[^\]]*]\((https?:\/\/\S+?)\)/gi;
const BARE_LINK_RE = /https?:\/\/\S+/gi;

function extractLinksFromMessage(
  message: string,
  opts?: { maxLinks?: number }
): string[]
```

**检测规则**:
1. 移除Markdown链接语法 `[text](url)` → 仅提取URL
2. 匹配裸露的HTTP/HTTPS URL
3. 验证URL格式和协议
4. 排除本地地址（127.0.0.1）
5. 去重和限制数量（默认最多3个）

**默认配置**:
```typescript
const DEFAULT_MAX_LINKS = 3;
const DEFAULT_LINK_TIMEOUT_SECONDS = 30;
```

#### 2.2.2 链接解析执行

**位置**: `/root/project/openclaw/src/link-understanding/runner.ts`

```typescript
async function runCliEntry(params: {
  entry: LinkModelConfig;
  ctx: MsgContext;
  url: string;
  config?: LinkToolsConfig;
}): Promise<string | null>
```

**执行流程**:
1. 模板变量替换（`{{LinkUrl}}`）
2. 构建命令参数
3. 应用超时限制
4. 执行CLI工具
5. 捕获标准输出

**示例配置**:
```yaml
tools:
  links:
    enabled: true
    maxLinks: 3
    timeoutSeconds: 30
    scope:
      default: allow
      rules:
        - channel: discord
          scope: deny
    models:
      - type: cli
        command: "link-parser"
        args: ["--url", "{{LinkUrl}}"]
```

#### 2.2.3 作用域决策

```typescript
function resolveScopeDecision(params: {
  config?: LinkToolsConfig;
  ctx: MsgContext;
}): "allow" | "deny"
```

**决策逻辑**:
1. 检查全局默认策略
2. 按频道匹配规则
3. 按会话密钥匹配
4. 按聊天类型过滤
5. 默认拒绝

### 2.3 结果集成

**位置**: `/root/project/openclaw/src/link-understanding/apply.ts`

```typescript
async function applyLinkUnderstanding(params: {
  ctx: MsgContext;
  cfg: OpenClawConfig;
}): Promise<ApplyLinkUnderstandingResult>
```

**集成过程**:
1. 执行链接解析
2. 将输出添加到 `ctx.LinkUnderstanding[]`
3. 格式化并追加到消息体
4. 强制重新处理命令和代理请求

**输出格式**:
```
原始消息

[链接理解输出1]
[链接理解输出2]
```

---

## 18.4　3. Markdown 处理 (Markdown)

### 3.1 核心功能

提供完整的Markdown解析和渲染系统，支持多平台格式转换。

**关键特性**:
- 中间表示（IR）格式，分离内容和样式
- 表格渲染（子弹列表、代码块）
- 前置元数据解析（YAML和行格式）
- 代码块和围栏检测
- 样式应用（粗体、斜体、删除线、代码等）

### 3.2 处理流程

#### 3.2.1 Markdown到IR转换

**位置**: `/root/project/openclaw/src/markdown/ir.ts`

**数据结构**:
```typescript
type MarkdownIR = {
  text: string;                      // 纯文本内容
  styles: MarkdownStyleSpan[];       // 样式区间
  links: MarkdownLinkSpan[];         // 链接区间
};

type MarkdownStyleSpan = {
  start: number;
  end: number;
  style: "bold" | "italic" | "strikethrough" | "code" | "code_block" | "spoiler";
};

type MarkdownLinkSpan = {
  start: number;
  end: number;
  href: string;
};
```

**解析选项**:
```typescript
type MarkdownParseOptions = {
  linkify?: boolean;           // 自动链接URL
  enableSpoilers?: boolean;    // 支持 ||spoiler||
  headingStyle?: "none" | "bold";
  blockquotePrefix?: string;   // 引用前缀
  autolink?: boolean;
  tableMode?: "off" | "bullets" | "code";
};
```

**解析流程**:
```
Markdown文本
    ↓
markdown-it解析 → Token流
    ↓
处理特殊语法（spoilier）
    ↓
遍历Token → 构建IR
    ↓
合并和优化样式区间
    ↓
返回MarkdownIR
```

#### 3.2.2 表格处理

**位置**: `/root/project/openclaw/src/markdown/tables.ts`

**渲染模式**:

1. **子弹列表模式** (`bullets`):
   ```
   | Feature | Status |
   |---------|--------|
   | A       | Active |

   转换为：

   **Feature**
   • Status: Active
   ```

2. **代码块模式** (`code`):
   ```
   | Feature | Status |
   |---------|--------|
   | A       | Active |

   转换为：

   ```text
   | Feature | Status |
   |---------|--------|
   | A       | Active |
   ```
   ```

**智能检测**:
- 识别首列作为行标签
- 自动调整列宽
- 保留单元格样式和链接

#### 3.2.3 前置元数据解析

**位置**: `/root/project/openclaw/src/markdown/frontmatter.ts`

```yaml
---
title: "文档标题"
author: "作者"
tags: [tag1, tag2]
---
```

**支持格式**:
- YAML格式（完整YAML解析）
- 简单行格式（`key: value`）
- 多行值（缩进续行）

**解析函数**:
```typescript
function parseFrontmatterBlock(content: string): ParsedFrontmatter
```

#### 3.2.4 代码围栏检测

**位置**: `/root/project/openclaw/src/markdown/fences.ts`

```typescript
type FenceSpan = {
  start: number;
  end: number;
  openLine: string;
  marker: string;      // "```" 或 "~~~"
  indent: string;
};

function parseFenceSpans(buffer: string): FenceSpan[]
```

**检测规则**:
- 支持 ` ``` ` 和 `~~~` 标记
- 最多3个前导空格
- 不区分标记长度（只要足够长）
- 支持嵌套和跨行

### 3.3 渲染引擎

**位置**: `/root/project/openclaw/src/markdown/render.ts`

```typescript
function renderMarkdownWithMarkers(
  ir: MarkdownIR,
  options: RenderOptions
): string
```

**样式标记映射**:
```typescript
const MARKDOWN_STYLE_MARKERS = {
  bold: { open: "**", close: "**" },
  italic: { open: "_", close: "_" },
  strikethrough: { open: "~~", close: "~~" },
  code: { open: "`", close: "`" },
  code_block: { open: "```\n", close: "```" },
};
```

**渲染算法**:
1. 排序样式区间（按开始位置、结束位置、优先级）
2. 在边界点应用标记
3. LIFO栈确保正确的嵌套
4. 同时处理样式和链接
5. 转义文本内容

---

## 18.5　4. 文本转语音 (TTS)

### 4.1 核心功能

提供多提供商文本转语音服务，支持自动模式、文本摘要和指令控制。

**关键特性**:
- 三大提供商：OpenAI、ElevenLabs、Edge TTS
- 自动模式（always、inbound、tagged、off）
- 文本长度管理和自动摘要
- 实时指令覆盖
- 音频格式优化（Telegram语音备注）

### 4.2 TTS提供商集成

#### 4.2.1 OpenAI TTS

**位置**: `/root/project/openclaw/src/tts/tts.ts`

```typescript
async function openaiTTS(params: {
  text: string;
  apiKey: string;
  model: string;
  voice: string;
  responseFormat: "mp3" | "opus" | "pcm";
  timeoutMs: number;
}): Promise<Buffer>
```

**支持模型**:
- `gpt-4o-mini-tts`（默认）
- `tts-1`
- `tts-1-hd`

**可用声音**:
```
alloy, ash, coral, echo, fable, onyx, nova, sage, shimmer
```

**自定义端点支持**:
```bash
export OPENAI_TTS_BASE_URL=http://localhost:8880/v1
```

#### 4.2.2 ElevenLabs TTS

```typescript
async function elevenLabsTTS(params: {
  text: string;
  apiKey: string;
  baseUrl: string;
  voiceId: string;
  modelId: string;
  outputFormat: string;
  seed?: number;
  applyTextNormalization?: "auto" | "on" | "off";
  languageCode?: string;
  voiceSettings: VoiceSettings;
  timeoutMs: number;
}): Promise<Buffer>
```

**配置**:
- 默认声音ID: `pMsXgVXv3BLzUgSXRplE`
- 默认模型: `eleven_multilingual_v2`
- 输出格式: `mp3_44100_128`（默认）

**语音设置**:
```typescript
{
  stability: 0.5,         // 0-1
  similarityBoost: 0.75,  // 0-1
  style: 0.0,             // 0-1
  useSpeakerBoost: true,
  speed: 1.0              // 0.5-2.0
}
```

#### 4.2.3 Edge TTS

```typescript
async function edgeTTS(params: {
  text: string;
  outputPath: string;
  config: ResolvedTtsConfig["edge"];
  timeoutMs: number;
}): Promise<void>
```

**配置**:
- 默认声音: `en-US-MichelleNeural`
- 默认语言: `en-US`
- 输出格式: `audio-24khz-48kbitrate-mono-mp3`

**额外参数**:
- `pitch`: 音调调整
- `rate`: 语速调整
- `volume`: 音量调整
- `saveSubtitles`: 保存字幕文件
- `proxy`: HTTP代理

### 4.3 文本处理流程

#### 4.3.1 长度管理

```typescript
const DEFAULT_TTS_MAX_LENGTH = 1500;
const DEFAULT_MAX_TEXT_LENGTH = 4096;
```

**处理策略**:
1. **软限制** (`maxLength`): 触发摘要
2. **硬限制** (`maxTextLength`): 强制截断

#### 4.3.2 自动摘要

```typescript
async function summarizeText(params: {
  text: string;
  targetLength: number;
  cfg: OpenClawConfig;
  config: ResolvedTtsConfig;
  timeoutMs: number;
}): Promise<SummarizeResult>
```

**摘要模型选择**:
1. 优先使用配置的 `summaryModel`
2. 回退到代理默认模型
3. 支持模型别名解析

**摘要提示词**:
```
You are an assistant that summarizes texts concisely while keeping
the most important information. Summarize the text to approximately
{targetLength} characters. Maintain the original tone and style.
Reply only with the summary, without additional explanations.

<text_to_summarize>
{text}
</text_to_summarize>
```

### 4.4 指令系统

#### 4.4.1 指令解析

```typescript
function parseTtsDirectives(
  text: string,
  policy: ResolvedTtsModelOverrides
): TtsDirectiveParseResult
```

**指令格式**:
```markdown
[[tts:provider=elevenlabs voiceId=abc123 stability=0.8]]

[[tts:text]]
这段文本不会显示给用户，仅用于TTS
[[/tts:text]]
```

**支持的指令**:
- `provider`: 提供商选择
- `voice`: OpenAI声音
- `voiceId`: ElevenLabs声音ID
- `model`: 模型ID
- `stability`: 稳定性（0-1）
- `similarityBoost`: 相似度（0-1）
- `style`: 风格（0-1）
- `speed`: 语速（0.5-2）
- `speakerBoost`: 增强语音（true/false）
- `normalize`: 文本规范化
- `language`: 语言代码
- `seed`: 随机种子

#### 4.4.2 策略控制

```typescript
type TtsModelOverrideConfig = {
  enabled?: boolean;
  allowText?: boolean;
  allowProvider?: boolean;
  allowVoice?: boolean;
  allowModelId?: boolean;
  allowVoiceSettings?: boolean;
  allowNormalization?: boolean;
  allowSeed?: boolean;
};
```

### 4.5 自动模式

```typescript
type TtsAutoMode = "off" | "always" | "inbound" | "tagged";
```

**模式说明**:
- `off`: 完全禁用
- `always`: 所有回复都TTS
- `inbound`: 仅当用户发送语音时
- `tagged`: 仅当消息包含 `[[tts]]` 标记时

**优先级**:
1. 会话级设置 (`sessionAuto`)
2. 用户偏好文件 (`prefs.tts.auto`)
3. 全局配置 (`config.auto`)

### 4.6 输出优化

#### 4.6.1 Telegram优化

```typescript
const TELEGRAM_OUTPUT = {
  openai: "opus" as const,
  elevenlabs: "opus_48000_64",
  extension: ".opus",
  voiceCompatible: true,
};
```

**检测**:
```typescript
function isVoiceCompatibleAudio(params: {
  fileName: string;
}): boolean
```

#### 4.6.2 电话模式

```typescript
const TELEPHONY_OUTPUT = {
  openai: { format: "pcm", sampleRate: 24000 },
  elevenlabs: { format: "pcm_22050", sampleRate: 22050 },
};
```

---

## 18.6　5. ACP 功能 (Agent Client Protocol)

### 5.1 核心功能

实现 Agent Client Protocol，提供IDE和编辑器集成能力。

**关键特性**:
- 双向通信（客户端 ↔ 服务器）
- 会话管理（创建、加载、列表）
- 流式响应和增量更新
- 工具调用通知
- 权限请求处理
- Gateway代理集成

### 5.2 协议架构

#### 5.2.1 服务器端

**位置**: `/root/project/openclaw/src/acp/server.ts`

```typescript
export function serveAcpGateway(opts: AcpServerOptions = {}): void
```

**启动流程**:
```
serveAcpGateway()
├── 加载配置
├── 解析命令行参数
├── 创建GatewayClient
├── 创建AgentSideConnection
└── 启动WebSocket通信
```

**命令行选项**:
```bash
openclaw acp [options]

Options:
  --url <url>             Gateway WebSocket URL
  --token <token>         Gateway auth token
  --password <password>   Gateway auth password
  --session <key>         Default session key
  --session-label <label> Default session label to resolve
  --require-existing      Fail if session doesn't exist
  --reset-session         Reset session before first use
  --no-prefix-cwd         Do not prefix prompts with CWD
  --verbose, -v           Verbose logging
```

#### 5.2.2 客户端

**位置**: `/root/project/openclaw/src/acp/client.ts`

```typescript
export async function createAcpClient(
  opts: AcpClientOptions = {}
): Promise<AcpClientHandle>
```

**客户端功能**:
- 自动发现和启动服务器
- 交互式命令行界面
- 实时进度显示
- 权限请求处理

**交互命令**:
```
OpenClaw ACP client
Session: abc-123-def
Type a prompt, or "exit" to quit.

> 你的提示词
```

### 5.3 代理翻译器

**位置**: `/root/project/openclaw/src/acp/translator.ts`

```typescript
export class AcpGatewayAgent implements Agent
```

**核心方法**:

#### 5.3.1 初始化

```typescript
async initialize(params: InitializeRequest): Promise<InitializeResponse>
```

**返回能力**:
```typescript
{
  protocolVersion: PROTOCOL_VERSION,
  agentCapabilities: {
    loadSession: true,
    promptCapabilities: {
      image: true,
      audio: false,
      embeddedContext: true,
    },
    mcpCapabilities: {
      http: false,
      sse: false,
    },
    sessionCapabilities: {
      list: {},
    },
  },
  agentInfo: ACP_AGENT_INFO,
  authMethods: [],
}
```

#### 5.3.2 会话管理

**创建会话**:
```typescript
async newSession(params: NewSessionRequest): Promise<NewSessionResponse>
```

**加载会话**:
```typescript
async loadSession(params: LoadSessionRequest): Promise<LoadSessionResponse>
```

**列出会话**:
```typescript
async unstable_listSessions(
  params: ListSessionsRequest
): Promise<ListSessionsResponse>
```

**会话键解析**:
```typescript
async resolveSessionKey(params: {
  meta: SessionMeta;
  fallbackKey: string;
  gateway: GatewayClient;
  opts: AcpServerOptions;
}): Promise<string>
```

**会话元数据**:
- `sessionKey`: 会话标识
- `sessionLabel`: 会话标签
- `requireExisting`: 要求已存在
- `resetSession`: 重置标志

#### 5.3.3 提示处理

```typescript
async prompt(params: PromptRequest): Promise<PromptResponse>
```

**流程**:
1. 验证会话存在
2. 取消现有运行（如果有）
3. 创建新的AbortController
4. 提取文本和附件
5. 可选添加工作目录前缀
6. 发送到Gateway
7. 处理流式响应
8. 返回最终状态

**提示提取**:
```typescript
function extractTextFromPrompt(
  prompt: PromptContent[]
): string

function extractAttachmentsFromPrompt(
  prompt: PromptContent[]
): Attachment[]
```

#### 5.3.4 取消处理

```typescript
async cancel(params: CancelNotification): Promise<void>
```

**取消步骤**:
1. 查找会话
2. 中止活跃运行的AbortController
3. 请求Gateway中止
4. 完成待处理的Promise

### 5.4 事件处理

#### 5.4.1 Gateway事件分发

```typescript
async handleGatewayEvent(evt: EventFrame): Promise<void>
```

**事件类型**:
- `chat`: 聊天事件（delta、final、aborted、error）
- `agent`: 代理事件（工具调用）

#### 5.4.2 聊天事件处理

```typescript
private async handleChatEvent(evt: EventFrame): Promise<void>
```

**状态转换**:
```
delta  → 增量文本更新
final  → 正常结束（stopReason: "end_turn"）
aborted → 用户取消（stopReason: "cancelled"）
error   → 错误/拒绝（stopReason: "refusal"）
```

**增量更新**:
```typescript
private async handleDeltaEvent(
  sessionId: string,
  messageData: Record<string, unknown>
): Promise<void>
```

**算法**:
1. 提取消息内容
2. 计算增量文本（`fullText.slice(sentSoFar)`）
3. 更新已发送长度
4. 发送 `agent_message_chunk` 通知

#### 5.4.3 代理事件处理

```typescript
private async handleAgentEvent(evt: EventFrame): Promise<void>
```

**工具调用阶段**:
- `start`: 工具开始执行
  - 发送 `tool_call` 通知
  - 包含标题、状态、参数
- `result`: 工具执行完成
  - 发送 `tool_call_update` 通知
  - 包含成功/失败状态和结果

**工具元数据映射**:
```typescript
function formatToolTitle(
  name: string | undefined,
  args: Record<string, unknown> | undefined
): string

function inferToolKind(name: string): string
```

### 5.5 会话存储

**位置**: `/root/project/openclaw/src/acp/session.ts`

```typescript
export type AcpSession = {
  sessionId: string;
  sessionKey: string;
  cwd: string;
  createdAt: number;
  abortController: AbortController | null;
  activeRunId: string | null;
};
```

**存储接口**:
```typescript
export type AcpSessionStore = {
  createSession(params): AcpSession;
  getSession(sessionId): AcpSession | undefined;
  getSessionByRunId(runId): AcpSession | undefined;
  setActiveRun(sessionId, runId, abortController): void;
  clearActiveRun(sessionId): void;
  cancelActiveRun(sessionId): boolean;
  clearAllSessionsForTest(): void;
};
```

**内存实现**:
- `Map<sessionId, AcpSession>`
- `Map<runId, sessionId>` (反向索引)
- 自动清理和AbortController管理

### 5.6 可用命令

**位置**: `/root/project/openclaw/src/acp/commands.ts`

```typescript
function getAvailableCommands(): AvailableCommand[]
```

**命令列表**:
- `help`: 显示帮助
- `commands`: 列出命令
- `status`: 当前状态
- `context`: 上下文使用说明
- `whoami` / `id`: 发送者ID
- `subagents`: 子代理管理
- `config`: 读写配置（仅所有者）
- `debug`: 运行时覆盖（仅所有者）
- `usage`: 使用统计（off|tokens|full）
- `stop`: 停止当前运行
- `restart`: 重启Gateway
- `dock-telegram/discord/slack`: 路由回复
- `activation`: 群组激活设置
- `send`: 发送模式（on|off|inherit）
- `reset` / `new`: 重置会话
- `think`: 思考级别（off|minimal|low|medium|high|xhigh）
- `verbose`: 详细模式（on|full|off）
- `reasoning`: 推理输出（on|off|stream）
- `elevated`: 提升模式（on|off）
- `model`: 模型选择
- `queue`: 队列模式
- `bash`: 运行主机命令
- `compact`: 压缩历史

---

## 18.7　6. 文档 (Docs)

### 6.1 核心功能

文档模块确保命令文档的完整性和一致性。

### 6.2 测试驱动

**位置**: `/root/project/openclaw/src/docs/slash-commands-doc.test.ts`

```typescript
describe("slash commands docs", () => {
  it("documents all built-in chat command aliases", async () => {
    const docPath = path.join(process.cwd(), "docs", "tools", "slash-commands.md");
    const markdown = await fs.readFile(docPath, "utf8");
    const documented = extractDocumentedSlashCommands(markdown);

    for (const command of listChatCommands()) {
      for (const alias of command.textAliases) {
        expect(documented.has(alias)).toBe(true);
      }
    }
  });
});
```

**验证逻辑**:
1. 读取文档文件 `docs/tools/slash-commands.md`
2. 提取所有文档化的命令别名（正则匹配 `` `/(\w+)` ``）
3. 遍历所有已注册的聊天命令
4. 确保每个别名都已文档化

**测试目的**:
- 防止遗漏新命令
- 保持文档同步
- 自动化文档检查

---

## 18.8　7. 路由系统 (Routing)

### 7.1 核心功能

路由系统负责将传入消息路由到正确的AI代理和会话。

**关键特性**:
- 多维度匹配规则（channel、account、peer、guild、team）
- 绑定配置优先级
- 会话键构建和解析
- 身份链接和跨平台用户识别

### 7.2 路由策略

#### 7.2.1 匹配规则

**位置**: `/root/project/openclaw/src/routing/resolve-route.ts`

```typescript
export type ResolveAgentRouteInput = {
  cfg: OpenClawConfig;
  channel: string;
  accountId?: string | null;
  peer?: RoutePeer | null;
  parentPeer?: RoutePeer | null;
  guildId?: string | null;
  teamId?: string | null;
};

export type ResolvedAgentRoute = {
  agentId: string;
  channel: string;
  accountId: string;
  sessionKey: string;
  mainSessionKey: string;
  matchedBy: "binding.peer" | "binding.peer.parent" |
             "binding.guild" | "binding.team" |
             "binding.account" | "binding.channel" |
             "default";
};
```

#### 7.2.2 匹配优先级

**从高到低**:

1. **直接匹配** (`binding.peer`):
   ```typescript
   { match: { channel: "discord", peer: { kind: "direct", id: "123" } } }
   ```

2. **父级匹配** (`binding.peer.parent`):
   ```typescript
   // 用于线程消息
   parentPeer?: { kind: "channel", id: "456" }
   ```

3. **服务器匹配** (`binding.guild`):
   ```typescript
   { match: { channel: "discord", guildId: "789" } }
   ```

4. **团队匹配** (`binding.team`):
   ```typescript
   { match: { channel: "slack", teamId: "T123" } }
   ```

5. **账户匹配** (`binding.account`):
   ```typescript
   { match: { channel: "telegram", accountId: "bot1" } }
   ```

6. **通道匹配** (`binding.channel`):
   ```typescript
   { match: { channel: "discord", accountId: "*" } }
   ```

7. **默认代理** (`default`):
   ```typescript
   cfg.agents?.defaultAgentId ?? "main"
   ```

#### 7.2.3 匹配算法

```typescript
export function resolveAgentRoute(
  input: ResolveAgentRouteInput
): ResolvedAgentRoute
```

**步骤**:
1. 规范化输入（小写、trim）
2. 筛选匹配通道和账户的绑定
3. 按优先级尝试匹配规则
4. 选择第一个匹配的代理
5. 验证代理存在性
6. 构建会话键

### 7.3 会话键系统

**位置**: `/root/project/openclaw/src/routing/session-key.ts`

#### 7.3.1 主会话键

```typescript
export function buildAgentMainSessionKey(params: {
  agentId: string;
  mainKey?: string;
}): string
```

**格式**:
```
agent:{agentId}:{mainKey}
```

**示例**:
```
agent:main:main
agent:coder:main
agent:bot-a:production
```

#### 7.3.2 对等会话键

```typescript
export function buildAgentPeerSessionKey(params: {
  agentId: string;
  mainKey?: string;
  channel: string;
  accountId?: string | null;
  peerKind?: ChatType | null;
  peerId?: string | null;
  identityLinks?: Record<string, string[]>;
  dmScope?: "main" | "per-peer" | "per-channel-peer" | "per-account-channel-peer";
}): string
```

**DM作用域** (`dmScope`):

1. **`main`** (默认):
   ```
   agent:{agentId}:main
   ```
   所有DM会话合并到主会话

2. **`per-peer`**:
   ```
   agent:{agentId}:direct:{peerId}
   ```
   每个用户独立会话

3. **`per-channel-peer`**:
   ```
   agent:{agentId}:{channel}:direct:{peerId}
   ```
   每个通道的每个用户独立会话

4. **`per-account-channel-peer`**:
   ```
   agent:{agentId}:{channel}:{accountId}:direct:{peerId}
   ```
   每个账户的每个通道的每个用户独立会话

#### 7.3.3 群组会话键

```typescript
export function buildGroupHistoryKey(params: {
  channel: string;
  accountId?: string | null;
  peerKind: "group" | "channel";
  peerId: string;
}): string
```

**格式**:
```
{channel}:{accountId}:{peerKind}:{peerId}
```

**示例**:
```
discord:default:group:123
telegram:bot1:channel:abc
```

#### 7.3.4 线程会话键

```typescript
export function resolveThreadSessionKeys(params: {
  baseSessionKey: string;
  threadId?: string | null;
  parentSessionKey?: string;
  useSuffix?: boolean;
}): { sessionKey: string; parentSessionKey?: string }
```

**格式**:
```
{baseSessionKey}:thread:{threadId}
```

**示例**:
```
agent:main:discord:channel:123:thread:456
```

### 7.4 标识符规范化

#### 7.4.1 代理ID

```typescript
export function normalizeAgentId(value: string | undefined | null): string
export function sanitizeAgentId(value: string | undefined | null): string
```

**规则**:
- 默认: `"main"`
- 正则: `/^[a-z0-9][a-z0-9_-]{0,63}$/i`
- 转小写
- 移除非法字符（替换为 `-`）
- 去除前导/尾随 `-`
- 限制长度64字符

#### 7.4.2 账户ID

```typescript
export function normalizeAccountId(value: string | undefined | null): string
```

**规则**:
- 默认: `"default"`
- 相同的正则和处理

#### 7.4.3 主键

```typescript
export function normalizeMainKey(value: string | undefined | null): string
```

**规则**:
- 默认: `"main"`
- 仅trim和小写

### 7.5 绑定管理

**位置**: `/root/project/openclaw/src/routing/bindings.ts`

#### 7.5.1 列出绑定

```typescript
export function listBindings(cfg: OpenClawConfig): AgentBinding[]
```

**绑定格式**:
```typescript
type AgentBinding = {
  agentId: string;
  match: {
    channel: string;
    accountId?: string;
    peer?: { kind: string; id: string };
    guildId?: string;
    teamId?: string;
  };
};
```

#### 7.5.2 通道账户映射

```typescript
export function buildChannelAccountBindings(
  cfg: OpenClawConfig
): Map<string, Map<string, string[]>>
```

**返回结构**:
```
Map<channelId, Map<agentId, accountId[]>>
```

**示例**:
```typescript
{
  "discord": {
    "main": ["bot1", "bot2"],
    "coder": ["dev-bot"]
  },
  "telegram": {
    "main": ["primary-bot"]
  }
}
```

#### 7.5.3 账户ID解析

```typescript
export function listBoundAccountIds(
  cfg: OpenClawConfig,
  channelId: string
): string[]

export function resolveDefaultAgentBoundAccountId(
  cfg: OpenClawConfig,
  channelId: string
): string | null
```

### 7.6 身份链接

#### 7.6.1 跨平台用户识别

```typescript
function resolveLinkedPeerId(params: {
  identityLinks?: Record<string, string[]>;
  channel: string;
  peerId: string;
}): string | null
```

**配置示例**:
```yaml
session:
  identityLinks:
    canonical_user:
      - "123456789"
      - "discord:123456789"
      - "telegram:987654321"
```

**用途**:
- 统一跨平台的同一用户
- 应用 `per-peer` DM作用域
- 保持一致的会话历史

#### 7.6.2 解析逻辑

1. 创建候选集合：
   - 用户ID本身
   - `channel:userId` 限定形式

2. 遍历身份链接映射：
   - 查找匹配的规范名称
   - 返回规范用户ID

3. 如果未找到：
   - 返回 `null`（使用原始peerId）

---

## 18.9　附录

### A. 文件清单

#### Pairing 模块
- `/root/project/openclaw/src/pairing/pairing-store.ts` - 核心存储逻辑
- `/root/project/openclaw/src/pairing/pairing-messages.ts` - 消息构建
- `/root/project/openclaw/src/pairing/pairing-labels.ts` - 标签解析

#### Link Understanding 模块
- `/root/project/openclaw/src/link-understanding/detect.ts` - URL检测
- `/root/project/openclaw/src/link-understanding/runner.ts` - CLI执行
- `/root/project/openclaw/src/link-understanding/apply.ts` - 结果应用
- `/root/project/openclaw/src/link-understanding/format.ts` - 格式化

#### Markdown 模块
- `/root/project/openclaw/src/markdown/ir.ts` - 中间表示
- `/root/project/openclaw/src/markdown/render.ts` - 渲染引擎
- `/root/project/openclaw/src/markdown/fences.ts` - 代码围栏
- `/root/project/openclaw/src/markdown/tables.ts` - 表格转换
- `/root/project/openclaw/src/markdown/frontmatter.ts` - 元数据
- `/root/project/openclaw/src/markdown/code-spans.ts` - 内联代码

#### TTS 模块
- `/root/project/openclaw/src/tts/tts.ts` - 主TTS实现

#### ACP 模块
- `/root/project/openclaw/src/acp/server.ts` - 服务器实现
- `/root/project/openclaw/src/acp/client.ts` - 客户端实现
- `/root/project/openclaw/src/acp/translator.ts` - 代理翻译器
- `/root/project/openclaw/src/acp/session.ts` - 会话存储
- `/root/project/openclaw/src/acp/commands.ts` - 可用命令
- `/root/project/openclaw/src/acp/types.ts` - 类型定义

#### Docs 模块
- `/root/project/openclaw/src/docs/slash-commands-doc.test.ts` - 文档测试

#### Routing 模块
- `/root/project/openclaw/src/routing/resolve-route.ts` - 路由解析
- `/root/project/openclaw/src/routing/session-key.ts` - 会话键构建
- `/root/project/openclaw/src/routing/bindings.ts` - 绑定管理

### B. 配置示例

#### Pairing 配置
```yaml
# 位置：~/.openclaw/oauth/telegram-pairing.json
{
  "version": 1,
  "requests": [
    {
      "id": "123456789",
      "code": "ABC12345",
      "createdAt": "2026-02-11T10:00:00.000Z",
      "lastSeenAt": "2026-02-11T10:05:00.000Z"
    }
  ]
}

# 位置：~/.openclaw/oauth/telegram-allowFrom.json
{
  "version": 1,
  "allowFrom": [
    "123456789",
    "987654321"
  ]
}
```

#### Link Understanding 配置
```yaml
tools:
  links:
    enabled: true
    maxLinks: 3
    timeoutSeconds: 30
    scope:
      default: allow
      rules:
        - channel: discord
          scope: deny
    models:
      - type: cli
        command: "link-parser"
        args: ["--url", "{{LinkUrl}}"]
```

#### TTS 配置
```yaml
messages:
  tts:
    provider: elevenlabs
    auto: inbound
    mode: final
    maxTextLength: 4096
    timeoutMs: 30000
    summaryModel: "gpt-4o-mini"
    modelOverrides:
      enabled: true
      allowText: true
      allowProvider: true
      allowVoice: true
    elevenlabs:
      apiKey: "xi_..."
      voiceId: "pMsXgVXv3BLzUgSXRplE"
      modelId: "eleven_multilingual_v2"
      voiceSettings:
        stability: 0.5
        similarityBoost: 0.75
    openai:
      model: "gpt-4o-mini-tts"
      voice: "alloy"
    edge:
      enabled: true
      voice: "en-US-MichelleNeural"
      lang: "en-US"
      outputFormat: "audio-24khz-48kbitrate-mono-mp3"
```

#### Routing 配置
```yaml
bindings:
  - agentId: "main"
    match:
      channel: "discord"
      accountId: "primary-bot"

  - agentId: "coder"
    match:
      channel: "slack"
      teamId: "T123ABC"

  - agentId: "helper"
    match:
      channel: "telegram"
      peer:
        kind: "direct"
        id: "123456789"

session:
  dmScope: "per-channel-peer"
  identityLinks:
    unified_user:
      - "123456789"
      - "discord:123456789"
      - "telegram:987654321"
```

### C. 关键正则表达式

```typescript
// 配对码字母表
const PAIRING_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

// Markdown链接
const MARKDOWN_LINK_RE = /\[[^\]]*]\((https?:\/\/\S+?)\)/gi;

// 裸URL
const BARE_LINK_RE = /https?:\/\/\S+/gi;

// TTS指令
const BLOCK_REGEX = /\[\[tts:text\]\]([\s\S]*?)\[\[\/tts:text\]\]/gi;
const DIRECTIVE_REGEX = /\[\[tts:([^\]]+)\]\]/gi;

// 代码围栏
const FENCE_RE = /^( {0,3})(`{3,}|~{3,})(.*)$/;

// 有效ID
const VALID_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const INVALID_CHARS_RE = /[^a-z0-9_-]+/g;
```

---

## 总结

OpenClaw 的特性模块展现了高度模块化和可扩展的架构设计：

1. **Pairing**: 安全的用户接入机制，支持灵活的授权流程
2. **Link Understanding**: 强大的链接解析能力，集成外部工具增强AI上下文
3. **Markdown**: 完整的解析和渲染系统，支持多平台格式转换
4. **TTS**: 多提供商语音合成，智能文本处理和自动摘要
5. **ACP**: 标准化的IDE集成协议，流式通信和会话管理
6. **Docs**: 测试驱动的文档验证，确保文档完整性
7. **Routing**: 灵活的消息路由系统，支持多维度匹配和跨平台用户识别

所有模块都遵循一致的设计模式：
- 配置驱动
- 接口抽象
- 错误处理
- 测试覆盖
- 类型安全

这为 OpenClaw 提供了坚实的基础，支持复杂的AI代理场景和多样的集成需求。

## 4 辅助模块集成（v2.0）

> 主图源：`18-配对、链接理解、Markdown、TTS.md` 4 个辅助能力

```mermaid
flowchart TD
    Core([核心 Agent]):::c1
    Core --> P[1 配对 Pairing<br/>设备认证二维码]:::c2
    Core --> L[2 链接理解<br/>URL 抓取/解析]:::c2
    Core --> M[3 Markdown<br/>渲染/转换]:::c2
    Core --> T[4 TTS<br/>语音合成]:::c2
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
```

**4 辅助模块**为 Agent 提供"非纯文本"能力。**配对是关键的多设备同步**——用户手机扫码就能同步会话到桌面。

---

**上一章**：[第 17 章　浏览器核心模块](17-浏览器核心模块)
**下一章**：[第 19 章　记忆系统](19-记忆系统)
