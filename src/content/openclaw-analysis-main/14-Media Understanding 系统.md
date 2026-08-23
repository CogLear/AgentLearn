# 第 14 章　Media Understanding 系统

> **短标题**：Media 理解
> **本部分**：第三部分：功能模块
> **来源**：[_inbox/openclaw-analysis-main/openclaw-media-ANALYSIS.md](https://github.com/yourusername/openclaw)
> **版本**：基于 OpenClaw 2,664 个 TS 文件的源码分析 · **许可**：MIT（[OpenClaw](https://github.com/yourusername/openclaw)）
> **阅读时间**：约 5-7 分钟

## 14.1　概述

OpenClaw 的 Media Understanding 系统是一个功能强大的多媒体处理框架，支持图片、音频和视频的智能理解。该系统采用多提供商架构，提供了统一的接口来处理不同类型的媒体内容。

**代码统计**: 约 4,500+ 行 TypeScript 代码，包含 33 个文件

---

## 14.2　目录结构

```
src/media-understanding/
├── runner.ts (1,298 行) - 核心运行器和任务调度
├── types.ts - 类型定义
├── attachments.ts (422 行) - 附件处理和缓存
├── apply.ts (557 行) - 媒体理解应用逻辑
├── resolve.ts - 配置解析
├── scope.ts - 作用域决策
├── format.ts - 输出格式化
├── video.ts - 视频处理工具
├── defaults.ts - 默认配置
├── errors.ts - 错误处理
├── concurrency.ts - 并发控制
├── providers/ - 提供商实现
│   ├── index.ts - 提供商注册表
│   ├── shared.ts - 共享工具函数
│   ├── anthropic/ - Anthropic Claude
│   ├── openai/ - OpenAI GPT
│   ├── google/ - Google Gemini
│   ├── deepgram/ - Deepgram 语音识别
│   ├── groq/ - Groq Whisper
│   ├── minimax/ - MiniMax VLM
│   └── zai/ - Zai GLM
└── *.test.ts - 测试文件
```

---

## 14.3　1. 多提供商架构

### 1.1 提供商接口定义

所有提供商实现统一的 `MediaUnderstandingProvider` 接口：

```typescript
export type MediaUnderstandingProvider = {
  id: string;
  capabilities?: MediaUnderstandingCapability[];  // ["image"] | ["audio"] | ["video"]
  transcribeAudio?: (req: AudioTranscriptionRequest) => Promise<AudioTranscriptionResult>;
  describeVideo?: (req: VideoDescriptionRequest) => Promise<VideoDescriptionResult>;
  describeImage?: (req: ImageDescriptionRequest) => Promise<ImageDescriptionResult>;
};
```

### 1.2 支持的提供商

#### Anthropic (anthropic/)
- **能力**: 图片描述
- **默认模型**: `claude-opus-4-6`
- **实现方式**: 使用 pi-ai 框架的 `complete()` 函数
- **特点**: 直接复用核心模型架构

#### OpenAI (openai/)
- **能力**: 图片描述、音频转录
- **默认模型**: 
  - 图片: `gpt-5-mini`
  - 音频: `gpt-4o-mini-transcribe`
- **API 端点**: `https://api.openai.com/v1`
- **音频实现**: OpenAI 兼容的 FormData 上传

#### Google (google/)
- **能力**: 图片描述、音频转录、视频描述
- **默认模型**: `gemini-3-flash-preview`
- **API 端点**: `https://generativelanguage.googleapis.com/v1beta`
- **特点**: 
  - 唯一支持视频理解的提供商
  - 使用 base64 编码的 inline_data
  - 支持音频和视频的多模态输入

#### Deepgram (deepgram/)
- **能力**: 音频转录
- **默认模型**: `nova-3`
- **API 端点**: `https://api.deepgram.com/v1`
- **特点**: 
  - 专业的语音识别服务
  - 支持查询参数配置 (detect_language, punctuate, smart_format)
  - 使用 Token 认证

#### Groq (groq/)
- **能力**: 音频转录
- **默认模型**: `whisper-large-v3-turbo`
- **API 端点**: `https://api.groq.com/openai/v1`
- **实现**: 复用 OpenAI 兼容接口

#### MiniMax (minimax/)
- **能力**: 图片描述
- **默认模型**: `MiniMax-VL-01`
- **特点**: 使用专用的 VLM (Vision Language Model) 实现

#### Zai (zai/)
- **能力**: 图片描述
- **默认模型**: `glm-4.6v`
- **特点**: 支持智谱 GLM-4V 视觉语言模型

### 1.3 提供商注册表

```typescript
const PROVIDERS: MediaUnderstandingProvider[] = [
  groqProvider,
  openaiProvider,
  googleProvider,
  anthropicProvider,
  minimaxProvider,
  zaiProvider,
  deepgramProvider,
];
```

---

## 14.4　2. 媒体类型处理

### 2.1 图片处理

**工作流程**:
1. 从附件缓存获取图片 buffer
2. 转换为 base64 编码
3. 调用提供商的视觉 API
4. 返回描述文本

**核心实现** (`providers/image.ts`):
```typescript
export async function describeImageWithModel(
  params: ImageDescriptionRequest
): Promise<ImageDescriptionResult> {
  // 1. 发现模型和认证
  const modelRegistry = discoverModels(authStorage, params.agentDir);
  const apiKey = requireApiKey(apiKeyInfo, model.provider);
  
  // 2. 构建多模态上下文
  const context: Context = {
    messages: [{
      role: "user",
      content: [
        { type: "text", text: params.prompt },
        { type: "image", data: base64, mimeType: params.mime }
      ]
    }]
  };
  
  // 3. 调用模型完成
  const message = await complete(model, context, { apiKey, maxTokens });
  return { text, model: model.id };
}
```

**配置参数**:
- `maxBytes`: 默认 10MB
- `maxChars`: 默认 500 字符
- `timeout`: 默认 60 秒
- `prompt`: "Describe the image."

**智能跳过**: 当主模型原生支持视觉时，图片理解会被跳过，图片直接注入到模型上下文中。

### 2.2 音频处理

**工作流程**:
1. 获取音频 buffer
2. 根据提供商选择处理方式
3. 上传到转录 API
4. 返回转录文本

**提供商实现差异**:

**OpenAI 兼容接口** (OpenAI, Groq):
```typescript
// FormData 上传
const form = new FormData();
form.append("file", blob, fileName);
form.append("model", model);
form.append("language", language);
form.append("prompt", prompt);

// Bearer Token 认证
headers.set("authorization", `Bearer ${params.apiKey}`);
```

**Deepgram 接口**:
```typescript
// 查询参数配置
url.searchParams.set("model", model);
url.searchParams.set("detect_language", "true");
url.searchParams.set("punctuate", "true");

// Token 认证
headers.set("authorization", `Token ${params.apiKey}`);

// 直接 POST buffer
body: new Uint8Array(params.buffer)
```

**Gemini 接口**:
```typescript
// JSON 请求体，base64 音频
{
  contents: [{
    role: "user",
    parts: [
      { text: "Transcribe the audio." },
      { inline_data: { mime_type, data: base64 } }
    ]
  }]
}

// API Key 头
headers.set("x-goog-api-key", params.apiKey);
```

**CLI 工具支持**:
- `whisper`: OpenAI Whisper 命令行工具
- `whisper-cli`: whisper.cpp 实现
- `sherpa-onnx-offline`: 离线语音识别

**配置参数**:
- `maxBytes`: 默认 20MB
- `timeout`: 默认 60 秒
- `language`: 语言代码
- `prompt`: 转录提示词

### 2.3 视频处理

**当前限制**: 仅 Google Gemini 支持视频理解

**工作流程**:
1. 获取视频 buffer
2. 检查 base64 编码后的大小
3. 转换为 base64
4. 调用 Gemini API
5. 返回视频描述

**大小检查** (`video.ts`):
```typescript
export function estimateBase64Size(bytes: number): number {
  return Math.ceil(bytes / 3) * 4;  // base64 编码膨胀 33%
}

export function resolveVideoMaxBase64Bytes(maxBytes: number): number {
  const expanded = Math.floor(maxBytes * (4 / 3));
  return Math.min(expanded, 70 * MB);  // 最大 70MB base64
}
```

**API 调用**:
```typescript
const body = {
  contents: [{
    role: "user",
    parts: [
      { text: "Describe the video." },
      { inline_data: {
          mime_type: "video/mp4",
          data: buffer.toString("base64")
        }
      }
    ]
  }]
};
```

**配置参数**:
- `maxBytes`: 默认 50MB (原始)
- `maxBase64Bytes`: 最大 70MB (编码后)
- `timeout`: 默认 120 秒

---

## 14.5　3. Runner 系统

### 3.1 核心架构

Runner 系统是媒体理解的核心引擎，负责：
1. 附件选择和缓存
2. 模型解析和回退
3. 任务调度和执行
4. 结果收集和决策

**主函数**:
```typescript
export async function runCapability(params: {
  capability: MediaUnderstandingCapability;
  cfg: OpenClawConfig;
  ctx: MsgContext;
  attachments: MediaAttachmentCache;
  media: MediaAttachment[];
  agentDir?: string;
  providerRegistry: ProviderRegistry;
  config?: MediaUnderstandingConfig;
  activeModel?: ActiveMediaModel;
}): Promise<RunCapabilityResult>
```

### 3.2 执行流程

```
1. 配置检查
   ├─ enabled 检查
   ├─ 附件选择
   └─ 作用域决策

2. 模型解析
   ├─ 显式配置模型
   ├─ 共享模型
   └─ 自动发现 (API keys, CLI tools)

3. 能力检查
   └─ 图片: 跳过原生视觉模型

4. 附件处理
   ├─ 遍历选中的附件
   ├─ 尝试每个模型配置
   └─ 收集输出和决策

5. 结果返回
   └─ outputs[], decision{}
```

### 3.3 模型解析和回退

**优先级顺序**:
1. 能力特定配置 (`cfg.tools.media.image.models[]`)
2. 共享配置 (`cfg.tools.media.models[]`)
3. 活动模型回退 (`activeModel`)
4. 自动发现

**自动发现逻辑**:

**图片** (`AUTO_IMAGE_KEY_PROVIDERS`):
```typescript
["openai", "anthropic", "google", "minimax", "zai"]
```

**音频** (`AUTO_AUDIO_KEY_PROVIDERS`):
```typescript
["openai", "groq", "deepgram", "google"]
// 然后尝试 CLI: sherpa-onnx, whisper-cli, whisper
```

**视频** (`AUTO_VIDEO_KEY_PROVIDERS`):
```typescript
["google"]  // 仅 Gemini
```

**CLI 工具探测**:
```typescript
async function findBinary(name: string): Promise<string | null> {
  // 1. 直接路径检查
  if (hasPathSeparator(direct)) {
    for (const candidate of candidateBinaryNames(direct)) {
      if (await isExecutable(candidate)) return candidate;
    }
  }
  
  // 2. PATH 搜索
  for (const entry of pathEntries) {
    for (const candidate of candidates) {
      const fullPath = path.join(entry, candidate);
      if (await isExecutable(fullPath)) return fullPath;
    }
  }
  
  return null;
}
```

### 3.4 任务调度

**并发控制** (`concurrency.ts`):
```typescript
export async function runWithConcurrency<T>(
  tasks: Array<() => Promise<T>>,
  limit: number
): Promise<T[]> {
  const resolvedLimit = Math.max(1, Math.min(limit, tasks.length));
  const workers = Array.from({ length: resolvedLimit }, async () => {
    while (true) {
      const index = next++;
      if (index >= tasks.length) return;
      results[index] = await tasks[index]();
    }
  });
  await Promise.allSettled(workers);
  return results;
}
```

**默认并发**: 2 (可配置 `cfg.tools.media.concurrency`)

---

## 14.6　4. 附件系统

### 4.1 附件归一化

**支持多种输入格式**:
```typescript
export function normalizeAttachments(ctx: MsgContext): MediaAttachment[] {
  // 单个路径/URL
  if (!Array.isArray(ctx.MediaPaths)) {
    return [{
      path: ctx.MediaPath,
      url: ctx.MediaUrl,
      mime: ctx.MediaType,
      index: 0
    }];
  }
  
  // 数组形式
  return pathsFromArray.map((value, index) => ({
    path: value?.trim(),
    url: urlsArray?.[index],
    mime: resolveMime(count, index),
    index
  }));
}
```

**file:// URL 支持**:
```typescript
if (value.startsWith("file://")) {
  try {
    return fileURLToPath(value);
  } catch {
    return undefined;
  }
}
```

### 4.2 附件缓存

**MediaAttachmentCache 类**:
- 延迟加载
- 自动清理
- 支持本地文件和远程 URL
- 临时文件管理

**核心方法**:

```typescript
class MediaAttachmentCache {
  // 获取 buffer (用于 API 上传)
  async getBuffer(params: {
    attachmentIndex: number;
    maxBytes: number;
    timeoutMs: number;
  }): Promise<MediaBufferResult>
  
  // 获取文件路径 (用于 CLI 工具)
  async getPath(params: {
    attachmentIndex: number;
    maxBytes?: number;
    timeoutMs: number;
  }): Promise<MediaPathResult>
  
  // 清理临时文件
  async cleanup(): Promise<void>
}
```

**缓存策略**:
1. 首次访问时探测本地文件
2. 远程 URL 延迟获取并缓存
3. 临时文件创建后自动追踪
4. cleanup() 删除所有临时资源

### 4.3 附件选择

**选择策略**:
```typescript
export function selectAttachments(params: {
  capability: MediaUnderstandingCapability;
  attachments: MediaAttachment[];
  policy?: MediaUnderstandingAttachmentsConfig;
}): MediaAttachment[]
```

**匹配规则**:
- 图片: `.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.bmp`, `.tiff`
- 音频: `.mp3`, `.wav`, `.m4a`, `.aac`, `.ogg`, `.flac`, `.opus`
- 视频: `.mp4`, `.mov`, `.mkv`, `.webm`, `.avi`, `.m4v`

**排序选项**:
- `first`: 默认顺序
- `last`: 反向顺序
- `path`: 优先本地文件
- `url`: 优先远程 URL

**数量控制**:
- `mode: "first"`: 仅第一个 (默认)
- `mode: "all"`: 所有匹配的
- `maxAttachments`: 最大数量限制

---

## 14.7　5. API 集成

### 5.1 认证系统

**提供商认证解析**:
```typescript
async function resolveApiKeyForProvider(params: {
  provider: string;
  cfg: OpenClawConfig;
  agentDir?: string;
  profileId?: string;
  preferredProfile?: string;
}): Promise<ApiKeyInfo | null>
```

**认证来源**:
1. 配置文件 (`cfg.models.providers[providerId].apiKey`)
2. 环境变量
3. Profile 系统
4. 运行时设置

**认证类型**:
- Bearer Token (OpenAI, Groq)
- API Key Header (Google: `x-goog-api-key`)
- Custom Token (Deepgram: `Token {key}`)

### 5.2 限流和超时

**超时配置**:
```typescript
const DEFAULT_TIMEOUT_SECONDS: Record<MediaUnderstandingCapability, number> = {
  image: 60,
  audio: 60,
  video: 120,
};
```

**大小限制**:
```typescript
const DEFAULT_MAX_BYTES: Record<MediaUnderstandingCapability, number> = {
  image: 10 * MB,
  audio: 20 * MB,
  video: 50 * MB,
};
```

**字符限制**:
```typescript
const DEFAULT_MAX_CHARS = 500;  // 图片和视频描述
// 音频转录无限制
```

### 5.3 SSRF 保护

**SSRF 策略**:
```typescript
await fetchWithSsrFGuard({
  url,
  fetchImpl: fetchFn,
  init,
  timeoutMs,
  policy: options?.ssrfPolicy,  // { allowPrivateNetwork: boolean }
  lookupFn,
  pinDns,
});
```

**默认行为**: 拒绝私有网络访问  
**配置覆盖**: `baseUrl` 设置时允许私有网络

### 5.4 错误处理

**跳过错误** (`MediaUnderstandingSkipError`):
```typescript
export type MediaUnderstandingSkipReason = 
  | "maxBytes"     // 文件过大
  | "timeout"      // 获取超时
  | "unsupported"  // 不支持的格式
  | "empty";       // 空输出
```

**错误恢复**:
- 跳过错误继续尝试下一个模型
- 失败错误记录但终止附件处理
- 决策系统记录所有尝试和结果

---

## 14.8　6. 配置系统

### 6.1 配置层次

```
1. 全局默认
   └─ defaults.ts

2. 全局工具配置
   └─ cfg.tools.media[image|audio|video]

3. 能力特定配置
   └─ cfg.tools.media[image|audio|video]

4. 模型条目配置
   └─ entry.{prompt, maxBytes, timeoutSeconds, etc.}
```

### 6.2 作用域决策

**作用域规则**:
```typescript
export type MediaUnderstandingScopeConfig = {
  default?: "allow" | "deny";
  rules?: Array<{
    action: "allow" | "deny";
    match?: {
      channel?: string;        // Slack, Discord, etc.
      chatType?: string;       // dm, channel, thread
      keyPrefix?: string;      // Session key prefix
    };
  }>;
};
```

**决策逻辑**:
```typescript
export function resolveMediaUnderstandingScope(params: {
  scope?: MediaUnderstandingScopeConfig;
  sessionKey?: string;
  channel?: string;
  chatType?: string;
}): MediaUnderstandingScopeDecision {
  // 按顺序匹配规则，返回第一个匹配的动作
  for (const rule of scope.rules ?? []) {
    if (matchChannel && matchChannel !== channel) continue;
    if (matchChatType && matchChatType !== chatType) continue;
    if (matchPrefix && !sessionKey.startsWith(matchPrefix)) continue;
    return rule.action;
  }
  
  // 默认动作
  return scope.default ?? "allow";
}
```

**使用场景**:
- 禁止特定渠道的媒体处理
- 仅允许特定会话前缀
- DM 和频道不同策略

### 6.3 提供商选项

**通用选项**:
```typescript
providerOptions?: {
  [providerId: string]: {
    [key: string]: string | number | boolean;
  };
};
```

**Deepgram 特定选项**:
```typescript
deepgram?: {
  detectLanguage?: boolean;    // 自动检测语言
  punctuate?: boolean;         // 添加标点
  smartFormat?: boolean;       // 智能格式化
};
```

**兼容性处理**:
```typescript
// 骆驼命名转下划线
normalizeDeepgramQueryKeys({
  detectLanguage: true,
  smartFormat: true
})
// → { detect_language: true, smart_format: true }
```

---

## 14.9　7. 输出格式化

### 7.1 单个输出

```typescript
export type MediaUnderstandingOutput = {
  kind: MediaUnderstandingKind;           // "audio.transcription" | "video.description" | "image.description"
  attachmentIndex: number;
  text: string;
  provider: string;
  model?: string;
};
```

### 7.2 格式化函数

**extractMediaUserText**: 提取用户原始文本
```typescript
// 输入: "<media:image.jpg> Describe this"
// 输出: "Describe this"

// 输入: "<media:image.jpg>"
// 输出: undefined
```

**formatMediaUnderstandingBody**: 格式化完整消息体
```typescript
// 单个输出
[Audio]
User text:
What's in this audio?
Transcript:
This is the transcription...

// 多个输出
User text:
Describe these media
Image 1/2:
Description:
A red car...

Image 2/2:
Description:
A blue house...
```

**formatAudioTranscripts**: 音频专用格式
```typescript
// 单个: 直接返回文本
"Hello world"

// 多个: 带编号
Audio 1:
Hello world

Audio 2:
How are you?
```

---

## 14.10　8. 决策系统

### 8.1 决策类型

```typescript
export type MediaUnderstandingDecision = {
  capability: MediaUnderstandingCapability;
  outcome: MediaUnderstandingDecisionOutcome;
  attachments: MediaUnderstandingAttachmentDecision[];
};

export type MediaUnderstandingDecisionOutcome =
  | "success"      // 至少一个附件成功
  | "skipped"      // 跳过 (无模型, 无附件, 原生视觉)
  | "disabled"     // 配置禁用
  | "no-attachment" // 没有匹配的附件
  | "scope-deny";  // 作用域拒绝
```

### 8.2 附件决策

```typescript
export type MediaUnderstandingAttachmentDecision = {
  attachmentIndex: number;
  attempts: MediaUnderstandingModelDecision[];  // 所有尝试
  chosen?: MediaUnderstandingModelDecision;     // 成功的尝试
};

export type MediaUnderstandingModelDecision = {
  provider?: string;
  model?: string;
  type: "provider" | "cli";
  outcome: "success" | "skipped" | "failed";
  reason?: string;
};
```

**决策日志**:
```typescript
// 成功示例
{
  capability: "audio",
  outcome: "success",
  attachments: [{
    attachmentIndex: 0,
    attempts: [
      { type: "provider", provider: "openai", model: "whisper-1", outcome: "success" }
    ],
    chosen: { type: "provider", provider: "openai", model: "whisper-1", outcome: "success" }
  }]
}

// 跳过示例
{
  capability: "image",
  outcome: "skipped",
  attachments: [{
    attachmentIndex: 0,
    attempts: [{
      type: "provider",
      provider: "anthropic",
      model: "claude-opus-4-6",
      outcome: "skipped",
      reason: "primary model supports vision natively"
    }],
    chosen: { ... }
  }]
}
```

### 8.3 决策摘要

**格式化摘要**:
```typescript
function formatDecisionSummary(decision: MediaUnderstandingDecision): string {
  // audio: success (2/3) via openai/whisper-1
  // video: skipped reason=no-attachment
  // image: success via anthropic/claude-opus-4-6
}
```

---

## 14.11　9. 高级功能

### 9.1 文件附件处理

**支持格式**:
- 文本文档: `.txt`, `.md`, `.csv`, `.json`, `.yaml`, `.xml`
- PDF 文档: 提取文本内容
- 代码文件: 语法高亮支持

**文本编码检测**:
```typescript
// UTF-8
new TextDecoder("utf-8", { fatal: true }).decode(buffer)

// UTF-16 LE/BE
resolveUtf16Charset(buffer)  // 检测 BOM 或字节分布

// Legacy CP1252
decodeLegacyText(buffer)  // Windows-1252 西欧语言
```

**MIME 类型覆盖**:
```typescript
// 根据文件扩展名强制 MIME 类型
const TEXT_EXT_MIME = new Map([
  [".csv", "text/csv"],
  [".tsv", "text/tab-separated-values"],
  [".yaml", "text/yaml"],
  // ...
]);
```

**输出格式**:
```xml
<file name="document.pdf" mime="application/pdf">
Extracted text content...
</file>
```

### 9.2 模板变量

**支持的上下文变量**:
```typescript
MsgContext {
  MediaPath, MediaUrl, MediaType,
  MediaPaths, MediaUrls, MediaTypes,
  // ... 其他变量
}
```

**CLI 模板变量**:
```typescript
{
  MediaPath: "/path/to/media.mp3",
  MediaDir: "/path/to",
  OutputDir: "/tmp/openclaw-media-cli-xxx",
  OutputBase: "/tmp/openclaw-media-cli-xxx/media",
  Prompt: "Transcribe the audio.",
  MaxChars: 500
}
```

### 9.3 并发控制

**工作池模式**:
```typescript
// 创建 N 个工作线程
const workers = Array.from({ length: limit }, async () => {
  while (true) {
    const index = next++;
    if (index >= tasks.length) break;
    results[index] = await tasks[index]();
  }
});

// 等待所有完成
await Promise.allSettled(workers);
```

**优势**:
- 控制并发数量
- 失败不影响其他任务
- 保持任务顺序

---

## 14.12　10. 安全特性

### 10.1 SSRF 防护

**默认策略**: 禁止访问私有网络
```typescript
const DEFAULT_SSRF_POLICY: SsrFPolicy = {
  allowPrivateNetwork: false,
  allowLinkLocal: false,
  allowLoopback: false,
};
```

**配置覆盖**: 
```typescript
// 自定义 baseUrl 时允许私有网络
const allowPrivate = Boolean(params.baseUrl?.trim());
await fetchWithTimeoutGuarded(url, init, timeoutMs, fetch, 
  allowPrivate ? { ssrfPolicy: { allowPrivateNetwork: true } } : undefined
);
```

### 10.2 文件大小限制

**多层检查**:
1. Content-Length 头检查
2. 下载过程中检查
3. Buffer 大小验证

**跳过机制**:
```typescript
if (buffer.length > maxBytes) {
  throw new MediaUnderstandingSkipError(
    "maxBytes",
    `Attachment exceeds maxBytes ${maxBytes}`
  );
}
```

### 10.3 XML 注入防护

**文件块转义**:
```typescript
function xmlEscapeAttr(value: string): string {
  return value.replace(/[<>&"']/g, (char) => XML_ESCAPE_MAP[char]);
}

function escapeFileBlockContent(value: string): string {
  return value
    .replace(/<\s*\/\s*file\s*>/gi, "&lt;/file&gt;")
    .replace(/<\s*file\b/gi, "&lt;file");
}
```

### 10.4 MIME 类型验证

**白名单机制**:
```typescript
const DEFAULT_INPUT_FILE_MIMES = [
  "application/pdf",
  "text/plain",
  "text/markdown",
  "text/csv",
  "application/json",
  // ...
];

const allowedMimes = new Set(limits.allowedMimes);
if (!allowedMimes.has(mimeType)) {
  // 跳过文件
}
```

---

## 14.13　11. 测试覆盖

### 11.1 测试文件

- `runner.auto-audio.test.ts` - 自动音频转录
- `runner.deepgram.test.ts` - Deepgram 集成
- `runner.vision-skip.test.ts` - 视觉跳过逻辑
- `attachments.ssrf.test.ts` - SSRF 防护
- `format.test.ts` - 格式化功能
- `resolve.test.ts` - 配置解析
- `scope.test.ts` - 作用域决策
- `apply.test.ts` - 集成测试

### 11.2 测试场景

**音频转录**:
- 自动发现 API keys
- CLI 工具回退
- 禁用配置
- 多附件处理

**图片理解**:
- 视觉模型跳过
- 多提供商支持
- 大小限制
- 超时处理

**文件处理**:
- 文本提取
- MIME 类型覆盖
- 编码检测
- PDF 解析

---

## 14.14　12. 性能优化

### 12.1 缓存策略

**二进制探测缓存**:
```typescript
const binaryCache = new Map<string, Promise<string | null>>();
```

**Gemini CLI 探测缓存**:
```typescript
const geminiProbeCache = new Map<string, Promise<boolean>>();
```

### 12.2 延迟加载

**附件缓存**: 仅在首次访问时加载
**文件状态**: 延迟 stat() 调用
**远程资源**: 按需获取

### 12.3 并发处理

**能力并发**: 图片、音频、视频并行处理
**附件并发**: 多个附件同时处理
**可配置并发数**: 默认 2，可调整

---

## 14.15　13. 扩展性

### 13.1 添加新提供商

```typescript
// 1. 实现接口
export const newProvider: MediaUnderstandingProvider = {
  id: "new-provider",
  capabilities: ["image", "audio"],
  describeImage: async (req) => { /* ... */ },
  transcribeAudio: async (req) => { /* ... */ },
};

// 2. 注册到 providers/index.ts
const PROVIDERS: MediaUnderstandingProvider[] = [
  // ...
  newProvider,
];

// 3. 添加到自动发现列表
export const AUTO_IMAGE_KEY_PROVIDERS = [
  // ...
  "new-provider",
];
```

### 13.2 添加 CLI 工具

```typescript
async function resolveCustomCliEntry(): Promise<MediaUnderstandingModelConfig | null> {
  if (!(await hasBinary("custom-tool"))) {
    return null;
  }
  return {
    type: "cli",
    command: "custom-tool",
    args: ["{{MediaPath}}", "--output", "{{OutputDir}}"],
  };
}

// 添加到自动发现
const localAudio = await resolveCustomCliEntry();
if (localAudio) {
  return [localAudio];
}
```

### 13.3 自定义配置

**全局配置**:
```yaml
tools:
  media:
    concurrency: 4
    audio:
      enabled: true
      maxBytes: 25MB
      timeoutSeconds: 90
      models:
        - provider: deepgram
          model: nova-2
          language: en
```

**会话配置**:
```yaml
tools:
  media:
    image:
      enabled: true
      scope:
        default: deny
        rules:
          - action: allow
            match:
              channel: slack
              keyPrefix: "premium-"
```

---

## 14.16　14. 最佳实践

### 14.1 选择提供商

**图片描述**:
- 最佳质量: Anthropic Claude
- 最快速度: Google Gemini
- 成本优化: MiniMax

**音频转录**:
- 英文语音: OpenAI Whisper
- 多语言: Google Gemini
- 实时场景: Deepgram
- 本地处理: whisper.cpp

**视频描述**:
- 当前仅 Google Gemini 支持

### 14.2 性能调优

**减少延迟**:
- 使用本地 CLI 工具
- 减少文件大小
- 调整超时时间

**提高吞吐量**:
- 增加并发数
- 使用更快的模型
- 启用缓存

### 14.3 成本优化

**选择策略**:
- 音频: Deepgram (按秒计费)
- 图片: MiniMax (成本较低)
- 视频: Gemini (唯一选择)

**配置优化**:
- 限制 `maxChars`
- 设置 `maxBytes`
- 使用作用域限制

---

## 14.17　15. 故障排除

### 15.1 常见问题

**Q: 音频转录失败**
A: 检查文件格式、大小限制、API key

**Q: 图片描述为空**
A: 检查模型是否支持视觉、文件大小

**Q: 视频处理超时**
A: 增加超时时间、压缩视频、使用更快的模型

**Q: CLI 工具未找到**
A: 检查 PATH 环境变量、工具是否安装

### 15.2 调试技巧

**启用详细日志**:
```bash
export OPENCLAW_VERBOSE=1
```

**检查决策**:
```typescript
console.log(ctx.MediaUnderstandingDecisions);
```

**测试提供商**:
```typescript
const provider = getMediaUnderstandingProvider("openai", registry);
console.log(provider?.capabilities);
```

---

## 总结

OpenClaw 的 Media Understanding 系统是一个设计精良的多媒体处理框架，具有以下优势：

1. **多提供商支持**: 7+ 提供商，覆盖主流 AI 服务
2. **智能回退**: 自动发现和回退机制
3. **统一接口**: 一致的 API 调用方式
4. **安全可靠**: SSRF 防护、大小限制、错误处理
5. **高度可配置**: 作用域、并发、模型选择
6. **扩展性强**: 易于添加新提供商和 CLI 工具

**适用场景**:
- 智能客服 (图片理解、语音转文字)
- 内容审核 (图片/视频分析)
- 自动化办公 (文档处理)
- 多媒体搜索 (媒体内容索引)

**代码质量**: 清晰的架构、完善的类型定义、良好的测试覆盖

## Media Understanding 4 步处理（v2.0）

> 主图源：`14-Media Understanding 系统.md` 接收→预处理→识别→结构化

```mermaid
flowchart TD
    In([媒体输入<br/>图片/音频/视频]):::c1
    In --> S1[1 接收 + 格式识别]:::c2
    S1 --> S2[2 预处理<br/>缩放/转码/采样]:::c2
    S2 --> S3[3 识别<br/>OCR / ASR / 物体检测]:::c2
    S3 --> S4[4 结构化输出]:::c2
    S4 --> Bus([统一事件总线]):::c1
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
```

**4 步处理**：接收→预处理→识别→结构化。**预处理（缩放/转码）是"降本"——把大媒体变成 AI 可处理的尺寸**。

---

**上一章**：[第 13 章　会话管理模块](13-会话管理模块)
**下一章**：[第 15 章　媒体核心模块](15-媒体核心模块)
