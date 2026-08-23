# 第 07 章　Telegram 频道模块

> **短标题**：Telegram 专题
> **本部分**：第二部分：核心系统
> **来源**：[_inbox/openclaw-analysis-main/openclaw-telegram-channel-ANALYSIS.md](https://github.com/yourusername/openclaw)
> **版本**：基于 OpenClaw 2,664 个 TS 文件的源码分析 · **许可**：MIT（[OpenClaw](https://github.com/yourusername/openclaw)）
> **阅读时间**：约 5-7 分钟

> 生成时间: 2026-02-11
> 模块路径: `src/telegram/`
> 文件数量: 80+ TypeScript 文件

---

## 7.1　目录

1. [模块概述](#模块概述)
2. [核心架构](#核心架构)
3. [Grammy Bot 框架](#grammy-bot-框架)
4. [消息处理](#消息处理)
5. [消息上下文](#消息上下文)
6. [消息发送](#消息发送)
7. [账户管理](#账户管理)
8. [高级功能](#高级功能)

---

## 7.2　模块概述

**Telegram** 模块是 OpenClaw 的 Telegram Bot 渠道实现，提供：

- **Grammy 框架集成**: 基于 Grammy (Telegram Bot API framework)
- **消息处理**: 支持文本、媒体、回调查询、消息反应
- **顺序化处理**: 使用 `@grammyjs/runner` 进行消息顺序化
- **API 限流**: 使用 `@grammyjs/transformer-throttler` 控制请求速率
- **文本片段聚合**: 自动聚合分段文本消息
- **媒体分组**: 处理媒体组 (media group)
- **内联按钮**: 支持交互式按钮和回调查询
- **消息反应**: 表情符号反应支持
- **论坛主题**: 超级群组论坛主题支持
- **线程回复**: 原生消息线程支持
- **语音消息**: 语音气泡格式支持

### 技术栈

- **Bot 框架**: Grammy (grammy)
- **限流器**: @grammyjs/transformer-throttler
- **顺序化**: @grammyjs/runner
- **API**: Telegram Bot API (HTTP + Webhook)

---

## 7.3　核心架构

```
┌─────────────────────────────────────────────────────────────────┐
│                   Telegram Channel                             │
├─────────────────────────────────────────────────────────────────┤
│  Grammy Bot Layer                                                │
│  ├─ Bot (grammy)                                              │
│  ├─ sequentialize(getTelegramSequentialKey)                   │
│  ├─ apiThrottler()                                            │
│  ├─ middleware chain                                          │
│  └─ webhookCallback                                          │
├─────────────────────────────────────────────────────────────────┤
│  Message Processing                                             │
│  ├─ registerTelegramHandlers()                               │
│  ├─ createTelegramMessageProcessor()                          │
│  ├─ Media group aggregation                                  │
│  ├─ Text fragment aggregation                                 │
│  └─ Inbound debouncing                                      │
├─────────────────────────────────────────────────────────────────┤
│  Context Builder                                                │
│  ├─ buildTelegramMessageContext()                            │
│  ├─ MsgContext construction                                  │
│  ├─ Media resolution                                         │
│  ├─ History aggregation                                      │
│  └─ Thread/Topic handling                                    │
├─────────────────────────────────────────────────────────────────┤
│  Access Control                                                  │
│  ├─ isSenderAllowed()                                        │
│  ├─ DM policy (pairing, allowFrom)                            │
│  ├─ Group policy (allowFrom, requireMention)                  │
│  └─ Command gating                                           │
├─────────────────────────────────────────────────────────────────┤
│  Message Sending                                                 │
│  ├─ sendText() → text/markdown/html                           │
│  ├─ sendMedia() → photo/video/document/etc.                    │
│  ├─ sendPoll() → polls with buttons                            │
│  ├─ sendVoice() → voice bubble                                │
│  ├─ editMessage() → edit sent messages                         │
│  └─ setReaction() → emoji reactions                            │
├─────────────────────────────────────────────────────────────────┤
│  Features                                                       │
│  ├─ Inline buttons (callback_query handling)                  │
│  ├─ Model buttons (model selection)                            │
│  ├─ Sticker cache                                             │
│  ├─ Sent message cache                                       │
│  ├─ Update offset store                                      │
│  └─ Network error retry                                       │
├─────────────────────────────────────────────────────────────────┤
│  Webhook Support                                                 │
│  ├─ express webhook handler                                   │
│  ├─ path verification                                         │
│  └─ update deduplication                                     │
└─────────────────────────────────────────────────────────────────┘
```

---

## 7.4　Grammy Bot 框架

### Bot 创建: `bot.ts`

```typescript
export function createTelegramBot(opts: TelegramBotOptions) {
  const cfg = opts.config ?? loadConfig();
  const account = resolveTelegramAccount({
    cfg,
    accountId: opts.accountId,
  });
  const telegramCfg = account.config;

  // 1. 解析 fetch 实现 (代理支持)
  const fetchImpl = resolveTelegramFetch(opts.proxyFetch, {
    network: telegramCfg.network,
  });

  // 2. 超时配置
  const timeoutSeconds = telegramCfg?.timeoutSeconds;

  // 3. 创建 Bot 实例
  const bot = new Bot(opts.token, {
    client: {
      fetch: fetchImpl,
      timeoutSeconds,
    },
  });

  // 4. 应用中间件
  bot.api.config.use(apiThrottler());
  bot.use(sequentialize(getTelegramSequentialKey));

  // 5. 错误处理
  bot.catch((err) => {
    runtime.error?.(danger(`telegram bot error: ${String(err)}`));
  });

  // 6. 注册处理器
  registerTelegramHandlers({
    cfg, accountId, bot, opts, runtime,
    mediaMaxBytes, telegramCfg, groupAllowFrom,
    resolveGroupPolicy, resolveTelegramGroupConfig,
    shouldSkipUpdate, processMessage, logger,
  });

  return bot;
}
```

### 顺序化 Key

```typescript
export function getTelegramSequentialKey(ctx: {
  chat?: { id?: number };
  me?: UserFromGetMe;
  message?: Message;
  update?: {
    message?: Message;
    edited_message?: Message;
    callback_query?: { message?: Message };
    message_reaction?: { chat?: { id?: number } };
  };
}): string {
  // 1. 处理反应更新
  if (ctx.update?.message_reaction?.chat?.id) {
    return `telegram:${ctx.update.message_reaction.chat.id}`;
  }

  // 2. 获取消息对象
  const msg = ctx.message ??
             ctx.update?.message ??
             ctx.update?.edited_message ??
             ctx.update?.callback_query?.message;

  const chatId = msg?.chat?.id;
  const rawText = msg?.text ?? msg?.caption;
  const botUsername = ctx.me?.username;

  // 3. 控制命令单独处理
  if (rawText && isControlCommandMessage(rawText, undefined, { botUsername })) {
    return typeof chatId === "number"
      ? `telegram:${chatId}:control`
      : "telegram:control";
  }

  // 4. 论坛主题
  const isGroup = msg?.chat?.type === "group" || msg?.chat?.type === "supergroup";
  const messageThreadId = msg?.message_thread_id;
  const isForum = msg?.chat?.is_forum;
  const threadId = isGroup
    ? resolveTelegramForumThreadId({ isForum, messageThreadId })
    : messageThreadId;

  if (typeof chatId === "number") {
    return threadId != null
      ? `telegram:${chatId}:topic:${threadId}`
      : `telegram:${chatId}`;
  }

  return "telegram:unknown";
}
```

---

## 7.5　消息处理

### 处理器注册: `bot-handlers.ts`

```typescript
export const registerTelegramHandlers = ({
  cfg, accountId, bot, opts, runtime,
  mediaMaxBytes, telegramCfg, groupAllowFrom,
  resolveGroupPolicy, resolveTelegramGroupConfig,
  shouldSkipUpdate, processMessage, logger,
}: RegisterTelegramHandlerParams) => {
  // 文本片段聚合配置
  const TEXT_FRAGMENT_START_THRESHOLD = 4000;
  const TEXT_FRAGMENT_MAX_GAP_MS = 1500;
  const TEXT_FRAGMENT_MAX_ID_GAP = 1;
  const TEXT_FRAGMENT_MAX_PARTS = 12;
  const TEXT_FRAGMENT_MAX_TOTAL_CHARS = 50000;

  // 媒体组缓冲
  const mediaGroupBuffer = new Map<string, MediaGroupEntry>();

  // 文本片段缓冲
  const textFragmentBuffer = new Map<string, TextFragmentEntry>();

  // 入站防抖
  const inboundDebouncer = createInboundDebouncer<TelegramDebounceEntry>({
    debounceMs,
    buildKey: (entry) => entry.debounceKey,
    shouldDebounce: (entry) => {
      // 媒体消息不防抖
      if (entry.allMedia.length > 0) return false;

      // 空消息不防抖
      const text = entry.msg.text ?? entry.msg.caption ?? "";
      if (!text.trim()) return false;

      // 控制命令不防抖
      return !hasControlCommand(text, cfg, { botUsername: entry.botUsername });
    },
    onFlush: async (entries) => {
      // 合并文本消息
      const combinedText = entries
        .map((entry) => entry.msg.text ?? entry.msg.caption ?? "")
        .filter(Boolean)
        .join("\n");

      // 创建合成消息
      const syntheticMessage: Message = {
        ...first.msg,
        text: combinedText,
        caption: undefined,
        caption_entities: undefined,
        entities: undefined,
        date: last.msg.date ?? first.msg.date,
      };

      await processMessage(
        { message: syntheticMessage, me: baseCtx.me, getFile },
        [],
        first.storeAllowFrom,
        { messageIdOverride },
      );
    },
  });

  // 注册消息处理器
  bot.on("message", async (ctx, next) => {
    // 跳过检查
    if (shouldSkipUpdate(ctx)) return;

    // 收集媒体
    const allMedia = await resolveMedia(ctx);

    // 添加到防抖队列
    inboundDebouncer.add({
      ctx,
      msg: ctx.message,
      allMedia,
      storeAllowFrom,
      debounceKey: ctx.chat?.id.toString(),
      botUsername: ctx.me.username,
    });
  });

  // 媒体组处理器
  bot.on(":media_group", async (ctx) => {
    // 聚合媒体组
    // ...
  });

  // 编辑消息处理器
  bot.on("edited_message", async (ctx) => {
    // 处理编辑
    // ...
  });

  // 回调查询处理器
  bot.on("callback_query", async (ctx) => {
    // 处理按钮回调
    // ...
  });

  // 消息反应处理器
  bot.on(":reaction", async (ctx) => {
    // 处理表情反应
    // ...
  });
}
```

---

## 7.6　消息上下文

### 上下文构建: `bot-message-context.ts`

```typescript
export async function buildTelegramMessageContext(
  params: BuildTelegramMessageContextParams,
): Promise<{
  context: MsgContext;
  wasMentioned: boolean;
  allowed: boolean;
}> {
  const {
    primaryCtx, allMedia, storeAllowFrom, options,
    bot, cfg, account, historyLimit, groupHistories,
    dmPolicy, allowFrom, groupAllowFrom,
  } = params;

  const msg = primaryCtx.message;

  // 1. 提取基本信息
  const chatId = msg.chat.id;
  const userId = msg.from?.id;
  const isGroup = msg.chat.type === "supergroup" || msg.chat.type === "group";
  const isForum = msg.chat.is_forum;

  // 2. 构建发送者信息
  const sender = buildSenderName(msg.from);

  // 3. 解析线程/主题
  const messageThreadId = msg.message_thread_id;
  const resolvedThreadId = resolveTelegramForumThreadId({
    isForum,
    messageThreadId,
  });

  // 4. 构建群组标签
  const groupLabel = isGroup
    ? buildGroupLabel(msg.chat, { messageThreadId })
    : undefined;

  // 5. 历史聚合
  const historyContext = await buildPendingHistoryContextFromMap({
    chatId: String(chatId),
    groupHistories,
    historyLimit,
    isGroup,
    resolvedThreadId,
  });

  // 6. 记录活动
  recordChannelActivity({
    channel: "telegram",
    accountId: account.accountId,
    chatId: String(chatId),
    timestamp: Date.now(),
  });

  // 7. 记录会话
  recordInboundSession({
    channel: "telegram",
    accountId: account.accountId,
    chatId: String(chatId),
    messageId: String(msg.message_id),
  });

  // 8. 构建上下文
  const context: MsgContext = {
    Channel: "telegram",
    AccountId: account.accountId,
    ChatId: String(chatId),
    ChatType: isGroup ? "group" : "channel",
    MessageId: String(msg.message_id),
    UserId: userId ? String(userId) : undefined,
    Sender: sender,
    MessageThread: isGroup ? {
      threadId: resolvedThreadId ? String(resolvedThreadId) : undefined,
      topicId: resolvedThreadId ? String(resolvedThreadId) : undefined,
      replyToMessageId: msg.reply_to_message?.message_id
        ? String(msg.reply_to_message.message_id)
        : undefined,
    } : undefined,
    Text: msg.text ?? msg.caption ?? "",
    // ... 更多字段
  };

  return { context, wasMentioned, allowed: true };
}
```

---

## 7.7　消息发送

### 文本发送: `send.ts`

```typescript
export async function sendText(
  target: string,
  text: string,
  opts: TelegramSendOpts = {},
): Promise<TelegramSendResult> {
  // 1. 解析目标
  const parsed = parseTelegramTarget(target);
  const chatId = parsed.chatId;

  // 2. 获取 API
  const api = opts.api ?? (await getBotApi(opts));

  // 3. 文本模式处理
  const textMode = opts.textMode ?? "markdown";

  // 4. 分割长文本
  const chunks = splitTelegramCaption(text, {
    maxLength: MAX_CAPTION_LENGTH,
    splitLength: CAPTION_SPLIT_TARGET_LENGTH,
    mode: textMode,
  });

  // 5. 发送消息
  let lastMessageId = 0;
  for (const chunk of chunks) {
    const result = await api.sendMessage(chatId, chunk, {
      parse_mode: textMode === "markdown" ? "Markdown" : "HTML",
      disable_web_page_preview: opts.plainText ? undefined : true,
      reply_to_message_id: opts.replyToMessageId,
      reply_parameters: opts.quoteText ? {
        quote: opts.quoteText,
        quote_parse_mode: textMode,
      } : undefined,
      message_thread_id: opts.messageThreadId,
      reply_markup: opts.buttons ? buildInlineKeyboard(opts.buttons) : undefined,
    });

    lastMessageId = result.message_id;
  }

  // 6. 记录发送
  recordSentMessage({
    channel: "telegram",
    accountId: opts.accountId ?? "default",
    chatId,
    messageId: String(lastMessageId),
  });

  return {
    messageId: String(lastMessageId),
    chatId: String(chatId),
  };
}
```

### 媒体发送

```typescript
export async function sendMedia(
  target: string,
  mediaRef: {
    type: "photo" | "video" | "audio" | "document" | "sticker";
    path: string;
    contentType?: string;
  },
  opts: TelegramSendOpts = {},
): Promise<TelegramSendResult> {
  const api = opts.api ?? (await getBotApi(opts));
  const chatId = parseTelegramTarget(target).chatId;

  // 1. 加载媒体
  const file = await loadWebMedia(mediaRef.path, {
    timeoutMs: opts.timeoutMs ?? 30000,
    maxBytes: opts.maxBytes ?? DEFAULT_MAX_MEDIA_BYTES,
  });

  // 2. 创建 InputFile
  const inputFile = new InputFile(file.buffer, {
    filename: path.basename(mediaRef.path),
  });

  // 3. 发送媒体
  let result;
  switch (mediaRef.type) {
    case "photo":
      result = await api.sendPhoto(chatId, inputFile, {
        caption: opts.caption,
        parse_mode: opts.caption ? "Markdown" : undefined,
      });
      break;
    case "video":
      result = await api.sendVideo(chatId, inputFile, {
        caption: opts.caption,
        parse_mode: opts.caption ? "Markdown" : undefined,
        supports_streaming: true,
      });
      break;
    case "audio":
      if (opts.asVoice) {
        // 发送为语音消息
        result = await api.sendVoice(chatId, inputFile, {
          caption: opts.caption,
        });
      } else {
        result = await api.sendAudio(chatId, inputFile, {
          caption: opts.caption,
          parse_mode: opts.caption ? "Markdown" : undefined,
        });
      }
      break;
    case "document":
      result = await api.sendDocument(chatId, inputFile, {
        caption: opts.caption,
        parse_mode: opts.caption ? "Markdown" : undefined,
      });
      break;
    case "sticker":
      result = await api.sendSticker(chatId, inputFile);
      break;
  }

  return {
    messageId: String(result.message_id),
    chatId: String(chatId),
  };
}
```

---

## 7.8　账户管理

### 账户解析: `accounts.ts`

```typescript
export type ResolvedTelegramAccount = {
  accountId: string;
  token: string;
  config: {
    network?: "public" | "ipv6" | "webhook";
    proxy?: string;
    timeoutSeconds?: number;
    maxRetries?: number;
  };
};

export function resolveTelegramAccount(opts: {
  cfg: OpenClawConfig;
  accountId?: string;
}): ResolvedTelegramAccount {
  const { cfg, accountId } = opts;

  // 1. 解析 accountId
  const resolvedAccountId = accountId ?? resolveDefaultTelegramAccountId(cfg);
  if (!resolvedAccountId) {
    throw new Error("No Telegram account configured");
  }

  // 2. 从配置中获取账户
  const accountConfig = cfg?.telegram?.accounts?.[resolvedAccountId];
  if (!accountConfig) {
    throw new Error(`Telegram account "${resolvedAccountId}" not found`);
  }

  // 3. 获取 token
  const token = accountConfig.token;
  if (!token) {
    throw new Error(`Telegram account "${resolvedAccountId}" has no token`);
  }

  return {
    accountId: resolvedAccountId,
    token,
    config: {
      network: accountConfig.network,
      proxy: accountConfig.proxy,
      timeoutSeconds: accountConfig.timeoutSeconds,
      maxRetries: accountConfig.maxRetries,
    },
  };
}
```

---

## 7.9　高级功能

### 内联按钮: `inline-buttons.ts`

```typescript
export async function handleInlineButtonCallback(ctx: TelegramContext) {
  const callbackQuery = ctx.callbackQuery;
  if (!callbackQuery) return;

  const { data, id, message } = callbackQuery;
  const callbackData = parseModelCallbackData(data);

  // 模型选择按钮
  if (callbackData?.action === "selectModel") {
    const { provider, model } = callbackData;

    // 更新会话模型
    // ...

    // 确认选择
    await ctx.answerCallbackQuery({
      text: `Selected: ${provider}/${model}`,
      show_alert: false,
    });

    // 发送配置更新消息
    await ctx.reply(`Model updated to ${provider}/${model}`, {
      reply_markup: await buildModelsKeyboard({ cfg, accountId }),
    });
  }
}
```

### 原生命令: `bot-native-commands.ts`

```typescript
export const registerTelegramNativeCommands = ({
  bot,
  cfg,
  accountId,
  processMessage,
  logger,
}: RegisterNativeCommandsParams) => {
  // /start
  bot.command("start", async (ctx) => {
    await ctx.reply("Welcome to OpenClaw!");
  });

  // /help
  bot.command("help", async (ctx) => {
    const helpText = buildCommandsMessagePaginated({
      cfg,
      channel: "telegram",
      accountId,
    });
    await ctx.reply(helpText);
  });

  // /models
  bot.command("models", async (ctx) => {
    const keyboard = await buildModelsKeyboard({ cfg, accountId });
    await ctx.reply("Select a model:", {
      reply_markup: keyboard,
    });
  });
};
```

### 贴纸缓存: `sticker-cache.ts`

```typescript
export async function resolveStickerFileUniqueId(
  opts: {
    bot: Bot;
    fileId: string;
    force?: boolean;
  },
): Promise<string | undefined> {
  const { bot, fileId, force } = opts;
  const cacheKey = `sticker:${fileId}`;

  // 1. 检查缓存
  if (!force) {
    const cached = await loadSessionEntry(cacheKey, { storePath });
    if (cached?.fileUniqueId) {
      return cached.fileUniqueId;
    }
  }

  // 2. 获取文件信息
  const file = await bot.api.getFile(fileId);
  if (!file.file_path) {
    return undefined;
  }

  // 3. 下载文件
  const fileUrl = `https://api.telegram.org/file/bot${bot.token}/${file.file_path}`;
  const response = await fetch(fileUrl);
  const buffer = Buffer.from(await response.arrayBuffer());

  // 4. 上传获取 file_unique_id
  const uploaded = await bot.api.uploadStickerFile({
    userId: 0, // 使用 0 获取通用 file_unique_id
    sticker: new InputFile(buffer, { filename: "sticker.png" }),
  });

  // 5. 缓存结果
  await saveSessionEntry(cacheKey, {
    fileUniqueId: uploaded.file_unique_id,
  }, { storePath });

  return uploaded.file_unique_id;
}
```

---

## 7.10　关键文件索引

| 文件 | 作用 | 行数 |
|------|------|------|
| `bot.ts` | Bot 创建 | 400+ |
| `bot-handlers.ts` | 处理器注册 | 600+ |
| `bot-message-context.ts` | 上下文构建 | 500+ |
| `bot-native-commands.ts` | 原生命令 | 500+ |
| `bot-message-dispatch.ts` | 消息分发 | 300+ |
| `send.ts` | 消息发送 | 700+ |
| `accounts.ts` | 账户管理 | 150+ |
| `webhook.ts` | Webhook 支持 | 100+ |
| `inline-buttons.ts` | 内联按钮 | 100+ |
| `model-buttons.ts` | 模型选择按钮 | 150+ |
| `sticker-cache.ts` | 贴纸缓存 | 200+ |
| `sent-message-cache.ts` | 发送缓存 | 50+ |
| `update-offset-store.ts` | Update 偏移存储 | 70+ |
| `network-errors.ts` | 网络错误处理 | 100+ |

### Bot 子目录

| 文件 | 作用 |
|------|------|
| `bot/delivery.ts` | 媒体交付 |
| `bot/helpers.ts` | 帮助函数 |
| `bot/types.ts` | 类型定义 |

### 测试文件

| 文件 | 作用 |
|------|------|
| `bot.test.ts` | Bot 主测试 |
| `send.*.test.ts` | 发送功能测试 |
| `bot.*.test.ts` | 各种功能测试 |

---

## 总结

Telegram 模块是 OpenClaw 的 **Telegram Bot 渠道实现**，具有以下特点：

### 优势

✅ **Grammy 框架**: 强大的 Telegram Bot 框架
✅ **顺序化处理**: 保证消息按顺序处理
✅ **API 限流**: 自动控制请求速率
✅ **文本聚合**: 自动合并分段消息
✅ **媒体组**: 正确处理媒体组
✅ **内联按钮**: 丰富的交互功能
✅ **消息反应**: 表情反应支持
✅ **线程支持**: 论坛主题和消息线程

### 潜在改进

⚠️ **API 限制**: Telegram Bot API 有速率限制
⚠️ **长文本**: 需要分割发送
⚠️ **文件大小**: 媒体文件大小限制

### 适用场景

- Telegram 机器人开发
- 群组自动化管理
- 客服机器人
- 通知推送

---

**分析完成** 🎉

## Telegram 频道 5 子系统（v2.0）

> 主图源：`07-Telegram 频道模块.md` Bot/Forum/Media/Replies/Auth

```mermaid
flowchart TD
    T([Telegram Bot API]):::c1
    T --> B[1 Bot 注册<br/>@BotFather]:::c2
    T --> F[2 Forum 支持<br/>is_forum + threadId]:::c2
    T --> M[3 Media 处理<br/>图片/视频/文档]:::c2
    T --> R[4 Replies<br/>off/auto/all 模式]:::c2
    T --> A[5 Auth<br/>token 验证]:::c2
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
```

**Telegram 5 子系统**：Bot + Forum（话题群） + Media + Replies（reply-to 模式） + Auth。**Forum 支持是 openclaw 比 opencode 更深的多渠道能力**。
