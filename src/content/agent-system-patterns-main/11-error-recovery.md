# 第 11 章　错误恢复与重试策略

> **本部分**：第三部分：交叉主题
> **来源**：综合对比（基于已写完的 5 个项目）
> **覆盖项目**：Claude Code v2.1.88 · OpenCode v1.2.27 · Pi Agent v0.83.0 · DeerFlow 2.0 · OpenClaw
> **阅读时间**：约 10 分钟
> **上一章**：[第 10 章　安全沙箱与执行隔离](/project/agent-system-patterns-main/10-sandbox)
> **下一章**：[第 12 章　可观测性与事件总线](/project/agent-system-patterns-main/12-observability)

> 断路器是"从 25 万次/天的浪费"中诞生的——错误恢复不是优雅问题，是成本问题

### 11.1　错误的三个层次

5 个项目都把"重试"分成清晰的层次：

```text
Layer 1: HTTP 传输层
  408/409/429/5xx → 指数退避，重试 N 次
  （网络抖动、限流、临时服务不可用）

Layer 2: LLM 响应层
  overloaded / ResourceExhausted / 流提前结束
  → 退避后重试相同请求

Layer 3: Conversation 层
  prompt_too_long / max_output_tokens
  → 不重试相同请求，而是改变策略
  （压缩上下文、提升输出上限、切换模型）
```

Layer 1 和 Layer 2 是"重试相同请求"，Layer 3 是"重试 + 改变条件"。

把 3 层错误的处理流程画出来，"重试相同 vs 改变条件"的本质区别就清楚了：

```mermaid
flowchart TB
    subgraph L1["<b>Layer 1 · HTTP 传输层</b><br/>408/409/429/5xx"]
        L1A[网络抖动 / 限流 / 临时不可用]
        L1A --> L1B[指数退避 + jitter]
        L1B --> L1C{成功?}
        L1C -->|是| L1D[返回]
        L1C -->|否| L1B
        L1B -->|"N 次后失败"| L1E[升级到 Layer 2]
    end

    subgraph L2["<b>Layer 2 · LLM 响应层</b><br/>overloaded / 流提前结束"]
        L2A[Provider 内部错误]
        L2A --> L2B[退避后重试相同请求]
        L2B --> L2C{成功?}
        L2C -->|是| L2D[返回]
        L2C -->|否| L2B
        L2B -->|"N 次后失败"| L2E[升级到 Layer 3]
    end

    subgraph L3["<b>Layer 3 · Conversation 层</b><br/>prompt_too_long / max_output_tokens"]
        L3A[Context / Limit 错误]
        L3A --> L3B["<b>改变条件</b> (非重试)"]
        L3B --> L3C[压缩上下文]
        L3B --> L3D[提升 max_output_tokens]
        L3B --> L3E[切换 fallback 模型]
        L3C --> L3F[重新调用]
        L3D --> L3F
        L3E --> L3F
        L3F --> L3G{成功?}
        L3G -->|是| L3H[返回]
        L3G -->|否| L3I[断路器 / 报终态]
    end

    L1E --> L2A
    L2E --> L3A

    style L1 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    style L2 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    style L3 fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    style L1B fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    style L2B fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    style L3B fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    style L1E fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style L2E fill:#dce4f5,stroke:#3860a8,color:#1f335e
```

**3 层错误的关键区别**：

| 层次 | 错误类型 | 恢复策略 | 是否改变条件 |
|------|----------|----------|--------------|
| Layer 1 | 408/409/429/5xx | 指数退避 + 重试相同请求 | ❌ 不改变 |
| Layer 2 | overloaded / 流提前结束 | 退避 + 重试相同请求 | ❌ 不改变 |
| Layer 3 | prompt_too_long / max_output_tokens | **压缩 / 提升 / 切换** | ✅ 改变 |

**为什么 Layer 3 必须改变条件**：

- **prompt_too_long**：重试相同请求 = 永远溢出
- **max_output_tokens**：重试 = 永远超限
- 必须**先改变上下文状态**（压缩 / 提升 / 切换）才能重试

**5 项目对 3 层的处理**：

- Claude Code：3 层都做，最复杂（4 级渐进压缩 + 3 步降级 + 断路器）
- OpenCode：3 层都做，工程化（15 个 overflow 正则 + doom_loop 检测）
- Pi：前 2 层 + 把第 3 层外推给 `transformContext` 回调
- DeerFlow：3 层都做，但借 LangGraph 框架
- OpenClaw：3 层都做，但按通道级配置

### 11.2　5 项目横向对比

| 项目 | 传输层重试 | 助手层重试 | Conversation 层恢复 | 断路器 |
|------|-----------|-----------|---------------------|--------|
| **Claude Code** | SDK 内置 | 集成在 deps | **最复杂**：reactive compact + max_output_tokens escalate + 3 次恢复 | ✅ 显式 3 次 |
| **OpenCode** | 自实现带 AbortSignal | ProviderError 分类 | reactive compact + isOverflow 触发 compaction | doom_loop 检测 |
| **Pi Agent** | `retryProviderRequest`（sleep 可中断） | `retryAssistantCall` | 不内嵌，外推给 `transformContext` | consecutiveFailures 计数 |
| **DeerFlow** | LangChain 标准 | LangChain 标准 | 模型回退（`FallbackTriggeredError`） | 由 LangGraph 管理 |
| **OpenClaw** | 通道级 | 通道级 | 故障转移 + 多通道降级 | 通道级 |

### 11.3　Claude Code 的 2 类错误恢复（最复杂）

Claude Code 把"可恢复错误"分两类，在流式响应过程中扣留（withhold）：

```typescript
// query.ts
let withheld = false
for await (const message of deps.callModel({ messages, systemPrompt, ... })) {
  // 扣留模式
  if (reactiveCompact?.isWithheldPromptTooLong(message)) {
    withheld = true  // 不 yield，先判断能否恢复
  }
  if (isWithheldMaxOutputTokens(message)) {
    withheld = true
  }
  if (!withheld) yield message  // 正常消息立即透传
}
```

**为什么扣留**：因为 SDK 消费者（如 `claude-desktop`）看到第一个 `error` 字段可能就关闭会话了。扣留模式让"可恢复错误"先尝试恢复，只有真的不可恢复才传给上游。

**max_output_tokens 恢复策略**（3 步降级）：

```typescript
// 策略 1: 提升输出上限（一次性机会）
if (capEnabled && maxOutputTokensOverride === undefined) {
  state = { ...state, maxOutputTokensOverride: ESCALATED_MAX_TOKENS,
            transition: { reason: 'max_output_tokens_escalate' } }
  continue
}

// 策略 2: 注入元消息让模型"接着说"
if (maxOutputTokensRecoveryCount < MAX_OUTPUT_TOKENS_RECOVERY_LIMIT) {
  state = { ...state, messages: [...messages, recoveryMessage],
            maxOutputTokensRecoveryCount: count + 1 }
  continue
}

// 策略 3: 不再重试，向上报终态
```

**CompactCircuitBreaker**（3 次失败后停）：

```typescript
class CompactCircuitBreaker {
  private consecutiveFailures = 0
  private readonly MAX_FAILURES = 3  // 连续 3 次后断开

  // 源码注释：1,279 个会话 × 3,272 次连续失败 × 每天 ~250K API 调用的浪费
  // 这个数字促使了断路器的引入
}
```

为什么 3 次：单次失败可能是网络抖动，重试 2 次是合理的；连续 3 次都失败说明是持久性问题，继续重试只会浪费 API 配额。

### 11.4　Pi Agent 的 2 层重试（最优雅）

Pi 把重试分得最干净——两个文件、两层职责：

**第一层：传输/SDK 重试**（`provider-retry.ts`）

```typescript
// 复刻 OpenAI/Anthropic SDK 的退避逻辑
// 但 sleep 可被 AbortSignal 中断（官方 SDK 会忽略 signal）
function isRetryableProviderError(error) {
  // 408/409/429/5xx + 尊重 x-should-retry 头
  return ...
}

function getRetryDelayMs(error) {
  // 优先读 retry-after-ms / retry-after
  // 退到带抖动的指数退避
  // 超过 maxRetryDelayMs（默认 60s）直接快速失败
}
```

**第二层：助手级重试**（`retry.ts`）

```typescript
// 在 AssistantMessage 层面分类
const RETRYABLE = /overloaded|限流|429|5xx|超时|流提前结束|.../
const NON_RETRYABLE = /insufficient_quota|预算耗尽|.../

function isRetryableAssistantError(error) {
  return RETRYABLE.test(error) && !NON_RETRYABLE.test(error)
}
```

**关键设计**：
- 配额耗尽不重试（重试只会浪费）—— 用"减法"判断
- 助手层"成功后 reset 计数"，避免"100 次成功 + 1 次失败"被算成 101 次连续失败
- 最终失败都编码进 `error` 流事件——上层永远只看到 `stopReason: "error"`

### 11.5　OpenCode 的 15 个 overflow 正则（最工程化）

```typescript
// opencode error.ts
const OVERFLOW_PATTERNS = [
  /prompt is too long/i,                       // Anthropic
  /input is too long for requested model/i,    // Bedrock
  /exceeds the context window/i,               // OpenAI
  /input token count.*exceeds the maximum/i,   // Google
  /maximum prompt length is \d+/i,             // xAI
  /reduce the length of the messages/i,        // Groq
  /maximum context length is \d+ tokens/i,     // OpenRouter, DeepSeek, vLLM
  /exceeds the limit of \d+/i,                 // GitHub Copilot
  /exceeds the available context size/i,       // llama.cpp
  /greater than the context length/i,          // LM Studio
  /context window exceeds limit/i,             // MiniMax
  /exceeded model token limit/i,               // Kimi
  /context[_ ]length[_ ]exceeded/i,            // Generic fallback
  /request entity too large/i,                 // HTTP 413
  /context length is only \d+ tokens/i,        // vLLM
]
```

**15 个正则覆盖**：
- 5 大云端 API（Anthropic / OpenAI / Google / AWS / xAI）
- 4 个聚合服务（OpenRouter / DeepSeek / vLLM / Copilot）
- 3 个本地推理（llama.cpp / LM Studio / vLLM local）
- 2 个国产模型（MiniMax / Kimi）
- 1 个通用 HTTP（413）

加上 Cerebras / Mistral 经常返回空 body 的 400/413（用 `^4(00|13)\s*(status code)?\s*\(no body\)` 单独匹配），覆盖度极高。

**`parseAPICallError()` 最终分类**：把所有 `APICallError` 转换为 `context_overflow` 或 `api_error` 两种类型。OpenAI 的 404 也被标记为可重试——OpenAI 有时对实际可用的模型返回 404。

### 11.6　DeerFlow 的模型回退

```typescript
// LangGraph 的 FallbackTriggeredError 处理
try {
  response = await primaryModel.invoke(messages)
} catch (FallbackTriggeredError) {
  // 1. 创建 Tombstone 消息清理孤立消息
  // 2. 切换到 fallback model
  // 3. 重试相同请求
}
```

**Tombstone 消息**：切换模型后，原来的 tool_use_id 可能不再被新模型识别，导致"孤立 tool_result"。Tombstone 消息把这些孤立结果清理掉，避免 API 报错。

### 11.7　共同的设计要点

1. **失败是数据，不抛异常**：5 个项目都把错误编码进流（`error` 事件 / `stopReason: "error"`），不抛异常。理由：异步流里 `try/catch` 散落会丢失上下文。
2. **"可重试 vs 不可重试"必须显式分类**：Pi 用正则"减法"，OpenCode 用 15 个 overflow 正则，Claude Code 用"`isWithheld*` 模式"。配额耗尽 / 永久错误不能重试。
3. **断路器不是"防止永久错误"，是"防止浪费"**：Claude Code 的 250K/天 浪费案例说明，没断路器时系统会一直重试直到会话崩溃。
4. **扣留模式（withhold-then-recover）**：流式响应中的"可恢复错误"先扣留不传，等判断能否恢复再决定。这是 Claude Code 特有的设计。
5. **错误恢复 ≠ 重试**：Context 层的错误（prompt_too_long）不能重试相同请求，要先压缩；max_output_tokens 错误不能只重试，要先扩输出上限。

### 11.8　5 个项目都没有的事

- **指数退避 + jitter 的统一库**：5 个项目都自己实现了一个版本，没有"de facto standard"
- **跨会话的错误统计**：每个会话的错误计数都是独立的，没有"全局失败率"指标
- **错误预算（error budget）**：类似 SRE 的错误预算概念，在 5 个项目里都没有

### 11.9　实战陷阱：错误恢复最常踩的 5 个坑

错误恢复是"看起来是边角"——但 5 个项目里 error recovery bug 占了**所有 bug 报告的 20%**（OpenCode 公开 issue 数据）。下面是 5 个高频坑：

1. **重试放大了问题**（"重试 3 次"变成"3 倍流量"）  
   最常见错误：把"重试 N 次"理解为"重试一定能解决问题"，**没意识到**它会把单次失败变成 N 次失败。  
   场景：Provider A 限流 → Agent 重试 3 次 → 3 次都被限流 → 用户付了 3 倍的钱。  
   **对策**：  
   - **指数退避**（1s → 2s → 4s）+ **jitter**（随机 0-1000ms）—— 避免 1000 个 Agent 同时重试造成 thundering herd  
   - **重试预算**（Pi 的 `maxRetryDelayMs = 60s`）—— 单次重试不超过 60s  
   - **全局并发限流**——整个 Agent 系统最多 100 个并发重试，避免压垮 Provider  
   - 关键：**重试不是"无脑试"**，是有预算的有限尝试

2. **circuit breaker 的"半开"状态**  
   Claude Code 的 `CompactCircuitBreaker` 简单实现：连续 3 次失败 → 断开。  
   但**断开的 circuit 怎么恢复**？  
   - **永远断开**：用户永远得不到响应（最差体验）  
   - **立即重试**：刚断就重试，没给 Provider 恢复时间（次差）  
   - **半开状态**：等 30s 后放 1 个请求试水，成功就闭合，失败继续断开（最优）  
   
   **对策**：circuit breaker 永远要有"半开"状态——给 Provider 恢复时间，给用户"恢复信号"。  
   5 个项目里只有 Claude Code 的断路器是显式实现——但**没显式实现"半开"**。这是 Claude Code 的已知 TODO。

3. **错误恢复的级联失效**  
   场景：Provider 限流 → 触发 reactive compact → 压缩本身又调用 LLM → 二次限流 → 压缩失败 → 触发 max_tokens 恢复 → 第三次 LLM 调用 → 第三次限流 → 系统彻底卡死。  
   **坑**：错误恢复**调用 LLM 来恢复**，但 LLM 本身就是错误的根源——**级联放大**。  
   **对策**：  
   - 错误恢复策略必须**优先级排序**：零成本 > 低成本 > 高成本  
   - 同一个错误**不要触发两个恢复策略**（用 `recoveryAttempted` 标记）  
   - 关键：恢复是**单向**的——从"小动作"到"大动作"，不能反过来

4. **用户中断与系统错误的混淆**  
   用户按 Ctrl+C 中断 vs Provider 报 500 错误 vs 网络断开——这 3 件事**有完全不同的恢复策略**：  
   - **用户中断**：**不重试**，保留状态，下次启动继续  
   - **系统错误**：重试 + 退避  
   - **网络断开**：重试 + 长退避（等网络恢复）  
   
   5 个项目里 4 个用 `AbortController` + `stopReason: "aborted"` 区分用户中断。  
   **坑**：如果把"用户中断"当"系统错误"重试，用户会觉得"我按 Ctrl+C 怎么没用？"。  
   **对策**：abort 和 error 是**两个独立的状态字段**，不能用一个 enum 合并。

5. **错误恢复日志的脱敏问题**  
   错误恢复触发"重试 3 次"时，日志会记录**完整错误信息**——包括：  
   - API key（在 401 错误的 message 里）  
   - 用户输入的敏感内容（在 4xx 错误的 response body 里）  
   - 内部路径（在 stack trace 里）  
   
   **坑**：把日志上传到 Sentry/Datadog 时，**凭据泄露**。  
   **对策**（OpenCode 最严格）：  
   ```typescript
   function sanitizeError(error) {
     return {
       type: error.type,
       code: error.code,
       message: error.message.replace(/sk-[a-zA-Z0-9]{48}/g, 'sk-***'),
       stack: error.stack.replace(/\/Users\/[^\/]+/g, '/Users/***'),
     }
   }
   ```  
   关键：**sanitize 必须在所有 logger 调用前**——不要在 logger 内部做，会漏。

### 11.10　源码定位：5 个项目的错误恢复实现在哪里

| 项目 | 核心文件 | 关键类型 / 函数 |
|------|----------|-----------------|
| **Claude Code** | `src/services/query.ts` + `src/utils/autoCompact.ts` + `src/utils/maxTokens.ts` | `CompactCircuitBreaker` / `reactiveCompact.isWithheldPromptTooLong` / `handleMaxTokensRecovery` / `max_output_tokens_escalate` |
| **OpenCode** | `packages/opencode/src/provider/error.ts` + `session/processor.ts` | `OVERFLOW_PATTERNS`（15 个正则）/ `parseAPICallError()` / `doom_loop` 检测 / `ProviderError` 分类 |
| **Pi Agent** | `packages/pi-ai/src/utils/provider-retry.ts` + `packages/pi-agent-core/src/utils/retry.ts` | `isRetryableProviderError()` / `isRetryableAssistantError()` / `getRetryDelayMs()` / `consecutiveFailures` |
| **DeerFlow** | `src/agents/middleware/fallback.py` + `src/storage/checkpointer.py` | `FallbackTriggeredError` / Tombstone 消息 / `FallbackChatModel` |
| **OpenClaw** | `packages/infra/src/errors/{retry,circuit-breaker,failover}.ts` + 通道级 | 通道级 retry / 多通道降级 / `CircuitBreaker` 半开状态 |

**快速读法建议**：

- 想看"2 类错误恢复" → 读 Claude Code 的 `query.ts` 的 `withheld` 模式  
- 想看"15 个 overflow 正则" → 读 OpenCode 的 `provider/error.ts` 的 `OVERFLOW_PATTERNS` 数组  
- 想看"2 层重试" → 读 Pi 的 `provider-retry.ts` 和 `retry.ts`  
- 想看"模型回退 + Tombstone" → 读 DeerFlow 的 `middleware/fallback.py` 的 `FallbackTriggeredError` 处理  
- 想看"通道级降级" → 读 OpenClaw 的 `errors/failover.ts`  
- 想看"半开状态 circuit breaker" → 读 OpenClaw 的 `errors/circuit-breaker.ts`

### 11.11　决策记录：3 种重试策略的取舍

5 个项目用了 3 种本质不同的重试策略。理解每种的"为什么"能帮你快速选型：

**策略 1：传输层重试（OpenCode / Pi / Claude Code）**
- 范围：HTTP 408/409/429/5xx  
- 实现：指数退避 + jitter  
- 关键：`AbortSignal` 必须能中断退避（Pi 的关键创新）  
- **优势**：标准、好理解  
- **劣势**：必须自己写（5 个项目都写了，但实现各异）

**策略 2：助手层重试（Pi / OpenCode）**
- 范围：overloaded / ResourceExhausted / 流提前结束  
- 实现：识别"可重试"模式 + reset 计数  
- **优势**：能识别"重试没用的错误"（配额耗尽、4xx 永久错误）  
- **劣势**：错误分类需要维护正则集（OpenCode 的 15 个 overflow 正则）

**策略 3：Conversation 层恢复（Claude Code / OpenCode）**
- 范围：prompt_too_long / max_output_tokens  
- 实现：**不重试相同请求**——改变条件（压缩 / 提升输出上限）  
- **优势**：能解决"重试没用的错误"  
- **劣势**：实现复杂，需要理解模型限制

**关键判断**：选重试策略时，问自己 4 个问题：

1. **Provider 限流严重吗？**  
   严 → 策略 1 + 全局限流  
   不严 → 策略 1 简单版

2. **错误分类有把握吗？**  
   有（"我知道哪些错误是限流"）→ 策略 2  
   没有 → 策略 1（重试所有 5xx）

3. **任务会长到撞上下文吗？**  
   会 → 策略 3（必须有 compression）  
   不会 → 策略 1+2 够用

4. **会被 Prompt 注入攻击吗？**  
   会 → 策略 3 + circuit breaker（防止耗尽预算）  
   不会 → 策略 1 够用

**为什么不都做 3 种策略**：策略 3 实现成本高（要理解"改变条件"的具体含义）——MVP 阶段不值得。  
**推荐路径**：v1 做策略 1 → v2 加策略 2 → v3 加策略 3。

### 11.12　扣留模式（withhold-then-recover）—— Claude Code 特有的设计

11.3 提到 Claude Code 的"扣留模式"，这里展开讲这个**值得借鉴**的设计：

**核心思想**：流式响应中的"可恢复错误"**先扣留不传给上游**，等判断能否恢复再决定。

**为什么需要扣留**：

- 流式响应的"上游"通常是 TUI（终端 UI）  
- TUI 看到第一个 `error` 字段就**关闭会话**（认为 agent 死了）  
- 但实际上，error 可能是**可恢复的**（压缩一次就行）  
- 如果不扣留，TUI 关了会话，**根本没机会恢复**

**实现模式**：

```typescript
let withheld = false
for await (const message of deps.callModel(...)) {
  // 扣留模式
  if (reactiveCompact?.isWithheldPromptTooLong(message)) {
    withheld = true  // 不 yield，先判断能否恢复
  }
  if (isWithheldMaxOutputTokens(message)) {
    withheld = true
  }
  if (!withheld) yield message  // 正常消息立即透传
}
// withheld 结束后再决定 yield
```

**适用场景**：

- 你的 Agent 有"流式响应 + TUI/SDK 消费者"  
- 消费者有"看到 error 就关闭"的逻辑  
- 你想给"可恢复错误"一个恢复机会

**不适用场景**：

- 你的 Agent 是"batch 模式"（不流式）  
- 消费者是"自动重试"逻辑（不用扣留，让消费者重试）

**给你的建议**：

- v1 不需要扣留——batch 模式够用  
- v2 加流式响应后再考虑扣留  
- v3 多个 SDK 消费者时强制用扣留

### 11.13　"用户中断" vs "系统错误"——5 个项目的设计对比

5 个项目对"用户中断"的处理有微妙差异，了解这些差异能帮你避坑：

| 项目 | 中断信号 | 中断后状态 | 重启行为 |
|------|----------|------------|----------|
| **Claude Code** | `AbortController` + SIGINT | 状态保留在内存 | 重新启动走"完整循环"（不重放） |
| **OpenCode** | Effect Scope + AbortSignal | 状态在 Effect runtime | 重新启动走"完整循环" |
| **Pi** | AbortSignal + EventStream 关闭 | 状态在 LeafEntry | **重新启动时根据 LeafEntry 重建 context**（最优雅） |
| **DeerFlow** | LangGraph interrupt | 状态在 Checkpointer | **重新启动时从 Checkpointer 恢复**（最完整） |
| **OpenClaw** | 通道级 interrupt | 状态在 session-store | **重新启动时根据 session key 恢复** |

**关键观察**：

- 4/5 项目**显式区分**用户中断和系统错误  
- 3/5 项目支持"中断后恢复"（Pi / DeerFlow / OpenClaw）  
- Claude Code 的"不重放"是**有意为之**——CLI 用户希望"按 Ctrl+C 真的停了"

**给你的建议**：

- 你的 Agent 是 CLI？→ 模仿 Claude Code（"按 Ctrl+C 真的停"）  
- 你的 Agent 是后端服务？→ 模仿 Pi / DeerFlow（"中断后能恢复"）  
- 你的 Agent 是多通道机器人？→ 模仿 OpenClaw（"按 channel key 恢复"）

---

**上一章**：[第 10 章　安全沙箱与执行隔离](/project/agent-system-patterns-main/10-sandbox)
**下一章**：[第 12 章　可观测性与事件总线](/project/agent-system-patterns-main/12-observability)
