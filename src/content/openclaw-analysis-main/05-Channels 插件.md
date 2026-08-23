# 第 05 章　Channels 插件

> **短标题**：Channels 插件
> **本部分**：第二部分：核心系统
> **来源**：[_inbox/openclaw-analysis-main/openclaw-channels-plugins-ANALYSIS.md](https://github.com/yourusername/openclaw)
> **版本**：基于 OpenClaw 2,664 个 TS 文件的源码分析 · **许可**：MIT（[OpenClaw](https://github.com/yourusername/openclaw)）
> **阅读时间**：约 5-7 分钟

> 生成时间: 2026-02-11
> 模块路径: `src/channels/`
> 文件数量: 50+ TypeScript 文件

---

## 5.1　目录

1. [模块概述](#模块概述)
2. [核心架构](#核心架构)
3. [插件系统](#插件系统)
4. [适配器接口](#适配器接口)
5. [消息渠道](#消息渠道)
6. [Directory 服务](#directory-服务)
7. [Outbound 交付](#outbound-交付)
8. [安全策略](#安全策略)

---

## 5.2　模块概述

**Channels** 模块是 OpenClaw 的多渠道消息集成系统，提供：

- **多平台支持**: Discord、Telegram、WhatsApp、Signal、Slack、iMessage
- **插件化架构**: 每个渠道作为独立插件实现
- **统一接口**: 所有渠道共享相同的适配器接口
- **双向通信**: 支持入站消息和出站交付
- **目录服务**: 联系人、群组、渠道的查询
- **安全策略**: DM 策略、提及检测、权限控制
- **登录/登出**: QR 码登录、OAuth、令牌管理

### 技术栈

- **Discord**: discord.js
- **Telegram**: telegraf.js
- **WhatsApp**: @open-wa/wa-automate
- **Signal**: signal-cli
- **Slack**: @slack/web-api
- **iMessage**: applescript / Shortcuts

---

## 5.3　核心架构

```
┌─────────────────────────────────────────────────────────────────┐
│                    Channel Plugin System                        │
├─────────────────────────────────────────────────────────────────┤
│  Plugin Catalog Layer                                            │
│  ├─ Discovery (Bundled → Global → Workspace → Config)          │
│  ├─ External Catalogs (plugins.json, catalog.json)             │
│  └─ Priority Resolution (higher priority overrides lower)      │
├─────────────────────────────────────────────────────────────────┤
│  Plugin Registry                                                 │
│  ├─ ChannelPlugin (unified interface)                          │
│  ├─ Adapters (config, outbound, gateway, directory, etc.)      │
│  └─ Channel Meta (label, docs, capabilities, etc.)            │
├─────────────────────────────────────────────────────────────────┤
│  Adapter Interfaces                                              │
│  ├─ ConfigAdapter (account management)                         │
│  ├─ OutboundAdapter (send text, media, polls)                  │
│  ├─ GatewayAdapter (start/stop, login/logout)                  │
│  ├─ DirectoryAdapter (list peers, groups, members)            │
│  ├─ ResolverAdapter (resolve targets to IDs)                  │
│  ├─ StatusAdapter (probe, audit, snapshot)                    │
│  ├─ SecurityAdapter (DM policy, warnings)                     │
│  └─ MessageActionAdapter (buttons, cards, actions)            │
├─────────────────────────────────────────────────────────────────┤
│  Supported Channels                                             │
│  ├─ discord   (discord.js, bot tokens)                        │
│  ├─ telegram  (telegraf, bot tokens)                          │
│  ├─ whatsapp  (open-wa/wa-automate, qr login)                 │
│  ├─ signal    (signal-cli, phone number linked)               │
│  ├─ slack     (slack/web-api, oauth)                          │
│  └─ imessage  (applescript/shortcuts, local)                  │
├─────────────────────────────────────────────────────────────────┤
│  Core Components                                                 │
│  ├─ Registry (channel registration, lookup)                   │
│  ├─ Targets (to field resolution)                             │
│  ├─ Chat Type (dm, group, channel, thread)                    │
│  ├─ Logging (channel-specific log sinks)                     │
│  └─ Conversation Labels                                       │
└─────────────────────────────────────────────────────────────────┘
```

---

## 5.4　插件系统

### 插件发现: `catalog.ts`

```typescript
type ChannelPluginCatalogEntry = {
  id: string;           // "discord", "telegram", etc.
  meta: ChannelMeta;    // Label, docs, capabilities, etc.
  install: {
    npmSpec: string;    // "@openclaw/channel-discord"
    localPath?: string; // Relative to workspace
    defaultChoice?: "npm" | "local";
  };
};

// 发现来源优先级
const ORIGIN_PRIORITY: Record<PluginOrigin, number> = {
  config: 0,        // config.plugins.loadPaths
  workspace: 1,     // workspaceDir/plugins/
  global: 2,        // npm install -g
  bundled: 3,       // ~/.openclaw/plugins/
};

function listChannelPluginCatalogEntries({ workspaceDir, catalogPaths })
  ↓
// 1. 发现插件
const discovery = discoverOpenClawPlugins({ workspaceDir });

// 2. 处理本地插件
for (const candidate of discovery.candidates) {
  const entry = buildCatalogEntry(candidate);
  const priority = ORIGIN_PRIORITY[candidate.origin];
  resolved.set(entry.id, { entry, priority });
}

// 3. 加载外部目录
const externalCatalogs = loadExternalCatalogEntries({ catalogPaths });
// → ~/.config/openclaw/plugins/catalog.json
// → ~/.config/openclaw/mpm/catalog.json

// 4. 按优先级和排序
return Array.from(resolved.values())
  .toSorted((a, b) => {
    const orderA = a.meta.order ?? 999;
    const orderB = b.meta.order ?? 999;
    return orderA - orderB || a.meta.label.localeCompare(b.meta.label);
  });
```

### 外部目录格式

```json
// ~/.config/openclaw/plugins/catalog.json
{
  "entries": [
    {
      "name": "@openclaw/channel-discord",
      "version": "1.0.0",
      "openclaw": {
        "channel": {
          "id": "discord",
          "label": "Discord",
          "selectionLabel": "Discord",
          "blurb": "Connect your Discord bot to receive and send messages.",
          "docsPath": "/channels/discord",
          "order": 10,
          "aliases": ["dc"]
        }
      }
    }
  ]
}
```

### UI 目录

```typescript
type ChannelUiCatalog = {
  entries: Array<{
    id: string;
    label: string;
    detailLabel: string;
    systemImage?: string;
  }>;
  order: string[];
  labels: Record<string, string>;
  detailLabels: Record<string, string>;
  systemImages: Record<string, string>;
  byId: Record<string, ChannelUiMetaEntry>;
};

// 用于 CLI 选择器和配置向导
```

---

## 5.5　适配器接口

### Config 适配器

```typescript
type ChannelConfigAdapter<ResolvedAccount> = {
  // 账户管理
  listAccountIds: (cfg) => string[];
  resolveAccount: (cfg, accountId?) => ResolvedAccount;
  defaultAccountId?: (cfg) => string;
  setAccountEnabled?: (cfg, accountId, enabled) => OpenClawConfig;
  deleteAccount?: (cfg, accountId) => OpenClawConfig;

## Channels 插件契约 4 接口（v2.0）

> 主图源：`05-Channels 插件.md` ChannelPlugin 接口

```mermaid
flowchart LR
    Plugin[ChannelPlugin]:::c5
    Plugin --> Cfg[config 字段]:::c2
    Plugin --> Acc[resolveAccount]:::c2
    Plugin --> Def[defaultAccountId]:::c2
    Plugin --> Set[setAccountEnabled]:::c2
    classDef c5 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
```

**ChannelPlugin 4 接口：config + resolveAccount + defaultAccountId + setAccountEnabled**。新渠道只需实现这 4 个 TypeScript 接口。

  // 状态查询
  isEnabled?: (account, cfg) => boolean;
  disabledReason?: (account, cfg) => string;
  isConfigured?: (account, cfg) => boolean | Promise<boolean>;
  unconfiguredReason?: (account, cfg) => string;
  describeAccount?: (account, cfg) => ChannelAccountSnapshot;

  // allowFrom 管理
  resolveAllowFrom?: (cfg, accountId?) => string[];
  formatAllowFrom?: (cfg, accountId, allowFrom) => string[];
};
```

### Outbound 适配器

```typescript
type ChannelOutboundAdapter = {
  deliveryMode: "direct" | "gateway" | "hybrid";

  chunker?: (text, limit) => string[];
  chunkerMode?: "text" | "markdown";
  textChunkLimit?: number;
  pollMaxOptions?: number;

  resolveTarget?: (cfg, to, allowFrom, accountId, mode) => {
    ok: true; to: string
  } | {
    ok: false; error: Error
  };

  sendPayload?: (ctx) => Promise<OutboundDeliveryResult>;
  sendText?: (ctx) => Promise<OutboundDeliveryResult>;
  sendMedia?: (ctx) => Promise<OutboundDeliveryResult>;
  sendPoll?: (ctx) => Promise<ChannelPollResult>;
};
```

### Gateway 适配器

```typescript
type ChannelGatewayAdapter<ResolvedAccount> = {
  startAccount?: (ctx) => Promise<unknown>;
  stopAccount?: (ctx) => Promise<void>;

  // QR 码登录
  loginWithQrStart?: ({ accountId?, force?, timeoutMs }) => Promise<{
    qrDataUrl?: string;
    message: string;
  }>;

  loginWithQrWait?: ({ accountId?, timeoutMs }) => Promise<{
    connected: boolean;
    message: string;
  }>;

  logoutAccount?: (ctx) => Promise<{
    cleared: boolean;
    loggedOut?: boolean;
  }>;
};
```

### Directory 适配器

```typescript
type ChannelDirectoryAdapter = {
  // 查询自己的信息
  self?: (cfg, accountId?, runtime) => Promise<ChannelDirectoryEntry | null>;

  // 列出联系人
  listPeers?: (cfg, accountId?, query?, limit?, runtime) => Promise<ChannelDirectoryEntry[]>;
  listPeersLive?: (cfg, accountId?, query?, limit?, runtime) => Promise<ChannelDirectoryEntry[]>;

  // 列出群组
  listGroups?: (cfg, accountId?, query?, limit?, runtime) => Promise<ChannelDirectoryEntry[]>;
  listGroupsLive?: (cfg, accountId?, query?, limit?, runtime) => Promise<ChannelDirectoryEntry[]>;

  // 列出群组成员
  listGroupMembers?: (cfg, accountId?, groupId, limit?, runtime) => Promise<ChannelDirectoryEntry[]>;
};
```

---

## 5.6　消息渠道

### Discord

```typescript
// onboarding/discord.ts

discordOnboardingAdapter: ChannelOnboardingAdapter = {
  channel: "discord",
  getStatus: async ({ cfg }) => {
    const configured = listDiscordAccountIds(cfg).some((accountId) =>
      Boolean(resolveDiscordAccount({ cfg, accountId }).token)
    );
    return {
      channel: "discord",
      configured,
      statusLines: [`Discord: ${configured ? "configured" : "needs token"}`],
      selectionHint: configured ? "configured" : "needs token",
      quickstartScore: configured ? 2 : 1,
    };
  },

  configure: async ({ cfg, prompter, accountOverrides, shouldPromptAccountIds }) => {
    // 1. 解析 accountId
    let discordAccountId = resolveDefaultDiscordAccountId(cfg);

    // 2. 配置 bot token
    const token = await promptDiscordToken({ prompter, keepEnv, existingToken });

    // 3. 配置群组访问
    const accessConfig = await promptChannelAccessConfig({
      prompter,
      label: "Discord channels",
      currentPolicy: groupPolicy,
      currentEntries,
      placeholder: "My Server/#general, guildId/channelId, #support",
    });

    // 4. 解析渠道 ID
    const resolved = await resolveDiscordChannelAllowlist({
      token,
      entries: accessConfig.entries,
    });
    // → [{ input: "My Server/#general", resolved: true, guildId: "123", channelId: "456" }]

    // 5. 更新配置
    next = setDiscordGroupPolicy(next, discordAccountId, accessConfig.policy);
    next = setDiscordGuildChannelAllowlist(next, discordAccountId, allowlistEntries);

    return { cfg: next, accountId: discordAccountId };
  },

  dmPolicy: {
    label: "Discord",
    channel: "discord",
    policyKey: "channels.discord.dm.policy",
    allowFromKey: "channels.discord.dm.allowFrom",
    getCurrent: (cfg) => cfg.channels?.discord?.dm?.policy ?? "pairing",
    setPolicy: (cfg, policy) => setDiscordDmPolicy(cfg, policy),
    promptAllowFrom: promptDiscordAllowFrom,
  },

  disable: (cfg) => ({
    ...cfg,
    channels: {
      ...cfg.channels,
      discord: { ...cfg.channels?.discord, enabled: false },
    },
  }),
};
```

### 配置结构

```typescript
// config/types.discord.ts
type DiscordConfig = {
  enabled?: boolean;
  token?: string;
  dm?: {
    enabled?: boolean;
    policy?: DmPolicy;
    allowFrom?: string[];
  };
  groupPolicy?: GroupPolicy;
  guilds?: Record<string, DiscordGuildEntry>;
  accounts?: Record<string, DiscordAccountEntry>;
};

type DiscordGuildEntry = {
  allow?: boolean;
  channels?: Record<string, { allow?: boolean }>;
};

type DiscordAccountEntry = {
  enabled?: boolean;
  token?: string;
  groupPolicy?: GroupPolicy;
  guilds?: Record<string, DiscordGuildEntry>;
};
```

### 其他渠道

| 渠道 | 插件包 | 认证方式 | 主要特性 |
|------|--------|----------|----------|
| **Telegram** | `@openclaw/channel-telegram` | Bot Token | 按钮、内联键盘 |
| **WhatsApp** | `@openclaw/channel-whatsapp` | QR 登录 | 媒体、群组、状态 |
| **Signal** | `@openclaw/channel-signal` | signal-cli | 隐私、群组、反应 |
| **Slack** | `@openclaw/channel-slack` | OAuth | 工作区集成、线程 |
| **iMessage** | `@openclaw/channel-imessage` | AppleScript/Shortcuts | 本地、Mac 专用 |

---

## 5.7　关键文件索引

### 核心文件

| 文件 | 作用 |
|------|------|
| `plugins/catalog.ts` | 插件目录管理 |
| `plugins/types.ts` | 类型导出 |
| `plugins/types.adapters.ts` | 适配器类型定义 |
| `plugins/types.core.ts` | 核心类型定义 |
| `plugins/types.plugin.ts` | 插件类型定义 |

### Onboarding

| 文件 | 作用 |
|------|------|
| `plugins/onboarding/discord.ts` | Discord 配置向导 |
| `plugins/onboarding/telegram.ts` | Telegram 配置向导 |
| `plugins/onboarding/whatsapp.ts` | WhatsApp 配置向导 |
| `plugins/onboarding/signal.ts` | Signal 配置向导 |
| `plugins/onboarding/slack.ts` | Slack 配置向导 |
| `plugins/onboarding/imessage.ts` | iMessage 配置向导 |
| `plugins/onboarding/helpers.ts` | 通用帮助函数 |
| `plugins/onboarding/channel-access.ts` | 渠道访问配置 |

### Actions

| 文件 | 作用 |
|------|------|
| `plugins/actions/discord.ts` | Discord 消息操作 |
| `plugins/actions/telegram.ts` | Telegram 消息操作 |
| `plugins/actions/signal.ts` | Signal 消息操作 |

### Outbound

| 文件 | 作用 |
|------|------|
| `plugins/outbound/load.ts` | 加载出站适配器 |
| `plugins/outbound/telegram.ts` | Telegram 出站 |
| `plugins/outbound/slack.ts` | Slack 出站 |
| `plugins/outbound/imessage.ts` | iMessage 出站 |
| `plugins/outbound/signal.ts` | Signal 出站 |

### Status

| 文件 | 作用 |
|------|------|
| `plugins/status.ts` | 状态适配器加载 |
| `plugins/status-issues/discord.ts` | Discord 状态问题 |
| `plugins/status-issues/telegram.ts` | Telegram 状态问题 |
| `plugins/status-issues/whatsapp.ts` | WhatsApp 状态问题 |
| `plugins/status-issues/bluebubbles.ts` | BlueBubbles 状态问题 |

---

## 总结

Channels 模块是 OpenClaw 的**多渠道消息集成系统**，具有以下特点：

### 优势

✅ **插件化**: 每个渠道独立插件，易于扩展
✅ **统一接口**: 所有渠道共享适配器接口
✅ **灵活配置**: 支持多账户、Profile、环境变量
✅ **安全策略**: DM 策略、allowlist、权限检查
✅ **目录服务**: 联系人、群组查询统一接口
✅ **双向通信**: 入站消息 + 出站交付

### 潜在改进

⚠️ **依赖复杂**: 每个渠道需要不同的 SDK
⚠️ **API 限制**: 部分平台有速率限制
⚠️ **认证方式**: QR 登录需要用户交互

### 适用场景

- 跨平台 AI 机器人
- 多渠道消息同步
- 自动化通知系统
- 客户服务集成

---

**分析完成** 🎉

---

**上一章**：[第 04 章　渠道实现模块](04-渠道实现模块)
**下一章**：[第 06 章　40+ 通信渠道综合](06-40+ 通信渠道综合)
