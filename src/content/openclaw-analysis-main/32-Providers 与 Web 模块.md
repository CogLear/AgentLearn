# 第 32 章　Providers 与 Web 模块

> **短标题**：Providers & Web
> **本部分**：第四部分：基础设施
> **来源**：[_inbox/openclaw-analysis-main/openclaw-providers-web-ANALYSIS.md](https://github.com/yourusername/openclaw)
> **版本**：基于 OpenClaw 2,664 个 TS 文件的源码分析 · **许可**：MIT（[OpenClaw](https://github.com/yourusername/openclaw)）
> **阅读时间**：约 5-7 分钟

> 生成时间: 2026-02-11
> 模块路径: `src/providers/`, `src/web/`
> 文件数量: Providers (8), Web (50+)

---

## 32.1　目录

1. [Providers 模块](#providers-模块)
2. [Web 模块](#web-模块)

---

## 32.2　Providers 模块

### 模块概述

**Providers** 模块是 OpenClaw 的第三方 LLM 提供商认证集成，提供：

- **GitHub Copilot**: Device Flow OAuth + Token 交换
- **Qwen Portal**: OAuth 2.0 刷新令牌
- **Google Shared**: 特殊处理（函数调用顺序、参数类型）
- **Token 缓存**: 本地持久化，自动过期检测

### 技术栈

- **GitHub**: Device Code Flow (OAuth 2.0)
- **Qwen**: OAuth 2.0 Refresh Token
- **存储**: JSON 文件缓存

---

### 核心架构

```
┌─────────────────────────────────────────────────────────────────┐
│                    Provider Auth System                         │
├─────────────────────────────────────────────────────────────────┤
│  GitHub Copilot Layer                                           │
│  ├─ Device Code Flow (RFC 8628)                             │
│  ├─ requestDeviceCode() → user_code, verification_uri         │
│  ├─ pollForAccessToken() → polling with interval             │
│  ├─ Exchange GitHub Token → Copilot Token                    │
│  ├─ Token Cache (~/.config/openclaw/credentials/)            │
│  └─ API Base URL: derive from token (proxy-ep → api.*)        │
├─────────────────────────────────────────────────────────────────┤
│  Qwen Portal Layer                                              │
│  ├─ OAuth 2.0 Refresh Token                                  │
│  ├─ refreshQwenPortalCredentials()                            │
│  ├─ Grant: refresh_token                                     │
│  ├─ Response: access_token + refresh_token + expires_in       │
│  └─ Client ID: f0304373b74a44d2b584a3fb70ca9e56                 │
├─────────────────────────────────────────────────────────────────┤
│  Google Shared Layer                                            │
│  ├─ Ensures function call comes after user turn               │
│  ├─ Preserves parameters type-is-missing                      │
│  └─ Gemini-specific quirks handling                          │
├─────────────────────────────────────────────────────────────────┤
│  Token Management                                               │
│  ├─ isTokenUsable() → 5min safety margin                     │
│  ├─ Load from cache → verify expiry                           │
│  ├─ Fetch from API → save to cache                           │
│  └─ Cache: { token, expiresAt, updatedAt }                  │
└─────────────────────────────────────────────────────────────────┘
```

---

### GitHub Copilot 认证: `github-copilot-auth.ts`

```typescript
const CLIENT_ID = "Iv1.b507a08c87ecfe98";
const DEVICE_CODE_URL = "https://github.com/login/device/code";
const ACCESS_TOKEN_URL = "https://github.com/login/oauth/access_token";

type DeviceCodeResponse = {
  device_code: string;
  user_code: string;    // 用户输入的代码
  verification_uri: string;
  expires_in: number;
  interval: number;
};

async function requestDeviceCode(): Promise<DeviceCodeResponse> {
  const body = new URLSearchParams({
    client_id: CLIENT_ID,
    scope: "read:user",
  });
  
  const res = await fetch(DEVICE_CODE_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  
  return await res.json();
}

async function pollForAccessToken(params: {
  deviceCode: string;
  intervalMs: number;
  expiresAt: number;
}): Promise<string> {
  while (Date.now() < params.expiresAt) {
    const res = await fetch(ACCESS_TOKEN_URL, {
      method: "POST",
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
    
    // 继续轮询
    if (err === "authorization_pending" || err === "slow_down") {
      await new Promise(r => setTimeout(r, params.intervalMs));
      continue;
    }
    
    // 错误处理
    if (err === "expired_token") throw new Error("Code expired");
    if (err === "access_denied") throw new Error("Login cancelled");
    
    throw new Error(`Device flow error: ${err}`);
  }
}

// CLI 登录命令
export async function githubCopilotLoginCommand(opts, runtime) {
  const spin = spinner();
  
  // 1. 获取 device code
  spin.start("Requesting device code...");
  const device = await requestDeviceCode({ scope: "read:user" });
  spin.stop("Device code ready");
  
  // 2. 显示授权信息
  note(`Visit: ${device.verification_uri}\nCode: ${device.user_code}`);
  
  // 3. 轮询 access token
  const polling = spinner();
  polling.start("Waiting for GitHub authorization...");
  const accessToken = await pollForAccessToken({
    deviceCode: device.device_code,
    intervalMs: Math.max(1000, device.interval * 1000),
    expiresAt: Date.now() + device.expires_in * 1000,
  });
  polling.stop("GitHub access token acquired");
  
  // 4. 保存到 auth profile
  upsertAuthProfile({
    profileId: "github-copilot:github",
    credential: {
      type: "token",
      provider: "github-copilot",
      token: accessToken,
    },
  });
}
```

---

### Copilot Token 交换: `github-copilot-token.ts`

```typescript
const COPILOT_TOKEN_URL = "https://api.github.com/copilot_internal/v2/token";

type CachedCopilotToken = {
  token: string;
  expiresAt: number;    // milliseconds since epoch
  updatedAt: number;
};

export async function resolveCopilotApiToken(params: {
  githubToken: string;
}): Promise<{
  token: string;
  expiresAt: number;
  source: string;
  baseUrl: string;
}> {
  const cachePath = resolveCopilotTokenCachePath();
  
  // 1. 尝试从缓存加载
  const cached = loadJsonFile(cachePath);
  if (cached && isTokenUsable(cached)) {
    return {
      token: cached.token,
      expiresAt: cached.expiresAt,
      source: `cache:${cachePath}`,
      baseUrl: deriveCopilotApiBaseUrlFromToken(cached.token)
        ?? DEFAULT_COPILOT_API_BASE_URL,
    };
  }
  
  // 2. 交换 GitHub Token → Copilot Token
  const res = await fetch(COPILOT_TOKEN_URL, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${params.githubToken}`,
    },
  });
  
  const json = parseCopilotTokenResponse(await res.json());
  
  // 3. 保存到缓存
  const payload: CachedCopilotToken = {
    token: json.token,
    expiresAt: json.expiresAt,
    updatedAt: Date.now(),
  };
  saveJsonFile(cachePath, payload);
  
  return {
    token: payload.token,
    expiresAt: payload.expiresAt,
    source: `fetched:${COPILOT_TOKEN_URL}`,
    baseUrl: deriveCopilotApiBaseUrlFromToken(payload.token)
      ?? DEFAULT_COPILOT_API_BASE_URL,
  };
}

// 从 token 解析 API Base URL
export function deriveCopilotApiBaseUrlFromToken(token: string): string | null {
  // Token 格式: "proxy-ep=https://api.individual.githubcopilot.com;..."
  const match = token.match(/(?:^|;)\s*proxy-ep=([^;\s]+)/i);
  const proxyEp = match?.[1];
  
  if (!proxyEp) return null;
  
  // proxy.* → api.*
  const host = proxyEp
    .replace(/^https?:\/\//, "")
    .replace(/^proxy\./i, "api.");
  
  return `https://${host}`;
}
```

---

### Qwen OAuth 刷新: `qwen-portal-oauth.ts`

```typescript
const QWEN_OAUTH_BASE_URL = "https://chat.qwen.ai";
const QWEN_OAUTH_TOKEN_ENDPOINT = `${QWEN_OAUTH_BASE_URL}/api/v1/oauth2/token`;
const QWEN_OAUTH_CLIENT_ID = "f0304373b74a44d2b584a3fb70ca9e56";

export async function refreshQwenPortalCredentials(
  credentials: OAuthCredentials,
): Promise<OAuthCredentials> {
  if (!credentials.refresh?.trim()) {
    throw new Error("Qwen OAuth refresh token missing");
  }
  
  const response = await fetch(QWEN_OAUTH_TOKEN_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: credentials.refresh,
      client_id: QWEN_OAUTH_CLIENT_ID,
    }),
  });
  
  if (response.status === 400) {
    throw new Error("Refresh token expired or invalid. Re-authenticate.");
  }
  
  const payload = await response.json();
  
  return {
    ...credentials,
    access: payload.access_token,
    refresh: payload.refresh_token || credentials.refresh,
    expires: Date.now() + payload.expires_in * 1000,
  };
}
```

---

## 32.3　Web 模块

### 模块概述

**Web** 模块是 OpenClaw 的 Web 聊天界面集成，提供：

- **WhatsApp Web**: QR 码登录、消息收发、媒体处理
- **账户管理**: 多账户、认证目录、配置解析
- **登录流程**: QR 码生成、连接等待、状态管理
- **媒体处理**: HEIC 转换、图片优化、SSRF 保护
- **自动回复**: 消息流处理、部分回复门控、群组策略
- **监听器**: 活跃连接、重连、收件箱监控

### 技术栈

- **WhatsApp**: @whiskeysockets/baileys (Baileys)
- **协议**: WebSocket (WhatsApp Web 协议)
- **认证**: creds.json (Baileys)
- **媒体**: sharp/sips、heic-converter

---

### 核心架构

```
┌─────────────────────────────────────────────────────────────────┐
│                      Web System                                │
├─────────────────────────────────────────────────────────────────┤
│  Account Layer                                                   │
│  ├─ listWhatsAppAccountIds() → configured accounts             │
│  ├─ resolveWhatsAppAccount() → full account config           │
│  ├─ Auth Directory: ~/.config/openclaw/oauth/whatsapp/       │
│  └─ Legacy support: creds.json in root oauth dir            │
├─────────────────────────────────────────────────────────────────┤
│  Login Layer                                                     │
│  ├─ startWebLoginWithQr() → QR generation                    │
│  ├─ createWaSocket() → Baileys WebSocket                    │
│  ├─ waitForWaConnection() → connection promise               │
│  ├─ QR render: renderQrPngBase64()                         │
│  └─ Active Login TTL: 3 minutes                              │
├─────────────────────────────────────────────────────────────────┤
│  Media Layer                                                     │
│  ├─ loadWebMedia() → remote fetch + optimization             │
│  ├─ HEIC → JPEG conversion (convertHeicToJpeg)                │
│  ├─ Image optimization (resizeToJpeg, optimizeImageToPng)      │
│  ├─ SSRF protection (pinned hostname)                         │
│  └─ Max bytes clamping per media kind                        │
├─────────────────────────────────────────────────────────────────┤
│  Auto-Reply Layer                                                │
│  ├─ Partial reply gating (prevent duplicate sends)            │
│  ├─ Broadcast groups (sequential agent processing)            │
│  ├─ Group chat mention gating                                  │
│  ├─ Typing controller idle                                    │
│  └─ Always group activation                                 │
├─────────────────────────────────────────────────────────────────┤
│  Monitor Layer                                                   │
│  ├─ Inbox streaming                                           │
│  ├─ Allowfrom policy                                         │
│  ├─ Media path capture                                       │
│  └─ Blocks unauthorized senders                              │
├─────────────────────────────────────────────────────────────────┤
│  Session Layer                                                   │
│  ├─ createWaSocket() → Baileys client                        │
│  ├─ waitForWaConnection() → connected promise                 │
│  ├─ readWebSelfId() → cached self info                        │
│  └─ webAuthExists() → check for creds.json                    │
└─────────────────────────────────────────────────────────────────┘
```

---

### 账户管理: `accounts.ts`

```typescript
export type ResolvedWhatsAppAccount = {
  accountId: string;
  name?: string;
  enabled: boolean;
  sendReadReceipts: boolean;
  messagePrefix?: string;
  authDir: string;           // Path to creds.json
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
  ackReaction?: string;
  groups?: Record<string, WhatsAppAccountConfig["groups"]>;
  debounceMs?: number;
};

export function listWhatsAppAuthDirs(cfg: OpenClawConfig): string[] {
  const oauthDir = resolveOAuthDir();
  const whatsappDir = path.join(oauthDir, "whatsapp");
  
  const authDirs = new Set([
    oauthDir,
    path.join(whatsappDir, DEFAULT_ACCOUNT_ID),
  ]);
  
  // 添加配置的账户目录
  const accountIds = listConfiguredAccountIds(cfg);
  for (const accountId of accountIds) {
    authDirs.add(resolveWhatsAppAuthDir({ cfg, accountId }).authDir);
  }
  
  // 扫描 whatsapp 目录下的子目录
  const entries = fs.readdirSync(whatsappDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory()) {
      authDirs.add(path.join(whatsappDir, entry.name));
    }
  }
  
  return Array.from(authDirs);
}

export function resolveWhatsAppAuthDir(params: {
  cfg: OpenClawConfig;
  accountId: string;
}): { authDir: string; isLegacy: boolean } {
  const account = resolveAccountConfig(params.cfg, params.accountId);
  const configured = account?.authDir?.trim();
  
  if (configured) {
    return { authDir: resolveUserPath(configured), isLegacy: false };
  }
  
  // 默认目录: ~/.config/openclaw/oauth/whatsapp/{accountId}
  const defaultDir = path.join(resolveOAuthDir(), "whatsapp", params.accountId);
  
  // Legacy 兼容: 检查根 oauth 目录的 creds.json
  const legacyDir = resolveOAuthDir();
  if (params.accountId === DEFAULT_ACCOUNT_ID) {
    if (legacyAuthExists(legacyDir) && !legacyAuthExists(defaultDir)) {
      return { authDir: legacyDir, isLegacy: true };
    }
  }
  
  return { authDir: defaultDir, isLegacy: false };
}
```

---

### QR 登录: `login-qr.ts`

```typescript
type ActiveLogin = {
  accountId: string;
  authDir: string;
  id: string;
  sock: WaSocket;
  startedAt: number;
  qr?: string;
  qrDataUrl?: string;      // PNG base64
  connected: boolean;
  error?: string;
  errorStatus?: number;
  waitPromise: Promise<void>;
  restartAttempted: boolean;
  verbose: boolean;
};

const ACTIVE_LOGIN_TTL_MS = 3 * 60_000;  // 3 minutes
const activeLogins = new Map<string, ActiveLogin>();

export async function startWebLoginWithQr(opts: {
  accountId?: string;
  timeoutMs?: number;
  force?: boolean;
  verbose?: boolean;
}): Promise<{ qrDataUrl?: string; message: string }> {
  const account = resolveWhatsAppAccount({ cfg, accountId: opts.accountId });
  const hasWeb = await webAuthExists(account.authDir);
  const selfId = readWebSelfId(account.authDir);
  
  // 已登录检查
  if (hasWeb && !opts.force) {
    const who = selfId.e164 ?? selfId.jid ?? "unknown";
    return {
      message: `WhatsApp is already linked (${who}). Say "relink" for fresh QR.`,
    };
  }
  
  // 检查现有的活跃登录
  const existing = activeLogins.get(account.accountId);
  if (existing && isLoginFresh(existing) && existing.qrDataUrl) {
    return {
      qrDataUrl: existing.qrDataUrl,
      message: "QR already active. Scan it in WhatsApp → Linked Devices.",
    };
  }
  
  await resetActiveLogin(account.accountId);
  
  // 创建 QR Promise
  let resolveQr: (qr: string) => void = null;
  let rejectQr: (err: Error) => void = null;
  const qrPromise = new Promise<string>((resolve, reject) => {
    resolveQr = resolve;
    rejectQr = reject;
  });
  
  // 超时处理
  const qrTimer = setTimeout(() => {
    rejectQr?.(new Error("Timed out waiting for WhatsApp QR"));
  }, Math.max(opts.timeoutMs ?? 30_000, 5000));
  
  // 创建 Baileys Socket
  const sock = await createWaSocket(false, opts.verbose, {
    authDir: account.authDir,
    onQr: (qr) => resolveQr(qr),
  });
  
  // 等待连接
  const waitPromise = waitForWaConnection(sock)
    .then(() => {
      const current = activeLogins.get(account.accountId);
      if (current?.id === login.id) {
        current.connected = true;
      }
    })
    .catch((err) => {
      const current = activeLogins.get(account.accountId);
      if (current?.id === login.id) {
        current.error = formatError(err);
        current.errorStatus = getStatusCode(err);
      }
    });
  
  // 存储活跃登录
  const login: ActiveLogin = {
    accountId: account.accountId,
    authDir: account.authDir,
    id: randomUUID(),
    sock,
    startedAt: Date.now(),
    connected: false,
    waitPromise,
    verbose: opts.verbose ?? false,
  };
  activeLogins.set(account.accountId, login);
  
  // 等待 QR 生成
  const qrDataUrl = await qrPromise;
  const pngDataUrl = renderQrPngBase64(qrDataUrl);
  login.qr = qrDataUrl;
  login.qrDataUrl = pngDataUrl;
  
  return {
    qrDataUrl: pngDataUrl,
    message: "Scan QR code in WhatsApp → Linked Devices",
  };
}
```

---

### 媒体处理: `media.ts`

```typescript
export type WebMediaResult = {
  buffer: Buffer;
  contentType?: string;
  kind: MediaKind;
  fileName?: string;
};

type WebMediaOptions = {
  maxBytes?: number;
  optimizeImages?: boolean;
  ssrfPolicy?: SsrFPolicy;
};

async function loadWebMediaInternal(
  mediaUrl: string,
  options: WebMediaOptions = {},
): Promise<WebMediaResult> {
  const { maxBytes, optimizeImages = true, ssrfPolicy } = options;
  
  // 1. 处理 file:// URL
  if (mediaUrl.startsWith("file://")) {
    mediaUrl = fileURLToPath(mediaUrl);
  }
  
  // 2. 获取远程媒体
  const buffer = await fetchRemoteMedia({
    url: mediaUrl,
    maxBytes,
    ssrfPolicy,
  });
  
  // 3. 检测类型
  const contentType = detectMime({ buffer }) ?? undefined;
  const kind = mediaKindFromMime(contentType);
  
  // 4. 优化图片（如果需要）
  const cap = maxBytesForKind(kind);
  if (optimizeImages && kind === "image" && buffer.length > cap) {
    const optimized = await optimizeImageWithFallback({
      buffer,
      cap,
      meta: { contentType },
    });
    
    return {
      buffer: optimized.buffer,
      contentType: optimized.format === "png" ? "image/png" : "image/jpeg",
      kind,
    };
  }
  
  if (buffer.length > cap) {
    throw new Error(`Media exceeds ${formatMb(cap)}MB limit (got ${formatMb(buffer.length)}MB)`);
  }
  
  return { buffer, contentType, kind };
}

// HEIC → JPEG 转换
async function optimizeImageWithFallback(params: {
  buffer: Buffer;
  cap: number;
  meta?: { contentType?: string; fileName?: string };
}): Promise<OptimizedImage> {
  const { buffer, cap, meta } = params;
  
  // 1. 检查是否是 PNG 且有 alpha 通道
  const isPng = meta?.contentType === "image/png";
  const hasAlpha = isPng && (await hasAlphaChannel(buffer));
  
  // 2. PNG with alpha: 优化为 PNG（保留透明度）
  if (hasAlpha) {
    const optimized = await optimizeImageToPng(buffer, cap);
    if (optimized.buffer.length <= cap) {
      return { ...optimized, format: "png" };
    }
  }
  
  // 3. 否则优化为 JPEG
  const optimized = await optimizeImageToJpeg(buffer, cap, meta);
  return { ...optimized, format: "jpeg" };
}
```

---

### 自动回复策略

**部分回复门控** (Partial Reply Gating):
- 防止重复发送相同回复
- 基于内容哈希和会话状态

**群组策略**:
- `requires-mention`: 群聊中需要 @ 提及
- `always-group-activation`: 直接激活所有群组

**广播组处理**:
- 按配置顺序处理代理
- 跳过未配置的 broadcast agent IDs

**Typing Controller**:
- 检测空闲状态
- 发送正在输入指示器

---

## 32.4　关键文件索引

### Providers 模块

| 文件 | 行数 | 作用 |
|------|------|------|
| `github-copilot-auth.ts` | 184 | GitHub Device Flow 登录 |
| `github-copilot-token.ts` | 132 | Copilot Token 交换 |
| `github-copilot-models.ts` | 41 | 模型定义 |
| `qwen-portal-oauth.ts` | 54 | Qwen OAuth 刷新 |
| `google-shared.*.test.ts` | 430+ | Google 特殊处理测试 |

### Web 模块

| 文件 | 行数 | 作用 |
|------|------|------|
| `accounts.ts` | 176+ | WhatsApp 账户管理 |
| `login-qr.ts` | 295+ | QR 码登录流程 |
| `media.ts` | 335+ | 媒体处理和优化 |
| `auth-store.ts` | 201 | 认证存储 |
| `outbound.ts` | 176 | 消息发送 |
| `session.ts` | 316 | Baileys 会话管理 |
| `auto-reply.*.test.ts` | 700+ | 自动回复测试 |

---

## 总结

### Providers 模块

✅ **GitHub Copilot**: 完整 Device Flow 实现
✅ **Token 缓存**: 本地持久化，自动过期
✅ **OAuth 刷新**: Qwen Portal 支持
✅ **API 基础 URL**: 从 token 解析

### Web 模块

✅ **WhatsApp Web**: 完整 Baileys 集成
✅ **QR 登录**: 自动生成，3分钟 TTL
✅ **媒体优化**: HEIC→JPEG，图片压缩
✅ **多账户**: 支持多个 WhatsApp 账号
✅ **自动回复**: 群组策略、部分回复门控

---

**分析完成** 🎉

---

**上一章**：[第 31 章　Infra 基础设施层](31-Infra 基础设施层)
**下一节**：[附录A　扩展 / 技能 / 应用层](附录A-扩展 - 技能 - 应用层)

## Providers + Web 双模块（v2.0）

> 主图源：`32-Providers 与 Web 模块.md` LLM + Web UI 整合

```mermaid
flowchart LR
    P[Providers<br/>20+ LLM 适配]:::c2
    W[Web<br/>管理面板 + REST]:::c2
    P <--> W
    P --> Core([核心 Agent]):::c1
    W --> Core
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
```

**Providers + Web 互相联动**——Web UI 用来管理 Providers（添加 / 删除 / 测试）。**这是"管理面"在 OpenClaw 中的体现**。
