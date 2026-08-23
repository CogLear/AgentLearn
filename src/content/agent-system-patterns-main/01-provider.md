# 第 1 章　Provider / LLM 抽象层

> **本部分**：第二部分：九大模块
> **来源**：综合对比（基于已写完的 5 个项目）
> **覆盖项目**：Claude Code v2.1.88 · OpenCode v1.2.27 · Pi Agent v0.83.0 · DeerFlow 2.0 · OpenClaw
> **阅读时间**：约 8 分钟
> **上一章**：[概述](/project/agent-system-patterns-main/overview)
> **下一章**：[第 2 章　Agent 循环](/project/agent-system-patterns-main/02-agent-loop)

> 协议是少的，端点是多的——这是 N×M → N+M 的必然优化

### 1.1　目标

让上层（Agent 循环、工具调用、流式响应）**不关心**当前调用的是哪个模型。理想状态下，切换模型就是改一行配置。

### 1.2　实现对比

| 项目 | 抽象方式 | 支持范围 | 关键设计 |
|------|----------|----------|----------|
| **Claude Code** | 不抽象（紧耦合 Anthropic） | 1 家 + 多云部署 | 7 级认证链、Anthropic 优先；通过多云端点扩展 |
| **OpenCode** | Vercel AI SDK 适配 | 20+ 内置 + 任意 OpenAI-兼容 | `BUNDLED_PROVIDERS` 静态注册表 + `CUSTOM_LOADERS` 动态配置 |
| **Pi Agent** | **Api / Provider 二分** | 38 家，约 10 种"方言" | 协议是少的、端点是多的；`pi-ai` 独立子包 |
| **DeerFlow** | LangChain `BaseChatModel` | 10+ via LangChain | 标准 LangChain 抽象；模型选择由 `model_name` 决定 |
| **OpenClaw** | 自实现 `Provider` 抽象 | 多家 | 类似 Pi，但更"实用化"：直接管理 API key、计费、切换 |

### 1.3　共同的设计要点

无论哪种抽象，下面这些设计点几乎被 5 个项目一致采用：

1. **统一输入**：`Context` / `Messages` / `Prompt`——上层只发规范化的"消息数组 + 工具列表 + 系统提示词"，不涉及具体协议。
2. **统一输出**：所有响应折叠为 `AssistantMessage`（或等价结构），携带规范化的 `usage`（input / output / cacheRead / cacheWrite / reasoning tokens）。
3. **统一的 stop reason**：Anthropic 的 `end_turn`、OpenAI 的 `stop`、各家"达到上限"都被映射到一组有限的枚举值（Pi 是 6 个：`stop / toolUse / length / error / aborted / ...`）。
4. **流式响应原语**：`AsyncIterable<Event>` 或 `EventStream`——把 provider 原生的 SSE 增量事件翻译成统一事件词汇。
5. **失败是数据**：`error` 是一个流事件，不是异常（Pi 最纯粹）。`result()` 在失败时也正常 resolve，返回的 `AssistantMessage` 携带 `stopReason: "error"`。
6. **错误模式匹配**：识别"上下文溢出"是 5 个项目都做的事。OpenCode 维护了 15 个正则匹配不同 provider 的"prompt too long"提示信息：

   ```typescript
   // opencode error.ts
   const OVERFLOW_PATTERNS = [
     /prompt is too long/i,                       // Anthropic
     /input is too long for requested model/i,    // Bedrock
     /exceeds the context window/i,               // OpenAI
     /input token count.*exceeds the maximum/i,   // Google
     // ... 还有 11 个
   ]
   ```

### 1.4　关键差异：协议/端点二分

Pi Agent 的 `pi-ai` 给出了一种值得专门讨论的设计：

> **协议（Api）是少的，端点（Provider）是多的。**

- **Api** = 怎么和"一族"服务器对话：约 10 种线缆协议（`openai-completions`、`anthropic-messages`、`google-generative-ai` 等）。
- **Provider** = 具体连到哪个服务：约 38 个端点（OpenAI / Anthropic / OpenRouter / Groq / ...），每个 Provider 携带 `baseUrl`、认证、模型目录、到 1~N 个 Api 的绑定。

```typescript
// pi-ai 里的样子（简化）
const BUNDLED_PROVIDERS = {
  "anthropic": createAnthropicProvider,    // 绑定 anthropic-messages
  "openai": createOpenAIProvider,          // 绑定 openai-completions + openai-responses
  "openrouter": createOpenRouterProvider,  // 复用 openai-completions
  // ...
}
```

**意义**：新增一个"说 OpenAI 方言"的提供商，只需写一个工厂函数和一个模型目录，**不动任何协议代码**。从 N×M 的适配代码量降为 N+M。

把 Pi 的 Api / Provider 二分画出来，就是 N+M 的具体形态：

```mermaid
flowchart LR
    subgraph Api["<b>Api 层 · 10 种协议</b><br/>(怎么和服务族群对话)"]
        direction TB
        A1[openai-completions]
        A2[openai-responses]
        A3[anthropic-messages]
        A4[google-generative-ai]
        A5[bedrock]
        A6[其他 5 种]
    end

    subgraph Provider["<b>Provider 层 · 38 个端点</b><br/>(具体连到哪个服务)"]
        direction TB
        P1[Anthropic]
        P2[OpenAI]
        P3[OpenRouter]
        P4[Azure OpenAI]
        P5[Groq]
        P6[DeepSeek]
        P7[其他 32 个]
    end

    P1 --> A3
    P2 --> A1
    P2 --> A2
    P3 --> A1
    P4 --> A1
    P4 --> A2
    P5 --> A1
    P6 --> A1
    P7 -.-> A1
    P7 -.-> A3
    P7 -.-> A4

    style A1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style A2 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style A3 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style A4 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style A5 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style A6 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style P1 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    style P2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    style P3 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    style P4 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    style P5 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    style P6 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    style P7 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
```

**对比意义**：

- **左侧 6 个 Api**（协议）是"少"——只有 10 种左右，覆盖了所有 LLM 方言
- **右侧 7 个 Provider**（端点）是"多"——38 个，每个独立
- **中间的连线**是 Provider 到 Api 的"绑定关系"——一个 Provider 绑 1~N 个 Api

**为什么 N+M 不是 N×M**：

- 走 N×M 路线：每个 Provider 写一套"协议适配"，10 个 Api × 38 个 Provider = 380 份代码
- 走 N+M 路线：10 个 Api 实现一次 + 38 个 Provider 写"端点配置"，总共 48 份代码
- 节省 ~7x 代码量 + 维护成本

OpenCode 走的是 Vercel AI SDK 这条更"现成"的路——把这件事外包给一个成熟的生态。两种路线各有取舍：Pi 的内部实现更可控但更重；OpenCode 借用 SDK 更轻但要接受 SDK 的限制。

### 1.5　模型目录是数据，不是代码

4 个项目（OpenCode / Pi / OpenClaw / DeerFlow）都从 **models.dev** 这个数据源拉取模型元数据：

- 模型 ID、context window、价格、reasoning 能力、输入模态
- 每小时后台异步刷新，本地缓存，离线时使用编译时内嵌快照
- `models.generated.ts` 是生成物，永远不要手改（Pi 的 AGENTS.md 明确写了这一点）

**意义**：当某个厂商发布新模型时，用户无需升级应用——下次自动刷新就能看到。

models.dev → Agent 应用的数据流：

```mermaid
flowchart LR
    Src["<b>models.dev</b><br/>社区维护的<br/>模型元数据库"]
    Cache["<b>本地缓存</b><br/>~/.cache/models.dev/<br/>每小时异步刷新"]
    App["<b>Agent 应用</b><br/>(OpenCode / Pi / OpenClaw / DeerFlow)"]
    Embedded["<b>编译时快照</b><br/>models.generated.ts<br/>(离线兜底)"]

    Src -->|每 1h 拉取| Cache
    Cache -->|启动时读 + 增量| App
    App -.->|离线时 fallback| Embedded

    style Src fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style Cache fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    style App fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    style Embedded fill:#fadcdc,stroke:#a83838,color:#5e1f1f
```

**数据流 4 个关键设计**：

- **左侧** models.dev 是单一数据源——4 个项目都从它拉，避免"各自维护价格表"
- **中间** 缓存层是"每小时后台异步刷"——用户启动 Agent 不阻塞、不联网
- **右侧** 应用层"启动时读缓存 + 增量更新"——常见模型立即可用
- **虚线** fallback 到编译时快照——离线场景仍能工作（虽然模型目录可能陈旧）

**为什么这个设计 work**：

- **价格变化点可追溯**：刷新时记录 `lastRefreshedAt`，metric 能看到"价格变化点"
- **离线/在线行为一致**：用户不会感觉到"突然多了/少了模型"
- **运营成本低**：4 个项目共享数据源，社区维护一个地方

### 1.6　实战陷阱：Provider 抽象最常踩的 5 个坑

Provider 抽象的"统一输入 / 统一输出"听上去干净，落地时撞到 5 个具体问题：

1. **error 信息跨 provider 不一致 → 15 个正则的由来**  
   "上下文溢出"在 5 个 LLM 服务商有 5 种表达：  
   - Anthropic：`"prompt is too long"`  
   - OpenAI：`"exceeds the context window"`  
   - Google：`"input token count.*exceeds the maximum"`  
   - xAI：`"maximum prompt length is \d+"`  
   - 本地 llama.cpp：`"exceeds the available context size"`  
   
   **坑**：如果只匹配 `prompt is too long`，OpenAI 用户**永远收不到错误**——上层以为是"未知错误"，触发通用重试，浪费配额。  
   **对策**（OpenCode 走了最远）：15 个正则覆盖 5 大云端 + 4 个聚合 + 3 个本地 + 2 个国产 + 1 个 HTTP 413。  
   **经验法则**：error 匹配是**经验活**——必须看 10+ 个 provider 的真实报错信息才能写出可用的正则集。

2. **`usage` 字段缺失导致计费和压缩失效**  
   多数 provider 在流式响应中**最后一个 chunk** 才给 `usage`，但有些 provider（特别是本地推理）**永远不给**。  
   **坑**：如果代码假设 `usage` 一定存在，计费统计会显示 0，压缩判断（"token 超过 N 触发"）会失效。  
   **对策**：  
   - Pi：`usage` 缺失时用 `estimateTokens()` 估算（基于字符数 × 0.75）  
   - OpenCode：`usage` 缺失时打 warning 但不 crash，估算值用于 metric  
   - Claude Code：在 deps 注入 `tokenCounter`，可由测试替换  
   
   关键：**必须把"usage 缺失"当成"已知情况"**——不要 try/catch 吞掉，那会掩盖真实问题。

3. **流式响应提前结束**  
   Provider 在以下情况会**突然中断流**：  
   - 网络断开（SSE 连接超时）  
   - Provider 后端崩溃  
   - 用户主动 abort  
   
   **坑**：流提前结束时，循环看到的最后一个事件是 `message_stop` 还是什么都没有？不同 provider 行为不同。  
   **对策**（Pi 最优雅）：把"流提前结束"建模成 `stopReason: "aborted"` 的正常结束，**不抛异常**。消费者通过 `stopReason` 区分"模型主动结束"和"流中断"。  
   **更深层对策**：在循环里加超时——`Promise.race([stream, timeout])` 强制 N 秒无事件就报 aborted。

4. **模型目录过期 → 新模型看不到**  
   `models.dev` 每小时刷新一次——但**有些模型 1 周内就改了价格或 context window**。  
   **坑**：用户付费用了新价格模型，但 OpenCode 还在用旧价格计费，**用户多付钱**。  
   **对策**：  
   - Pi：刷新后**失效当前 session 的 usage 缓存**——避免旧价格用于新调用  
   - OpenCode：刷新时记录 `lastRefreshedAt`，metric 里能看出"价格变化点"  
   - 关键：**模型目录变更必须可观测**——不能"静默切换"

5. **OAuth token 跨 session 失效**  
   Anthropic、OpenAI 都提供 OAuth（ChatGPT Plus 用户、Claude Pro 用户）——但 OAuth token **有 1 小时 TTL**。  
   **坑**：用户的 long-running session 跑 2 小时后 OAuth 失效，下一次 LLM 调用 401，但错误信息只是"Unauthorized"，**看不出是 OAuth 过期**。  
   **对策**（Pi 的 ExecutionEnv）：  
   ```typescript
   // 每次调用都解析 token，而不是缓存
   const apiKey = await env.getApiKey(provider)
   // 失败时自动 refresh OAuth
   if (error.status === 401 && provider.authType === 'oauth') {
     await env.refreshOAuthToken(provider)
     return retry()
   }
   ```  
   OpenCode 类似，但**用 `getApiKey` 包装**让 token 解析"看起来"是同步的，**实际每次都查最新值**。

### 1.7　源码定位：5 个项目的 Provider 实现在哪里

| 项目 | 核心文件 | 关键类型 / 函数 |
|------|----------|-----------------|
| **Claude Code** | `src/services/api/{anthropic,bedrock,vertex,foundry}.ts` + `src/utils/apiError.ts` | `AnthropicClient` / `BedrockClient` / 7 级认证链 / `isContextOverflow()` |
| **OpenCode** | `packages/ai-sdk/src/providers/*` + `packages/opencode/src/provider/{registry,transform,error}.ts` | `BUNDLED_PROVIDERS` / `CUSTOM_LOADERS` / `OVERFLOW_PATTERNS`（15 个正则） |
| **Pi Agent** | `packages/pi-ai/src/{providers,apis,utils}/*` | `Api` 类型（10 种协议） / `Provider` 类型（38 个） / `pi-ai` 独立包 |
| **DeerFlow** | `src/agents/models/{chat_model_list,base_chat_model,fallback_chat_model}.py` | `BaseChatModel` / `FallbackChatModel` / LangChain 适配层 |
| **OpenClaw** | `packages/infra/src/provider/*.ts` + `packages/infra/src/api-key.ts` | `ProviderRegistry` / `getApiKey()` / 模型元数据缓存 |

**快速读法建议**：
- 想看"Api/Provider 二分" → 读 Pi 的 `packages/pi-ai/src/types.ts`，注意 `Api = "openai-completions" | ...` 和 `Provider = { baseUrl, api: Api, models: Model[] }`
- 想看"15 个 overflow 正则" → 读 OpenCode 的 `provider/error.ts` 的 `OVERFLOW_PATTERNS` 数组
- 想看"7 级认证链" → 读 Claude Code 的 `services/api/auth.ts` 的 `resolveApiKey()` 链
- 想看"models.dev 客户端" → 读 OpenCode 的 `provider/models-dev.ts` 的 `fetchAndCache()` 函数
- 想看"OAuth 短期 token" → 读 Pi 的 `pi-ai/src/utils/auth.ts` 的 `getApiKey()` 包装

### 1.8　决策记录：3 种 Provider 抽象路线的取舍

5 个项目选了 3 种本质不同的 Provider 抽象路线。理解每条的"为什么"能帮你快速选型：

**路线 1：紧耦合单家（Claude Code）**
- 代码：直接调 Anthropic SDK，无抽象
- **优势**：能用所有 Anthropic-specific 特性（prompt cache、artifacts、extended thinking）
- **劣势**：用户被绑死 Anthropic
- **适合**：模型公司自研产品（Anthropic 的 Claude Code）

**路线 2：借用成熟 SDK（OpenCode）**
- 代码：Vercel AI SDK + 自己的 transform 层
- **优势**：20+ provider 零开发量
- **劣势**：被 SDK 的 API 设计锁死，定制受限
- **适合**：想快速支持多家的产品

**路线 3：自实现 Api/Provider 二分（Pi Agent）**
- 代码：`pi-ai` 子包，38 个 provider × 10 种协议
- **优势**：最大灵活度，新增 provider 成本极低（一个工厂函数 + 模型目录）
- **劣势**：开发量大，维护成本高
- **适合**：追求极致控制权、愿意投入基础设施的团队

**关键判断**：选 Provider 路线时，问自己 3 个问题：

1. **团队是模型公司还是工具公司？**  
   模型公司 → 路线 1（Anthropic 没必要支持 OpenAI）  
   工具公司 → 路线 2 或 3

2. **目标用户会不会经常切换模型？**  
   会 → 路线 2（Vercel AI SDK 生态成熟）  
   不会 → 路线 1（更简单）

3. **团队愿意投入基础设施吗？**  
   愿意 → 路线 3（Pi 的 pi-ai 是一次性投入，长期受益）  
   不愿意 → 路线 2

**为什么不都用 Vercel AI SDK**：Pi 没用 Vercel AI SDK 的关键原因是**控制粒度**——Vercel AI SDK 的 transform 层是它自己定义的"中间格式"，要支持特殊功能（prompt cache、extended thinking）必须 fork SDK。Pi 选择"自己掌握"换取最大灵活性。

**DeerFlow 为什么是异类**：它用 LangChain `BaseChatModel` 而不是自实现——因为 LangChain 在 Python 生态的等价物（Vercel AI SDK 的 Python 版）是 LangChain 本身。**Python 生态的事实标准**。

---

**上一章**：[概述](/project/agent-system-patterns-main/overview)
**下一章**：[第 2 章　Agent 循环](/project/agent-system-patterns-main/02-agent-loop)
