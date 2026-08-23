# 第 20 章　Cron 定时任务

> **短标题**：Cron 任务
> **本部分**：第三部分：功能模块
> **来源**：[_inbox/openclaw-analysis-main/openclaw-cron-ANALYSIS.md](https://github.com/yourusername/openclaw)
> **版本**：基于 OpenClaw 2,664 个 TS 文件的源码分析 · **许可**：MIT（[OpenClaw](https://github.com/yourusername/openclaw)）
> **阅读时间**：约 5-7 分钟

> 生成时间: 2026-02-11
> 模块路径: `src/cron/`
> 文件数量: 40+ TypeScript 文件

---

## 20.1　目录

1. [模块概述](#模块概述)
2. [核心架构](#核心架构)
3. [调度类型](#调度类型)
4. [服务管理](#服务管理)
5. [任务执行](#任务执行)
6. [Isolated Agent](#isolated-agent)
7. [交付系统](#交付系统)
8. [存储管理](#存储管理)

---

## 20.2　模块概述

**Cron** 模块是 OpenClaw 的定时任务调度系统，提供：

- **多种调度类型**: at、every、cron 表达式
- **持久化存储**: JSON5 格式的任务存储
- **定时器驱动**: 基于下一次运行时间的定时器
- **Isolated Session**: 独立的 cron 会话管理
- **交付系统**: 支持结果自动投递到渠道
- **Gmail 集成**: 专门优化的 Gmail hook 支持
- **错误回退**: 连续错误退避机制

### 技术栈

- **Cron 表达式**: `croner`
- **存储**: JSON5
- **并发控制**: 文件锁

---

## 20.3　核心架构

```
┌─────────────────────────────────────────────────────────────────┐
│                      Cron System                               │
├─────────────────────────────────────────────────────────────────┤
│  Service Layer                                                  │
│  ├─ CronService (add, update, remove, run)                    │
│  ├─ start() / stop()                                          │
│  └─ status() / list()                                         │
├─────────────────────────────────────────────────────────────────┤
│  Schedule Layer                                                 │
│  ├─ at: "2024-01-01 12:00"                                    │
│  ├─ every: { everyMs: 3600000, anchorMs }                     │
│  └─ cron: { expr: "0 9 * * 1-5", tz }                         │
├─────────────────────────────────────────────────────────────────┤
│  Timer Layer                                                    │
│  ├─ nextWakeAtMs (earliest nextRunAtMs)                      │
│  ├─ setTimeout wake timer                                     │
│  └─ onTimerFire → runDueJobs()                                │
├─────────────────────────────────────────────────────────────────┤
│  Execution Layer                                                │
│  ├─ Isolated Session (cron:jobId:run:sessionId)               │
│  ├─ Agent Turn (runCronIsolatedAgentTurn)                     │
│  ├─ Model Fallback                                             │
│  └─ Delivery (announce / bestEffort)                          │
├─────────────────────────────────────────────────────────────────┤
│  Payload Layer                                                  │
│  ├─ systemEvent: { text }                                     │
│  └─ agentTurn: { message, model?, thinking?, timeout? }       │
├─────────────────────────────────────────────────────────────────┤
│  Delivery Layer                                                 │
│  ├─ mode: "announce" | "none"                                │
│  ├─ channel: "discord" | "whatsapp" | ...                     │
│  ├─ to: "recipient"                                           │
│  └─ bestEffort: boolean                                       │
├─────────────────────────────────────────────────────────────────┤
│  State Layer                                                    │
│  ├─ nextRunAtMs                                               │
│  ├─ runningAtMs                                               │
│  ├─ lastRunAtMs                                               │
│  ├─ lastStatus (ok/error/skipped)                             │
│  └─ consecutiveErrors (backoff)                               │
└─────────────────────────────────────────────────────────────────┘
```

---

## 20.4　调度类型

### 类型定义: `types.ts`

```typescript
type CronSchedule =
  | { kind: "at"; at: string }                      // 绝对时间
  | { kind: "every"; everyMs: number; anchorMs? }   // 间隔
  | { kind: "cron"; expr: string; tz?: string };    // Cron 表达式
```

### At 调度

```typescript
// schedule.ts
computeNextRunAtMs({ kind: "at", at: "2024-01-01 12:00" }, nowMs)
  ↓
// 解析时间
const atMs = parseAbsoluteTimeMs(schedule.at);

// 只返回未来时间
return atMs > nowMs ? atMs : undefined;
```

### Every 调度

```typescript
computeNextRunAtMs({ kind: "every", everyMs: 3600000, anchorMs }, nowMs)
  ↓
const everyMs = Math.max(1, Math.floor(schedule.everyMs));
const anchor = schedule.anchorMs ?? nowMs;

if (nowMs < anchor) {
  return anchor;  // 还没到锚点时间
}

// 计算下一个周期
const elapsed = nowMs - anchor;
const steps = Math.ceil(elapsed / everyMs);
return anchor + steps * everyMs;

// 示例：每小时运行
// everyMs = 3600000 (1 hour)
// anchorMs = 1704067200000 (2024-01-01 00:00:00)
// nowMs = 1704070800000 (2024-01-01 01:00:00)
// elapsed = 3600000
// steps = 1
// next = 1704070800000 + 1 * 3600000 = 1704074400000 (02:00:00)
```

### Cron 调度

```typescript
computeNextRunAtMs({ kind: "cron", expr: "0 9 * * 1-5", tz: "America/New_York" }, nowMs)
  ↓
import { Cron } from "croner";

const cron = new Cron(schedule.expr, {
  timezone: schedule.tz ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
  catch: false,  // 不捕获异常
});

// 秒级对齐，防止落在匹配秒内
const nowSecondMs = Math.floor(nowMs / 1000) * 1000;
const next = cron.nextRun(new Date(nowSecondMs - 1));  // 1ms lookback

return next?.getTime() ?? undefined;
```

---

## 20.5　服务管理

### CronService 类: `service.ts`

```typescript
class CronService {
  private readonly state;

  constructor(deps: CronServiceDeps) {
    this.state = createCronServiceState(deps);
  }

  async start()   → 启动服务
  stop()          → 停止服务
  async status()  → 获取状态
  async list()    → 列出任务
  async add()     → 添加任务
  async update()  → 更新任务
  async remove()  → 删除任务
  async run()     → 手动运行
  wake()          → 立即唤醒
}
```

### 启动流程: `service/ops.ts`

```typescript
async function start(state)
  ↓
[获取锁] locked(state, async () => {
  [检查启用] if (!state.deps.cronEnabled) return;

  [加载存储] await ensureLoaded(state, { skipRecompute: true });

  [清理 stale 标记] 清除 job.state.runningAtMs

  [运行错过任务] await runMissedJobs(state);

  [重新计算] recomputeNextRuns(state);

  [持久化] await persist(state);

  [启动定时器] armTimer(state);
});
```

### 定时器机制: `service/timer.ts`

```typescript
function armTimer(state)
  ↓
// 1. 停止旧定时器
if (state.timer) {
  clearTimeout(state.timer);
  state.timer = null;
}

// 2. 计算下次唤醒时间
const nextWakeAtMs = nextWakeAtMs(state);
if (!nextWakeAtMs) {
  return;  // 没有待运行任务
}

// 3. 设置新定时器
const delayMs = Math.max(0, nextWakeAtMs - state.deps.nowMs());
state.timer = setTimeout(async () => {
  await onTimerFire(state);
}, delayMs);

state.timerId = nextWakeAtMs;
```

### 定时器触发

```typescript
async function onTimerFire(state)
  ↓
// 1. 运行到期任务
await runDueJobs(state);

// 2. 重新计算下次运行时间
recomputeNextRuns(state);

// 3. 持久化
await persist(state);

// 4. 重新启动定时器
armTimer(state);
```

---

## 20.6　任务执行

### Job 状态: `types.ts`

```typescript
type CronJobState = {
  nextRunAtMs?: number;        // 下次运行时间
  runningAtMs?: number;        // 当前运行开始时间
  lastRunAtMs?: number;        // 上次运行时间
  lastStatus?: "ok" | "error" | "skipped";
  lastError?: string;
  lastDurationMs?: number;
  consecutiveErrors?: number;  // 连续错误次数（用于退避）
};
```

### 执行流程: `service/timer.ts`

```typescript
async function executeJob(state, job, nowMs, { forced })
  ↓
// 1. 检查是否已在运行
if (typeof job.state.runningAtMs === "number") {
  return { skipped: true, reason: "already-running" };
}

// 2. 检查是否到期
if (!forced && !isJobDue(job, nowMs)) {
  return { skipped: true, reason: "not-due" };
}

// 3. 标记运行中
job.state.runningAtMs = nowMs;
await persist(state);

// 4. 执行任务
const result = await runJob(state, job, nowMs);

// 5. 更新状态
const durationMs = state.deps.nowMs() - nowMs;
job.state.runningAtMs = undefined;
job.state.lastRunAtMs = nowMs;
job.state.lastDurationMs = durationMs;
job.state.lastStatus = result.status;
job.state.lastError = result.error;
job.state.consecutiveErrors = result.status === "ok" ? 0 : (job.state.consecutiveErrors ?? 0) + 1;

// 6. 计算下次运行时间
if (job.enabled) {
  job.state.nextRunAtMs = computeJobNextRunAtMs(job, state.deps.nowMs());
}

return result;
```

### 任务到期检查

```typescript
function isJobDue(job, nowMs, { forced })
  ↓
// 1. 强制运行
if (forced) return true;

// 2. 检查启用状态
if (!job.enabled) return false;

// 3. 检查下次运行时间
const nextRunAtMs = job.state.nextRunAtMs;
if (typeof nextRunAtMs !== "number") return false;

// 4. 允许 30 秒提前量
const GRACE_MS = 30_000;
return nowMs >= (nextRunAtMs - GRACE_MS);
```

---

## 20.7　Isolated Agent

### Isolated Agent 运行: `isolated-agent/run.ts`

```typescript
async function runCronIsolatedAgentTurn({
  cfg, deps, job, message, sessionKey, agentId, lane
})
  ↓
// 1. 解析 Agent 配置
const defaultAgentId = resolveDefaultAgentId(cfg);
const agentId = job.agentId ?? defaultAgentId;

// 2. 构建会话键
const baseSessionKey = sessionKey ?? `cron:${job.id}`;
const agentSessionKey = buildAgentMainSessionKey({
  agentId,
  mainKey: baseSessionKey,
});

// 3. 解析工作区
const workspaceDir = resolveAgentWorkspaceDir(cfg, agentId);

// 4. 解析模型
const { provider, model } = resolveModelRef(cfg, job.payload.model);

// 5. 解析思考级别
const thinkLevel = resolveThinkLevel(cfg, job.payload.thinking);

// 6. 解析超时
const timeoutMs = resolveAgentTimeoutMs(cfg, job.payload.timeoutSeconds);

// 7. 解析交付计划
const deliveryPlan = resolveCronDeliveryPlan(job);
const deliveryRequested = deliveryPlan.requested;

// 8. 安全检查（外部 hook）
const isExternalHook = isExternalHookSession(baseSessionKey);
const shouldWrap = isExternalHook && !job.payload.allowUnsafeExternalContent;
const commandBody = shouldWrap
  ? buildSafeExternalPrompt({ content: message, ... })
  : `[cron:${job.id} ${job.name}] ${message}`;

// 9. 运行 Agent
const runResult = await runWithModelFallback({
  cfg,
  provider,
  model,
  run: (provider, model) => runEmbeddedPiAgent({
    sessionId,
    sessionKey: agentSessionKey,
    agentId,
    workspaceDir,
    config: cfg,
    prompt: commandBody,
    provider,
    model,
    thinkLevel,
    timeoutMs,
    requireExplicitMessageTarget: true,
    disableMessageTool: deliveryRequested,
  }),
});

// 10. 提取输出
const payloads = runResult.payloads ?? [];
const summary = pickSummaryFromPayloads(payloads);
const outputText = pickLastNonEmptyTextFromPayloads(payloads);

// 11. 交付结果
if (deliveryRequested) {
  await deliverOutboundPayloads({
    cfg,
    channel: deliveryPlan.channel,
    to: deliveryPlan.to,
    payloads: [{ text: synthesizedText }],
  });
}

return { status: "ok", summary, outputText };
```

### Isolated Session

```typescript
// Cron 任务使用独立的会话命名空间
const cronSession = resolveCronSession({
  cfg,
  sessionKey: agentSessionKey,
  agentId,
  nowMs,
});

// 会话键格式
// - base: "cron:job-id"
// - agent: "agent:default:cron:job-id"
// - run: "agent:default:cron:job-id:run:session-id"

// 运行时会话
const runSessionKey = `${agentSessionKey}:run:${sessionId}`;
```

---

## 20.8　交付系统

### 交付计划: `delivery.ts`

```typescript
type CronDeliveryPlan = {
  mode: "announce" | "none";
  channel: CronMessageChannel;  // "discord" | "whatsapp" | ... | "last"
  to?: string;
  source: "delivery" | "payload";  // 哪里指定的
  requested: boolean;              // 是否请求交付
};

resolveCronDeliveryPlan(job)
  ↓
// 1. 检查 job.delivery
if (job.delivery) {
  return {
    mode: job.delivery.mode ?? "announce",
    channel: job.delivery.channel ?? "last",
    to: job.delivery.to,
    source: "delivery",
    requested: true,
  };
}

// 2. 检查 job.payload (agentTurn)
if (job.payload.kind === "agentTurn") {
  const requested = job.payload.deliver === true ||
                    (job.payload.deliver !== false && Boolean(job.payload.to));

  return {
    mode: requested ? "announce" : "none",
    channel: job.payload.channel ?? "last",
    to: job.payload.to,
    source: "payload",
    requested,
  };
}

// 3. 默认不交付
return { mode: "none", channel: "last", source: "payload", requested: false };
```

### 交付目标解析: `isolated-agent/delivery-target.ts`

```typescript
async function resolveDeliveryTarget(cfg, agentId, {
  channel,  // "last" 或具体渠道
  to
})
  ↓
if (channel === "last") {
  // 使用会话的最后渠道
  const entry = loadSessionEntry(sessionKey);
  return {
    channel: entry.lastChannel,
    to: entry.lastTo,
    accountId: entry.lastAccountId,
    threadId: entry.lastThreadId,
  };
}

return {
  channel,
  to,
  accountId: resolveAccountId(cfg, channel, to),
  threadId: resolveThreadId(cfg, channel, to),
};
```

### Best Effort 模式

```typescript
// bestEffort 模式下，交付失败不会导致任务失败
const deliveryBestEffort = resolveCronDeliveryBestEffort(job);

if (!deliveryBestEffort && deliveryError) {
  return { status: "error", error: deliveryError.message };
}

if (deliveryBestEffort && deliveryError) {
  logWarn(`[cron:${job.id}] ${deliveryError.message}`);
  return { status: "ok", summary, outputText };
}
```

---

## 20.9　存储管理

### 存储结构: `store.ts`

```typescript
type CronStoreFile = {
  version: 1;
  jobs: CronJob[];
};

// 默认路径
// ~/.config/openclaw/cron/jobs.json
```

### 存储操作

```typescript
// 加载
async function loadCronStore(storePath)
  ↓
const raw = await fs.promises.readFile(storePath, "utf-8");
const parsed = JSON5.parse(raw);
return {
  version: 1,
  jobs: parsed.jobs?.filter(Boolean) ?? [],
};

// 保存
async function saveCronStore(storePath, store)
  ↓
// 1. 创建目录
await fs.promises.mkdir(path.dirname(storePath), { recursive: true });

// 2. 写入临时文件
const tmp = `${storePath}.${process.pid}.${Math.random().toString(16).slice(2)}.tmp`;
const json = JSON.stringify(store, null, 2);
await fs.promises.writeFile(tmp, json, "utf-8");

// 3. 原子重命名
await fs.promises.rename(tmp, storePath);

// 4. 创建备份
await fs.promises.copyFile(storePath, `${storePath}.bak`);
```

### 任务创建: `service/jobs.ts`

```typescript
function createJob(state, input: CronJobCreate)
  ↓
const now = state.deps.nowMs();
const job: CronJob = {
  id: crypto.randomUUID(),
  agentId: input.agentId,
  name: input.name,
  description: input.description,
  enabled: input.enabled ?? true,
  deleteAfterRun: input.deleteAfterRun,
  createdAtMs: now,
  updatedAtMs: now,
  schedule: input.schedule,
  sessionTarget: input.sessionTarget ?? "isolated",
  wakeMode: input.wakeMode ?? "next-heartbeat",
  payload: input.payload,
  delivery: input.delivery,
  state: {
    nextRunAtMs: computeJobNextRunAtMs(input, now),
    ...(input.state ?? {}),
  },
};

return job;
```

### 下次运行计算

```typescript
function computeJobNextRunAtMs(job, nowMs)
  ↓
if (!job.enabled) {
  return undefined;
}

const nextRunAtMs = computeNextRunAtMs(job.schedule, nowMs);

// 错过任务回退：如果 nextRunAtMs < lastRunAtMs，至少等待 1 分钟
if (typeof job.state.lastRunAtMs === "number" && nextRunAtMs) {
  const minNext = job.state.lastRunAtMs + 60_000;
  if (nextRunAtMs < minNext) {
    return minNext;
  }
}

return nextRunAtMs;
```

---

## 20.10　关键文件索引

### 核心文件

| 文件 | 作用 | 行数 |
|------|------|------|
| `service.ts` | CronService 类 | 49 |
| `types.ts` | 类型定义 | 97 |
| `schedule.ts` | 调度计算 | 66 |
| `store.ts` | 存储操作 | 62 |
| `delivery.ts` | 交付计划 | 78 |

### 服务实现

| 文件 | 作用 | 行数 |
|------|------|------|
| `service/ops.ts` | 服务操作 (add/update/remove/run) | 212 |
| `service/jobs.ts` | 任务管理 | 150+ |
| `service/timer.ts` | 定时器 | 150+ |
| `service/state.ts` | 状态管理 | 80+ |
| `service/store.ts` | 存储操作 | 80+ |
| `service/locked.ts` | 锁机制 | 50+ |

### Isolated Agent

| 文件 | 作用 | 行数 |
|------|------|------|
| `isolated-agent/run.ts` | Isolated Agent 运行 | 589 |
| `isolated-agent/session.ts` | 会话解析 |
| `isolated-agent/delivery-target.ts` | 交付目标解析 |
| `isolated-agent/helpers.ts` | 辅助函数 |

### 辅助模块

| 文件 | 作用 |
|------|------|
| `parse.ts` | 时间解析 |
| `normalize.ts` | 规范化 |
| `normalize.test.ts` | 规范化测试 |
| `run-log.ts` | 运行日志 |
| `session-reaper.ts` | 会话清理 |

### 测试文件

| 文件 | 作用 |
|------|------|
| `schedule.test.ts` | 调度测试 |
| `service.*.test.ts` | 服务测试 |
| `isolated-agent.*.test.ts` | Isolated Agent 测试 |

---

## 总结

Cron 模块是 OpenClaw 的**定时任务调度系统**，具有以下特点：

### 优势

✅ **多种调度**: at、every、cron 表达式
✅ **持久化**: JSON5 存储 + 原子写入
✅ **Isolated Session**: 独立会话命名空间
✅ **自动交付**: 支持结果自动投递到渠道
✅ **错误回退**: consecutiveErrors 计数
✅ **Best Effort**: 可选的宽松交付模式
✅ **Gmail 优化**: 专门优化的 Gmail hook 支持

### 潜在改进

⚠️ **单线程执行**: 定时器在主线程运行
⚠️ **无分布式锁**: 多进程情况下可能重复执行
⚠️ **错过任务限制**: 最多回退到 lastRunAtMs + 1 分钟

### 适用场景

- 定时报告生成
- 定期数据同步
- 定时提醒
- 周期性任务自动化

---

**分析完成** 🎉

## Cron 任务调度（v2.0）

> 主图源：`20-Cron 定时任务.md` 调度器 + 触发器

```mermaid
flowchart TD
    S([Scheduler]):::c1
    S --> R[1 注册 cron 表达式]:::c2
    R --> T[2 触发器]:::c2
    T --> Exec[3 任务执行<br/>异步 + 隔离]:::c2
    Exec --> Log([执行日志]):::c1
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
```

**3 步调度**：注册→触发→执行。**与 11 章"守护进程生命周期"是同构的**——都是"调度+执行"双角色。

---

**上一章**：[第 19 章　记忆系统](19-记忆系统)
**下一章**：[第 21 章　配置向导模块](21-配置向导模块)
