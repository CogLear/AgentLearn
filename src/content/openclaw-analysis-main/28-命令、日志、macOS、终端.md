# 第 28 章　命令、日志、macOS、终端

> **短标题**：系统功能
> **本部分**：第四部分：基础设施
> **来源**：[_inbox/openclaw-analysis-main/openclaw-system-features-ANALYSIS.md](https://github.com/yourusername/openclaw)
> **版本**：基于 OpenClaw 2,664 个 TS 文件的源码分析 · **许可**：MIT（[OpenClaw](https://github.com/yourusername/openclaw)）
> **阅读时间**：约 5-7 分钟

## 28.1　概述

OpenClaw 是一个基于 TypeScript/Node.js 的多通道 AI 代理系统。本文档深入分析项目的五个核心系统级功能模块：命令系统、兼容层、日志系统、macOS 特定功能和终端集成功能。

---

## 28.2　1. 命令系统 (src/commands)

### 1.1 命令注册和执行机制

OpenClaw 使用模块化的命令架构，通过 `src/cli/program.ts` 构建命令行程序。

#### 命令分类结构

```
src/commands/
├── agent/              # 核心代理执行命令
├── agents.*.ts         # 多代理管理命令
├── channels/           # 通道管理子命令
├── auth-choice*.ts     # 认证选择命令
├── configure*.ts       # 配置向导命令
├── doctor*.ts          # 诊断修复命令
├── dashboard.ts        # Dashboard 启动命令
└── docs.ts             # 文档命令
```

#### 核心命令执行流程

**Agent 命令** (`agent.ts`) 是系统的核心执行入口：

```typescript
export async function agentCommand(
  opts: AgentCommandOpts,
  runtime: RuntimeEnv = defaultRuntime,
  deps: CliDeps = createDefaultDeps(),
) {
  // 1. 参数验证和会话解析
  const body = (opts.message ?? "").trim();
  const sessionResolution = resolveSession({
    cfg, to: opts.to, sessionId: opts.sessionId,
    sessionKey: opts.sessionKey, agentId: agentIdOverride
  });

  // 2. 模型和思考级别配置
  const { provider, model } = resolveConfiguredModelRef({ cfg });
  const resolvedThinkLevel = normalizeThinkLevel(opts.thinking);

  // 3. 技能快照构建
  const skillsSnapshot = buildWorkspaceSkillSnapshot(workspaceDir, {
    config: cfg, eligibility, snapshotVersion, skillFilter
  });

  // 4. 代理执行（支持模型回退）
  const fallbackResult = await runWithModelFallback({
    cfg, provider, model, agentDir,
    run: (providerOverride, modelOverride) => {
      return isCliProvider(providerOverride, cfg)
        ? runCliAgent({ ... })
        : runEmbeddedPiAgent({ ... });
    }
  });

  // 5. 结果投递
  return await deliverAgentCommandResult({
    cfg, deps, runtime, opts, sessionEntry, result, payloads
  });
}
```

### 1.2 主要命令类别

#### 1.2.1 代理管理命令 (`agents.*`)

- **agents.commands.add.ts**: 添加新代理
  - 交互式向导模式
  - 非交互式命令行模式
  - 支持工作空间、模型、绑定配置

- **agents.commands.delete.ts**: 删除代理配置
- **agents.commands.identity.ts**: 代理身份管理
- **agents.commands.list.ts**: 列出所有代理
- **agents.bindings.ts**: 代理与通道绑定管理

#### 1.2.2 通道管理命令 (`channels/`)

```typescript
// channels/status.ts - 通道状态查询
export function channelsStatusCommand(opts: ChannelsStatusOptions) {
  const status = formatGatewayChannelsStatusLines(channels);
  // 返回各通道的连接状态、认证状态、错误信息
}

// channels/add.ts - 添加通道配置
export async function channelsAddCommand(opts: ChannelsAddOptions) {
  // 支持的通道：whatsapp, telegram, discord, slack, signal 等
}
```

#### 1.2.3 配置向导命令 (`configure.*`)

**configure.wizard.ts** 实现完整的交互式配置流程：

```typescript
export async function runConfigureWizard(
  opts: ConfigureWizardParams,
  runtime: RuntimeEnv = defaultRuntime,
) {
  // 1. 加载现有配置快照
  const snapshot = await readConfigFileSnapshot();

  // 2. 探测 Gateway 可达性
  const localProbe = await probeGatewayReachable({ url: localUrl });

  // 3. 选择部署模式（local/remote）
  const mode = await select({
    message: "Where will the Gateway run?",
    options: [{ value: "local" }, { value: "remote" }]
  });

  // 4. 循环配置各个部分
  while (true) {
    const choice = await promptConfigureSection(runtime, ranSection);
    if (choice === "workspace") { /* 工作空间配置 */ }
    if (choice === "model") { /* 模型认证配置 */ }
    if (choice === "channels") { /* 通道配置 */ }
    // ...
  }
}
```

配置部分包括：
- `workspace`: 工作空间目录
- `model`: 模型和认证配置
- `web`: Web 工具（搜索/抓取）
- `gateway`: Gateway 服务配置
- `channels`: 通道配置
- `skills`: 技能配置
- `daemon`: 系统服务安装
- `health`: 健康检查

#### 1.2.4 诊断修复命令 (`doctor.*`)

**doctor.ts** 提供系统级诊断和自动修复：

```typescript
export async function doctorCommand(
  runtime: RuntimeEnv = defaultRuntime,
  options: DoctorOptions = {},
) {
  // 1. 更新检查
  await maybeOfferUpdateBeforeDoctor({ runtime, options });

  // 2. 配置迁移和验证
  const configResult = await loadAndMaybeMigrateDoctorConfig({ options });

  // 3. 认证健康检查
  cfg = await maybeRepairAnthropicOAuthProfileId(cfg, prompter);
  cfg = await maybeRemoveDeprecatedCliAuthProfiles(cfg, prompter);
  await noteAuthProfileHealth({ cfg, prompter });

  // 4. 遗留状态迁移
  const legacyState = await detectLegacyStateMigrations({ cfg });
  if (legacyState.preview.length > 0) {
    await runLegacyStateMigrations({ detected: legacyState });
  }

  // 5. 服务修复
  await maybeRepairGatewayDaemon({ cfg, runtime, prompter });

  // 6. 配置持久化
  if (shouldWriteConfig) {
    await writeConfigFile(cfg);
  }
}
```

### 1.3 命令注册模式

命令通过导出函数模式组织：

```typescript
// agents.ts
export * from "./agents.bindings.js";
export * from "./agents.commands.add.js";
export * from "./agents.commands.delete.js";

// channels.ts
export { channelsAddCommand } from "./channels/add.js";
export { channelsListCommand } from "./channels/list.js";
```

---

## 28.3　2. 兼容层 (src/compat)

### 2.1 兼容性处理策略

OpenClaw 通过 `legacy-names.ts` 定义项目命名和路径兼容性：

```typescript
export const PROJECT_NAME = "openclaw" as const;

export const LEGACY_PROJECT_NAMES = [] as const;

export const MANIFEST_KEY = PROJECT_NAME;

export const LEGACY_MANIFEST_KEYS = LEGACY_PROJECT_NAMES;

export const MACOS_APP_SOURCES_DIR = "apps/macos/Sources/OpenClaw" as const;

export const LEGACY_MACOS_APP_SOURCES_DIRS = [] as const;
```

### 2.2 兼容层功能

当前版本的兼容层主要用于：

1. **项目重命名支持**: 从旧项目名迁移到 `openclaw`
2. **配置文件路径兼容**: 处理旧版配置文件位置
3. **macOS 应用路径**: 管理 macOS 应用的源代码目录
4. **清单键值**: 管理不同版本的清单键

由于该项目目前 `LEGACY_PROJECT_NAMES` 为空数组，说明这是一个相对新的项目，暂未处理大量遗留兼容性问题。

---

## 28.4　3. 日志系统 (src/logging)

### 3.1 日志框架架构

OpenClaw 使用 `tslog` 作为底层日志框架，构建了多层日志系统。

#### 核心文件结构

```
src/logging/
├── logger.ts          # 主日志记录器实现
├── config.ts          # 日志配置读取
├── levels.ts          # 日志级别定义
├── console.ts         # 控制台日志处理
├── subsystem.ts       # 子系统日志记录器
├── state.ts           # 日志全局状态
├── redact.ts          # 敏感信息脱敏
├── parse-log-line.ts  # 日志行解析
└── diagnostic.ts      # 诊断日志工具
```

### 3.2 日志配置系统

#### 3.2.1 日志配置读取 (`config.ts`)

```typescript
export function readLoggingConfig(): LoggingConfig | undefined {
  const configPath = resolveConfigPath();
  try {
    if (!fs.existsSync(configPath)) {
      return undefined;
    }
    const raw = fs.readFileSync(configPath, "utf-8");
    const parsed = json5.parse(raw);
    const logging = parsed?.logging;
    if (!logging || typeof logging !== "object" || Array.isArray(logging)) {
      return undefined;
    }
    return logging as LoggingConfig;
  } catch {
    return undefined;
  }
}
```

配置结构：
```typescript
type LoggingConfig = {
  level?: LogLevel;          // 文件日志级别
  file?: string;             // 日志文件路径
  consoleLevel?: LogLevel;   // 控制台日志级别
  consoleStyle?: ConsoleStyle; // 控制台样式
  redactSensitive?: RedactSensitiveMode;
  redactPatterns?: string[];
};
```

#### 3.2.2 日志级别定义 (`levels.ts`)

```typescript
export const ALLOWED_LOG_LEVELS = [
  "silent", "fatal", "error", "warn", "info", "debug", "trace"
] as const;

export type LogLevel = (typeof ALLOWED_LOG_LEVELS)[number];

export function levelToMinLevel(level: LogLevel): number {
  const map: Record<LogLevel, number> = {
    fatal: 0, error: 1, warn: 2, info: 3,
    debug: 4, trace: 5, silent: Number.POSITIVE_INFINITY
  };
  return map[level];
}
```

### 3.3 核心日志记录器 (`logger.ts`)

#### 3.3.1 日志记录器构建

```typescript
export const DEFAULT_LOG_DIR = "/tmp/openclaw";
export const DEFAULT_LOG_FILE = path.join(DEFAULT_LOG_DIR, "openclaw.log");

const LOG_PREFIX = "openclaw";
const LOG_SUFFIX = ".log";
const MAX_LOG_AGE_MS = 24 * 60 * 60 * 1000; // 24小时

function buildLogger(settings: ResolvedSettings): TsLogger<LogObj> {
  fs.mkdirSync(path.dirname(settings.file), { recursive: true });

  // 清理旧的滚动日志
  if (isRollingPath(settings.file)) {
    pruneOldRollingLogs(path.dirname(settings.file));
  }

  const logger = new TsLogger<LogObj>({
    name: "openclaw",
    minLevel: levelToMinLevel(settings.level),
    type: "hidden", // 禁用 ANSI 格式
  });

  // 文件传输器
  logger.attachTransport((logObj: LogObj) => {
    try {
      const time = logObj.date?.toISOString?.() ?? new Date().toISOString();
      const line = JSON.stringify({ ...logObj, time });
      fs.appendFileSync(settings.file, `${line}\n`, { encoding: "utf8" });
    } catch {
      // 永不阻塞日志记录失败
    }
  });

  return logger;
}
```

#### 3.3.2 滚动日志管理

```typescript
function defaultRollingPathForToday(): string {
  const today = formatLocalDate(new Date());
  return path.join(DEFAULT_LOG_DIR, `${LOG_PREFIX}-${today}${LOG_SUFFIX}`);
}

function pruneOldRollingLogs(dir: string): void {
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    const cutoff = Date.now() - MAX_LOG_AGE_MS;
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      if (!entry.name.startsWith(`${LOG_PREFIX}-`) ||
          !entry.name.endsWith(LOG_SUFFIX)) continue;

      const fullPath = path.join(dir, entry.name);
      const stat = fs.statSync(fullPath);
      if (stat.mtimeMs < cutoff) {
        fs.rmSync(fullPath, { force: true });
      }
    }
  } catch {
    // 忽略错误
  }
}
```

### 3.4 控制台日志系统 (`console.ts`)

#### 3.4.1 控制台设置

```typescript
export type ConsoleStyle = "pretty" | "compact" | "json";

function resolveConsoleSettings(): ConsoleSettings {
  const cfg = readLoggingConfig();
  const level = normalizeConsoleLevel(cfg?.consoleLevel);
  const style = normalizeConsoleStyle(cfg?.consoleStyle);
  return { level, style };
}

function normalizeConsoleStyle(style?: string): ConsoleStyle {
  if (style === "compact" || style === "json" || style === "pretty") {
    return style;
  }
  if (!process.stdout.isTTY) {
    return "compact";
  }
  return "pretty";
}
```

#### 3.4.2 控制台捕获机制

```typescript
export function enableConsoleCapture(): void {
  if (loggingState.consolePatched) {
    return;
  }
  loggingState.consolePatched = true;

  const original = {
    log: console.log,
    info: console.info,
    warn: console.warn,
    error: console.error,
  };
  loggingState.rawConsole = { ...original };

  const forward =
    (level: LogLevel, orig: (...args: unknown[]) => void) =>
    (...args: unknown[]) => {
      const formatted = util.format(...args);
      if (shouldSuppressConsoleMessage(formatted)) {
        return;
      }

      // 记录到文件日志
      try {
        const resolvedLogger = getLoggerLazy();
        resolvedLogger[level](formatted);
      } catch {
        // 永不阻塞
      }

      // 输出到控制台
      if (loggingState.forceConsoleToStderr) {
        process.stderr.write(`${formatted}\n`);
      } else {
        orig.apply(console, args as []);
      }
    };

  console.log = forward("info", original.log);
  console.info = forward("info", original.info);
  console.warn = forward("warn", original.warn);
  console.error = forward("error", original.error);
}
```

### 3.5 子系统日志 (`subsystem.ts`)

#### 3.5.1 子系统日志记录器

```typescript
export type SubsystemLogger = {
  subsystem: string;
  trace: (message: string, meta?: Record<string, unknown>) => void;
  debug: (message: string, meta?: Record<string, unknown>) => void;
  info: (message: string, meta?: Record<string, unknown>) => void;
  warn: (message: string, meta?: Record<string, unknown>) => void;
  error: (message: string, meta?: Record<string, unknown>) => void;
  fatal: (message: string, meta?: Record<string, unknown>) => void;
  raw: (message: string) => void;
  child: (name: string) => SubsystemLogger;
};

export function createSubsystemLogger(subsystem: string): SubsystemLogger {
  const emit = (level: LogLevel, message: string, meta?: Record<string, unknown>) => {
    // 记录到文件
    logToFile(getFileLogger(), level, message, fileMeta);

    // 记录到控制台
    if (shouldLogToConsole(level, consoleSettings)) {
      if (shouldLogSubsystemToConsole(subsystem)) {
        const line = formatConsoleLine({
          level, subsystem, message, style: consoleSettings.style, meta
        });
        writeConsoleLine(level, line);
      }
    }
  };

  return {
    subsystem,
    trace: (message, meta) => emit("trace", message, meta),
    debug: (message, meta) => emit("debug", message, meta),
    // ...
    child: (name) => createSubsystemLogger(`${subsystem}/${name}`),
  };
}
```

#### 3.5.2 子系统格式化

```typescript
const SUBSYSTEM_COLORS = ["cyan", "green", "yellow", "blue", "magenta", "red"];
const SUBSYSTEM_PREFIXES_TO_DROP = ["gateway", "channels", "providers"];
const SUBSYSTEM_MAX_SEGMENTS = 2;

function formatSubsystemForConsole(subsystem: string): string {
  const parts = subsystem.split("/").filter(Boolean);

  // 移除冗余前缀
  while (
    parts.length > 0 &&
    SUBSYSTEM_PREFIXES_TO_DROP.includes(parts[0] as any)
  ) {
    parts.shift();
  }

  // 限制段数
  if (parts.length > SUBSYSTEM_MAX_SEGMENTS) {
    return parts.slice(-SUBSYSTEM_MAX_SEGMENTS).join("/");
  }
  return parts.join("/") || subsystem;
}

function pickSubsystemColor(color: ChalkInstance, subsystem: string): ChalkInstance {
  const override = SUBSYSTEM_COLOR_OVERRIDES[subsystem];
  if (override) {
    return color[override];
  }
  // 基于哈希的确定性颜色选择
  let hash = 0;
  for (let i = 0; i < subsystem.length; i += 1) {
    hash = (hash * 31 + subsystem.charCodeAt(i)) | 0;
  }
  const idx = Math.abs(hash) % SUBSYSTEM_COLORS.length;
  return color[SUBSYSTEM_COLORS[idx]];
}
```

### 3.6 敏感信息脱敏 (`redact.ts`)

#### 3.6.1 脱敏模式

```typescript
export type RedactSensitiveMode = "off" | "tools";

const DEFAULT_REDACT_PATTERNS: string[] = [
  // ENV 样式赋值
  String.raw`\b[A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD)\b\s*[=:]\s*(["']?)([^\s"'\\]+)\1`,

  // JSON 字段
  String.raw`"(?:apiKey|token|secret|password|passwd|accessToken|refreshToken)"\s*:\s*"([^"]+)"`,

  // CLI 标志
  String.raw`--(?:api[-_]?key|token|secret|password|passwd)\s+(["']?)([^\s"']+)\1`,

  // Authorization 头
  String.raw`Authorization\s*[:=]\s*Bearer\s+([A-Za-z0-9._\-+=]+)`,
  String.raw`\bBearer\s+([A-Za-z0-9._\-+=]{18,})\b`,

  // PEM 块
  String.raw`-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]+?-----END [A-Z ]*PRIVATE KEY-----`,

  // 常见令牌前缀
  String.raw`\b(sk-[A-Za-z0-9_-]{8,})\b`,           // OpenAI
  String.raw`\b(ghp_[A-Za-z0-9]{20,})\b`,          // GitHub Personal Access
  String.raw`\b(github_pat_[A-Za-z0-9_]{20,})\b`,  // GitHub PAT
  String.raw`\b(xox[baprs]-[A-Za-z0-9-]{10,})\b`,  // Slack
  String.raw`\b(gsk_[A-Za-z0-9_-]{10,})\b`,        // Groq
  String.raw`\b(AIza[0-9A-Za-z\-_]{20,})\b`,       // Google
  String.raw`\b(pplx-[A-Za-z0-9_-]{10,})\b`,       // Perplexity
];
```

#### 3.6.2 脱敏实现

```typescript
function maskToken(token: string): string {
  if (token.length < DEFAULT_REDACT_MIN_LENGTH) {
    return "***";
  }
  const start = token.slice(0, DEFAULT_REDACT_KEEP_START);
  const end = token.slice(-DEFAULT_REDACT_KEEP_END);
  return `${start}…${end}`;
}

function redactMatch(match: string, groups: string[]): string {
  if (match.includes("PRIVATE KEY-----")) {
    return redactPemBlock(match);
  }
  const token = groups.filter(g => typeof g === "string" && g.length > 0).at(-1) ?? match;
  const masked = maskToken(token);
  return match.replace(token, masked);
}

export function redactSensitiveText(text: string, options?: RedactOptions): string {
  const resolved = options ?? resolveConfigRedaction();
  if (normalizeMode(resolved.mode) === "off") {
    return text;
  }
  const patterns = resolvePatterns(resolved.patterns);
  let next = text;
  for (const pattern of patterns) {
    next = next.replace(pattern, (...args: string[]) =>
      redactMatch(args[0], args.slice(1, args.length - 2))
    );
  }
  return next;
}
```

### 3.7 日志全局状态 (`state.ts`)

```typescript
export const loggingState = {
  cachedLogger: null as unknown,
  cachedSettings: null as unknown,
  cachedConsoleSettings: null as unknown,
  overrideSettings: null as unknown,
  consolePatched: false,
  forceConsoleToStderr: false,
  consoleTimestampPrefix: false,
  consoleSubsystemFilter: null as string[] | null,
  resolvingConsoleSettings: false,
  rawConsole: null as {
    log: typeof console.log;
    info: typeof console.info;
    warn: typeof console.warn;
    error: typeof console.error;
  } | null,
};
```

---

## 28.5　4. macOS 特定功能 (src/macos)

### 4.1 平台特定入口

OpenClaw 为 macOS 提供了专用的可执行文件：

```
src/macos/
├── relay.ts           # macOS 中继进程入口
├── gateway-daemon.ts  # macOS Gateway 守护进程入口
└── relay-smoke.ts     # 烟雾测试支持
```

### 4.2 中继进程 (`relay.ts`)

#### 4.2.1 入口点设计

```typescript
#!/usr/bin/env node

const BUNDLED_VERSION =
  (typeof __OPENCLAW_VERSION__ === "string" && __OPENCLAW_VERSION__) ||
  process.env.OPENCLAW_BUNDLED_VERSION ||
  "0.0.0";

async function main() {
  const args = process.argv.slice(2);

  // Swift 端期望 --version 返回纯 semver 字符串
  if (hasFlag(args, "--version") || hasFlag(args, "-V") || hasFlag(args, "-v")) {
    console.log(BUNDLED_VERSION);
    process.exit(0);
  }

  // 烟雾测试模式
  const { parseRelaySmokeTest, runRelaySmokeTest } = await import("./relay-smoke.js");
  const smokeTest = parseRelaySmokeTest(args, process.env);
  if (smokeTest) {
    await runRelaySmokeTest(smokeTest);
    process.exit(0);
  }

  // Bun 运行时兼容性修复
  await patchBunLongForProtobuf();

  // 环境设置
  const { loadDotEnv } = await import("../infra/dotenv.js");
  loadDotEnv({ quiet: true });

  const { ensureOpenClawCliOnPath } = await import("../infra/path-env.js");
  ensureOpenClawCliOnPath();

  // 启用控制台捕获
  const { enableConsoleCapture } = await import("../logging.js");
  enableConsoleCapture();

  // 运行时检查
  const { assertSupportedRuntime } = await import("../infra/runtime-guard.js");
  assertSupportedRuntime();

  // 构建并执行 CLI 程序
  const { buildProgram } = await import("../cli/program.js");
  const program = buildProgram();
  await program.parseAsync(process.argv);
}
```

#### 4.2.2 Bun Protobuf 修复

```typescript
async function patchBunLongForProtobuf(): Promise<void> {
  // Bun 自带的全局 `Long` 不兼容 long.js API
  // Baileys WAProto 需要 long.js
  if (typeof process.versions.bun !== "string") {
    return;
  }
  const mod = await import("long");
  const Long = (mod as unknown as { default?: unknown }).default ?? mod;
  (globalThis as unknown as { Long?: unknown }).Long = Long;
}
```

### 4.3 Gateway 守护进程 (`gateway-daemon.ts`)

#### 4.3.1 守护进程主循环

```typescript
async function main() {
  // 版本检查
  if (hasFlag(args, "--version") || hasFlag(args, "-v")) {
    console.log(BUNDLED_VERSION);
    process.exit(0);
  }

  // Bun 兼容性修复
  if (typeof process.versions.bun === "string") {
    const mod = await import("long");
    const Long = mod.default ?? mod;
    globalThis.Long = Long;
  }

  // 加载依赖
  const [
    { loadConfig },
    { startGatewayServer },
    { acquireGatewayLock, GatewayLockError },
    { defaultRuntime },
    { enableConsoleCapture, setConsoleTimestampPrefix },
  ] = await Promise.all([
    import("../config/config.js"),
    import("../gateway/server.js"),
    import("../infra/gateway-lock.js"),
    import("../runtime.js"),
    import("../logging.js"),
  ] as const);

  enableConsoleCapture();
  setConsoleTimestampPrefix(true);

  const cfg = loadConfig();

  // 端口和绑定配置
  const port = Number.parseInt(argValue(args, "--port") ?? "18789", 10);
  const bind = argValue(args, "--bind") ?? cfg.gateway?.bind ?? "loopback";

  let server: Awaited<ReturnType<typeof startGatewayServer>> | null = null;
  let lock: GatewayLockHandle | null = null;
  let shuttingDown = false;
  let restartResolver: (() => void) | null = null;

  // 信号处理
  const cleanupSignals = () => {
    process.removeListener("SIGTERM", onSigterm);
    process.removeListener("SIGINT", onSigint);
    process.removeListener("SIGUSR1", onSigusr1);
  };

  const onSigterm = () => request("stop", "SIGTERM");
  const onSigint = () => request("stop", "SIGINT");
  const onSigusr1 = () => request("restart", "SIGUSR1");

  process.on("SIGTERM", onSigterm);
  process.on("SIGINT", onSigint);
  process.on("SIGUSR1", onSigusr1);

  try {
    lock = await acquireGatewayLock();

    // 主服务循环
    // eslint-disable-next-line no-constant-condition
    while (true) {
      try {
        server = await startGatewayServer(port, { bind });
      } catch (err) {
        cleanupSignals();
        defaultRuntime.error(`Gateway failed to start: ${String(err)}`);
        process.exit(1);
      }
      await new Promise<void>((resolve) => {
        restartResolver = resolve;
      });
    }
  } finally {
    await lock?.release();
    cleanupSignals();
  }
}
```

#### 4.3.2 优雅关闭

```typescript
const request = (action: "stop" | "restart", signal: string) => {
  if (shuttingDown) {
    defaultRuntime.log(`gateway: received ${signal} during shutdown; ignoring`);
    return;
  }
  shuttingDown = true;
  const isRestart = action === "restart";
  defaultRuntime.log(
    `gateway: received ${signal}; ${isRestart ? "restarting" : "shutting down"}`
  );

  // 强制退出定时器
  forceExitTimer = setTimeout(() => {
    defaultRuntime.error("gateway: shutdown timed out; exiting without full cleanup");
    cleanupSignals();
    process.exit(0);
  }, 5000);

  void (async () => {
    try {
      await server?.close({
        reason: isRestart ? "gateway restarting" : "gateway stopping",
        restartExpectedMs: isRestart ? 1500 : null,
      });
    } catch (err) {
      defaultRuntime.error(`gateway: shutdown error: ${String(err)}`);
    } finally {
      if (forceExitTimer) {
        clearTimeout(forceExitTimer);
      }
      server = null;
      if (isRestart) {
        shuttingDown = false;
        restartResolver?.();
      } else {
        cleanupSignals();
        process.exit(0);
      }
    }
  })();
};
```

### 4.4 macOS 集成特性

1. **版本查询**: Swift 原生应用通过 `--version` 查询 CLI 版本
2. **烟雾测试**: 支持快速启动测试模式
3. **信号处理**: 支持 SIGTERM、SIGINT、SIGUSR1（重启）
4. **文件锁**: 使用 Gateway 锁防止多实例运行
5. **Bun 兼容**: 修复 Bun 运行时的 Protobuf 问题

---

## 28.6　5. 终端功能 (src/terminal)

### 5.1 终端工具集

```
src/terminal/
├── ansi.ts              # ANSI 转义序列处理
├── theme.ts             # 颜色主题定义
├── palette.ts           # 颜色调色板
├── prompt-style.ts      # 提示符样式
├── note.ts              # 通知显示
├── table.ts             # 表格渲染
├── progress-line.ts     # 进度行管理
├── stream-writer.ts     # 流写入器
├── links.ts             # 终端链接
└── restore.ts           # 终端状态恢复
```

### 5.2 ANSI 处理 (`ansi.ts`)

```typescript
const ANSI_SGR_PATTERN = "\\x1b\\[[0-9;]*m";
// OSC-8 超链接: ESC ] 8 ; ; url ST ... ESC ] 8 ; ; ST
const OSC8_PATTERN = "\\x1b\\]8;;.*?\\x1b\\\\|\\x1b\\]8;;\\x1b\\\\";

const ANSI_REGEX = new RegExp(ANSI_SGR_PATTERN, "g");
const OSC8_REGEX = new RegExp(OSC8_PATTERN, "g");

export function stripAnsi(input: string): string {
  return input.replace(OSC8_REGEX, "").replace(ANSI_REGEX, "");
}

export function visibleWidth(input: string): number {
  return Array.from(stripAnsi(input)).length;
}
```

### 5.3 颜色主题系统

#### 5.3.1 主题定义 (`theme.ts`)

```typescript
import chalk, { Chalk } from "chalk";
import { LOBSTER_PALETTE } from "./palette.js";

const hasForceColor =
  typeof process.env.FORCE_COLOR === "string" &&
  process.env.FORCE_COLOR.trim().length > 0 &&
  process.env.FORCE_COLOR.trim() !== "0";

const baseChalk = process.env.NO_COLOR && !hasForceColor
  ? new Chalk({ level: 0 })
  : chalk;

const hex = (value: string) => baseChalk.hex(value);

export const theme = {
  accent: hex(LOBSTER_PALETTE.accent),
  accentBright: hex(LOBSTER_PALETTE.accentBright),
  accentDim: hex(LOBSTER_PALETTE.accentDim),
  info: hex(LOBSTER_PALETTE.info),
  success: hex(LOBSTER_PALETTE.success),
  warn: hex(LOBSTER_PALETTE.warn),
  error: hex(LOBSTER_PALETTE.error),
  muted: hex(LOBSTER_PALETTE.muted),
  heading: baseChalk.bold.hex(LOBSTER_PALETTE.accent),
  command: hex(LOBSTER_PALETTE.accentBright),
  option: hex(LOBSTER_PALETTE.warn),
} as const;

export const isRich = () => Boolean(baseChalk.level > 0);

export const colorize = (
  rich: boolean,
  color: (value: string) => string,
  value: string
) => rich ? color(value) : value;
```

#### 5.3.2 提示符样式 (`prompt-style.ts`)

```typescript
import { isRich, theme } from "./theme.js";

export const stylePromptMessage = (message: string): string =>
  isRich() ? theme.accent(message) : message;

export const stylePromptTitle = (title?: string): string | undefined =>
  title && isRich() ? theme.heading(title) : title;

export const stylePromptHint = (hint?: string): string | undefined =>
  hint && isRich() ? theme.muted(hint) : hint;
```

### 5.4 表格渲染 (`table.ts`)

#### 5.4.1 表格定义

```typescript
export type TableColumn = {
  key: string;
  header: string;
  align?: Align;           // "left" | "right" | "center"
  minWidth?: number;
  maxWidth?: number;
  flex?: boolean;          // 弹性列宽度
};

export type RenderTableOptions = {
  columns: TableColumn[];
  rows: Array<Record<string, string>>;
  width?: number;
  padding?: number;
  border?: "unicode" | "ascii" | "none";
};
```

#### 5.4.2 ANSI 感知的文本换行

```typescript
function wrapLine(text: string, width: number): string[] {
  // ANSI 感知换行：永不分割 ANSI SGR/OSC-8 序列内部
  const ESC = "\u001b";

  type Token = { kind: "ansi" | "char"; value: string };
  const tokens: Token[] = [];

  // 词法分析：分离 ANSI 序列和字符
  for (let i = 0; i < text.length; ) {
    if (text[i] === ESC) {
      // 解析 SGR: ESC [ ... m
      if (text[i + 1] === "[") {
        let j = i + 2;
        while (j < text.length && text[j] !== "m") {
          if (text[j] >= "0" && text[j] <= "9") {
            j += 1;
            continue;
          }
          if (text[j] === ";") {
            j += 1;
            continue;
          }
          break;
        }
        if (text[j] === "m") {
          tokens.push({ kind: "ansi", value: text.slice(i, j + 1) });
          i = j + 1;
          continue;
        }
      }

      // 解析 OSC-8 链接: ESC ] 8 ; ; ... ST
      if (text[i + 1] === "]" && text.slice(i + 2, i + 5) === "8;;") {
        const st = text.indexOf(`${ESC}\\`, i + 5);
        if (st >= 0) {
          tokens.push({ kind: "ansi", value: text.slice(i, st + 2) });
          i = st + 2;
          continue;
        }
      }
    }

    // Unicode 字符处理
    const cp = text.codePointAt(i);
    if (!cp) break;
    const ch = String.fromCodePoint(cp);
    tokens.push({ kind: "char", value: ch });
    i += ch.length;
  }

  // ... 换行逻辑
}
```

#### 5.4.3 表格渲染实现

```typescript
export function renderTable(opts: RenderTableOptions): string {
  const border = opts.border ?? "unicode";

  // Unicode 边框字符
  const box = border === "ascii"
    ? {
        tl: "+", tr: "+", bl: "+", br: "+",
        h: "-", v: "|", t: "+",
        ml: "+", m: "+", mr: "+", b: "+"
      }
    : {
        tl: "┌", tr: "┐", bl: "└", br: "┘",
        h: "─", v: "│", t: "┬",
        ml: "├", m: "┼", mr: "┤", b: "┴"
      };

  // 计算列宽
  const widths = columns.map((c, i) => {
    const headerW = visibleWidth(c.header);
    const cellW = Math.max(0, ...rows.map(r => visibleWidth(r[c.key] ?? "")));
    const base = Math.max(headerW, cellW) + padding * 2;
    const capped = c.maxWidth ? Math.min(base, c.maxWidth) : base;
    return Math.max(c.minWidth ?? 3, capped);
  });

  // 宽度约束处理
  if (maxWidth && total > maxWidth) {
    // 优先收缩弹性列
    shrink(flexCols, preferredMinWidths);
    shrink(flexCols, absoluteMinWidths);
    shrink(nonFlexCols, preferredMinWidths);
  }

  // 扩展弹性列以填充宽度
  if (maxWidth && extra > 0 && flexCols.length > 0) {
    while (extra > 0) {
      for (const i of flexCols) {
        if (widths[i] >= caps[i]) continue;
        widths[i] += 1;
        extra -= 1;
        if (extra <= 0) break;
      }
    }
  }

  // 渲染表格
  const lines: string[] = [];
  lines.push(hLine(box.tl, box.t, box.tr));     // 顶部边框
  lines.push(...renderRow({}, true));            // 表头
  lines.push(hLine(box.ml, box.m, box.mr));     // 分隔线
  for (const row of rows) {
    lines.push(...renderRow(row, false));        // 数据行
  }
  lines.push(hLine(box.bl, box.b, box.br));     // 底部边框

  return `${lines.join("\n")}\n`;
}
```

### 5.5 进度行管理 (`progress-line.ts`)

```typescript
let activeStream: NodeJS.WriteStream | null = null;

export function registerActiveProgressLine(stream: NodeJS.WriteStream): void {
  if (!stream.isTTY) {
    return;
  }
  activeStream = stream;
}

export function clearActiveProgressLine(): void {
  if (!activeStream?.isTTY) {
    return;
  }
  // 回车并清除整行
  activeStream.write("\r\x1b[2K");
}

export function unregisterActiveProgressLine(stream?: NodeJS.WriteStream): void {
  if (!activeStream) {
    return;
  }
  if (stream && activeStream !== stream) {
    return;
  }
  activeStream = null;
}
```

### 5.6 流写入器 (`stream-writer.ts`)

```typescript
export type SafeStreamWriterOptions = {
  beforeWrite?: () => void;
  onBrokenPipe?: (err: NodeJS.ErrnoException, stream: NodeJS.WriteStream) => void;
};

export type SafeStreamWriter = {
  write: (stream: NodeJS.WriteStream, text: string) => boolean;
  writeLine: (stream: NodeJS.WriteStream, text: string) => boolean;
  reset: () => void;
  isClosed: () => boolean;
};

function isBrokenPipeError(err: unknown): err is NodeJS.ErrnoException {
  const code = (err as NodeJS.ErrnoException)?.code;
  return code === "EPIPE" || code === "EIO";
}

export function createSafeStreamWriter(options: SafeStreamWriterOptions = {}): SafeStreamWriter {
  let closed = false;
  let notified = false;

  const handleError = (err: unknown, stream: NodeJS.WriteStream): boolean => {
    if (!isBrokenPipeError(err)) {
      throw err;
    }
    closed = true;
    if (!notified) {
      notified = true;
      options.onBrokenPipe?.(err as NodeJS.ErrnoException, stream);
    }
    return false;
  };

  const write = (stream: NodeJS.WriteStream, text: string): boolean => {
    if (closed) {
      return false;
    }
    try {
      options.beforeWrite?.();
    } catch (err) {
      return handleError(err, process.stderr);
    }
    try {
      stream.write(text);
      return !closed;
    } catch (err) {
      return handleError(err, stream);
    }
  };

  return {
    write,
    writeLine: (stream, text) => write(stream, `${text}\n`),
    reset: () => { closed = false; notified = false; },
    isClosed: () => closed,
  };
}
```

### 5.7 通知显示 (`note.ts`)

```typescript
export function wrapNoteMessage(
  message: string,
  options: { maxWidth?: number; columns?: number } = {},
): string {
  const columns = options.columns ?? process.stdout.columns ?? 80;
  const maxWidth = options.maxWidth ?? Math.max(40, Math.min(88, columns - 10));
  return message
    .split("\n")
    .flatMap((line) => wrapLine(line, maxWidth))
    .join("\n");
}

export function note(message: string, title?: string) {
  clackNote(wrapNoteMessage(message), stylePromptTitle(title));
}
```

---

## 28.7　6. 集成模式总结

### 6.1 命令与终端集成

```typescript
// 典型的命令实现模式
export async function exampleCommand(
  runtime: RuntimeEnv = defaultRuntime,
  options: ExampleOptions = {},
) {
  // 1. 加载配置
  const cfg = loadConfig();

  // 2. 使用终端工具显示信息
  note("Configuration loaded", "Setup");

  // 3. 使用日志记录器
  const logger = createSubsystemLogger("example");
  logger.info("Starting command");

  // 4. 渲染表格
  runtime.log(renderTable({
    columns: [{ key: "name", header: "Name" }],
    rows: [{ name: "Example" }]
  }));

  // 5. 处理退出
  runtime.exit(0);
}
```

### 6.2 日志流

```
用户命令
    ↓
命令执行 (src/commands)
    ↓
子系统日志 (src/logging/subsystem.ts)
    ↓
├─→ 文件日志 (src/logging/logger.ts) → JSON Lines
└─→ 控制台日志 (src/logging/console.ts) → 格式化输出
```

### 6.3 平台特定流程

```
macOS 启动
    ↓
relay.ts / gateway-daemon.ts
    ↓
├─→ Bun 修复 (patchBunLongForProtobuf)
├─→ 环境设置 (loadDotEnv, ensureOpenClawCliOnPath)
├─→ 控制台捕获 (enableConsoleCapture)
└─→ CLI 程序执行 (buildProgram)
```

---

## 28.8　7. 关键设计决策

### 7.1 日志系统

1. **双层日志**: 文件日志（JSON）+ 控制台日志（格式化）
2. **滚动日志**: 按日期命名，自动清理超过 24 小时的日志
3. **敏感信息脱敏**: 基于正则表达式模式匹配
4. **子系统命名空间**: 支持嵌套的子系统日志层次

### 7.2 终端集成

1. **ANSI 感知**: 所有文本处理工具都考虑 ANSI 转义序列
2. **Unicode 表格**: 支持自适应宽度、弹性列、文本换行
3. **颜色主题**: 基于 chalk 的可配置主题系统
4. **EPIPE 处理**: 安全的流写入器处理管道断裂

### 7.3 命令架构

1. **模块化命令**: 每个命令独立文件，导出执行函数
2. **选项验证**: 运行时类型检查和验证
3. **交互式向导**: 使用 clack/prompts 构建用户友好界面
4. **诊断优先**: doctor 命令提供完整的系统诊断

---

## 28.9　8. 扩展点

### 8.1 添加新命令

```typescript
// src/commands/my-feature.ts
export type MyFeatureOptions = {
  flag?: string;
  value?: number;
};

export async function myFeatureCommand(
  runtime: RuntimeEnv = defaultRuntime,
  options: MyFeatureOptions = {},
) {
  const logger = createSubsystemLogger("my-feature");
  logger.info("Starting");

  // 实现逻辑

  runtime.exit(0);
}
```

### 8.2 添加新子系统日志

```typescript
const logger = createSubsystemLogger("my/subsystem");
logger.info("Message", { meta: "data" });

const childLogger = logger.child("detail");
childLogger.debug("Detailed message");
```

### 8.3 自定义终端组件

```typescript
// 扩展表格渲染
const table = renderTable({
  columns: [
    { key: "id", header: "ID", align: "right", minWidth: 8 },
    { key: "name", header: "Name", flex: true },
    { key: "status", header: "Status", maxWidth: 20 }
  ],
  rows: data,
  width: 100,
  padding: 1,
  border: "unicode"
});

// 使用主题颜色
runtime.log(theme.accent("Success!"));
runtime.log(theme.error("Error!"));
```

---

## 28.10　结论

OpenClaw 的系统级功能模块展现了良好的架构设计：

1. **命令系统**高度模块化，支持交互式和批处理模式
2. **日志系统**分层清晰，支持文件和控制台双输出，内置敏感信息脱敏
3. **平台特定功能**封装良好，macOS 集成深入
4. **终端工具**功能完善，支持 ANSI 感知的表格渲染和样式化输出

这些模块共同构成了一个健壮、可扩展的 AI 代理系统基础设施。

## 命令 + 日志 + macOS 三模块（v2.0）

> 主图源：`28-命令、日志、macOS、终端.md` 3 系统整合

```mermaid
flowchart LR
    Cmd[命令模块<br/>斜杠命令]:::c2
    Log[日志模块<br/>Winston 风格]:::c2
    Mac[macOS 集成<br/>Keychain/通知]:::c2
    Cmd <-.联动.-> Log
    Log <-.联动.-> Mac
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
```

**3 模块相互联动**：命令执行 → 写日志 → macOS 通知。**OpenClaw 与 opencode 的最大差异是"macOS 原生集成"**。

---

**上一章**：[第 27 章　终端 UI 模块](27-终端 UI 模块)
**下一章**：[第 29 章　进程管理与运行时](29-进程管理与运行时)
