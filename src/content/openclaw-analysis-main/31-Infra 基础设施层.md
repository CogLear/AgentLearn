# 第 31 章　Infra 基础设施层

> **短标题**：Infra 基础设施
> **本部分**：第四部分：基础设施
> **来源**：[_inbox/openclaw-analysis-main/openclaw-infra-ANALYSIS.md](https://github.com/yourusername/openclaw)
> **版本**：基于 OpenClaw 2,664 个 TS 文件的源码分析 · **许可**：MIT（[OpenClaw](https://github.com/yourusername/openclaw)）
> **阅读时间**：约 5-7 分钟

## 31.1　目录概览

Infra 层包含 **122 个 TypeScript 文件**，构成了 OpenClaw 的核心基础设施。该层负责执行审批、会话管理、心跳系统、出站消息处理、运行时服务等关键功能。

---

## 31.2　1. 执行审批系统

### 核心文件
- `exec-approvals.ts` (1,542 行)
- `exec-approval-forwarder.ts` (353 行)

### 架构设计

#### 1.1 审批策略模型

```typescript
// 三级安全策略
type ExecSecurity = "deny" | "allowlist" | "full";

// 询问策略
type ExecAsk = "off" | "on-miss" | "always";
```

**执行审批流程：**

1. **命令分析阶段**
   - Shell 命令解析器支持引号、转义、管道符
   - 命令链检测 (`&&`, `||`, `;`)
   - Windows 和 Unix 平台差异处理
   - 执行文件路径解析和验证

2. **安全评估阶段**
   ```
   allowlist 评估 → safeBins 检查 → skillBins 自动允许
   ```

3. **用户交互阶段**
   - 通过 Unix Socket 通信 (`exec-approvals.sock`)
   - Token 验证机制
   - 15 秒超时控制
   - 决策类型：`allow-once` | `allow-always` | `deny`

#### 1.2 关键数据结构

```typescript
type ExecApprovalsFile = {
  version: 1;
  socket?: {
    path?: string;      // Unix socket 路径
    token?: string;     // 安全令牌
  };
  defaults?: ExecApprovalsDefaults;
  agents?: Record<string, ExecApprovalsAgent>;
};
```

#### 1.3 转发机制

**exec-approval-forwarder.ts** 提供审批请求转发功能：

- **目标解析**：从会话信息中提取目标渠道
- **消息格式化**：生成用户友好的审批请求消息
- **超时处理**：自动过期未处理的审批请求
- **去重机制**：避免重复发送相同请求

**转发配置：**
```typescript
type ExecApprovalForwardingConfig = {
  enabled: boolean;
  mode: "session" | "targets" | "both";
  agentFilter?: string[];     // 代理 ID 过滤
  sessionFilter?: string[];   // 会话键过滤
  targets?: ExecApprovalForwardTarget[];
};
```

#### 1.4 安全特性

1. **命令安全检查**
   - 禁止的 shell 令牌：`` ` ``, `$()`, `\n`, `\r`
   - Windows 不支持令牌：`&`, `|`, `<`, `>`, `^`, `(`, `)`
   - 管道符严格限制 (仅支持 `|`，不支持 `||`)

2. **Allowlist 模式匹配**
   - 支持 glob 模式 (`*`, `?`)
   - 路径规范化 (Windows 路径处理)
   - 大小写不敏感匹配

3. **安全二进制文件**
   ```typescript
   const DEFAULT_SAFE_BINS = [
     "jq", "grep", "cut", "sort", "uniq", 
     "head", "tail", "tr", "wc"
   ];
   ```
   仅当不操作文件路径时才允许这些命令

---

## 31.3　2. 会话成本管理系统

### 核心文件
- `session-cost-usage.ts` (1,093 行)

### 功能架构

#### 2.1 成本追踪

**核心数据结构：**
```typescript
type CostUsageTotals = {
  input: number;          // 输入 token
  output: number;         // 输出 token
  cacheRead: number;      // 缓存读取
  cacheWrite: number;     // 缓存写入
  totalTokens: number;
  totalCost: number;
  // 详细成本分解
  inputCost: number;
  outputCost: number;
  cacheReadCost: number;
  cacheWriteCost: number;
  missingCostEntries: number;
};
```

#### 2.2 会话扫描与分析

**转录本文件解析：**
- 流式 JSONL 读取
- 提取 usage 数据和成本信息
- 消息角色分类 (user/assistant/tool)
- 工具调用统计

**时间序列数据：**
```typescript
type SessionUsageTimePoint = {
  timestamp: number;
  input: number;
  output: number;
  totalTokens: number;
  cost: number;
  cumulativeTokens: number;
  cumulativeCost: number;
};
```

支持降采样 (最多 100 点) 用于可视化

#### 2.3 统计功能

1. **每日统计**
   - 按日期聚合 token 和成本
   - 消息计数 (user/assistant/tool)
   - 延迟统计 (avg/p95/min/max)

2. **模型使用分析**
   - 按模型分组的成本统计
   - 每日模型使用分布
   - Token 和成本双重维度

3. **工具使用统计**
   - 工具调用频率排序
   - 唯一工具数量
   - 调用详情

#### 2.4 会话发现

`discoverAllSessions()` 函数：
- 扫描转录本目录
- 提取第一个用户消息作为标签
- 按修改时间排序
- 支持日期范围过滤

---

## 31.4　3. 心跳系统

### 核心文件
- `heartbeat-runner.ts` (1,030 行)
- `heartbeat-events.ts`
- `heartbeat-visibility.ts`
- `heartbeat-wake.ts`

### 心跳协议

#### 3.1 配置模型

```typescript
type HeartbeatConfig = {
  every?: string;           // 触发间隔 (如 "5m", "1h")
  prompt?: string;          // 自定义提示词
  target?: string;          // 发送目标 ("last", "none")
  model?: string;           // 指定模型
  ackMaxChars?: number;     // HEARTBEAT_OK 最大字符数
  includeReasoning?: boolean;
  activeHours?: {           // 活跃时间窗口
    start?: string;         // "09:00"
    end?: string;           // "18:00"
    timezone?: string;      // "user", "local", 或 IANA 时区
  };
  session?: string;         // 目标会话
  accountId?: string;       // 账户 ID
};
```

#### 3.2 运行时状态

```typescript
type HeartbeatAgentState = {
  agentId: string;
  heartbeat?: HeartbeatConfig;
  intervalMs: number;
  lastRunMs?: number;
  nextDueMs: number;
};
```

**调度算法：**
- 多代理支持
- 独立间隔跟踪
- 动态配置热更新
- 最小延迟调度

#### 3.3 心跳执行流程

```
[开始]
  ↓
[检查启用状态] → disabled → [跳过]
  ↓ enabled
[检查活跃时间] → quiet-hours → [跳过]
  ↓ active
[检查队列] → 有请求 → [跳过]
  ↓ 空
[检查 HEARTBEAT.md] → 空文件 → [跳过]
  ↓ 有内容
[检查可见性] → 禁用 → [跳过]
  ↓ 启用
[检查渠道就绪] → 未就绪 → [跳过]
  ↓ 就绪
[生成回复]
  ↓
[检查去重] → 重复 → [跳过]
  ↓ 不重复
[发送心跳] → [记录状态]
```

#### 3.4 特殊事件处理

**异步执行完成：**
```typescript
const EXEC_EVENT_PROMPT =
  "An async command you ran earlier has completed. " +
  "Please relay the command output to the user...";
```

**Cron 提醒：**
```typescript
const CRON_EVENT_PROMPT =
  "A scheduled reminder has been triggered. " +
  "Please relay this reminder...";
```

#### 3.5 去重机制

- 记录最后发送的心跳文本
- 24 小时内相同内容自动跳过
- 避免用户收到重复通知

---

## 31.5　4. 出站消息处理

### 核心文件
- `message-action-runner.ts` (1,140 行)
- `outbound-session.ts` (985 行)
- `deliver.ts` (377 行)

### 消息操作架构

#### 4.1 支持的操作

```typescript
type ChannelMessageActionName =
  | "send"              // 发送消息
  | "poll"              // 创建投票
  | "broadcast"         // 广播到多个目标
  | "sendAttachment"    // 发送附件
  | "setGroupIcon"      // 设置群组图标
  | "updateMessage"     // 更新消息
  | "deleteMessage"     // 删除消息
  | "addReaction"       // 添加反应
  | "removeReaction";   // 移除反应
```

#### 4.2 消息发送流程

**1. 参数解析阶段**
```typescript
// 提取媒体参数
const mediaHint = params.media ?? params.path ?? params.filePath;

// 解析回复指令
const parsed = parseReplyDirectives(message);
// 支持: --reply-to, --media, --embeds 等指令
```

**2. 沙盒媒体处理**
```typescript
await normalizeSandboxMediaParams({
  args: params,
  sandboxRoot: input.sandboxRoot,
});
// 将沙盒路径转换为可访问的 URL
```

**3. 跨上下文装饰**
```typescript
await maybeApplyCrossContextMarker({
  cfg, channel, action, target,
  toolContext: input.toolContext,
  accountId,
  args: params,
  message,
  preferEmbeds: true,
});
// 为消息添加来源会话标识
```

**4. 目标解析**
```typescript
const resolvedTarget = await resolveChannelTarget({
  cfg, channel,
  input: toRaw,
  accountId,
});
// 解析用户/群组/频道标识符
```

**5. 会话路由**
```typescript
const outboundRoute = await resolveOutboundSessionRoute({
  cfg, channel, agentId, accountId,
  target: to,
  resolvedTarget,
  replyToId,
  threadId: resolvedThreadId,
});
// 生成会话键以维护对话连续性
```

#### 4.3 广播机制

`handleBroadcastAction()` 实现：
- 多目标并行发送
- 跨渠道广播 (Slack + Discord 等)
- 错误隔离 (单个失败不影响其他)
- 结果聚合报告

#### 4.4 会话路由系统

**outbound-session.ts** 提供了 15+ 个渠道的路由解析器：

| 渠道 | 特殊处理 |
|------|---------|
| Slack | MPIM 检测、API 调用缓存 |
| Discord | 线程不使用后缀 |
| Telegram | Forum topic ID 编码 |
| WhatsApp | 群组 JID 检测 |
| Signal | UUID/电话号码解析 |
| iMessage | handle/chat_id/chat_guid |
| Matrix | 用户 @ 前缀处理 |

**路由数据结构：**
```typescript
type OutboundSessionRoute = {
  sessionKey: string;        // 完整会话键
  baseSessionKey: string;    // 基础会话键
  peer: RoutePeer;           // 对等方信息
  chatType: "direct" | "group" | "channel";
  from: string;              // 发送方标识
  to: string;                // 接收方标识
  threadId?: string | number;
};
```

---

## 31.6　5. 运行时服务

### 核心文件
- `runtime-guard.ts` (100 行)
- `restart.ts` (223 行)
- `unhandled-rejections.ts` (200+ 行)

#### 5.1 运行时检查

**Node 版本要求：**
```typescript
const MIN_NODE: Semver = { 
  major: 22, 
  minor: 12, 
  patch: 0 
};

export function assertSupportedRuntime() {
  if (!runtimeSatisfies(details)) {
    runtime.error([
      "openclaw requires Node >=22.12.0.",
      `Detected: ${runtimeLabel}`,
      `PATH searched: ${pathEnv}`,
      "Install Node: https://nodejs.org/en/download",
    ].join("\n"));
    runtime.exit(1);
  }
}
```

#### 5.2 重启机制

**三种重启方式：**

1. **systemd** (Linux)
   ```bash
   systemctl --user restart openclaw.service
   systemctl restart openclaw.service
   ```

2. **launchd** (macOS)
   ```bash
   launchctl kickstart -k gui/$UID/com.openclaw.gateway
   ```

3. **SIGUSR1 信号**
   - 授权机制防止滥用
   - 5 秒宽限期
   - 支持延迟触发 (0-60 秒)
   - 可选择 `emit` 或 `signal` 模式

**重启授权控制：**
```typescript
let sigusr1AuthorizedCount = 0;
let sigusr1AuthorizedUntil = 0;

export function authorizeGatewaySigusr1Restart(delayMs = 0) {
  sigusr1AuthorizedCount += 1;
  sigusr1AuthorizedUntil = Date.now() + delayMs + 5000;
}
```

#### 5.3 未处理拒绝捕获

**错误分类：**

1. **致命错误** (立即退出)
   ```typescript
   const FATAL_ERROR_CODES = new Set([
     "ERR_OUT_OF_MEMORY",
     "ERR_SCRIPT_EXECUTION_TIMEOUT",
     "ERR_WORKER_OUT_OF_MEMORY",
     "ERR_WORKER_UNCAUGHT_EXCEPTION",
   ]);
   ```

2. **配置错误** (可恢复)
   ```typescript
   const CONFIG_ERROR_CODES = new Set([
     "INVALID_CONFIG",
     "MISSING_API_KEY",
     "MISSING_CREDENTIALS",
   ]);
   ```

3. **网络错误** (忽略)
   ```typescript
   const TRANSIENT_NETWORK_CODES = new Set([
     "ECONNRESET", "ECONNREFUSED", "ENOTFOUND",
     "ETIMEDOUT", "ESOCKETTIMEDOUT", "EPIPE",
   ]);
   ```

4. **AbortError** (正常取消)
   - 检查 `name === "AbortError"`
   - 检查消息 "This operation was aborted"

---

## 31.7　6. 更新系统

### 核心文件
- `update-runner.ts` (700+ 行)
- `update-check.ts` (400+ 行)
- `update-global.ts` (200+ 行)

### 更新机制

**支持的更新方式：**
1. **Git 仓库** → `git pull`
2. **pnpm** → `pnpm update`
3. **bun** → `bun update`
4. **npm** → `npm update`

**更新步骤：**
```typescript
type UpdateStepResult = {
  name: string;
  command: string;
  cwd: string;
  durationMs: number;
  exitCode: number | null;
  stdoutTail?: string;
  stderrTail?: string;
};
```

**版本比较：**
- 语义化版本比较
- Git tag 解析 (`v*`, `beta-*`, `stable-*`)
- 分支检测 (dev 分支特殊处理)

---

## 31.8　7. 其他关键组件

### 7.1 网络安全

**SSRF 保护** (`net/ssrf.ts`):
- URL 白名单/黑名单
- 内网 IP 检测
- DNS 重绑定防护
- 端口限制

**Fetch Guard** (`net/fetch-guard.ts`):
- 请求大小限制
- 超时控制
- 重试策略

### 7.2 服务发现

**Bonjour/mDNS** (`bonjour.ts`, `bonjour-discovery.ts`):
- 局域网节点发现
- 服务公告
- 对等方连接

### 7.3 端口管理

**端口检查** (`ports-inspect.ts`, `ports-lsof.ts`):
- 端口占用检测
- 进程识别
- 跨平台支持 (lsof, netstat)

### 7.4 会话存储

**状态管理** (`state-migrations.ts`):
- 数据版本迁移
- 向后兼容性
- 增量更新

### 7.5 媒体处理

**控制 UI 资产** (`control-ui-assets.ts`):
- 静态文件服务
- 资源打包
- 健康检查端点

---

## 31.9　8. 设计模式与最佳实践

### 8.1 错误处理

```typescript
// 分层错误处理
try {
  // 核心逻辑
} catch (err) {
  if (isAbortError(err)) {
    // 正常取消，忽略
    return;
  }
  if (isTransientNetworkError(err)) {
    // 临时错误，记录但继续
    log.warn("Transient error", { error: err });
    return;
  }
  if (isFatalError(err)) {
    // 致命错误，退出
    log.error("Fatal error", { error: err });
    process.exit(1);
  }
  // 其他错误，记录并继续
  log.error("Unexpected error", { error: err });
}
```

### 8.2 依赖注入

```typescript
// 可测试的依赖注入
export function createExecApprovalForwarder(
  deps: ExecApprovalForwarderDeps = {},
): ExecApprovalForwarder {
  const getConfig = deps.getConfig ?? loadConfig;
  const deliver = deps.deliver ?? deliverOutboundPayloads;
  const nowMs = deps.nowMs ?? Date.now;
  // ...
}
```

### 8.3 配置解析

```typescript
// 多层级配置合并
const resolvedDefaults: Required<ExecApprovalsDefaults> = {
  security: normalizeSecurity(defaults.security, fallbackSecurity),
  ask: normalizeAsk(defaults.ask, fallbackAsk),
  askFallback: normalizeSecurity(
    defaults.askFallback ?? fallbackAskFallback,
    fallbackAskFallback,
  ),
  autoAllowSkills: Boolean(defaults.autoAllowSkills ?? fallbackAutoAllowSkills),
};
```

### 8.4 流式处理

```typescript
// 大文件流式读取
async function scanTranscriptFile(params: {
  filePath: string;
  onEntry: (entry: ParsedTranscriptEntry) => void;
}): Promise<void> {
  const fileStream = fs.createReadStream(params.filePath, { encoding: "utf-8" });
  const rl = readline.createInterface({ input: fileStream, crlfDelay: Infinity });

  for await (const line of rl) {
    const parsed = JSON.parse(line);
    const entry = parseTranscriptEntry(parsed);
    if (entry) params.onEntry(entry);
  }
}
```

---

## 31.10　9. 性能优化

### 9.1 缓存策略

- **Slack 渠道类型缓存**: 避免重复 API 调用
- **目录缓存**: 减少文件系统扫描
- **配置热更新**: 动态重载无需重启

### 9.2 并发控制

```typescript
// 广播并发发送
const deliveries = params.targets.map(async (target) => {
  await deliver({ cfg, channel, to: target.to, payloads });
});
await Promise.allSettled(deliveries);
```

### 9.3 超时控制

- Socket 连接: 15 秒
- 命令执行: 2 秒 (spawn)
- 更新操作: 20 分钟
- 默认请求: 120 秒

### 9.4 资源清理

```typescript
// 定时器清理
const cleanup = () => {
  if (state.timer) {
    clearTimeout(state.timer);
    state.timer = null;
  }
  state.agents.clear();
};

opts.abortSignal?.addEventListener("abort", cleanup, { once: true });
```

---

## 31.11　10. 测试覆盖

Infra 层包含大量测试文件：

| 测试类型 | 文件数量 | 覆盖范围 |
|---------|---------|---------|
| 单元测试 | 80+ | 核心逻辑 |
| E2E 测试 | 20+ | 集成流程 |
| Live 测试 | 5+ | 真实环境 |

**关键测试场景：**
- 执行审批决策逻辑
- 心跳调度和触发
- 消息路由和发送
- 成本计算和聚合
- 错误处理和恢复
- 配置解析和验证

---

## 31.12　11. 架构优势

1. **模块化设计**
   - 单一职责原则
   - 清晰的模块边界
   - 便于测试和维护

2. **可扩展性**
   - 插件化渠道支持
   - 动态配置加载
   - 多代理架构

3. **容错性**
   - 分层错误处理
   - 优雅降级
   - 自动重试机制

4. **安全性**
   - Token 认证
   - 命令白名单
   - SSRF 防护
   - 权限检查

5. **可观测性**
   - 详细的日志记录
   - 指标收集
   - 事件追踪
   - 成本分析

---

## 31.13　12. 关键指标

| 指标 | 值 |
|-----|-----|
| TypeScript 文件数 | 122 |
| 总代码行数 | ~50,000+ |
| 测试文件数 | 80+ |
| 支持的渠道数 | 15+ |
| 心跳间隔范围 | 1 分钟 - 24 小时 |
| 命令审批超时 | 15 秒 |
| 最低 Node 版本 | 22.12.0 |

---

## 总结

OpenClaw 的 Infra 层是一个设计精良、功能完备的基础设施系统。它提供了：

- **强大的执行控制**: 多级安全策略和用户审批流程
- **智能的心跳系统**: 支持活跃时间窗口和事件驱动触发
- **灵活的消息路由**: 覆盖 15+ 个主流通信渠道
- **全面的成本追踪**: 实时监控和详细分析
- **可靠的运行时管理**: 版本检查、错误处理和自动重启

整个架构体现了对安全性、可扩展性和可维护性的深度考量，为上层业务逻辑提供了坚实的基础支撑。

## Infra 5 子系统（v2.0）

> 主图源：`31-Infra 基础设施层.md` 配置/日志/错误/缓存/事件

```mermaid
flowchart TD
    I([Infra 层]):::c1
    I --> S1[1 配置<br/>加载/合并/重载]:::c2
    I --> S2[2 日志<br/>分级/聚合/导出]:::c2
    I --> S3[3 错误处理<br/>统一异常类型]:::c2
    I --> S4[4 缓存<br/>LRU + TTL]:::c2
    I --> S5[5 事件总线<br/>内部通信]:::c2
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
```

**5 子系统**支撑整个 OpenClaw。**事件总线是"内部通信"——与 opencode 15 章"双层 Bus"是同构的**。

---

**上一章**：[第 30 章　核心工具与类型](30-核心工具与类型)
**下一章**：[第 32 章　Providers 与 Web 模块](32-Providers 与 Web 模块)
