# 第 23 章　路由 / Discord / TTS 综合

> **短标题**：Routing & TTS
> **本部分**：第三部分：功能模块
> **来源**：[_inbox/openclaw-analysis-main/openclaw-routing-discord-tts-ANALYSIS.md](https://github.com/yourusername/openclaw)
> **版本**：基于 OpenClaw 2,664 个 TS 文件的源码分析 · **许可**：MIT（[OpenClaw](https://github.com/yourusername/openclaw)）
> **阅读时间**：约 5-7 分钟

> 生成时间: 2026-02-11
> 模块路径: `src/routing/`, `src/discord/`, `src/tts/`

---

## 23.1　目录

1. [Routing 模块](#routing-模块)
2. [Discord 模块](#discord-模块)
3. [TTS 模块](#tts-模块)

---

## 23.2　Routing 模块

### 模块概述

**Routing** 模块是 OpenClaw 的消息路由核心，负责：

- **Agent 绑定**: 将消息路由到正确的 Agent
- **会话键管理**: 构建和解析会话标识符
- **Peer 解析**: 处理 DM、群组、频道等不同聊天类型
- **线程支持**: Discord 论坛线程、Slack 线程
- **身份链接**: 跨平台的用户身份关联

### 技术栈

- **类型系统**: TypeScript 强类型
- **正则表达式**: 会话键解析和验证
- **配置驱动**: 基于绑定的路由规则

---

### 核心架构

```
┌─────────────────────────────────────────────────────────────────┐
│                      Routing System                            │
├─────────────────────────────────────────────────────────────────┤
│  Binding Layer                                                  │
│  ├─ listBindings() → cfg.bindings[]                           │
│  ├─ AgentBinding { agentId, match }                           │
│  └─ Match Rules: channel, accountId, peer, guildId, teamId   │
├─────────────────────────────────────────────────────────────────┤
│  Resolution Layer                                               │
│  ├─ resolveAgentRoute(input) → ResolvedAgentRoute             │
│  ├─ Priority: peer > parentPeer > guild > team > account       │
│  ├─ Fallback: default agent                                    │
│  └─ MatchedBy: diagnostic field for logging                   │
├─────────────────────────────────────────────────────────────────┤
│  Session Key Layer                                              │
│  ├─ buildAgentMainSessionKey()                                │
│  │   → "agent:main:main"                                      │
│  ├─ buildAgentPeerSessionKey()                                │
│  │   → "agent:main:telegram:12345:direct:user123"             │
│  ├─ DM Scopes: main, per-peer, per-channel-peer               │
│  └─ Identity Links: cross-platform user mapping              │
├─────────────────────────────────────────────────────────────────┤
│  Normalization Layer                                           │
│  ├─ normalizeAgentId() → [a-z0-9][a-z0-9_-]{0,63}             │
│  ├─ normalizeAccountId() → path-safe + shell-safe             │
│  ├─ sanitizeAgentId() → collapse invalid chars to "-"        │
│  └─ VALID_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i             │
└─────────────────────────────────────────────────────────────────┘
```

---

### 路由解析: `resolve-route.ts`

```typescript
export type ResolveAgentRouteInput = {
  cfg: OpenClawConfig;
  channel: string;        // "telegram", "discord", etc.
  accountId?: string;
  peer?: RoutePeer;       // { kind: "direct", id: "user123" }
  parentPeer?: RoutePeer;  // For thread inheritance
  guildId?: string;       // Discord guild
  teamId?: string;        // Slack workspace
};

export type ResolvedAgentRoute = {
  agentId: string;
  channel: string;
  accountId: string;
  sessionKey: string;     // Internal persistence key
  mainSessionKey: string; // DM collapse alias
  matchedBy:              // Diagnostic field
    | "binding.peer"
    | "binding.peer.parent"
    | "binding.guild"
    | "binding.team"
    | "binding.account"
    | "binding.channel"
    | "default";
};

export function resolveAgentRoute(input: ResolveAgentRouteInput): ResolvedAgentRoute {
  const bindings = listBindings(input.cfg).filter((binding) => {
    return matchesChannel(binding.match, input.channel)
        && matchesAccountId(binding.match?.accountId, input.accountId);
  });

  // Priority matching
  if (input.peer) {
    const peerMatch = bindings.find(b => matchesPeer(b.match, input.peer));
    if (peerMatch) return choose(peerMatch.agentId, "binding.peer");
  }

  // Thread parent inheritance
  if (input.parentPeer) {
    const parentMatch = bindings.find(b => matchesPeer(b.match, input.parentPeer));
    if (parentMatch) return choose(parentMatch.agentId, "binding.peer.parent");
  }

  // Guild/team matching
  if (input.guildId) {
    const guildMatch = bindings.find(b => matchesGuild(b.match, input.guildId));
    if (guildMatch) return choose(guildMatch.agentId, "binding.guild");
  }

  if (input.teamId) {
    const teamMatch = bindings.find(b => matchesTeam(b.match, input.teamId));
    if (teamMatch) return choose(teamMatch.agentId, "binding.team");
  }

  // Account/channel fallback
  const accountMatch = bindings.find(b => 
    b.match?.accountId && !b.match?.peer && !b.match?.guildId
  );
  if (accountMatch) return choose(accountMatch.agentId, "binding.account");

  // Default fallback
  return choose(resolveDefaultAgentId(input.cfg), "default");
}
```

---

### 会话键构建: `session-key.ts`

```typescript
// 预编译正则
const VALID_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const INVALID_CHARS_RE = /[^a-z0-9_-]+/g;

export function buildAgentMainSessionKey(params: {
  agentId: string;
  mainKey?: string;
}): string {
  const agentId = normalizeAgentId(params.agentId);
  const mainKey = normalizeMainKey(params.mainKey);
  return `agent:${agentId}:${mainKey}`;
  // → "agent:main:main"
}

export function buildAgentPeerSessionKey(params: {
  agentId: string;
  channel: string;
  accountId?: string;
  peerKind: ChatType;     // "direct", "group", "channel"
  peerId?: string;
  dmScope?: "main" | "per-peer" | "per-channel-peer";
  identityLinks?: Record<string, string[]>;
}): string {
  const peerKind = params.peerKind ?? "direct";
  
  if (peerKind === "direct") {
    const dmScope = params.dmScope ?? "main";
    
    // Resolve linked peer ID (identity links)
    const linkedPeerId = dmScope === "main" ? null : 
      resolveLinkedPeerId({
        identityLinks: params.identityLinks,
        channel: params.channel,
        peerId: params.peerId,
      });
    
    // DM scope modes
    if (dmScope === "main") {
      return buildAgentMainSessionKey({ agentId: params.agentId });
    }
    if (dmScope === "per-peer") {
      return `agent:${agentId}:direct:${peerId}`;
    }
    if (dmScope === "per-channel-peer") {
      return `agent:${agentId}:${channel}:accountId:direct:${peerId}`;
    }
    if (dmScope === "per-account-channel-peer") {
      return `agent:${agentId}:${channel}:${accountId}:direct:${peerId}`;
    }
  }
  
  // Group/Channel
  const channel = params.channel || "unknown";
  const peerId = params.peerId || "unknown";
  return `agent:${agentId}:${channel}:${peerKind}:${peerId}`;
  // → "agent:main:discord:channel:12345"
}

// 身份链接解析
function resolveLinkedPeerId(params: {
  identityLinks?: Record<string, string[]>;
  channel: string;
  peerId: string;
}): string | null {
  // Example: { "canonical_user": ["telegram:12345", "discord:67890"] }
  for (const [canonical, ids] of Object.entries(params.identityLinks)) {
    for (const id of ids) {
      if (id === params.channel + ":" + params.peerId || id === params.peerId) {
        return canonical;
      }
    }
  }
  return null;
}
```

---

### 绑定管理: `bindings.ts`

```typescript
export function listBindings(cfg: OpenClawConfig): AgentBinding[] {
  return Array.isArray(cfg.bindings) ? cfg.bindings : [];
}

export function listBoundAccountIds(cfg: OpenClawConfig, channelId: string): string[] {
  const normalizedChannel = normalizeBindingChannelId(channelId);
  const ids = new Set<string>();
  
  for (const binding of listBindings(cfg)) {
    const channel = normalizeBindingChannelId(binding.match?.channel);
    if (channel === normalizedChannel) {
      const accountId = binding.match?.accountId;
      if (accountId && accountId !== "*") {
        ids.add(normalizeAccountId(accountId));
      }
    }
  }
  
  return Array.from(ids).toSorted();
}

// 构建渠道-账户绑定映射
export function buildChannelAccountBindings(cfg: OpenClawConfig) {
  const map = new Map<string, Map<string, string[]>>();
  
  for (const binding of listBindings(cfg)) {
    const channelId = normalizeBindingChannelId(binding.match?.channel);
    const accountId = binding.match?.accountId;
    const agentId = normalizeAgentId(binding.agentId);
    
    if (channelId && accountId && accountId !== "*") {
      const byAgent = map.get(channelId) ?? new Map();
      const list = byAgent.get(agentId) ?? [];
      if (!list.includes(accountId)) {
        list.push(accountId);
      }
      byAgent.set(agentId, list);
      map.set(channelId, byAgent);
    }
  }
  
  return map;
  // Map<channelId, Map<agentId, accountId[]>>
}
```

---

### 线程支持

```typescript
export function resolveThreadSessionKeys(params: {
  baseSessionKey: string;
  threadId?: string;
  parentSessionKey?: string;
  useSuffix?: boolean;
}): { sessionKey: string; parentSessionKey?: string } {
  const threadId = params.threadId?.trim();
  if (!threadId) {
    return { sessionKey: params.baseSessionKey };
  }
  
  const normalizedThreadId = threadId.toLowerCase();
  const useSuffix = params.useSuffix ?? true;
  
  // 两种模式：后缀模式 vs 独立模式
  const sessionKey = useSuffix
    ? `${params.baseSessionKey}:thread:${normalizedThreadId}`
    : params.baseSessionKey;
  
  return { sessionKey, parentSessionKey: params.parentSessionKey };
}

// Discord 示例:
// base: "agent:main:discord:channel:12345"
// thread: "agent:main:discord:channel:12345:thread:67890"
```

---

## 23.3　Discord 模块

### 模块概述

**Discord** 模块是 OpenClaw 的 Discord Bot 实现，提供：

- **消息监听**: Gateway 事件监听、消息处理
- **消息发送**: 文本、媒体、嵌入、贴纸、投票
- **权限控制**: Allowlist、群组策略、提及检测
- **线程支持**: 论坛线程、自动创建
- **API 集成**: REST API、重试机制、速率限制处理

### 技术栈

- **Discord API**: discord-api-types/v10
- **HTTP 客户端**: @buape/carbon (RequestClient)
- **协议**: Discord Gateway + REST API

---

### 核心架构

```
┌─────────────────────────────────────────────────────────────────┐
│                      Discord System                             │
├─────────────────────────────────────────────────────────────────┤
│  Monitor Layer                                                   │
│  ├─ Gateway Events (MESSAGE_CREATE, REACTION_ADD, etc.)      │
│  ├─ Message Handler (content parsing, media extraction)        │
│  ├─ Allowlist (guild, channel, mention pattern)               │
│  └─ Threading (forum thread auto-create, thread inheritance)   │
├─────────────────────────────────────────────────────────────────┤
│  Send Layer                                                      │
│  ├─ sendMessageDiscord() → text + media                        │
│  ├─ sendStickerDiscord() → sticker_ids                         │
│  ├─ sendPollDiscord() → poll input                             │
│  ├─ sendReactionDiscord() → emoji                              │
│  └─ Chunk Mode (markdown, plain, compact)                     │
├─────────────────────────────────────────────────────────────────┤
│  API Layer                                                       │
│  ├─ fetchDiscord() → REST API with retry                       │
│  ├─ DiscordApiError → status 429 handling                      │
│  ├─ Retry-After parsing → header + payload                     │
│  └─ Rate limit handling → exponential backoff                 │
├─────────────────────────────────────────────────────────────────┤
│  Resolution Layer                                               │
│  ├─ resolveChannelId() → guild#channel → channelId           │
│  ├─ parseAndResolveRecipient() → user/channel/target          │
│  ├─ resolveDiscordAccount() → token + config                  │
│  └─ resolveDiscordChannelConfig() → permissions               │
├─────────────────────────────────────────────────────────────────┤
│  Forum Support                                                   │
│  ├─ isForumLikeType() → GUILD_FORUM | GUILD_MEDIA            │
│  ├─ deriveForumThreadName() → first line → title              │
│  └─ Auto-create thread → POST /threads with starter message   │
└─────────────────────────────────────────────────────────────────┘
```

---

### 消息发送: `send.outbound.ts`

```typescript
export async function sendMessageDiscord(
  to: string,
  text: string,
  opts: DiscordSendOpts = {},
): Promise<DiscordSendResult> {
  const cfg = loadConfig();
  const accountInfo = resolveDiscordAccount({ cfg, accountId: opts.accountId });
  const { token, rest, request } = createDiscordClient(opts, cfg);
  
  // 解析收件人
  const recipient = await parseAndResolveRecipient(to, opts.accountId);
  const { channelId } = await resolveChannelId(rest, recipient, request);
  
  // Markdown 表格转换
  const tableMode = resolveMarkdownTableMode(cfg, "discord", accountInfo.accountId);
  const textWithTables = convertMarkdownTables(text, tableMode);
  
  // 获取频道类型（检测 Forum/Media）
  let channelType: number | undefined;
  try {
    const channel = await rest.get(Routes.channel(channelId));
    channelType = channel?.type;
  } catch {}
  
  // Forum/Media 频道不能直接发消息 → 自动创建线程
  if (isForumLikeType(channelType)) {
    const threadName = deriveForumThreadName(textWithTables);
    const chunks = buildDiscordTextChunks(textWithTables, { chunkMode });
    
    // 创建论坛线程
    const threadRes = await request(() =>
      rest.post(Routes.threads(channelId), {
        body: {
          name: threadName,
          message: { content: chunks[0] || threadName }
        }
      }), "forum-thread"
    );
    
    // 发送剩余内容和媒体
    const threadId = threadRes.id;
    for (const chunk of chunks.slice(1)) {
      await sendDiscordText(rest, threadId, chunk, ...);
    }
    if (opts.mediaUrl) {
      await sendDiscordMedia(rest, threadId, ...);
    }
    
    return { messageId: threadRes.message?.id, channelId };
  }
  
  // 普通消息发送
  let result;
  if (opts.mediaUrl) {
    result = await sendDiscordMedia(rest, channelId, textWithTables, opts.mediaUrl, ...);
  } else {
    result = await sendDiscordText(rest, channelId, textWithTables, ...);
  }
  
  return { messageId: result.id, channelId: result.channel_id };
}
```

---

### API 集成: `api.ts`

```typescript
const DISCORD_API_BASE = "https://discord.com/api/v10";
const DISCORD_API_RETRY_DEFAULTS = {
  attempts: 3,
  minDelayMs: 500,
  maxDelayMs: 30_000,
  jitter: 0.1,
};

export class DiscordApiError extends Error {
  status: number;
  retryAfter?: number;
  
  constructor(message: string, status: number, retryAfter?: number) {
    super(message);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

export async function fetchDiscord<T>(
  path: string,
  token: string,
  options?: DiscordFetchOptions,
): Promise<T> {
  return retryAsync(
    async () => {
      const res = await fetch(`${DISCORD_API_BASE}${path}`, {
        headers: { Authorization: `Bot ${token}` }
      });
      
      if (!res.ok) {
        const text = await res.text();
        const retryAfter = res.status === 429 
          ? parseRetryAfterSeconds(text, res)
          : undefined;
        
        throw new DiscordApiError(
          `Discord API ${path} failed (${res.status}): ${formatError(text)}`,
          res.status,
          retryAfter
        );
      }
      
      return await res.json();
    },
    {
      ...DISCORD_API_RETRY_DEFAULTS,
      shouldRetry: (err) => err instanceof DiscordApiError && err.status === 429,
      retryAfterMs: (err) => err instanceof DiscordApiError 
        ? (err.retryAfter ?? 0) * 1000 
        : undefined,
    }
  );
}

// 解析 Retry-After (头部 + payload)
function parseRetryAfterSeconds(text: string, response: Response): number | undefined {
  const payload = JSON.parse(text);
  if (typeof payload.retry_after === "number") {
    return payload.retry_after;
  }
  const header = response.headers.get("Retry-After");
  return header ? Number(header) : undefined;
}
```

---

### 论坛线程支持

```typescript
// Discord 线程名称限制
const DISCORD_THREAD_NAME_LIMIT = 100;

function deriveForumThreadName(text: string): string {
  const firstLine = text
    .split("\n")
    .find(l => l.trim())
    ?.trim() ?? "";
  return firstLine.slice(0, DISCORD_THREAD_NAME_LIMIT) 
    || new Date().toISOString().slice(0, 16);
}

function isForumLikeType(channelType?: number): boolean {
  return channelType === ChannelType.GuildForum 
      || channelType === ChannelType.GuildMedia;
}
```

---

### 监听器导出: `monitor.ts`

```typescript
// Discord 模块导出监听器相关功能
export type { DiscordMessageEvent, DiscordMessageHandler } from "./monitor/listeners.js";
export { registerDiscordListener } from "./monitor/listeners.js";

export { createDiscordMessageHandler } from "./monitor/message-handler.js";
export { monitorDiscordProvider } from "./monitor/provider.js";

export {
  allowListMatches,
  isDiscordGroupAllowedByPolicy,
  resolveDiscordChannelConfig,
  resolveDiscordCommandAuthorized,
} from "./monitor/allow-list.js";
```

---

## 23.4　TTS 模块

### 模块概述

**TTS** (Text-to-Speech) 模块提供语音合成功能：

- **多提供商**: Edge TTS、OpenAI、ElevenLabs
- **音频格式**: MP3、Opus、PCM（电话）
- **自动模式**: off、always、inbound、tagged
- **文本摘要**: 超长文本自动摘要
- **指令解析**: `[[tts: ...]]` 标签
- **用户偏好**: 持久化到文件

### 技术栈

- **Edge TTS**: node-edge-tts
- **OpenAI**: gpt-4o-mini-tts
- **ElevenLabs**: API 集成

---

### 核心架构

```
┌─────────────────────────────────────────────────────────────────┐
│                       TTS System                               │
├─────────────────────────────────────────────────────────────────┤
│  Provider Layer                                                  │
│  ├─ Edge TTS (免费, Microsoft Azure 语音)                   │
│  ├─ OpenAI TTS (gpt-4o-mini-tts, alloy/echo/etc.)           │
│  └─ ElevenLabs (高质量语音合成)                              │
├─────────────────────────────────────────────────────────────────┤
│  Mode Layer                                                      │
│  ├─ Auto Mode: off, always, inbound, tagged                  │
│  ├─ Output Mode: final, streaming                             │
│  └─ Target: telegram, telephony, default                     │
├─────────────────────────────────────────────────────────────────┤
│  Processing Layer                                               │
│  ├─ Text Normalization ( ElevenLabs auto/on/off )           │
│  ├─ Text Summarization (超长文本用 AI 摘要)                  │
│  ├─ Directive Parsing ([[tts: provider=...]])               │
│  └─ Chunking (max length: 1500-4096)                         │
├─────────────────────────────────────────────────────────────────┤
│  Output Layer                                                    │
│  ├─ Telegram (opus, voice-compatible)                        │
│  ├─ Telephony (pcm, 22050/24000 Hz)                          │
│  └─ Default (mp3)                                             │
├─────────────────────────────────────────────────────────────────┤
│  Configuration Layer                                             │
│  ├─ Model Overrides (allowText, allowVoice, etc.)            │
│  ├─ Voice Settings (stability, similarity, style, speed)    │
│  ├─ User Prefs (per-user auto/enabled state)                 │
│  └─ Status Tracking (last attempt, error logging)            │
└─────────────────────────────────────────────────────────────────┘
```

---

### 配置解析: `tts.ts`

```typescript
export type ResolvedTtsConfig = {
  auto: TtsAutoMode;        // "off" | "always" | "inbound" | "tagged"
  mode: TtsMode;            // "final" | "streaming"
  provider: TtsProvider;    // "edge" | "openai" | "elevenlabs"
  summaryModel?: string;
  modelOverrides: ResolvedTtsModelOverrides;
  elevenlabs: {
    apiKey?: string;
    baseUrl: string;
    voiceId: string;
    modelId: string;
    seed?: number;
    voiceSettings: {
      stability: number;      // 0-1
      similarityBoost: number; // 0-1
      style: number;          // 0-1
      useSpeakerBoost: boolean;
      speed: number;          // 0.25-4.0
    };
  };
  openai: {
    apiKey?: string;
    model: string;           // "gpt-4o-mini-tts"
    voice: string;           // "alloy", "echo", "fable", etc.
  };
  edge: {
    enabled: boolean;
    voice: string;           // "en-US-MichelleNeural"
    lang: string;            // "en-US"
    outputFormat: string;    // "audio-24khz-48kbitrate-mono-mp3"
    pitch?: string;
    rate?: string;
    volume?: string;
    saveSubtitles: boolean;
    proxy?: string;
    timeoutMs?: number;
  };
  maxTextLength: number;
  timeoutMs: number;
};

export function resolveTtsConfig(cfg: OpenClawConfig): ResolvedTtsConfig {
  const raw: TtsConfig = cfg.messages?.tts ?? {};
  const auto = normalizeTtsAutoMode(raw.auto) ?? (raw.enabled ? "always" : "off");
  
  return {
    auto,
    mode: raw.mode ?? "final",
    provider: raw.provider ?? "edge",
    summaryModel: raw.summaryModel?.trim() || undefined,
    modelOverrides: resolveModelOverridePolicy(raw.modelOverrides),
    elevenlabs: {
      apiKey: raw.elevenlabs?.apiKey,
      baseUrl: raw.elevenlabs?.baseUrl?.trim() || DEFAULT_ELEVENLABS_BASE_URL,
      voiceId: raw.elevenlabs?.voiceId ?? DEFAULT_ELEVENLABS_VOICE_ID,
      modelId: raw.elevenlabs?.modelId ?? DEFAULT_ELEVENLABS_MODEL_ID,
      seed: raw.elevenlabs?.seed,
      voiceSettings: {
        stability: raw.elevenlabs?.voiceSettings?.stability ?? 0.5,
        similarityBoost: raw.elevenlabs?.voiceSettings?.similarityBoost ?? 0.75,
        style: raw.elevenlabs?.voiceSettings?.style ?? 0.0,
        useSpeakerBoost: raw.elevenlabs?.voiceSettings?.useSpeakerBoost ?? true,
        speed: raw.elevenlabs?.voiceSettings?.speed ?? 1.0,
      },
    },
    openai: {
      apiKey: raw.openai?.apiKey,
      model: raw.openai?.model ?? DEFAULT_OPENAI_MODEL,
      voice: raw.openai?.voice ?? DEFAULT_OPENAI_VOICE,
    },
    edge: {
      enabled: raw.edge?.enabled ?? true,
      voice: raw.edge?.voice?.trim() || DEFAULT_EDGE_VOICE,
      lang: raw.edge?.lang?.trim() || DEFAULT_EDGE_LANG,
      outputFormat: raw.edge?.outputFormat?.trim() || DEFAULT_EDGE_OUTPUT_FORMAT,
      outputFormatConfigured: Boolean(raw.edge?.outputFormat),
      saveSubtitles: raw.edge?.saveSubtitles ?? false,
    },
    maxTextLength: raw.maxTextLength ?? DEFAULT_MAX_TEXT_LENGTH,
    timeoutMs: raw.timeout ?? DEFAULT_TIMEOUT_MS,
  };
}
```

---

### 指令解析

```typescript
type TtsDirectiveParseResult = {
  cleanedText: string;
  ttsText?: string;
  hasDirective: boolean;
  overrides: TtsDirectiveOverrides;
  warnings: string[];
};

// 示例: "Hello [[tts:provider=openai voice=echo]] World"
// 解析后:
// {
//   cleanedText: "Hello  World",
//   ttsText: "Hello World",
//   hasDirective: true,
//   overrides: { provider: "openai", openai: { voice: "echo" } }
// }
```

---

### 输出配置

```typescript
// Telegram 优化输出
const TELEGRAM_OUTPUT = {
  openai: "opus" as const,
  elevenlabs: "opus_48000_64",
  extension: ".opus",
  voiceCompatible: true,  // 可用作语音消息
};

// 默认输出
const DEFAULT_OUTPUT = {
  openai: "mp3" as const,
  elevenlabs: "mp3_44100_128",
  extension: ".mp3",
  voiceCompatible: false,
};

// 电话输出 (线性 PCM)
const TELEPHONY_OUTPUT = {
  openai: { format: "pcm", sampleRate: 24000 },
  elevenlabs: { format: "pcm_22050", sampleRate: 22050 },
};
```

---

## 23.5　关键文件索引

### Routing 模块

| 文件 | 行数 | 作用 |
|------|------|------|
| `resolve-route.ts` | 264 | 路由解析 |
| `session-key.ts` | 262 | 会话键构建 |
| `bindings.ts` | 121 | 绑定管理 |

### Discord 模块

| 文件 | 行数 | 作用 |
|------|------|------|
| `send.outbound.ts` | 279 | 消息发送 |
| `monitor.ts` | 112 | 监听器导出 |
| `api.ts` | 136 | API 集成 |
| `send.shared.ts` | 425 | 发送辅助 |
| `send.messages.ts` | 171 | 消息处理 |
| `chunk.ts` | 277 | 消息分块 |
| `probe.ts` | 182 | 连接探测 |

### TTS 模块

| 文件 | 行数 | 作用 |
|------|------|------|
| `tts.ts` | 1579 | TTS 核心实现 |
| `tts.test.ts` | 561 | 测试 |

---

## 总结

### Routing 模块

✅ **灵活绑定**: 支持多维度匹配（channel、account、peer、guild、team）
✅ **会话隔离**: DM scope 控制（main、per-peer、per-channel-peer）
✅ **线程支持**: 父线程继承、独立线程会话
✅ **身份链接**: 跨平台用户身份关联

### Discord 模块

✅ **完整集成**: Gateway + REST API
✅ **论坛支持**: 自动创建线程、标题生成
✅ **速率限制**: 429 错误处理、Retry-After 解析
✅ **消息类型**: 文本、媒体、嵌入、贴纸、投票

### TTS 模块

✅ **多提供商**: Edge（免费）、OpenAI、ElevenLabs
✅ **智能模式**: 自动检测、标签触发
✅ **文本摘要**: 超长文本 AI 摘要
✅ **多格式**: MP3、Opus、PCM

---

**分析完成** 🎉

## 路由-Discord-TTS 综合集成（v2.0）

> 主图源：`23-路由 - Discord - TTS 综合.md` 3 系统协同

```mermaid
flowchart LR
    R[Router<br/>消息路由]:::c5
    D[Discord<br/>社交渠道]:::c2
    T[TTS<br/>语音合成]:::c2
    R --> D
    R --> T
    D <-.消息.-> T
    classDef c5 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
```

**Router 是中枢**：消息进 Router，分配到 Discord / TTS / 其他。**TTS 可以"读出"Discord 消息——多模态桥接**。

---

**上一章**：[第 22 章　自动回复系统](22-自动回复系统)
**下一章**：[第 24 章　安全审计与防护](24-安全审计与防护)
