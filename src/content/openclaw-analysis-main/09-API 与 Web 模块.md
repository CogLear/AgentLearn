# 第 09 章　API 与 Web 模块

> **短标题**：Plugin SDK 与 Web API
> **本部分**：第二部分：核心系统
> **来源**：[_inbox/openclaw-analysis-main/openclaw-api-web-ANALYSIS.md](https://github.com/yourusername/openclaw)
> **版本**：基于 OpenClaw 2,664 个 TS 文件的源码分析 · **许可**：MIT（[OpenClaw](https://github.com/yourusername/openclaw)）
> **阅读时间**：约 5-7 分钟

> **生成时间**: 2026-02-11
> **分析范围**: Plugin SDK、Provider 系统、Web 接口
> **核心文件**: src/plugin-sdk, src/providers, src/web

---

## 9.1　目录

1. [概述](#概述)
2. [Plugin SDK 架构](#plugin-sdk-架构)
3. [Provider 系统](#provider-系统)
4. [Web 接口实现](#web-接口实现)
5. [扩展性设计](#扩展性设计)
6. [依赖关系](#依赖关系)
7. [代码示例](#代码示例)

---

## 9.2　概述

OpenClaw 的 API 与 Web 模块构成了整个系统的扩展层和 WhatsApp Web 集成层：

- **Plugin SDK**: 提供统一的插件开发接口，支持通道插件、提供商标识符、命令扩展、工具注册等
- **Provider 系统**: 管理各种 AI 服务提供商（如 GitHub Copilot）的认证和配置
- **Web 接口**: 基于 Baileys 库实现的 WhatsApp Web 集成，提供完整的消息收发、自动回复、会话管理等功能

### 核心设计理念

```
┌─────────────────────────────────────────────────────────────┐
│                      Plugin SDK (顶层)                      │
│  - 统一插件注册                                              │
│  - 生命周期管理                                              │
│  - Hook 机制                                                 │
└─────────────────────────────────────────────────────────────┘
                              │
                              ├─── Channel Plugins (Discord, Slack, Telegram, etc.)
                              ├─── Provider Plugins (GitHub Copilot, OpenAI, etc.)
                              └── Custom Plugins

┌─────────────────────────────────────────────────────────────┐
│                   Provider System (中间层)                   │
│  - 认证管理                                                  │
│  - Token 刷新                                               │
│  - 模型配置                                                  │
└─────────────────────────────────────────────────────────────┘
                              │
                              └─── AI Providers (GitHub Copilot, etc.)

┌─────────────────────────────────────────────────────────────┐
│                    Web Interface (底层)                     │
│  - WhatsApp Web 连接                                        │
│  - 消息收发                                                  │
│  - 自动回复                                                  │
│  - 会话管理                                                  │
└─────────────────────────────────────────────────────────────┘
                              │
                              └─── Baileys (WhatsApp Web Protocol)
```

---

## 9.3　Plugin SDK 架构

### 核心文件位置

- **主入口**: `/root/project/openclaw/src/plugin-sdk/index.ts`
- **类型定义**: `/root/project/openclaw/src/plugins/types.ts`
- **运行时类型**: `/root/project/openclaw/src/plugins/runtime/types.ts`
- **通道类型**: `/root/project/openclaw/src/channels/plugins/types.ts`

### 架构层次

Plugin SDK 采用**分层导出**的设计，提供一站式 API 导入点：

```typescript
// src/plugin-sdk/index.ts 结构分析

// 1. 通道消息操作
export { CHANNEL_MESSAGE_ACTION_NAMES } from "../channels/plugins/message-action-names.js";

// 2. 通道核心类型（60+ 导出）
export type {
  ChannelAccountSnapshot,      // 账户快照
  ChannelAccountState,         // 账户状态
  ChannelAgentTool,            // AI 工具
  ChannelAuthAdapter,          // 认证适配器
  ChannelCapabilities,         // 能力声明
  // ... 更多类型
} from "../channels/plugins/types.js";

// 3. 插件系统类型
export type {
  AnyAgentTool,                // 通用工具类型
  OpenClawPluginApi,           // 核心 API 接口
  OpenClawPluginService,       // 服务注册
  ProviderAuthContext,         // 认证上下文
  ProviderAuthResult,          // 认证结果
} from "../plugins/types.js";

// 4. Gateway 方法
export type {
  GatewayRequestHandler,       // 请求处理器
  GatewayRequestHandlerOptions,
  RespondFn,
} from "../gateway/server-methods/types.js";

// 5. 运行时支持
export type { PluginRuntime, RuntimeLogger } from "../plugins/runtime/types.js";

// 6. HTTP 路由注册
export { registerPluginHttpRoute } from "../plugins/http-registry.js";

// 7. 配置 Schema
export { emptyPluginConfigSchema } from "../plugins/config-schema.js";

// 8. 各通道特定导出（Discord, Slack, Telegram, Signal, WhatsApp, LINE 等）
export {
  listDiscordAccountIds,
  resolveDefaultDiscordAccountId,
  // ...
} from "../discord/accounts.js";
```

### 核心 API 接口

#### `OpenClawPluginApi`

这是插件开发的核心接口，提供了注册各种扩展的能力：

```typescript
export type OpenClawPluginApi = {
  // 基本信息
  id: string;
  name: string;
  version?: string;
  description?: string;
  source: string;

  // 配置访问
  config: OpenClawConfig;
  pluginConfig?: Record<string, unknown>;

  // 运行时
  runtime: PluginRuntime;
  logger: PluginLogger;

  // 注册方法
  registerTool: (
    tool: AnyAgentTool | OpenClawPluginToolFactory,
    opts?: OpenClawPluginToolOptions,
  ) => void;

  registerHook: (
    events: string | string[],
    handler: InternalHookHandler,
    opts?: OpenClawPluginHookOptions,
  ) => void;

  registerHttpHandler: (handler: OpenClawPluginHttpHandler) => void;
  registerHttpRoute: (params: {
    path: string;
    handler: OpenClawPluginHttpRouteHandler
  }) => void;

  registerChannel: (
    registration: OpenClawPluginChannelRegistration | ChannelPlugin
  ) => void;

  registerGatewayMethod: (
    method: string,
    handler: GatewayRequestHandler
  ) => void;

  registerCli: (
    registrar: OpenClawPluginCliRegistrar,
    opts?: { commands?: string[] }
  ) => void;

  registerService: (service: OpenClawPluginService) => void;
  registerProvider: (provider: ProviderPlugin) => void;

  // 命令注册（绕过 LLM 的直接命令）
  registerCommand: (command: OpenClawPluginCommandDefinition) => void;

  // 工具方法
  resolvePath: (input: string) => string;

  // 生命周期钩子
  on: <K extends PluginHookName>(
    hookName: K,
    handler: PluginHookHandlerMap[K],
    opts?: { priority?: number },
  ) => void;
};
```

#### 插件定义结构

```typescript
export type OpenClawPluginDefinition = {
  id?: string;
  name?: string;
  description?: string;
  version?: string;
  kind?: PluginKind;  // "memory" 等
  configSchema?: OpenClawPluginConfigSchema;
  register?: (api: OpenClawPluginApi) => void | Promise<void>;
  activate?: (api: OpenClawPluginApi) => void | Promise<void>;
};
```

### Hook 系统

Plugin SDK 提供了**13 个生命周期钩子**，覆盖从消息接收到代理执行的全流程：

| Hook 名称 | 触发时机 | 用途 |
|-----------|---------|------|
| `before_agent_start` | AI 代理启动前 | 修改系统提示词、添加上下文 |
| `agent_end` | AI 代理结束后 | 记录执行结果、清理资源 |
| `before_compaction` | 消息压缩前 | 自定义压缩策略 |
| `after_compaction` | 消息压缩后 | 验证压缩结果 |
| `message_received` | 收到消息时 | 日志记录、预处理 |
| `message_sending` | 发送消息前 | 修改内容、取消发送 |
| `message_sent` | 发送消息后 | 确认发送、更新状态 |
| `before_tool_call` | 工具调用前 | 参数验证、权限检查 |
| `after_tool_call` | 工具调用后 | 结果处理、错误恢复 |
| `tool_result_persist` | 工具结果持久化前 | 过滤敏感数据 |
| `session_start` | 会话开始时 | 初始化会话状态 |
| `session_end` | 会话结束时 | 清理会话数据 |
| `gateway_start` | Gateway 启动时 | 初始化服务 |
| `gateway_stop` | Gateway 停止时 | 清理资源 |

#### Hook 使用示例

```typescript
// 插件中注册 Hook
api.registerHook('message_received', async (event, ctx) => {
  api.logger.info(`Message from ${event.from}: ${event.content}`);
  // 可以修改 event 或返回新值
});

// 使用 on() 方法注册（支持优先级）
api.on('before_agent_start', (event, ctx) => {
  return {
    systemPrompt: event.prompt + "\n\nAdditional context...",
    prependContext: "Current time: " + new Date().toISOString()
  };
}, { priority: 10 });
```

### 运行时类型系统

`PluginRuntime` 提供了**结构化的依赖注入**，将核心功能分类暴露给插件：

```typescript
export type PluginRuntime = {
  version: string;

  config: {
    loadConfig: LoadConfig;
    writeConfigFile: WriteConfigFile;
  };

  system: {
    enqueueSystemEvent: EnqueueSystemEvent;
    runCommandWithTimeout: RunCommandWithTimeout;
    formatNativeDependencyHint: FormatNativeDependencyHint;
  };

  media: {
    loadWebMedia: LoadWebMedia;
    detectMime: DetectMime;
    mediaKindFromMime: MediaKindFromMime;
    isVoiceCompatibleAudio: IsVoiceCompatibleAudio;
    getImageMetadata: GetImageMetadata;
    resizeToJpeg: ResizeToJpeg;
  };

  tts: {
    textToSpeechTelephony: TextToSpeechTelephony;
  };

  tools: {
    createMemoryGetTool: CreateMemoryGetTool;
    createMemorySearchTool: CreateMemorySearchTool;
    registerMemoryCli: RegisterMemoryCli;
  };

  channel: {
    text: { /* 文本处理 */ };
    reply: { /* 回复分发 */ };
    routing: { /* 路由解析 */ };
    pairing: { /* 配对管理 */ };
    media: { /* 媒体处理 */ };
    activity: { /* 活动记录 */ };
    session: { /* 会话管理 */ };
    mentions: { /* 提及处理 */ };
    reactions: { /* 反应处理 */ };
    groups: { /* 群组策略 */ };
    debounce: { /* 消息去抖 */ };
    commands: { /* 命令处理 */ };

    // 各通道特定功能
    discord: { /* Discord 功能 */ };
    slack: { /* Slack 功能 */ };
    telegram: { /* Telegram 功能 */ };
    signal: { /* Signal 功能 */ };
    imessage: { /* iMessage 功能 */ };
    whatsapp: { /* WhatsApp 功能 */ };
    line: { /* LINE 功能 */ };
  };

  logging: {
    shouldLogVerbose: ShouldLogVerbose;
    getChildLogger: (...) => RuntimeLogger;
  };

  state: {
    resolveStateDir: ResolveStateDir;
  };
};
```

---

## 9.4　Provider 系统

### 核心文件位置

- **GitHub Copilot Token**: `/root/project/openclaw/src/providers/github-copilot-token.ts`
- **GitHub Copilot Auth**: `/root/project/openclaw/src/providers/github-copilot-auth.ts`
- **GitHub Copilot Models**: `/root/project/openclaw/src/providers/github-copilot-models.ts`
- **Qwen Portal OAuth**: `/root/project/openclaw/src/providers/qwen-portal-oauth.ts`

### Provider 接口定义

```typescript
export type ProviderAuthKind =
  | "oauth"        // OAuth 2.0 流程
  | "api_key"      // API 密钥
  | "token"        // Bearer Token
  | "device_code"  // 设备码流程
  | "custom";      // 自定义认证

export type ProviderAuthResult = {
  profiles: Array<{
    profileId: string;
    credential: AuthProfileCredential;
  }>;
  configPatch?: Partial<OpenClawConfig>;
  defaultModel?: string;
  notes?: string[];
};

export type ProviderAuthContext = {
  config: OpenClawConfig;
  agentDir?: string;
  workspaceDir?: string;
  prompter: WizardPrompter;
  runtime: RuntimeEnv;
  isRemote: boolean;
  openUrl: (url: string) => Promise<void>;
  oauth: {
    createVpsAwareHandlers: typeof createVpsAwareOAuthHandlers;
  };
};

export type ProviderAuthMethod = {
  id: string;
  label: string;
  hint?: string;
  kind: ProviderAuthKind;
  run: (ctx: ProviderAuthContext) => Promise<ProviderAuthResult>;
};

export type ProviderPlugin = {
  id: string;
  label: string;
  docsPath?: string;
  aliases?: string[];
  envVars?: string[];
  models?: ModelProviderConfig;
  auth: ProviderAuthMethod[];
  formatApiKey?: (cred: AuthProfileCredential) => string;
  refreshOAuth?: (cred: OAuthCredential) => Promise<OAuthCredential>;
};
```

### GitHub Copilot 集成

这是 OpenClaw 中 Provider 系统的完整实现示例。

#### Token 管理流程

```typescript
// Token 缓存结构
export type CachedCopilotToken = {
  token: string;
  expiresAt: number;  // 毫秒时间戳
  updatedAt: number;
};

// Token 解析逻辑
function parseCopilotTokenResponse(value: unknown): {
  token: string;
  expiresAt: number;
} {
  // GitHub 返回 Unix 时间戳（秒），但也防御性地接受毫秒
  let expiresAtMs: number;
  if (typeof expiresAt === "number" && Number.isFinite(expiresAt)) {
    expiresAtMs = expiresAt > 10_000_000_000
      ? expiresAt
      : expiresAt * 1000;
  }
  // ...
  return { token, expiresAt: expiresAtMs };
}

// API Base URL 提取
export function deriveCopilotApiBaseUrlFromToken(token: string): string | null {
  // Token 是分号分隔的键值对，其中包含 proxy-ep=...
  const match = trimmed.match(/(?:^|;)\s*proxy-ep=([^;\s]+)/i);
  const proxyEp = match?.[1]?.trim();

  // pi-ai 期望转换 proxy.* -> api.*
  const host = proxyEp.replace(/^https?:\/\//, "")
                      .replace(/^proxy\./i, "api.");

  return `https://${host}`;
}
```

#### 设备码认证流程

GitHub Copilot 使用**设备码流程**（Device Code Flow）进行认证：

```typescript
const CLIENT_ID = "Iv1.b507a08c87ecfe98";
const DEVICE_CODE_URL = "https://github.com/login/device/code";
const ACCESS_TOKEN_URL = "https://github.com/login/oauth/access_token";

// 步骤 1: 请求设备码
async function requestDeviceCode(params: { scope: string }): Promise<DeviceCodeResponse> {
  const body = new URLSearchParams({
    client_id: CLIENT_ID,
    scope: params.scope,
  });

  const res = await fetch(DEVICE_CODE_URL, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  });

  return { device_code, user_code, verification_uri, expires_in, interval };
}

// 步骤 2: 轮询访问令牌
async function pollForAccessToken(params: {
  deviceCode: string;
  intervalMs: number;
  expiresAt: number;
}): Promise<string> {
  while (Date.now() < params.expiresAt) {
    const res = await fetch(ACCESS_TOKEN_URL, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        client_id: CLIENT_ID,
        device_code: params.deviceCode,
        grant_type: "urn:ietf:params:oauth:grant-type:device_code",
      }),
    });

    const json = await res.json();

    if ("access_token" in json) {
      return json.access_token;
    }

    const err = json.error;
    if (err === "authorization_pending") {
      await new Promise(r => setTimeout(r, params.intervalMs));
      continue;
    }
    if (err === "slow_down") {
      await new Promise(r => setTimeout(r, params.intervalMs + 2000));
      continue;
    }
    if (err === "expired_token") {
      throw new Error("GitHub device code expired");
    }
    if (err === "access_denied") {
      throw new Error("GitHub login cancelled");
    }
  }

  throw new Error("GitHub device code expired");
}
```

#### 模型配置

```typescript
const DEFAULT_MODEL_IDS = [
  "gpt-4o",
  "gpt-4.1",
  "gpt-4.1-mini",
  "gpt-4.1-nano",
  "o1",
  "o1-mini",
  "o3-mini",
] as const;

export function buildCopilotModelDefinition(modelId: string): ModelDefinitionConfig {
  return {
    id: modelId,
    name: modelId,
    // 使用 OpenAI 兼容的响应 API
    api: "openai-responses",
    reasoning: false,
    input: ["text", "image"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 128_000,
    maxTokens: 8192,
  };
}
```

### Provider 扩展模式

添加新的 AI Provider 需要实现 `ProviderPlugin` 接口：

```typescript
// 示例：添加自定义 Provider
const customProvider: ProviderPlugin = {
  id: "custom-llm",
  label: "Custom LLM",
  docsPath: "https://docs.example.com",
  aliases: ["custom", "cllm"],
  envVars: ["CUSTOM_LLM_API_KEY"],

  models: {
    default: "custom-model-v1",
    models: [
      { id: "custom-model-v1", name: "Custom Model V1" },
    ],
  },

  auth: [
    {
      id: "api-key",
      label: "API Key",
      kind: "api_key",
      run: async (ctx) => {
        const apiKey = await ctx.prompter.prompt({
          type: "text",
          name: "apiKey",
          message: "Enter your Custom LLM API key:",
        });

        return {
          profiles: [{
            profileId: "custom-llm:default",
            credential: {
              type: "token",
              provider: "custom-llm",
              token: apiKey,
            },
          }],
          defaultModel: "custom-model-v1",
        };
      },
    },
  ],

  formatApiKey: (cred) => `Bearer ${cred.token}`,
};
```

---

## 9.5　Web 接口实现

### 核心文件位置

- **会话管理**: `/root/project/openclaw/src/web/session.ts`
- **账户管理**: `/root/project/openclaw/src/web/accounts.ts`
- **登录流程**: `/root/project/openclaw/src/web/login.ts`
- **出站消息**: `/root/project/openclaw/src/web/outbound.ts`
- **入站消息**: `/root/project/openclaw/src/web/inbound.ts`
- **自动回复**: `/root/project/openclaw/src/web/auto-reply.impl.ts`
- **活动监听器**: `/root/project/openclaw/src/web/active-listener.ts`

### 架构概览

```
┌──────────────────────────────────────────────────────────────┐
│                    Web Auto-Reply Monitor                    │
│  - 连接管理                                                  │
│  - 重连策略                                                  │
│  - 心跳监控                                                  │
│  - 状态报告                                                  │
└──────────────────────────────────────────────────────────────┘
                          │
                          ├─── monitorWebChannel()
                          │
┌──────────────────────────────────────────────────────────────┐
│                       Web Inbound                            │
│  - 消息接收                                                  │
│  - 去重处理                                                  │
│  - 访问控制                                                  │
│  - 媒体下载                                                  │
└──────────────────────────────────────────────────────────────┘
                          │
                          ├─── monitorWebInbox()
                          │
┌──────────────────────────────────────────────────────────────┐
│                      Baileys Socket                          │
│  - WhatsApp Web 协议实现                                     │
│  - 认证管理                                                  │
│  - 消息收发                                                  │
└──────────────────────────────────────────────────────────────┘
```

### 会话管理

#### 创建 Socket 连接

```typescript
export async function createWaSocket(
  printQr: boolean,
  verbose: boolean,
  opts: { authDir?: string; onQr?: (qr: string) => void } = {},
): Promise<ReturnType<typeof makeWASocket>> {
  const baseLogger = getChildLogger({ module: "baileys" });
  const authDir = resolveUserPath(opts.authDir ?? resolveDefaultWebAuthDir());

  await ensureDir(authDir);
  maybeRestoreCredsFromBackup(authDir);

  const { state, saveCreds } = await useMultiFileAuthState(authDir);
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, logger),
    },
    version,
    logger,
    printQRInTerminal: false,
    browser: ["openclaw", "cli", VERSION],
    syncFullHistory: false,
    markOnlineOnConnect: false,
  });

  // 保存凭证
  sock.ev.on("creds.update", () =>
    enqueueSaveCreds(authDir, saveCreds, sessionLogger)
  );

  // 监听连接状态
  sock.ev.on("connection.update", (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      opts.onQr?.(qr);
      if (printQr) {
        console.log("Scan this QR in WhatsApp (Linked Devices):");
        qrcode.generate(qr, { small: true });
      }
    }

    if (connection === "close") {
      const status = getStatusCode(lastDisconnect?.error);
      if (status === DisconnectReason.loggedOut) {
        console.error("WhatsApp session logged out.");
      }
    }

    if (connection === "open" && verbose) {
      console.log("WhatsApp Web connected.");
    }
  });

  return sock;
}
```

#### 等待连接建立

```typescript
export async function waitForWaConnection(
  sock: ReturnType<typeof makeWASocket>
) {
  return new Promise<void>((resolve, reject) => {
    const evWithOff = sock.ev as unknown as OffCapable;

    const handler = (...args: unknown[]) => {
      const update = args[0] as Partial<ConnectionState>;

      if (update.connection === "open") {
        evWithOff.off?.("connection.update", handler);
        resolve();
      }

      if (update.connection === "close") {
        evWithOff.off?.("connection.update", handler);
        reject(update.lastDisconnect ?? new Error("Connection closed"));
      }
    };

    sock.ev.on("connection.update", handler);
  });
}
```

### 账户管理

```typescript
export type ResolvedWhatsAppAccount = {
  accountId: string;
  name?: string;
  enabled: boolean;
  sendReadReceipts: boolean;
  messagePrefix?: string;
  authDir: string;
  isLegacyAuthDir: boolean;
  selfChatMode?: boolean;
  allowFrom?: string[];
  groupAllowFrom?: string[];
  groupPolicy?: GroupPolicy;
  dmPolicy?: DmPolicy;
  textChunkLimit?: number;
  chunkMode?: "length" | "newline";
  mediaMaxMb?: number;
  blockStreaming?: boolean;
  ackReaction?: WhatsAppAccountConfig["ackReaction"];
  groups?: WhatsAppAccountConfig["groups"];
  debounceMs?: number;
};

export function resolveWhatsAppAccount(params: {
  cfg: OpenClawConfig;
  accountId?: string | null;
}): ResolvedWhatsAppAccount {
  const rootCfg = params.cfg.channels?.whatsapp;
  const accountId = params.accountId?.trim()
    || resolveDefaultWhatsAppAccountId(params.cfg);
  const accountCfg = resolveAccountConfig(params.cfg, accountId);
  const { authDir, isLegacy } = resolveWhatsAppAuthDir({
    cfg: params.cfg,
    accountId,
  });

  return {
    accountId,
    name: accountCfg?.name?.trim() || undefined,
    enabled: accountCfg?.enabled !== false,
    sendReadReceipts: accountCfg?.sendReadReceipts
      ?? rootCfg?.sendReadReceipts
      ?? true,
    messagePrefix: accountCfg?.messagePrefix
      ?? rootCfg?.messagePrefix
      ?? params.cfg.messages?.messagePrefix,
    authDir,
    isLegacyAuthDir: isLegacy,
    // ... 合并更多配置
  };
}
```

### 出站消息

```typescript
export async function sendMessageWhatsApp(
  to: string,
  body: string,
  options: {
    verbose: boolean;
    mediaUrl?: string;
    gifPlayback?: boolean;
    accountId?: string;
  },
): Promise<{ messageId: string; toJid: string }> {
  let text = body;
  const { listener: active, accountId: resolvedAccountId } =
    requireActiveWebListener(options.accountId);

  const cfg = loadConfig();
  const tableMode = resolveMarkdownTableMode({
    cfg,
    channel: "whatsapp",
    accountId: resolvedAccountId ?? options.accountId,
  });

  // 转换 Markdown 表格
  text = convertMarkdownTables(text ?? "", tableMode);

  const jid = toWhatsappJid(to);
  let mediaBuffer: Buffer | undefined;
  let mediaType: string | undefined;

  // 加载媒体
  if (options.mediaUrl) {
    const media = await loadWebMedia(options.mediaUrl);
    mediaBuffer = media.buffer;
    mediaType = media.contentType;

    if (media.kind === "audio") {
      mediaType = media.contentType === "audio/ogg"
        ? "audio/ogg; codecs=opus"
        : media.contentType;
    }
  }

  // 发送输入状态
  await active.sendComposingTo(to);

  // 发送消息
  const result = await active.sendMessage(to, text, mediaBuffer, mediaType);
  const messageId = (result as { messageId?: string })?.messageId ?? "unknown";

  return { messageId, toJid: jid };
}

// 发送投票
export async function sendPollWhatsApp(
  to: string,
  poll: PollInput,
  options: { verbose: boolean; accountId?: string },
): Promise<{ messageId: string; toJid: string }> {
  const { listener: active } = requireActiveWebListener(options.accountId);
  const jid = toWhatsappJid(to);
  const normalized = normalizePollInput(poll, { maxOptions: 12 });

  const result = await active.sendPoll(to, normalized);
  const messageId = (result as { messageId?: string })?.messageId ?? "unknown";

  return { messageId, toJid: jid };
}

// 发送反应
export async function sendReactionWhatsApp(
  chatJid: string,
  messageId: string,
  emoji: string,
  options: {
    verbose: boolean;
    fromMe?: boolean;
    participant?: string;
    accountId?: string;
  },
): Promise<void> {
  const { listener: active } = requireActiveWebListener(options.accountId);

  await active.sendReaction(
    chatJid,
    messageId,
    emoji,
    options.fromMe ?? false,
    options.participant,
  );
}
```

### 入站消息

#### 消息监听器

```typescript
export async function monitorWebInbox(options: {
  verbose: boolean;
  accountId: string;
  authDir: string;
  onMessage: (msg: WebInboundMessage) => Promise<void>;
  mediaMaxMb?: number;
  sendReadReceipts?: boolean;
  debounceMs?: number;
  shouldDebounce?: (msg: WebInboundMessage) => boolean;
}) {
  const sock = await createWaSocket(false, options.verbose, {
    authDir: options.authDir,
  });

  await waitForWaConnection(sock);
  const connectedAtMs = Date.now();

  // 创建去抖器
  const debouncer = createInboundDebouncer<WebInboundMessage>({
    debounceMs: options.debounceMs ?? 0,
    buildKey: (msg) => {
      const senderKey = msg.chatType === "group"
        ? (msg.senderJid ?? msg.senderE164 ?? msg.senderName ?? msg.from)
        : msg.from;
      const conversationKey = msg.chatType === "group"
        ? msg.chatId
        : msg.from;
      return `${msg.accountId}:${conversationKey}:${senderKey}`;
    },
    shouldDebounce: options.shouldDebounce,
    onFlush: async (entries) => {
      const last = entries.at(-1);
      if (entries.length === 1) {
        await options.onMessage(last);
        return;
      }

      // 合并去抖消息
      const combinedBody = entries
        .map(e => e.body)
        .filter(Boolean)
        .join("\n");
      const combinedMessage: WebInboundMessage = {
        ...last,
        body: combinedBody,
      };
      await options.onMessage(combinedMessage);
    },
  });

  // 处理消息接收
  const handleMessagesUpsert = async (upsert) => {
    if (upsert.type !== "notify" && upsert.type !== "append") {
      return;
    }

    for (const msg of upsert.messages ?? []) {
      // ... 消息处理逻辑

      // 提取文本、位置、媒体
      const location = extractLocationData(msg.message);
      const locationText = location ? formatLocationText(location) : undefined;
      let body = extractText(msg.message);

      if (locationText) {
        body = [body, locationText].filter(Boolean).join("\n").trim();
      }

      if (!body) {
        body = extractMediaPlaceholder(msg.message);
      }

      // 构造入站消息
      const inboundMessage: WebInboundMessage = {
        id,
        from,
        conversationId: from,
        to: selfE164 ?? "me",
        accountId: access.resolvedAccountId,
        body,
        pushName: senderName,
        timestamp,
        chatType: group ? "group" : "direct",
        chatId: remoteJid,
        senderJid: participantJid,
        senderE164: senderE164 ?? undefined,
        senderName,
        replyToId: replyContext?.id,
        groupSubject,
        groupParticipants,
        mentionedJids: mentionedJids ?? undefined,
        selfJid,
        selfE164,
        location: location ?? undefined,
        sendComposing,
        reply,
        sendMedia,
        mediaPath,
        mediaType,
        mediaFileName,
      };

      // 通过去抖器处理
      debouncer.enqueue(inboundMessage);
    }
  };

  sock.ev.on("messages.upsert", handleMessagesUpsert);

  // 返回监听器控制接口
  return {
    close: async () => { /* ... */ },
    onClose,
    signalClose: (reason?: WebListenerCloseReason) => { /* ... */ },
    sendMessage: sock.sendMessage.bind(sock),
    sendPoll: /* ... */,
    sendReaction: /* ... */,
    sendComposingTo: /* ... */,
  };
}
```

#### 消息类型定义

```typescript
export type WebInboundMessage = {
  id?: string;
  from: string;                    // 会话 ID
  conversationId: string;          // 别名
  to: string;
  accountId: string;
  body: string;
  pushName?: string;
  timestamp?: number;
  chatType: "direct" | "group";
  chatId: string;
  senderJid?: string;
  senderE164?: string;
  senderName?: string;
  replyToId?: string;
  replyToBody?: string;
  replyToSender?: string;
  replyToSenderJid?: string;
  replyToSenderE164?: string;
  groupSubject?: string;
  groupParticipants?: string[];
  mentionedJids?: string[];
  selfJid?: string | null;
  selfE164?: string | null;
  location?: NormalizedLocation;
  sendComposing: () => Promise<void>;
  reply: (text: string) => Promise<void>;
  sendMedia: (payload: AnyMessageContent) => Promise<void>;
  mediaPath?: string;
  mediaType?: string;
  mediaFileName?: string;
  mediaUrl?: string;
  wasMentioned?: boolean;
};
```

### 自动回复监控

```typescript
export async function monitorWebChannel(
  verbose: boolean,
  listenerFactory: typeof monitorWebInbox | undefined = monitorWebInbox,
  keepAlive = true,
  replyResolver: typeof getReplyFromConfig | undefined = getReplyFromConfig,
  runtime: RuntimeEnv = defaultRuntime,
  abortSignal?: AbortSignal,
  tuning: WebMonitorTuning = {},
) {
  const runId = newConnectionId();
  const status: WebChannelStatus = {
    running: true,
    connected: false,
    reconnectAttempts: 0,
    lastConnectedAt: null,
    lastDisconnect: null,
    lastMessageAt: null,
    lastEventAt: null,
    lastError: null,
  };

  const cfg = loadConfig();
  const account = resolveWhatsAppAccount({
    cfg,
    accountId: tuning.accountId,
  });

  // 配置参数
  const heartbeatSeconds = resolveHeartbeatSeconds(cfg, tuning.heartbeatSeconds);
  const reconnectPolicy = resolveReconnectPolicy(cfg, tuning.reconnect);
  const inboundDebounceMs = resolveInboundDebounceMs({ cfg, channel: "whatsapp" });

  // 主循环
  while (true) {
    if (abortSignal?.aborted) break;

    // 创建入站监听器
    const listener = await (listenerFactory ?? monitorWebInbox)({
      verbose,
      accountId: account.accountId,
      authDir: account.authDir,
      mediaMaxMb: account.mediaMaxMb,
      sendReadReceipts: account.sendReadReceipts,
      debounceMs: inboundDebounceMs,
      shouldDebounce,
      onMessage: async (msg: WebInboundMsg) => {
        handledMessages += 1;
        lastMessageAt = Date.now();
        await onMessage(msg);
      },
    });

    status.connected = true;
    status.lastConnectedAt = Date.now();
    setActiveWebListener(account.accountId, listener);

    // 心跳定时器
    if (keepAlive) {
      heartbeat = setInterval(() => {
        const authAgeMs = getWebAuthAgeMs(account.authDir);
        const minutesSinceLastMessage = lastMessageAt
          ? Math.floor((Date.now() - lastMessageAt) / 60000)
          : null;

        if (minutesSinceLastMessage && minutesSinceLastMessage > 30) {
          heartbeatLogger.warn(
            { connectionId, messagesHandled: handledMessages, minutesSinceLastMessage },
            "⚠️ web gateway heartbeat - no messages in 30+ minutes"
          );
        }
      }, heartbeatSeconds * 1000);
    }

    // 等待关闭或中止
    const reason = await Promise.race([
      listener.onClose ?? waitForever(),
      abortPromise ?? waitForever(),
    ]);

    // 处理断开连接
    if (reason.isLoggedOut) {
      runtime.error("WhatsApp session logged out.");
      await closeListener();
      break;
    }

    // 重连逻辑
    reconnectAttempts += 1;
    if (reconnectPolicy.maxAttempts > 0
        && reconnectAttempts >= reconnectPolicy.maxAttempts) {
      runtime.error("Max reconnect attempts reached.");
      await closeListener();
      break;
    }

    const delay = computeBackoff(reconnectPolicy, reconnectAttempts);
    await sleep(delay, abortSignal);
  }

  status.running = false;
  status.connected = false;
}
```

### 活动监听器管理

```typescript
export type ActiveWebListener = {
  sendMessage: (
    to: string,
    text: string,
    mediaBuffer?: Buffer,
    mediaType?: string,
    options?: ActiveWebSendOptions,
  ) => Promise<{ messageId: string }>;
  sendPoll: (to: string, poll: PollInput) => Promise<{ messageId: string }>;
  sendReaction: (
    chatJid: string,
    messageId: string,
    emoji: string,
    fromMe: boolean,
    participant?: string,
  ) => Promise<void>;
  sendComposingTo: (to: string) => Promise<void>;
  close?: () => Promise<void>;
};

let _currentListener: ActiveWebListener | null = null;
const listeners = new Map<string, ActiveWebListener>();

export function requireActiveWebListener(accountId?: string | null): {
  accountId: string;
  listener: ActiveWebListener;
} {
  const id = resolveWebAccountId(accountId);
  const listener = listeners.get(id) ?? null;

  if (!listener) {
    throw new Error(
      `No active WhatsApp Web listener (account: ${id}). ` +
      `Start the gateway, then link WhatsApp.`
    );
  }

  return { accountId: id, listener };
}

export function setActiveWebListener(
  accountIdOrListener: string | ActiveWebListener | null | undefined,
  maybeListener?: ActiveWebListener | null,
): void {
  const { accountId, listener } = typeof accountIdOrListener === "string"
    ? { accountId: accountIdOrListener, listener: maybeListener ?? null }
    : { accountId: DEFAULT_ACCOUNT_ID, listener: accountIdOrListener ?? null };

  const id = resolveWebAccountId(accountId);
  if (!listener) {
    listeners.delete(id);
  } else {
    listeners.set(id, listener);
  }

  if (id === DEFAULT_ACCOUNT_ID) {
    _currentListener = listener;
  }
}
```

---

## 9.6　扩展性设计

### 1. 通道插件扩展

#### 通道插件接口

```typescript
export type ChannelPlugin<ResolvedAccount = any, Probe = unknown, Audit = unknown> = {
  id: ChannelId;
  meta: ChannelMeta;
  capabilities: ChannelCapabilities;

  // 配置管理
  config: ChannelConfigAdapter<ResolvedAccount>;
  configSchema?: ChannelConfigSchema;
  setup?: ChannelSetupAdapter;

  // 安全与配对
  security?: ChannelSecurityAdapter<ResolvedAccount>;
  pairing?: ChannelPairingAdapter;

  // 群组与提及
  groups?: ChannelGroupAdapter;
  mentions?: ChannelMentionAdapter;

  // 消息发送
  outbound?: ChannelOutboundAdapter;

  // 状态与监控
  status?: ChannelStatusAdapter<ResolvedAccount, Probe, Audit>;

  // Gateway 集成
  gatewayMethods?: string[];
  gateway?: ChannelGatewayAdapter<ResolvedAccount>;

  // 认证与权限
  auth?: ChannelAuthAdapter;
  elevated?: ChannelElevatedAdapter;
  commands?: ChannelCommandAdapter;

  // 高级功能
  streaming?: ChannelStreamingAdapter;
  threading?: ChannelThreadingAdapter;
  messaging?: ChannelMessagingAdapter;
  agentPrompt?: ChannelAgentPromptAdapter;

  // 目录与解析
  directory?: ChannelDirectoryAdapter;
  resolver?: ChannelResolverAdapter;

  // 消息操作
  actions?: ChannelMessageActionAdapter;

  // 心跳
  heartbeat?: ChannelHeartbeatAdapter;

  // AI 工具
  agentTools?: ChannelAgentToolFactory | ChannelAgentTool[];
};
```

#### 适配器类型

```typescript
// 1. 配置适配器
export type ChannelConfigAdapter<ResolvedAccount> = {
  listAccountIds: (cfg: OpenClawConfig) => string[];
  resolveAccount: (cfg: OpenClawConfig, accountId?: string | null) => ResolvedAccount;
  defaultAccountId?: (cfg: OpenClawConfig) => string;
  setAccountEnabled?: (params: {
    cfg: OpenClawConfig;
    accountId: string;
    enabled: boolean;
  }) => OpenClawConfig;
  deleteAccount?: (params: { cfg: OpenClawConfig; accountId: string }) => OpenClawConfig;
  isEnabled?: (account: ResolvedAccount, cfg: OpenClawConfig) => boolean;
  isConfigured?: (account: ResolvedAccount, cfg: OpenClawConfig) => boolean | Promise<boolean>;
  describeAccount?: (account: ResolvedAccount, cfg: OpenClawConfig) => ChannelAccountSnapshot;
};

// 2. 出站适配器
export type ChannelOutboundAdapter = {
  deliveryMode: "direct" | "gateway" | "hybrid";
  chunker?: ((text: string, limit: number) => string[]) | null;
  chunkerMode?: "text" | "markdown";
  textChunkLimit?: number;
  pollMaxOptions?: number;
  resolveTarget?: (params: {
    cfg?: OpenClawConfig;
    to?: string;
    allowFrom?: string[];
    accountId?: string | null;
    mode?: ChannelOutboundTargetMode;
  }) => { ok: true; to: string } | { ok: false; error: Error };
  sendPayload?: (ctx: ChannelOutboundPayloadContext) => Promise<OutboundDeliveryResult>;
  sendText?: (ctx: ChannelOutboundContext) => Promise<OutboundDeliveryResult>;
  sendMedia?: (ctx: ChannelOutboundContext) => Promise<OutboundDeliveryResult>;
  sendPoll?: (ctx: ChannelPollContext) => Promise<ChannelPollResult>;
};

// 3. Gateway 适配器
export type ChannelGatewayAdapter<ResolvedAccount> = {
  monitorInbox?: (params: {
    cfg: OpenClawConfig;
    account: ResolvedAccount;
    onMessage: (msg: any) => Promise<void>;
    verbose: boolean;
    abortSignal?: AbortSignal;
  }) => Promise<{
    close: () => Promise<void>;
    onClose: Promise<void>;
  }>;
};
```

### 2. Provider 扩展模式

#### OAuth Provider 实现

```typescript
const oauthProvider: ProviderPlugin = {
  id: "example-llm",
  label: "Example LLM",

  auth: [
    {
      id: "oauth",
      label: "OAuth 2.0",
      kind: "oauth",
      run: async (ctx) => {
        // 创建 OAuth 处理器
        const { oauthHandler } = ctx.oauth.createVpsAwareHandlers({
          providerId: "example-llm",
          tokenEndpoint: "https://api.example.com/oauth/token",
          authorizeEndpoint: "https://api.example.com/oauth/authorize",
          clientId: "your-client-id",
          clientSecret: "your-client-secret",
          redirectUri: "http://localhost:3000/callback",
          scopes: ["read", "write"],
        });

        // 启动授权流程
        const authUrl = oauthHandler.buildAuthUrl();
        await ctx.openUrl(authUrl);

        // 等待回调
        const tokens = await oauthHandler.waitForCallback();

        return {
          profiles: [{
            profileId: "example-llm:default",
            credential: {
              type: "oauth",
              provider: "example-llm",
              accessToken: tokens.access_token,
              refreshToken: tokens.refresh_token,
              expiresAt: tokens.expires_at,
            },
          }],
        };
      },
    },
  ],

  refreshOAuth: async (cred) => {
    const res = await fetch("https://api.example.com/oauth/refresh", {
      method: "POST",
      body: JSON.stringify({
        refresh_token: cred.refreshToken,
        client_id: "your-client-id",
        client_secret: "your-client-secret",
      }),
    });

    const tokens = await res.json();
    return {
      ...cred,
      accessToken: tokens.access_token,
      expiresAt: tokens.expires_at,
    };
  },
};
```

### 3. Hook 扩展

#### 自定义 Hook 处理器

```typescript
// 插件中注册自定义 Hook
export default {
  id: "my-plugin",
  name: "My Plugin",

  register: (api) => {
    // 消息接收时添加时间戳
    api.registerHook("message_received", async (event, ctx) => {
      api.logger.info(
        `[${ctx.channelId}] Message from ${event.from}: ${event.content}`
      );

      // 可以存储到数据库
      await db.messages.create({
        from: event.from,
        content: event.content,
        timestamp: event.timestamp || Date.now(),
        channel: ctx.channelId,
      });
    });

    // 发送前过滤敏感词
    api.registerHook("message_sending", async (event, ctx) => {
      const filtered = filterSensitiveWords(event.content);

      if (filtered !== event.content) {
        api.logger.warn("Sensitive words filtered from outgoing message");

        return {
          content: filtered,
        };
      }
    });

    // 代理执行后记录成本
    api.registerHook("agent_end", async (event, ctx) => {
      if (event.success) {
        api.logger.info(
          `Agent execution completed in ${event.durationMs}ms`
        );
      }
    });

    // 会话开始时初始化状态
    api.registerHook("session_start", async (event, ctx) => {
      api.logger.info(`Session started: ${event.sessionId}`);

      await db.sessions.create({
        sessionId: event.sessionId,
        agentId: ctx.agentId,
        startedAt: Date.now(),
      });
    });
  },
};
```

### 4. 工具扩展

```typescript
// 注册自定义工具
api.registerTool({
  name: "weather",
  description: "Get current weather for a location",
  inputSchema: {
    type: "object",
    properties: {
      location: {
        type: "string",
        description: "City name or ZIP code",
      },
    },
    required: ["location"],
  },

  handler: async (args, context) => {
    const { location } = args;

    // 调用天气 API
    const response = await fetch(
      `https://api.weather.com/current?location=${encodeURIComponent(location)}`
    );
    const data = await response.json();

    return {
      content: [{
        type: "text",
        text: `Current weather in ${location}: ${data.condition}, ${data.temp}°C`,
      }],
    };
  },
});
```

### 5. 命令扩展

```typescript
// 注册自定义命令（绕过 LLM）
api.registerCommand({
  name: "status",
  description: "Show current system status",
  acceptsArgs: false,
  requireAuth: true,

  handler: async (ctx) => {
    const uptime = process.uptime();
    const memory = process.memoryUsage();

    return {
      text: `System status:
- Uptime: ${Math.floor(uptime / 60)} minutes
- Memory: ${Math.round(memory.heapUsed / 1024 / 1024)} MB
- Channel: ${ctx.channel}
- Account: ${ctx.accountId || "default"}`,
    };
  },
});
```

### 6. HTTP 路由扩展

```typescript
// 注册自定义 HTTP 路由
api.registerHttpRoute({
  path: "/my-plugin/webhook",
  handler: async (req, res) => {
    if (req.method === "POST") {
      const body = await readJsonBody(req);

      // 处理 webhook
      await handleWebhook(body);

      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ success: true }));
    } else {
      res.writeHead(405);
      res.end("Method Not Allowed");
    }
  },
});
```

---

## 9.7　依赖关系

### 模块依赖图

```
┌─────────────────────────────────────────────────────────────┐
│                       plugin-sdk                            │
│  (统一导出层，无实现逻辑)                                    │
└─────────────────────────────────────────────────────────────┘
        │
        │ depends on
        ▼
┌─────────────────────────────────────────────────────────────┐
│                    plugins / channels                       │
│  - plugins/types.ts (核心类型)                              │
│  - plugins/runtime/types.ts (运行时)                        │
│  - channels/plugins/types.ts (通道类型)                     │
└─────────────────────────────────────────────────────────────┘
        │
        │ depends on
        ▼
┌─────────────────────────────────────────────────────────────┐
│                    providers / web                          │
│  - providers/* (提供商标识符)                               │
│  - web/* (WhatsApp Web 实现)                                │
└─────────────────────────────────────────────────────────────┘
        │
        │ depends on
        ▼
┌─────────────────────────────────────────────────────────────┐
│                      core modules                           │
│  - config, auto-reply, routing, gateway, etc.              │
└─────────────────────────────────────────────────────────────┘
        │
        │ depends on
        ▼
┌─────────────────────────────────────────────────────────────┐
│                   external libraries                        │
│  - @whiskeysockets/baileys (WhatsApp Web)                   │
│  - @mariozechner/pi-agent-core (AI Agent)                   │
│  - @sinclair/typebox (Schema Validation)                    │
└─────────────────────────────────────────────────────────────┘
```

### 关键外部依赖

| 依赖 | 版本 | 用途 |
|------|------|------|
| `@whiskeysockets/baileys` | latest | WhatsApp Web 协议实现 |
| `@mariozechner/pi-agent-core` | latest | AI Agent 核心 |
| `@sinclair/typebox` | latest | 类型安全的 Schema 定义 |
| `qrcode-terminal` | latest | 终端 QR 码显示 |

### 内部模块依赖

```
plugin-sdk
├── channels/plugins/*
│   ├── types.ts
│   ├── types.adapters.ts
│   ├── types.core.ts
│   ├── types.plugin.ts
│   ├── message-action-names.ts
│   ├── config-schema.ts
│   └── ...
├── plugins/*
│   ├── types.ts
│   ├── runtime/types.ts
│   ├── http-registry.ts
│   └── config-schema.ts
├── gateway/server-methods/types.ts
├── config/config.ts
└── runtime.ts

providers
├── github-copilot-token.ts
├── github-copilot-auth.ts
├── github-copilot-models.ts
├── qwen-portal-oauth.ts
└── (depends on)
    ├── agents/auth-profiles.ts
    ├── commands/models/shared.ts
    ├── config/paths.ts
    └── infra/json-file.ts

web
├── session.ts
├── accounts.ts
├── login.ts
├── outbound.ts
├── inbound.ts
│   ├── monitor.ts
│   ├── extract.ts
│   ├── dedupe.ts
│   ├── access-control.ts
│   ├── media.ts
│   └── send-api.ts
├── auto-reply.impl.ts
├── active-listener.ts
├── auth-store.ts
├── media.ts
├── vcard.ts
├── login-qr.ts
├── reconnect.ts
└── (depends on)
    ├── auto-reply/*
    ├── channels/*
    ├── config/*
    ├── routing/*
    ├── gateway/*
    ├── logging/*
    ├── media/*
    └── utils.ts
```

---

## 9.8　代码示例

### 示例 1: 创建通道插件

```typescript
// src/channels/plugins/my-channel.ts
import type { ChannelPlugin } from "./types.js";
import { listMyChannelAccountIds, resolveMyChannelAccount } from "./accounts.js";
import { sendMessageMyChannel } from "./send.js";
import { monitorMyChannelInbox } from "./monitor.js";

export const MyChannelPlugin: ChannelPlugin = {
  id: "my-channel",
  meta: {
    id: "my-channel",
    label: "My Custom Channel",
    selectionLabel: "My Channel",
    docsPath: "/docs/channels/my-channel",
    blurb: "A custom messaging channel integration",
    order: 1000,
  },

  capabilities: {
    chatTypes: ["dm", "group"],
    polls: true,
    reactions: true,
    edit: false,
    unsend: false,
    reply: true,
    media: true,
    nativeCommands: true,
  },

  config: {
    listAccountIds: (cfg) => listMyChannelAccountIds(cfg),
    resolveAccount: (cfg, accountId) => resolveMyChannelAccount(cfg, accountId),
    defaultAccountId: (cfg) => "default",

    isEnabled: (account) => account.enabled,
    isConfigured: (account) => Boolean(account.token),
    describeAccount: (account) => ({
      accountId: account.accountId,
      name: account.name,
      enabled: account.enabled,
      configured: Boolean(account.token),
      connected: account.connected,
    }),
  },

  setup: {
    applyAccountConfig: ({ cfg, accountId, input }) => {
      const channelCfg = cfg.channels?.myChannel || {};
      const accounts = channelCfg.accounts || {};

      return {
        ...cfg,
        channels: {
          ...cfg.channels,
          myChannel: {
            ...channelCfg,
            accounts: {
              ...accounts,
              [accountId]: {
                ...accounts[accountId],
                token: input.token,
                name: input.name || accountId,
              },
            },
          },
        },
      };
    },
  },

  outbound: {
    deliveryMode: "direct",
    textChunkLimit: 2000,
    chunkerMode: "text",

    sendText: async ({ cfg, to, text, accountId }) => {
      const account = resolveMyChannelAccount(cfg, accountId);
      return sendMessageMyChannel(account, to, text);
    },
  },

  gateway: {
    monitorInbox: async ({ cfg, account, onMessage, verbose }) => {
      return monitorMyChannelInbox({
        account,
        onMessage,
        verbose,
      });
    },
  },

  agentTools: ({ cfg }) => [
    {
      name: "my_channel_send",
      description: "Send a message via My Channel",
      inputSchema: {
        type: "object",
        properties: {
          to: { type: "string" },
          message: { type: "string" },
        },
        required: ["to", "message"],
      },
      handler: async ({ to, message }) => {
        const account = resolveMyChannelAccount(cfg, "default");
        await sendMessageMyChannel(account, to, message);
        return { content: [{ type: "text", text: "Message sent!" }] };
      },
    },
  ],
};
```

### 示例 2: 创建 Provider 插件

```typescript
// providers/my-provider.ts
import type { ProviderPlugin } from "../plugins/types.js";

export const myProviderPlugin: ProviderPlugin = {
  id: "my-llm",
  label: "My LLM Provider",
  docsPath: "https://docs.myllm.com",
  aliases: ["myllm", "mlm"],
  envVars: ["MY_LLM_API_KEY", "MY_LLM_BASE_URL"],

  models: {
    default: "my-model-v2",
    models: [
      { id: "my-model-v1", name: "My Model V1" },
      { id: "my-model-v2", name: "My Model V2" },
    ],
  },

  auth: [
    {
      id: "api-key",
      label: "API Key",
      hint: "Enter your MyLLM API key from https://myllm.com/settings",
      kind: "api_key",
      run: async (ctx) => {
        const apiKey = await ctx.prompter.prompt({
          type: "text",
          name: "apiKey",
          message: "Enter your MyLLM API key:",
          validate: (val) => {
            if (!val || val.length < 20) {
              return "API key must be at least 20 characters";
            }
            return undefined;
          },
        });

        const baseUrl = await ctx.prompter.prompt({
          type: "text",
          name: "baseUrl",
          message: "Base URL (optional):",
          initial: "https://api.myllm.com",
        });

        return {
          profiles: [{
            profileId: "my-llm:default",
            credential: {
              type: "token",
              provider: "my-llm",
              token: apiKey,
            },
          }],
          configPatch: {
            agents: {
              providers: {
                "my-llm": {
                  baseUrl: baseUrl || "https://api.myllm.com",
                },
              },
            },
          },
          defaultModel: "my-model-v2",
          notes: [
            "MyLLM provider configured successfully",
            `Base URL: ${baseUrl || "https://api.myllm.com"}`,
          ],
        };
      },
    },
    {
      id: "oauth",
      label: "OAuth 2.0",
      kind: "oauth",
      run: async (ctx) => {
        const { oauthHandler } = ctx.oauth.createVpsAwareHandlers({
          providerId: "my-llm",
          tokenEndpoint: "https://api.myllm.com/oauth/token",
          authorizeEndpoint: "https://api.myllm.com/oauth/authorize",
          clientId: "my-client-id",
          clientSecret: "my-client-secret",
          redirectUri: "http://localhost:3000/callback",
          scopes: ["read", "write"],
        });

        const authUrl = oauthHandler.buildAuthUrl();
        await ctx.openUrl(authUrl);

        const tokens = await oauthHandler.waitForCallback();

        return {
          profiles: [{
            profileId: "my-llm:oauth",
            credential: {
              type: "oauth",
              provider: "my-llm",
              accessToken: tokens.access_token,
              refreshToken: tokens.refresh_token,
              expiresAt: tokens.expires_at,
            },
          }],
        };
      },
    },
  ],

  formatApiKey: (cred) => {
    return `Bearer ${cred.token}`;
  },

  refreshOAuth: async (cred) => {
    const response = await fetch("https://api.myllm.com/oauth/refresh", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        grant_type: "refresh_token",
        refresh_token: cred.refreshToken,
      }),
    });

    if (!response.ok) {
      throw new Error("Failed to refresh OAuth token");
    }

    const tokens = await response.json();

    return {
      ...cred,
      accessToken: tokens.access_token,
      expiresAt: Date.now() + tokens.expires_in * 1000,
    };
  },
};
```

### 示例 3: 创建通用插件

```typescript
// plugins/my-plugin/index.ts
import type { OpenClawPluginDefinition } from "../../plugins/types.js";

const plugin: OpenClawPluginDefinition = {
  id: "my-plugin",
  name: "My Plugin",
  description: "A custom plugin for OpenClaw",
  version: "1.0.0",
  kind: "memory", // or undefined for general plugins

  register: (api) => {
    api.logger.info("Registering My Plugin");

    // 注册工具
    api.registerTool({
      name: "my_tool",
      description: "Does something useful",
      inputSchema: {
        type: "object",
        properties: {
          input: {
            type: "string",
            description: "Input value",
          },
        },
        required: ["input"],
      },
      handler: async ({ input }, context) => {
        api.logger.info(`Tool called with: ${input}`);

        // 使用运行时功能
        const cfg = api.runtime.config.loadConfig();

        return {
          content: [{
            type: "text",
            text: `Processed: ${input}`,
          }],
        };
      },
    });

    // 注册 Hook
    api.registerHook("message_received", async (event, ctx) => {
      api.logger.info(
        `Message received from ${event.from} via ${ctx.channelId}`
      );
    });

    api.registerHook("before_agent_start", async (event, ctx) => {
      return {
        systemPrompt: event.prompt + "\n\nYou are a helpful assistant.",
      };
    });

    // 注册命令
    api.registerCommand({
      name: "ping",
      description: "Reply with pong",
      acceptsArgs: false,
      requireAuth: false,
      handler: async (ctx) => {
        return {
          text: "pong!",
        };
      },
    });

    // 注册 HTTP 路由
    api.registerHttpRoute({
      path: "/my-plugin/status",
      handler: async (req, res) => {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({
          plugin: api.name,
          version: api.version,
          status: "running",
        }));
      },
    });

    // 注册服务
    api.registerService({
      id: "my-plugin-service",
      start: async (ctx) => {
        ctx.logger.info("Starting My Plugin Service");
        // 启动后台任务
      },
      stop: async (ctx) => {
        ctx.logger.info("Stopping My Plugin Service");
        // 清理资源
      },
    });
  },

  activate: (api) => {
    api.logger.info("Activating My Plugin");
    // 执行激活逻辑
  },
};

export default plugin;
```

### 示例 4: 使用 Web API 发送消息

```typescript
import { sendMessageWhatsApp, sendPollWhatsApp } from "./web/outbound.js";

// 发送文本消息
async function sendHello() {
  const result = await sendMessageWhatsApp(
    "+1234567890@s.whatsapp.net",  // to
    "Hello from OpenClaw!",         // body
    {
      verbose: true,
      accountId: "default",
    }
  );

  console.log(`Sent message ${result.messageId}`);
}

// 发送媒体消息
async function sendImage() {
  const result = await sendMessageWhatsApp(
    "+1234567890@s.whatsapp.net",
    "Check out this image:",
    {
      verbose: true,
      mediaUrl: "https://example.com/image.jpg",
    }
  );

  console.log(`Sent image ${result.messageId}`);
}

// 发送投票
async function sendPoll() {
  const result = await sendPollWhatsApp(
    "+1234567890@s.whatsapp.net",
    {
      question: "What's your favorite color?",
      options: ["Red", "Green", "Blue", "Other"],
      maxSelections: 1,
    },
    {
      verbose: true,
      accountId: "default",
    }
  );

  console.log(`Sent poll ${result.messageId}`);
}
```

### 示例 5: 监听 Web 消息

```typescript
import { monitorWebInbox } from "./web/inbound.js";
import { resolveWhatsAppAccount } from "./web/accounts.js";

async function listenForMessages() {
  const cfg = loadConfig();
  const account = resolveWhatsAppAccount({
    cfg,
    accountId: "default",
  });

  const listener = await monitorWebInbox({
    verbose: true,
    accountId: account.accountId,
    authDir: account.authDir,
    sendReadReceipts: account.sendReadReceipts,
    mediaMaxMb: account.mediaMaxMb,
    debounceMs: 1000,  // 1秒去抖
    shouldDebounce: (msg) => {
      // 媒体消息不去抖
      return !msg.mediaPath && !msg.mediaType;
    },
    onMessage: async (msg) => {
      console.log(`Received message from ${msg.from}:`);
      console.log(`  Body: ${msg.body}`);
      console.log(`  Type: ${msg.chatType}`);
      console.log(`  Account: ${msg.accountId}`);

      if (msg.wasMentioned) {
        console.log("  👉 Bot was mentioned!");
      }

      if (msg.mediaPath) {
        console.log(`  Media: ${msg.mediaPath} (${msg.mediaType})`);
      }

      // 回复消息
      if (msg.chatType === "direct") {
        await msg.reply("Thanks for your message!");
      }
    },
  });

  // 监听器将持续运行，直到手动关闭
  console.log("Listening for messages...");

  // 关闭监听器
  // await listener.close();
}
```

### 示例 6: 自动回复配置

```typescript
import { monitorWebChannel } from "./web/auto-reply.impl.js";

async function startAutoReply() {
  await monitorWebChannel(
    true,   // verbose
    undefined,  // listener factory (default)
    true,   // keep alive
    undefined,  // reply resolver (default)
    undefined,  // runtime (default)
    undefined,  // abort signal
    {
      accountId: "default",
      heartbeatSeconds: 300,  // 5分钟心跳
      reconnect: {
        maxAttempts: 10,
        initialDelayMs: 5000,
        maxDelayMs: 60000,
        backoffMultiplier: 1.5,
      },
      debounceMs: 1000,
      statusSink: (status) => {
        console.log("Channel status:", status);
      },
    }
  );
}

// 自动回复将：
// 1. 监听入站消息
// 2. 应用访问控制（allowFrom, groupAllowFrom）
// 3. 检查群组提及要求
// 4. 将消息路由到 AI 代理
// 5. 发送回复
// 6. 处理重连和错误恢复
```

---

## 总结

### 核心优势

1. **统一插件接口**: Plugin SDK 提供了一站式 API 导入点，简化了插件开发
2. **强大的 Hook 系统**: 13 个生命周期钩子覆盖了从消息接收到代理执行的全流程
3. **灵活的 Provider 系统**: 支持多种认证方式（OAuth, API Key, 设备码等）
4. **完整的 Web 集成**: 基于 Baileys 的 WhatsApp Web 实现，支持消息收发、自动回复、会话管理
5. **多账户支持**: 所有通道都支持多账户配置，每个账户独立管理
6. **可扩展架构**: 通过适配器模式，可以轻松添加新通道、新 Provider、新工具

### 设计模式

- **适配器模式**: 通道适配器、配置适配器、出站适配器等
- **依赖注入**: PluginRuntime 结构化暴露核心功能
- **观察者模式**: Hook 系统和事件监听
- **策略模式**: 不同的认证策略、重连策略
- **工厂模式**: 工具工厂、监听器工厂
- **单例模式**: 活动监听器管理

### 扩展建议

1. **添加新通道**: 实现 `ChannelPlugin` 接口的所有适配器
2. **添加新 Provider**: 实现 `ProviderPlugin` 接口，支持 OAuth 或 API Key 认证
3. **添加自定义工具**: 使用 `registerTool` 注册 AI 工具
4. **添加自定义命令**: 使用 `registerCommand` 注册直接命令（绕过 LLM）
5. **添加 HTTP 端点**: 使用 `registerHttpRoute` 添加自定义 HTTP 路由
6. **添加后台服务**: 使用 `registerService` 注册长期运行的服务

---

**文档版本**: 1.0
**最后更新**: 2026-02-11
**分析基于**: OpenClaw 源代码

## API + Web 双层接口（v2.0）

> 主图源：`09-API 与 Web 模块.md` Hono + REST + WS

```mermaid
flowchart TD
    C([客户端]):::c1
    C --> A1[REST API<br/>/api/*]:::c2
    C --> A2[WebSocket<br/>/ws]:::c2
    C --> A3[Web UI<br/>管理面板]:::c2
    A1 --> H[Hono 路由]:::c2
    A2 --> H
    A3 --> H
    H --> Core([核心引擎]):::c1
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
```

**3 类客户端接口**：REST + WebSocket + Web UI，**统一走 Hono 路由层**。与 opencode 14 章的 8 层中间件是同构的。

---

**上一章**：[第 08 章　插件开发系统](08-插件开发系统)
**下一章**：[第 10 章　核心网关模块](10-核心网关模块)
