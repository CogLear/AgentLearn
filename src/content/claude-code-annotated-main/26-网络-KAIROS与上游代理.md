# 第 26 章　网络与远程：KAIROS / upstreamProxy / context-native

> 本章基于 [claude-code-notes-main v0.1](https://github.com/shareAI-lab/learn-claude-code)（CC BY-NC 4.0）与 `05-assistant-KAIROS.md`、`04-upstreamproxy-moreright.md`、`06-context-native-ts.md` 整理。
> 涉及源码版本：v2.1.88（反编译 source map 还原）。所有引用不构成 Anthropic 官方文档。

> **版权声明**：本章内容来自第三方对 Claude Code 公开 source map 的分析（CC BY-NC 4.0），与 Anthropic 官方文档无关。Claude Code 是 Anthropic 的注册商标。

> 阅读时间：9 分钟。


## 26.1　assistant-KAIROS 助手后端

### 一、模块概述

KAIROS（内部代号）是 Claude Code 的**助手守护模式**，区别于普通对话模式：

- **守护端**：运行 `claude --assistant` 的进程在后台持续运行，作为 `claude_code_assistant` 类型的 Worker 注册到 CCR 平台，接受来自 claude.ai 的任务
- **观察端**：运行 `claude assistant [sessionId]` 的 CLI 进程以 `viewerOnly=true` 模式连接守护会话，只接收消息流，不发送中断，不更新会话标题，不设置 60 秒重连超时

`src/assistant/` 目录仅包含 `sessionHistory.ts` 一个文件，功能是分页加载远程会话的历史消息。KAIROS 的主要调度逻辑位于 `src/main.tsx` 中通过 `feature('KAIROS')` 条件编译引入，并通过 `require('./assistant/index.js')` 懒加载助手模块。

---

### 二、架构设计

#### 2.1 核心类/接口/函数

| 名称 | 类型 | 职责 |
|---|---|---|
| `fetchLatestEvents()` | 函数 | 获取最新一页历史消息（最近 100 条，降序排列） |
| `fetchOlderEvents()` | 函数 | 获取指定 cursor（`before_id`）之前的更早消息 |
| `createHistoryAuthCtx()` | 函数 | 准备历史记录 API 的鉴权上下文（一次性初始化，跨分页复用） |
| `viewerOnly`（配置字段） | `RemoteSessionConfig` 字段 | 标记纯观察模式：禁用中断、标题更新和 60s 重连超时 |
| `feature('KAIROS')` | 构建时门控 | 死代码消除，外部构建中 KAIROS 相关代码不打入产物 |

#### 2.2 模块依赖关系图

```
Claude.ai Web / 用户触发任务
         │
         │ WebSocket 推送工作任务
         ▼
┌─────────────────────────────────────────────────────────────┐
│  守护端（Claude Code --assistant）                           │
│                                                             │
│  main.tsx — feature('KAIROS') 门控                          │
│   ├── assistantModule.isAssistantMode()                     │
│   ├── assistantModule.initializeAssistantTeam()             │
│   │     → 预播种进程内团队（避免 TeamCreate 调用）          │
│   ├── kairosGate.isKairosEnabled()  (GrowthBook 检查授权)   │
│   ├── workerType = 'claude_code_assistant'                  │
│   └── initReplBridge()  → bridge 主循环（接受工作任务）      │
└─────────────────────────────────────────────────────────────┘
         │
         │ CCR 会话 WebSocket（session events API）
         ▼
┌─────────────────────────────────────────────────────────────┐
│  观察端（claude assistant [sessionId]）                      │
│                                                             │
│  main.tsx 3259-3353 行                                      │
│   ├── discoverAssistantSessions()  自动发现守护会话          │
│   ├── createRemoteSessionConfig(  viewerOnly=true  )        │
│   ├── setKairosActive(true) + setUserMsgOptIn(true)         │
│   ├── isBriefOnly = true  (Brief 消息布局)                  │
│   └── launchRepl(... remoteSessionConfig)                   │
│                                                             │
│  src/assistant/sessionHistory.ts                            │
│   ├── createHistoryAuthCtx(sessionId)                       │
│   ├── fetchLatestEvents()  (anchor_to_latest=true)          │
│   └── fetchOlderEvents(beforeId)  (before_id cursor)        │
└─────────────────────────────────────────────────────────────┘

src/remote/RemoteSessionManager.ts (viewerOnly 行为修改)
  ├── 不发送 cancelSession()（Ctrl+C 不中断远程 agent）
  └── 不更新 session title
```

#### 2.3 关键数据流

```mermaid
sequenceDiagram
    participant U as 用户 / claude.ai
    participant D as 守护端<br/>claude --assistant
    participant CCR as CCR 平台
    participant O as 观察端<br/>claude assistant [sessionId]

    U->>D: 启动守护进程
    D->>CCR: 注册 worker_type=claude_code_assistant
    D->>CCR: initReplBridge() 建立 bridge 连接
    CCR-->>D: 推送工作任务（WebSocket）
    D->>D: 执行任务（工具调用循环）

    O->>CCR: discoverAssistantSessions()
    CCR-->>O: 返回 sessionId 列表
    O->>CCR: createRemoteSessionConfig(viewerOnly=true)
    CCR-->>O: WebSocket 事件流
    Note over O: 接收消息流<br/>不发送 interrupt<br/>不更新标题<br/>无 60s 超时

    U->>O: 滚动到顶部（懒加载历史）
    O->>CCR: fetchLatestEvents(anchor_to_latest=true)
    CCR-->>O: 最新 100 条消息
    O->>CCR: fetchOlderEvents(before_id=cursor)
    CCR-->>O: 更早的历史消息
```

**守护端启动：**
```
claude --assistant
  → main.tsx: options.assistant == true
  → assistantModule.markAssistantForced()  (跳过 GrowthBook 重复检查)
  → workerType = 'claude_code_assistant'
  → initReplBridge() → runBridgeLoop()
  → 注册为 CCR 环境，持续接受工作任务
```

**观察端连接：**
```
claude assistant [sessionId]
  → feature('KAIROS') 门控
  → discoverAssistantSessions()  (列出当前 org 的 assistant bridge 环境)
  → 用户选择目标 sessionId（若多于1个）
  → createRemoteSessionConfig(sessionId, ..., viewerOnly=true)
  → setKairosActive(true) 激活 Brief 模式
  → launchRepl(remoteSessionConfig)
  → RemoteSessionManager.connect() → WebSocket 订阅事件流
```

**历史消息懒加载（分页）：**
```
用户滚动到顶部
  → useAssistantHistory() hook
  → 首次: createHistoryAuthCtx(sessionId) 获取鉴权头
  → fetchLatestEvents(ctx, 100)  获取最新 100 条
  → 用户继续滚动
  → fetchOlderEvents(ctx, firstId, 100)  用 firstId 作 cursor 获取更早消息
  → 消息插入到 REPL 消息列表顶部
```

---

### 三、核心实现走读

#### 3.1 关键流程（编号步骤）

**KAIROS 激活与权限检查：**
1. 检测 `.claude/settings.json` 中的 `assistant: true` 或命令行 `--assistant`
2. 通过 `checkHasTrustDialogAccepted()` 验证目录已被信任（防止恶意仓库的 `settings.json` 自动激活）
3. 调用 `kairosGate.isKairosEnabled()`，先读磁盘缓存（GrowthBook），缓存缺失时发起一次 API 请求（最多等 5 秒）
4. 激活后调用 `assistantModule.initializeAssistantTeam()`，预播种进程内团队上下文
5. 设置 `brief=true` 使输出使用 Brief 消息布局（只展示关键内容）

**observerOnly 模式下的行为差异：**

| 行为 | 普通远程模式 | viewerOnly 模式（KAIROS 观察端） |
|---|---|---|
| Ctrl+C / Escape | 发送 interrupt 到远程 agent | 不发送，仅退出本地观察 |
| 60 秒重连超时 | 启用 | 禁用（长期观察） |
| 会话标题更新 | 更新 | 不更新 |
| 接收消息流 | 是 | 是 |
| 发送用户消息 | 是 | 是（通过 HTTP POST） |

#### 3.2 重要源码片段（带中文注释）

**历史消息分页 API（`src/assistant/sessionHistory.ts`）：**
```typescript
// 鉴权上下文：一次性创建，跨所有分页请求复用，避免重复 OAuth 握手
export async function createHistoryAuthCtx(sessionId: string): Promise<HistoryAuthCtx> {
  const { accessToken, orgUUID } = await prepareApiRequest()
  return {
    baseUrl: `${getOauthConfig().BASE_API_URL}/v1/sessions/${sessionId}/events`,
    headers: {
      ...getOAuthHeaders(accessToken),
      'anthropic-beta': 'ccr-byoc-2025-07-29',
      'x-organization-uuid': orgUUID,
    },
  }
}

// 最新消息页：anchor_to_latest=true 确保返回的是最后 N 条（而非最早的 N 条）
export async function fetchLatestEvents(
  ctx: HistoryAuthCtx, limit = HISTORY_PAGE_SIZE,
): Promise<HistoryPage | null> {
  return fetchPage(ctx, { limit, anchor_to_latest: true }, 'fetchLatestEvents')
}

// 更早消息页：before_id 作为 cursor，获取该事件之前的记录
export async function fetchOlderEvents(
  ctx: HistoryAuthCtx, beforeId: string, limit = HISTORY_PAGE_SIZE,
): Promise<HistoryPage | null> {
  return fetchPage(ctx, { limit, before_id: beforeId }, 'fetchOlderEvents')
}
```

**viewerOnly 模式创建（`src/main.tsx` 约 3329 行）：**
```typescript
// viewerOnly=true: 观察端不能中断守护 agent，不更新标题，没有 60s 重连限制
const remoteSessionConfig = createRemoteSessionConfig(
  targetSessionId,
  getAccessToken,     // 闭包，每次重连获取新 token（OAuth 有效期约 4h）
  apiCreds.orgUUID,
  /* hasInitialPrompt */ false,
  /* viewerOnly */ true
)

// Brief 模式激活：setKairosActive 满足 isBriefEnabled() 的授权检查
setKairosActive(true)
setUserMsgOptIn(true)  // 用户明确要求 Brief 模式
setIsRemoteMode(true)  // 告知 REPL 处于远程模式

const assistantInitialState: AppState = {
  ...initialState,
  isBriefOnly: true,       // 使用简洁消息布局
  kairosEnabled: false,    // 观察端不触发 KAIROS agent 功能
  replBridgeEnabled: false // 观察端不建立新的 bridge 连接
}
```

**KAIROS 信任检查（`src/main.tsx` 约 1067 行）：**
```typescript
if (feature('KAIROS') && assistantModule?.isAssistantMode() && !(options.agentId) && kairosGate) {
  if (!checkHasTrustDialogAccepted()) {
    // 安全防护：不受信任的目录可能包含恶意 .claude/settings.json
    // 该文件设置 assistant: true 会自动注册到云端并接受任意工作任务
    console.warn(chalk.yellow(
      'Assistant mode disabled: directory is not trusted. Accept the trust dialog and restart.'
    ))
  } else {
    kairosEnabled = assistantModule.isAssistantForced()
      || (await kairosGate.isKairosEnabled())
    if (kairosEnabled) {
      // Brief 模式是 KAIROS 的强制要求，覆盖用户配置
      opts.brief = true
      setKairosActive(true)
      assistantTeamContext = await assistantModule.initializeAssistantTeam()
    }
  }
}
```

#### 3.3 设计模式分析

- **特性标志（Feature Flag）+ 死代码消除**：`feature('KAIROS')` 在构建时求值，外部构建产物中完全不存在 KAIROS 相关代码，减小包体积且不暴露内部功能
- **懒加载模块**：`require('./assistant/index.js')` 仅在 KAIROS 激活时执行，避免即使未使用该功能也消耗模块初始化时间
- **游标分页（Cursor Pagination）**：`before_id` + `anchor_to_latest` 的分页设计是标准无状态游标分页，支持无需服务端 session 状态的任意翻页，适合分布式存储后端
- **空对象/守护者（Null Guard）**：`kairosGate?.isKairosEnabled()` 使用可选链，确保在外部构建（无 kairosGate 模块）时不崩溃

---

### 四、高频面试 Q&A

#### 设计决策题

**Q1：为什么 KAIROS 助手模式需要 `worker_type: 'claude_code_assistant'`，不能复用普通 `claude_code` 类型？**

worker_type 是 claude.ai 前端用于过滤会话选择器的元数据。`claude_code_assistant` 标记使助手会话只出现在 claude.ai 的"助手"标签页中，而不与用户手动发起的普通 Remote Control 会话混在一起。此外，后端可基于 worker_type 应用不同的路由规则、超时策略和 SLA——助手守护进程通常需要更长的超时（因为它在等待来自用户交互的任务），普通 Remote Control 会话则可能被更激进地回收。

**Q2：为什么 `initializeAssistantTeam()` 需要在 `setup()` 捕获 `teammateMode` 快照之前调用？**

`initializeAssistantTeam()` 内部调用 `setCliTeammateModeOverride()`，修改全局的 `teammateMode` 状态。`setup()` 在其执行过程中读取并"快照"这个值到本地变量供后续使用。若 `initializeAssistantTeam()` 在 `setup()` 之后执行，`setup()` 捕获的是旧值，导致 Agent 在生成子进程时使用错误的团队模式——子 Agent 可能不知道自己处于 KAIROS 团队上下文中，无法正确协调。

#### 原理分析题

**Q3：历史消息分页为什么使用 `anchor_to_latest=true` 而不是正常的时间倒序分页？**

`anchor_to_latest=true` 让服务端先定位到最新事件，然后向后返回 N 条（时间倒序），这等价于"获取最后 100 条"。若使用普通倒序分页（`after_id`），需要知道"最新事件的 ID"才能作为 cursor 起点，而在首次加载时这个 ID 未知。`anchor_to_latest=true` 是无需预知状态的"从末尾开始分页"语义，服务端处理最终一致性，客户端只需处理懒加载逻辑。

**Q4：观察端 `viewerOnly` 模式为什么禁用 60 秒重连超时？**

60 秒超时是为了防止普通远程模式下"幽灵 viewer"长期占用会话资源（用户实际已离开但 WS 未正常关闭）。助手观察模式是有意的长期连接（用户打开终端窗口观察守护 Agent 的工作），60 秒超时会频繁断开并重连，产生大量无意义的重连流量。`viewerOnly` 明确表达了"我知道自己会长时间挂在这里"的意图。

**Q5：`createHistoryAuthCtx()` 为什么只调用一次而不在每次分页时刷新 token？**

每次 `prepareApiRequest()` 都会执行 OAuth token 检查，可能涉及网络请求（若 token 临近过期需刷新）。分页操作通常在短时间内连续发生（用户快速滚动），频繁刷新 token 会增加延迟。OAuth token 有效期约 4 小时，分页操作的时间窗口远小于此；若 token 在分页过程中过期，axios 请求会返回 401，上层的错误处理会触发重新鉴权。

#### 权衡与优化题

**Q6：KAIROS 信任检查在什么情况下可能产生误报（false negative）？**

`checkHasTrustDialogAccepted()` 检查的是**当前工作目录**是否已被信任。若用户在项目 A（已信任）中克隆了包含恶意 `settings.json` 的项目 B（子目录），然后在项目 B 的目录内运行 Claude Code，若 B 的父目录路径被信任，`checkHasTrustDialogAccepted()` 可能返回 true（因为 B 是已信任路径的子目录）。这是路径前缀信任模型的内在缺陷，最佳缓解是要求每个 git 仓库独立信任（基于 `git rev-parse --show-toplevel` 的精确匹配）。

**Q7：`isBriefOnly: true` 对 KAIROS 观察端 UI 有什么影响？**

Brief 模式下，REPL 使用紧凑布局渲染助手消息，减少每条消息占用的行数：① 工具使用详情默认折叠；② 冗长的中间状态（如"正在读取文件…"）不显示；③ 只展示关键输出和最终结果。这样用户在终端窗口中可以看到更多消息历史。`isBriefOnly` 同时禁用了主动向用户发送消息的 prompt 输入框（因为观察端以只读为主）。

#### 实战应用题

**Q8：如何在企业环境中部署 KAIROS 助手守护进程？**

推荐方案：① 在专用服务器上以 `systemd` 服务管理 `claude --assistant` 进程（配合 `WorkingDirectory` 和 `User`）；② 环境变量通过 `EnvironmentFile` 注入 Claude Code 的 API 密钥；③ 设置 `RestartSec=10` 和 `Restart=on-failure` 实现自动重启；④ 通过 `journald` 收集日志并设置 `StandardOutput=append:/var/log/claude-assistant.log`；⑤ 在 Grafana 仪表板中监控 heartbeat 调用频率和会话成功率。

**Q9：用户在 `claude assistant` 观察会话时发送消息，会发生什么？**

观察端以 `viewerOnly=true` 连接，但仍然可以发送用户消息（通过 `RemoteSessionManager.sendMessage()` 的 HTTP POST 路径）。这意味着观察者可以向正在运行的 KAIROS 守护 Agent 发送新的指令或补充信息，形成"中途插入"的协作模式。区别在于观察者无法中断当前正在执行的操作（不发送 interrupt），只能在 Agent 完成当前任务后处理新消息。这与 claude.ai Web 界面的行为一致——Web 端也可以发送新消息，但不能强制终止当前任务。

---
> **版权声明**：源码版权归 [Anthropic](https://www.anthropic.com) 所有，本文档基于 Claude Code v2.1.88 source map 还原版本分析，仅供学习研究使用。文档内容采用 [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) 协议。

---

## 26.2　upstreamProxy / moreRight 上游代理

### 一、模块概述

#### upstreamproxy

CCR 会话容器运行在严格的网络隔离环境中，直接出站流量受限。`upstreamproxy` 模块在容器内建立一条从本地 TCP 端口到 CCR 上游代理服务的 WebSocket 隧道，原理类似 HTTP CONNECT 代理，但使用 WebSocket 作为传输层（因为 GKE L7 ingress 不支持原生 CONNECT）。

代理中继启动后，所有子进程（Bash 工具、MCP 服务器、Python 脚本等）通过环境变量 `HTTPS_PROXY` 透明使用该代理，无需感知代理存在。上游服务在 MITM TLS 后可注入组织配置的凭证（如 Datadog API Key）。

#### moreright

`moreright` 是 Claude Code 内部专有功能的扩展点钩子（如高级工具调用前/后处理逻辑），其真实实现仅存在于 Anthropic 内部构建中。公开发布版本中该目录只提供一个**函数签名完全匹配的存根（stub）**，使外部构建可以正常编译，同时内部构建可通过 overlay 替换为真实实现。

---

### 二、架构设计

#### 2.1 核心类/接口/函数

| 名称 | 类型 | 职责 |
|---|---|---|
| `initUpstreamProxy()` | 函数 | 初始化代理：读取 token、下载 CA 证书、启动中继服务 |
| `getUpstreamProxyEnv()` | 函数 | 返回子进程需要的代理环境变量集合（HTTPS_PROXY、SSL_CERT_FILE 等） |
| `startUpstreamProxyRelay()` | 函数 | 启动本地 TCP 监听器，建立 CONNECT→WebSocket 中继 |
| `encodeChunk()` / `decodeChunk()` | 函数 | 手工 Protobuf 编解码（`UpstreamProxyChunk { bytes data = 1 }`） |
| `useMoreRight()` | 函数（存根） | 返回空操作钩子对象：`onBeforeQuery`、`onTurnComplete`、`render` |

#### 2.2 模块依赖关系图

```
┌────────────────────────────────────────────────────────────────┐
│                  src/upstreamproxy/                             │
│                                                                 │
│  initUpstreamProxy()          （init.ts 调用一次）              │
│    ├── 检查 CLAUDE_CODE_REMOTE + CCR_UPSTREAM_PROXY_ENABLED     │
│    ├── readToken(/run/ccr/session_token)                        │
│    ├── setNonDumpable()   (prctl PR_SET_DUMPABLE=0)             │
│    ├── downloadCaBundle() (GET /v1/code/upstreamproxy/ca-cert)  │
│    ├── startUpstreamProxyRelay({ wsUrl, sessionId, token })     │
│    │     ├── Bun.listen (Bun 运行时)                            │
│    │     └── net.createServer (Node 运行时)                     │
│    └── unlink(/run/ccr/session_token)  (清理 token 文件)        │
│                                                                 │
│  getUpstreamProxyEnv()   → 子进程继承代理配置                   │
│                                                                 │
│  relay.ts                                                       │
│    handleData()  → 解析 CONNECT 请求 → openTunnel()            │
│    openTunnel()  → WebSocket → encodeChunk/decodeChunk          │
└───────────────────────────────┬─────────────────────────────────┘
                                │ 127.0.0.1:<ephemeral_port>
                ┌───────────────▼──────────────┐
                │  子进程 (Bash/Python/MCP)     │
                │  HTTPS_PROXY=http://127.0.0.1 │
                └──────────────────────────────┘
                                │ HTTP CONNECT
                                ▼
                   WebSocket Tunnel (Protobuf)
                                │
                                ▼
                  CCR 上游代理服务 (GKE 集群内)
                                │
                                ▼
                       目标 HTTPS 服务
```

```
┌──────────────────────────────────────────────────────────┐
│  src/moreright/useMoreRight.tsx                           │
│  （公开存根 / external-stubs overlay）                    │
│                                                          │
│  useMoreRight({ enabled, setMessages, ... })             │
│    → { onBeforeQuery: async () => true,                  │
│         onTurnComplete: async () => {},                  │
│         render: () => null }                             │
│                                                          │
│  ← 内部构建通过 overlay 替换为真实钩子实现               │
└──────────────────────────────────────────────────────────┘
```

#### 2.3 关键数据流

```mermaid
flowchart LR
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    classDef c3 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    classDef c4 fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    classDef c5 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    classDef c3 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    classDef c4 fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    classDef c5 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    classDef c3 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    classDef c4 fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    classDef c5 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a
    subgraph 容器内
        A[子进程\nBash/Python/MCP]:::c1 -->|HTTPS_PROXY| B[本地中继\n127.0.0.1:ephemeral]
        B -->|HTTP CONNECT| C[relay.ts\nhandleData]
        C -->|encodeChunk\nProtobuf 帧| D[WebSocket 隧道]
    end

    subgraph CCR 集群
        D --> E[上游代理服务\nGKE L7 ingress]:::c2
        E -->|MITM TLS\n注入凭证| F[目标 HTTPS 服务]
    end

    subgraph 启动阶段
        G[initUpstreamProxy]:::c3 --> H[读取 session_token]:::c4
        H --> I[setNonDumpable\nprctl PR_SET_DUMPABLE=0]:::c5
        I --> J[下载 MITM CA 证书]:::c1
        J --> K[合并 CA Bundle\n~/.ccr/ca-bundle.crt]:::c2
        K --> B
        B --> L[unlink session_token\n堆内存保护]:::c3
    end



```

**上游代理隧道建立流程：**
```
容器启动
  → initUpstreamProxy() 检查环境变量
  → 读取 /run/ccr/session_token
  → prctl(PR_SET_DUMPABLE, 0)  防 ptrace 内存转储
  → GET baseUrl/v1/code/upstreamproxy/ca-cert  下载 MITM CA 证书
  → 拼接系统 CA + MITM CA → ~/.ccr/ca-bundle.crt
  → startUpstreamProxyRelay()  绑定本地随机端口
  → unlink(/run/ccr/session_token)  token 仅留在堆内存
  → getUpstreamProxyEnv() 返回代理环境变量

子进程发起 HTTPS 请求
  → HTTPS_PROXY 拦截 → 连接到本地中继端口
  → 发送 HTTP CONNECT <target_host:443>
  → 中继解析 CONNECT，openTunnel() 建立 WebSocket 连接到 CCR 代理
  → 后续字节以 UpstreamProxyChunk protobuf 帧传输
  → CCR 代理 MITM TLS，注入凭证，转发到目标服务
```

---

### 三、核心实现走读

#### 3.1 关键流程（编号步骤）

**CONNECT → WebSocket 协议转换：**
1. 本地 TCP 监听器接受客户端连接（来自 curl/Python/Node 等）
2. 积累字节直到收到完整 `CONNECT <host:port> HTTP/1.x\r\n\r\n`（CRLFCRLF 边界）
3. 提取目标地址，调用 `openTunnel()` 建立 WebSocket 连接到 CCR 代理端点
4. WebSocket 握手成功后，发送含 `CONNECT` 行和 `Proxy-Authorization` 的首包（帧）
5. 后续客户端字节按 512KB 分片，每片用 `encodeChunk()` 编码为 Protobuf 帧发送
6. 服务端返回的 Protobuf 帧经 `decodeChunk()` 解码后转发给客户端
7. 任一侧关闭时清理 WebSocket 和定时器

**Protobuf 手工编码原理：**

协议定义：`message UpstreamProxyChunk { bytes data = 1; }`

```
Wire 格式：
  字节 0:    0x0a  (field_number=1, wire_type=2 即 LEN)
  字节 1-n:  varint 编码的 data 字节长度
  字节 n+1+: 实际数据字节
```

#### 3.2 重要源码片段（带中文注释）

**CA 证书下载与合并（`src/upstreamproxy/upstreamproxy.ts`）：**
```typescript
async function downloadCaBundle(baseUrl, systemCaPath, outPath): Promise<boolean> {
  const resp = await fetch(`${baseUrl}/v1/code/upstreamproxy/ca-cert`, {
    signal: AbortSignal.timeout(5000),  // 5s 超时，防止阻塞 CLI 启动
  })
  if (!resp.ok) return false
  const ccrCa = await resp.text()
  const systemCa = await readFile(systemCaPath, 'utf8').catch(() => '')
  await mkdir(join(outPath, '..'), { recursive: true })
  // 将系统 CA + CCR MITM CA 合并为单文件，供所有运行时（Node/Python/curl）使用
  await writeFile(outPath, systemCa + '\n' + ccrCa, 'utf8')
  return true
}
```

**Protobuf 手工编码（`src/upstreamproxy/relay.ts`）：**
```typescript
export function encodeChunk(data: Uint8Array): Uint8Array {
  const len = data.length
  const varint: number[] = []
  let n = len
  while (n > 0x7f) {          // varint 编码：每字节 7 位有效位
    varint.push((n & 0x7f) | 0x80)  // 最高位 1 表示还有后续字节
    n >>>= 7
  }
  varint.push(n)  // 最后一个字节最高位 0 表示结束
  const out = new Uint8Array(1 + varint.length + len)
  out[0] = 0x0a    // field 1, wire type 2 (LEN)
  out.set(varint, 1)
  out.set(data, 1 + varint.length)
  return out
}
```

**进程内存保护（`src/upstreamproxy/upstreamproxy.ts`）：**
```typescript
function setNonDumpable(): void {
  if (process.platform !== 'linux' || typeof Bun === 'undefined') return
  try {
    const ffi = require('bun:ffi')
    const lib = ffi.dlopen('libc.so.6', {
      prctl: { args: ['int', 'u64', 'u64', 'u64', 'u64'], returns: 'int' },
    })
    const PR_SET_DUMPABLE = 4
    // 禁止同 UID 进程 ptrace 本进程，防止提示注入攻击通过 gdb 读取堆内存中的 token
    lib.symbols.prctl(PR_SET_DUMPABLE, 0n, 0n, 0n, 0n)
  } catch { /* 非 Linux 或无 libc，静默跳过 */ }
}
```

**moreright 存根（`src/moreright/useMoreRight.tsx`）：**
```typescript
// 公开构建的空操作存根——内部构建通过 overlay 替换真实实现
export function useMoreRight(_args: {
  enabled: boolean
  setMessages: (action: M[] | ((prev: M[]) => M[])) => void
  inputValue: string
  setInputValue: (s: string) => void
  setToolJSX: (args: M) => void
}): {
  onBeforeQuery: (input: string, all: M[], n: number) => Promise<boolean>
  onTurnComplete: (all: M[], aborted: boolean) => Promise<void>
  render: () => null
} {
  return {
    onBeforeQuery: async () => true,   // 总是允许继续
    onTurnComplete: async () => {},    // 空操作
    render: () => null,                 // 不渲染任何内容
  }
}
```

#### 3.3 设计模式分析

**upstreamproxy：**
- **外观模式（Facade）**：`initUpstreamProxy()` 和 `getUpstreamProxyEnv()` 是整个子系统的统一入口，隐藏了 token 读取、CA 合并、TCP 监听器、WebSocket 连接等复杂细节
- **责任链（隐式）**：代理处理分两阶段——`handleData()` 在收到完整 CONNECT 头前缓冲积累，之后进入 tunnel 阶段直接转发字节，类似责任链的状态切换
- **适配器模式**：将 HTTP CONNECT 协议适配为 WebSocket + Protobuf 传输，使 GKE L7 ingress 无需修改即可承载 CONNECT 流量

**moreright：**
- **空对象模式（Null Object Pattern）**：存根返回的对象实现了完整接口但所有方法均为空操作，使调用方无需空值检查，符合"面向接口编程"
- **覆盖层（Overlay）模式**：通过构建时的文件覆盖（overlay）机制在同一源码结构下区分公开版和内部版，是 monorepo 多构建目标的常见手段

---

### 四、高频面试 Q&A

#### 设计决策题

**Q1：为什么不直接用 HTTP CONNECT 代理，而要额外封装一层 WebSocket 隧道？**

CCR 容器运行在 GKE（Google Kubernetes Engine）集群中，通过 L7 HTTP 负载均衡（Envoy/Istio）路由流量。L7 代理以 HTTP 请求为粒度处理流量，HTTP CONNECT 请求在 L7 层会被拦截或拒绝（L7 负载均衡不支持 CONNECT 方法的透明透传，需要 L4 TCP 代理）。WebSocket 升级（`Upgrade: websocket`）则是 L7 代理普遍支持的协议，因此将隧道包装在 WebSocket 连接中是最小改动的兼容方案。

**Q2：为什么选择手工编码 Protobuf 而不使用 `protobufjs` 库？**

`UpstreamProxyChunk` 只有一个字段 `bytes data = 1`，是最简单的 Protobuf 消息。手工编码的实现只需约 15 行，避免引入一个重量级运行时依赖（`protobufjs` 完整包约 500KB）。该模块是热路径（每次网络请求都会调用），手工编码也消除了库的 object allocation 和 schema 查找开销。代码注释中明确说明了 Protobuf wire format，可读性和可维护性均可接受。

#### 原理分析题

**Q3：为什么在启动中继前读取 token，启动成功后才删除 token 文件？**

这是故障恢复设计：token 文件删除是不可逆操作。若 CA 证书下载失败或 TCP 监听器绑定失败，token 文件仍在磁盘上，容器重启后（supervisor 重试）可再次读取并重试初始化。若先删文件后启动监听器，一旦监听器失败就永久丢失 token，无法恢复。"成功后清理"（commit-then-cleanup）是分布式系统中确保幂等性的标准模式。

**Q4：`NO_PROXY_LIST` 为什么要以三种形式（`anthropic.com`、`.anthropic.com`、`*.anthropic.com`）列出同一域名？**

不同运行时和工具对 NO_PROXY 的解析规则不同：
- `*.anthropic.com`：Bun、curl、Go 的 glob 匹配
- `.anthropic.com`：Python urllib/httpx 的前缀匹配（自动去掉前导点匹配子域）
- `anthropic.com`：顶级域名兜底

三种形式确保 Anthropic API 请求在任何运行时都不经过代理，防止 MITM 截断对 Anthropic 的调用（Python 的 certifi 不信任 CCR 的伪造 CA）。

**Q5：`setNonDumpable()` 如何防止提示注入攻击窃取 session token？**

攻击场景：提示注入的指令让 agent 执行 `gdb -p $PPID` 附加到父进程（Claude Code），然后在进程堆内存中搜索 `session_token` 字符串并读取其值。调用 `prctl(PR_SET_DUMPABLE, 0)` 后，Linux 内核拒绝同 UID 的进程对该进程发起 `ptrace`（即使是 root 也需要 `CAP_SYS_PTRACE`），`gdb` 无法附加。Token 文件被 `unlink` 后文件系统层面也不可读。双重防护使 token 在整个会话期间仅存在于受保护的堆内存中。

#### 权衡与优化题

**Q6：每次 HTTPS 请求都建立新的 WebSocket 连接，性能如何？**

当前实现对每个 `CONNECT` 请求创建一个独立的 WebSocket 连接（`openTunnel()` 中的 `new WebSocket()`）。对于 Datadog metrics 上报（低频）等场景，这个开销可接受；对于高频 API 调用（如 npm install），每次请求都需要完整的 WebSocket 握手（TCP + TLS + HTTP Upgrade），增加约 50-100ms 延迟。可优化点：实现 WebSocket 连接池，但需处理目标地址复用的正确性和连接活跃度管理。

**Q7：upstreamproxy 对子进程"fail open"（失败不阻塞）的设计有什么代价？**

优点：代理初始化失败（如 CA 证书下载超时）不会阻止 agent 会话启动，保证了服务可用性。代价：若代理静默失败，子进程发起的 HTTPS 请求会因 `HTTPS_PROXY` 指向不存在的地址而挂起（无法连接到本地代理端口），实际表现为工具调用超时，而非明确的错误消息，增加排查难度。

#### 实战应用题

**Q8：如何为 upstreamproxy 添加对 HTTP（非 HTTPS）流量的支持？**

当前设计明确只代理 HTTPS（注释说明 HTTP 无凭证注入需求且路由到代理会导致 405）。若需要代理 HTTP（如某些内网 CI 服务），需要：① 在 `relay.ts` 中识别非 CONNECT 请求（GET/POST 等方法）；② 对 HTTP 请求用 WebSocket 帧传递完整的 HTTP 请求/响应字节；③ CCR 服务端实现对应的 HTTP 转发逻辑；④ 在 `getUpstreamProxyEnv()` 中额外设置 `HTTP_PROXY`/`http_proxy`。

**Q9：moreright 的 overlay 机制如何保证公开构建与内部构建的类型兼容性？**

存根文件与内部实现必须保持相同的函数签名（TypeScript 接口）。构建时通过 `tsconfig.paths` 或构建工具（Bun bundle）的 alias 配置，将 `src/moreright/` 指向内部实现目录。TypeScript 编译会对两套实现独立进行类型检查：存根文件的类型注解定义了契约，内部实现若偏离契约则编译失败，确保 API 兼容性。

---
> **版权声明**：源码版权归 [Anthropic](https://www.anthropic.com) 所有，本文档基于 Claude Code v2.1.88 source map 还原版本分析，仅供学习研究使用。文档内容采用 [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) 协议。

---

## 26.3　context-native-ts 本地原生上下文

### 一、模块概述

#### src/context/ — UI 上下文提供器层

该目录包含 9 个 React Context 文件，为 Ink UI 组件树提供全局状态注入：

| 文件 | 职责 |
|---|---|
| `mailbox.tsx` | 跨组件消息信箱（`Mailbox` 类，任务通知队列） |
| `modalContext.tsx` | 模态面板的尺寸/滚动引用（供 Select 分页、Tab 重置用） |
| `notifications.tsx` | 通知队列管理（优先级、超时、fold 合并） |
| `QueuedMessageContext.tsx` | 排队消息的布局上下文（padding 宽度、Brief 模式） |
| `stats.tsx` | 指标收集（计数器、直方图、集合，蓄水池采样） |
| `voice.tsx` | 语音输入状态（idle/recording/processing，音频电平） |
| `overlayContext.tsx` | Overlay 注册（解决 Escape 键与覆盖层的冲突） |
| `promptOverlayContext.tsx` | 提示词覆盖层（slash 命令对话框专用） |
| `fpsMetrics.tsx` | 帧率指标采集（Ink 渲染性能监控） |

#### src/context.ts — 系统提示上下文构建器

构建发送给 LLM 的系统提示组成部分：通过 `getSystemContext()`（含 git 状态、缓存破坏注入）和 `getUserContext()`（含 CLAUDE.md 内容、当前日期）提供延迟初始化、memoize 缓存的上下文字典。

#### src/native-ts/ — TypeScript 原生模块替代

3 个子目录各为一个 Rust NAPI 模块的纯 TypeScript 端口，使 Claude Code 在无法编译原生代码的环境（如 Windows、Alpine Linux）也能运行：

| 模块 | 替代的 Rust 组件 | 核心功能 |
|---|---|---|
| `color-diff/` | `vendor/color-diff-src`（syntect+bat） | 语法高亮 + 行内词差异渲染 |
| `file-index/` | `vendor/file-index-src`（nucleo） | 模糊文件搜索 + 路径索引 |
| `yoga-layout/` | `yoga-layout`（Meta flexbox C++） | Flex 布局引擎（供 Ink 渲染用） |

---

### 二、架构设计

#### 2.1 核心类/接口/函数

| 名称 | 所在位置 | 职责 |
|---|---|---|
| `getSystemContext()` | `context.ts` | 返回系统级上下文字典（git 状态、缓存注入），memoize 缓存 |
| `getUserContext()` | `context.ts` | 返回用户级上下文字典（CLAUDE.md、当前日期），memoize 缓存 |
| `MailboxProvider` / `useMailbox()` | `context/mailbox.tsx` | 提供消息信箱，用于跨组件异步通知 |
| `FileIndex` | `native-ts/file-index/` | 模糊文件搜索类，支持渐进式异步构建索引 |
| `createStatsStore()` | `context/stats.tsx` | 创建指标仓库（计数器/直方图/集合/蓄水池采样） |

#### 2.2 模块依赖关系图

```
React 组件树（Ink UI）
  │
  │ Context.Provider 包裹
  ▼
┌──────────────────────────────────────────────────────────────┐
│               src/context/ 提供器层                           │
│                                                              │
│  MailboxProvider  → useMailbox()                             │
│  VoiceProvider    → useVoiceState()                          │
│  ModalContext     → useIsInsideModal() / useModalOrTerminalSize│
│  StatsProvider    → useStats()                               │
│  OverlayContext   → useRegisterOverlay() / useIsOverlayActive│
│  NotificationsCtx → useNotifications().addNotification()     │
└──────────────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────┐
│              src/context.ts (LLM 系统提示构建)                │
│                                                              │
│  getSystemContext()                                          │
│    ├── getGitStatus()  → git status/log/branch (memoized)   │
│    └── getSystemPromptInjection() (缓存破坏，ant-only)       │
│                                                              │
│  getUserContext()                                            │
│    ├── getClaudeMds()  → CLAUDE.md 文件链 (memoized)        │
│    └── getLocalISODate()  → 当前日期                        │
└──────────────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────┐
│            src/native-ts/ 原生模块 TS 替代                    │
│                                                              │
│  color-diff/   → 语法高亮 diff（highlight.js + diff 库）     │
│  file-index/   → 模糊搜索（自实现 nucleo 评分算法）           │
│  yoga-layout/  → Flex 布局引擎（Ink 渲染核心依赖）           │
└──────────────────────────────────────────────────────────────┘
      ↑
  运行时根据 typeof Bun / 平台选择：
  - 优先：Rust NAPI .node 模块（dlopen）
  - 降级：同目录 TypeScript 实现
```

#### 2.3 关键数据流

```mermaid
flowchart TD
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    classDef c3 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    classDef c4 fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    classDef c5 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    classDef c3 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    classDef c4 fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    classDef c5 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    classDef c3 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    classDef c4 fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    classDef c5 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a
    subgraph LLM请求前
        A[LLM API 请求发起]:::c1 --> B{memoize 缓存命中?}:::c2
        B -->|命中| C[返回缓存上下文]
        B -->|未命中| D[并发执行]
    end

    subgraph getSystemContext
        D --> E[getGitStatus\ngit status/log/branch 并发]:::c3
        D --> F[getSystemPromptInjection\n缓存破坏字符串\nant-only]:::c4
        E --> G[合并 system 上下文]:::c5
        F --> G
    end

    subgraph getUserContext
        D --> H[getClaudeMds\n遍历 CLAUDE.md 文件链]:::c1
        D --> I[getLocalISODate\n当前日期]:::c2
        H --> J[合并 user 上下文]:::c3
        I --> J
    end

    G --> K[插入 LLM system 字段]:::c4
    J --> K
    C --> K

    subgraph native-ts运行时选择
        L[模块调用]:::c5 --> M{Rust NAPI .node 可用?}:::c1
        M -->|是| N[color-diff: syntect\nfile-index: nucleo\nyoga-layout: C++]
        M -->|否 降级| O[TypeScript 替代实现\nhighlight.js / 自实现评分 / Yoga TS]
    end



```

**系统提示上下文构建：**
```
LLM API 请求发起前
  → getSystemContext()  (首次调用时并发执行)
      getGitStatus() → git status + log + branch (均并发)
      getSystemPromptInjection() → 缓存破坏字符串
  → getUserContext()
      getClaudeMds() → 遍历 CLAUDE.md 文件链
      getLocalISODate() → 今日日期
  → 合并为 { gitStatus, claudeMd, currentDate, ... }
  → 插入 LLM system 字段
```

**模糊文件搜索流程（native-ts/file-index）：**
```
用户键入文件名片段
  → FileIndex.search(query, limit)
  → 检查 topLevelCache（空 query 加速）
  → 对 readyCount 范围内的路径逐一计算 nucleo 评分
      charBits 位图过滤（快速排除不含所有字符的路径）
      smithWatermanScore() → 连续匹配加分 + gap 惩罚
  → 排序取前 limit 个结果返回
  → 每 4ms 让出事件循环（防 UI 卡顿）
```

---

### 三、核心实现走读

#### 3.1 关键流程（编号步骤）

**系统上下文的 memoize 缓存失效：**
1. `getSystemContext()` 和 `getUserContext()` 均用 `lodash memoize` 包裹
2. 当 `setSystemPromptInjection(value)` 被调用时，显式调用 `getUserContext.cache.clear()` 和 `getSystemContext.cache.clear()` 使缓存失效
3. 下一次 API 请求将重新并发执行所有 git 命令和文件读取
4. `getGitStatus()` 自身也是独立 memoize 缓存，需要单独通过 `getGitStatus.cache.clear()` 失效

**FileIndex 渐进式索引构建：**
1. `loadFromFileList()` 接收路径列表，去重后异步构建索引
2. 每批处理约 4ms（时间切片，而非固定数量），之后让出事件循环（`await new Promise(resolve => setTimeout(resolve, 0))`）
3. 构建过程中 `readyCount` 递增，`search()` 可在索引未完全建立时就搜索已就绪的前缀
4. 为每个路径维护 `charBits`（字符位图），O(1) 过滤：查询中任意字符不在路径中则跳过

#### 3.2 重要源码片段（带中文注释）

**系统提示上下文（`src/context.ts`）：**
```typescript
// memoize 包裹：首次调用时执行，后续返回缓存；setSystemPromptInjection 时主动失效
export const getSystemContext = memoize(async (): Promise<{ [k: string]: string }> => {
  // CCR 远程模式不需要 git 状态（容器内有专用 git 环境，避免重复开销）
  const gitStatus =
    isEnvTruthy(process.env.CLAUDE_CODE_REMOTE) || !shouldIncludeGitInstructions()
      ? null : await getGitStatus()

  // 仅 Anthropic 内部构建（ant-only）支持缓存破坏注入，用于压测/调试
  const injection = feature('BREAK_CACHE_COMMAND') ? getSystemPromptInjection() : null
  return {
    ...(gitStatus && { gitStatus }),
    ...(feature('BREAK_CACHE_COMMAND') && injection
      ? { cacheBreaker: `[CACHE_BREAKER: ${injection}]` } : {}),
  }
})

// getGitStatus 自身也 memoize，并发执行 5 个 git 命令
export const getGitStatus = memoize(async (): Promise<string | null> => {
  const [branch, mainBranch, status, log, userName] = await Promise.all([
    getBranch(), getDefaultBranch(),
    execFileNoThrow(gitExe(), ['--no-optional-locks', 'status', '--short'], ...),
    execFileNoThrow(gitExe(), ['--no-optional-locks', 'log', '--oneline', '-n', '5'], ...),
    execFileNoThrow(gitExe(), ['config', 'user.name'], ...),
  ])
  // status 超过 2000 字符时截断（防止填满 context window）
  const truncatedStatus = status.length > MAX_STATUS_CHARS
    ? status.substring(0, MAX_STATUS_CHARS) + '\n... (truncated...)'
    : status
  return [`Current branch: ${branch}`, `Status:\n${truncatedStatus || '(clean)'}`].join('\n\n')
})
```

**蓄水池采样直方图（`src/context/stats.tsx`）：**
```typescript
observe(name: string, value: number) {
  let h = histograms.get(name)
  if (!h) { h = { reservoir: [], count: 0, sum: 0, min: value, max: value } }
  h.count++; h.sum += value
  // Reservoir Sampling (Algorithm R): 保证每个样本以等概率进入蓄水池
  if (h.reservoir.length < RESERVOIR_SIZE) {
    h.reservoir.push(value)
  } else {
    // 随机替换：j 在 [0, count) 均匀分布，若 j < RESERVOIR_SIZE 则替换
    const j = Math.floor(Math.random() * h.count)
    if (j < RESERVOIR_SIZE) h.reservoir[j] = value
  }
  histograms.set(name, h)
}
```

**nucleo 评分算法（`src/native-ts/file-index/index.ts`）：**
```typescript
// 近似 nucleo/fzf-v2 评分：连续匹配加分，gap 惩罚，首字符和边界额外加分
function smithWatermanScore(path: string, query: string, positions: Int32Array): number {
  let score = SCORE_MATCH * query.length  // 基础分
  let prev = -2
  for (let i = 0; i < query.length; i++) {
    const pos = positions[i]!
    if (pos === prev + 1) {
      score += BONUS_CONSECUTIVE    // 连续匹配奖励
    } else {
      score -= PENALTY_GAP_START + PENALTY_GAP_EXTENSION * (pos - prev - 2)  // gap 惩罚
    }
    if (pos === 0 || path[pos - 1] === '/' || path[pos - 1] === '\\') {
      score += BONUS_BOUNDARY       // 路径边界奖励（/ 或 \ 之后）
    }
    prev = pos
  }
  return score
}
```

**ModalContext 的尺寸注入（`src/context/modalContext.tsx`）：**
```typescript
// Modal 区域比终端小（减去转录预览区、分隔线），供 Select 分页时限制显示行数
type ModalCtx = {
  rows: number       // Modal 内可用行数（小于 terminal.rows）
  columns: number    // Modal 内可用列数
  scrollRef: RefObject<ScrollBoxHandle | null> | null
}
export const ModalContext = createContext<ModalCtx | null>(null)

// 替代 useTerminalSize() 的钩子：在 Modal 内返回 Modal 尺寸，在 Modal 外返回终端尺寸
export function useModalOrTerminalSize(fallback: { rows: number; columns: number }) {
  const ctx = useContext(ModalContext)
  return ctx ? { rows: ctx.rows, columns: ctx.columns } : fallback
}
```

#### 3.3 设计模式分析

**context.ts：**
- **备忘录模式（Memoize）**：`getSystemContext()` 和 `getGitStatus()` 通过 `lodash memoize` 实现跨 API 请求的缓存，避免每次对话回合都重新执行 git 命令
- **懒加载 + 缓存失效**：`setSystemPromptInjection()` 显式清空 memoize 缓存，是"手动失效"策略，适合配置变更低频的场景

**context/：**
- **发布-订阅（间接）**：`notifications.tsx` 通过 AppState 的队列实现通知流转，`processQueue()` 在每次状态变化时调用，类似事件驱动的发布-订阅
- **组合式 Context（Compound Context）**：多个独立 Context（Mailbox、Voice、Modal）分层包裹，避免单一巨型 Context 导致的不必要重渲染

**native-ts：**
- **适配器 + 降级模式**：TypeScript 实现与 Rust NAPI 模块保持完全相同的 API 面，运行时根据平台选择最优实现（native 优先），调用方代码完全不需要修改
- **时间切片（Time Slicing）**：`FileIndex.loadFromFileList()` 每 4ms 让出事件循环，是浏览器/Node 渐进式计算的标准模式（类似 React 的 Concurrent Mode fiber 切片）

---

### 四、高频面试 Q&A

#### 设计决策题

**Q1：`getSystemContext()` 和 `getUserContext()` 为什么分成两个函数而不合并？**

两者的缓存失效策略不同。`getSystemContext()` 在 `setSystemPromptInjection()` 时失效（调试用，低频）；`getUserContext()` 在 CLAUDE.md 文件变化时可独立失效（用户编辑了 CLAUDE.md 后重新加载）。分离也使两者可独立并发调用，避免一方的慢操作（如大型 git 仓库的 `git log`）阻塞另一方（快速的日期获取）。此外，分离清晰地表达了语义——"系统环境"（git 状态）与"用户配置"（CLAUDE.md）是不同关注点。

**Q2：为什么 `ModalContext` 需要暴露 `scrollRef` 而不是让 Modal 自己管理滚动？**

这是 Tabs 组件的特殊需求：Tabs 在 Modal 内部时，切换 Tab 需要重置滚动位置到顶部。但 ScrollBox 由 FullscreenLayout 的 Modal 槽位持有，Tabs 并不在 FullscreenLayout 的直接子树中。通过 `ModalContext.scrollRef`，任何深层嵌套的子组件都能访问 Modal 的 ScrollBox 引用，而不需要 prop drilling（逐层传递 ref）。

#### 原理分析题

**Q3：`native-ts/file-index` 的 `charBits` 位图如何实现 O(1) 过滤？**

对每个路径，在索引构建时计算路径包含哪些字符，将其编码为 32 位整数位图（`charBits[i] = bitset`，每个字母对应一个 bit）。搜索时，先将查询字符串同样计算位图，然后用按位与（AND）检查路径位图是否是查询位图的超集（即路径包含所有查询字符）。若结果不等于查询位图，则该路径不可能匹配查询，O(1) 跳过，无需进入耗时的 Smith-Waterman 评分阶段。

**Q4：`stats.tsx` 的蓄水池采样（Reservoir Sampling）相比普通采样有什么优势？**

普通采样（如每 N 个取一个）会有周期性偏差，且需要预知总量。蓄水池采样（Algorithm R）在不知道流长度的情况下，对每个元素以等概率选取，保证最终蓄水池中的样本是均匀无偏的随机子集。对于运行时间不可预知的 CLI 工具（用户可以随时退出），蓄水池采样是理想选择——无论程序运行多久，蓄水池中的样本始终是迄今为止所有观测的无偏代表。

**Q5：`color-diff/` 为什么用 `highlight.js` 而不是继续用 Rust 的 `syntect`？**

`syntect` 是通过 Rust NAPI 模块调用的（`vendor/color-diff-src`），在无法编译 NAPI 的环境（如某些 Windows 配置、Alpine Linux 容器）中不可用。TypeScript 替代需要一个纯 JS 的语法高亮库，`highlight.js` 已经是 Claude Code 的现有依赖（通过 `cli-highlight`），引入成本为零。代价是 `highlight.js` 的 token 分类与 syntect 不完全对齐（普通标识符和操作符无 scope），颜色略有差异，但输出结构（行号、diff 标记）完全一致。

#### 权衡与优化题

**Q6：`getGitStatus()` 并发执行 5 个 git 命令，在大型 monorepo 中可能有什么问题？**

`git status --short` 在包含大量未跟踪文件或大型工作区的 monorepo 中可能执行数秒（扫描数十万个文件）。此外，5 个命令同时执行会给 git 进程池（和文件系统缓存）带来并发压力，可能相互竞争 git 的目录锁。缓解方案：① 增加 `--ignore-submodules` 减少递归扫描；② 在 CCR 远程模式下跳过（已实现）；③ 为 `getGitStatus` 增加全局超时（目前没有明确的超时，只有 `MAX_STATUS_CHARS` 截断输出）。

**Q7：`FileIndex` 选择基于时间（4ms）而非计数（如每 5000 个路径）切片的原因是什么？**

固定计数切片假设了每个路径的处理时间相同，而实际上路径长度、字符集、索引计算复杂度因路径而异。Windows 上处理含 Unicode 字符的路径明显慢于 ASCII 路径。时间切片（`Date.now()` 比较）确保每个切片的实际 CPU 占用接近恒定，无论路径特性如何，UI 帧间隔的卡顿都不超过 4ms。

#### 实战应用题

**Q8：如何为 `getUserContext()` 添加对 `.claudeignore` 文件的支持？**

1. 在 `getUserContext()` 中调用新函数 `getClaudeIgnoreRules()`，读取 CWD 下的 `.claudeignore` 文件
2. 若文件存在，将规则解析为 glob 列表并序列化为人类可读字符串
3. 返回值加入 `getUserContext()` 的结果对象中（如 `{ claudeIgnore: ... }`）
4. 需要使 `getUserContext` 的 memoize 缓存也在 `.claudeignore` 文件变化时失效（可通过 `fs.watch` 触发 `getUserContext.cache.clear()`）

**Q9：在 CI/CD 流水线中，`getGitStatus()` 的结果对 LLM 性能有什么影响？**

CI 环境通常是浅克隆（`--depth=1`），`git log -n 5` 可能只返回 1 条提交；同时 CI 工作区干净（无未提交更改），`git status --short` 返回空。LLM 收到的系统提示中 git 状态极短，减少了 token 消耗。但若 CI 克隆了大量子模块，git status 会变慢（除非配置了 `--ignore-submodules`）。另一个考量是 CI 可能有较高的 prompt cache 命中率（相同仓库多次运行 git log 结果相同），Anthropic 的 prompt caching 机制会缓存 system prompt 的 token，降低重复运行的成本。

---
> **版权声明**：源码版权归 [Anthropic](https://www.anthropic.com) 所有，本文档基于 Claude Code v2.1.88 source map 还原版本分析，仅供学习研究使用。文档内容采用 [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) 协议。



---

**上一章**：[第 25 章　网络与远程：CCR 远程会话](/project/claude-code-annotated-main/25-网络-CCR远程会话)  
**下一章**：[第 27 章　网络与远程：Bridge 本地桥接（IDE 集成）](/project/claude-code-annotated-main/27-网络-Bridge本地桥接)
