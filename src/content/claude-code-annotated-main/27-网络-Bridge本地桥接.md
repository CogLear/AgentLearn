# 第 27 章　网络与远程：Bridge 本地桥接（IDE 集成）

> 本章基于 [claude-code-notes-main v0.1](https://github.com/shareAI-lab/learn-claude-code)（CC BY-NC 4.0）与 `02-server.md`、`03-bridge.md` 整理。
> 涉及源码版本：v2.1.88（反编译 source map 还原）。所有引用不构成 Anthropic 官方文档。

> **版权声明**：本章内容来自第三方对 Claude Code 公开 source map 的分析（CC BY-NC 4.0），与 Anthropic 官方文档无关。Claude Code 是 Anthropic 的注册商标。

> 阅读时间：6 分钟。


## 27.1　server 服务端

### 一、模块概述

`src/server/` 模块实现了 Claude Code 的 **Direct Connect** 服务端逻辑。与 CCR 远程模式不同，Direct Connect 允许在本地机器或同网络内建立一个轻量级 HTTP/WebSocket 服务器，外部客户端通过 `POST /sessions` 创建会话并获取 WebSocket URL，随后通过 WebSocket 接收 SDK 消息流并发送用户输入。

该模块由 3 个文件构成：
- `types.ts`：数据类型定义（`ServerConfig`、`SessionInfo`、`SessionIndex` 等）
- `createDirectConnectSession.ts`：客户端侧的会话创建请求封装
- `directConnectManager.ts`：客户端侧的 WebSocket 会话管理器

---

### 二、架构设计

#### 2.1 核心类/接口/函数

| 名称 | 类型 | 职责 |
|---|---|---|
| `createDirectConnectSession()` | 函数 | 向 Direct Connect 服务器发送 `POST /sessions`，获取 `sessionId` 和 `wsUrl` |
| `DirectConnectSessionManager` | 类 | 管理客户端到 Direct Connect 服务器的 WebSocket 连接及消息处理 |
| `DirectConnectError` | 类 | 连接失败时的专用错误类型，携带详细的用户友好错误信息 |
| `ServerConfig` | 接口 | 服务器配置：端口、认证令牌、Unix Socket、最大会话数、超时等 |
| `connectResponseSchema` | Zod Schema | 用 Zod 验证 `POST /sessions` 响应（`session_id`、`ws_url`、`work_dir`） |

#### 2.2 模块依赖关系图

```mermaid
graph TD
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    classDef c3 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    classDef c4 fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    classDef c5 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a
    EXT[外部客户端\nPOST /sessions]:::c1

    subgraph server["src/server/"]
        CDS[createDirectConnectSession\nfetch POST /sessions\nconnectResponseSchema Zod 验证\n返回 DirectConnectConfig]:::c2
        DCM[DirectConnectSessionManager\nconnect WebSocket\nsendMessage / sendInterrupt\nrespondToPermissionRequest]:::c3
        TYPES[types.ts\nServerConfig / SessionInfo\nSessionIndex → ~/.claude/server-sessions.json]:::c4
    end

    EXT --> CDS
    CDS -->|服务端运行中| SRV[服务端]
    server --> SLOW[utils/slowOperations\njsonParse/jsonStringify]
    server --> ERR[utils/errors\nerrorMessage]

```

#### 2.3 关键数据流

**会话创建流程：**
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
    A[调用方]:::c1 --> B[createDirectConnectSession\nserverUrl / authToken / cwd]:::c2
    B --> C[fetch POST serverUrl/sessions\nJSON body: cwd ...]:::c3
    C --> D[服务端返回\nsession_id / ws_url / work_dir]:::c4
    D --> E[Zod 校验 connectResponseSchema]:::c5
    E --> F[返回 DirectConnectConfig / workDir]:::c1



```

**消息接收流程（WebSocket 侧）：**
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
    A[服务端推送 NDJSON\n换行分隔 JSON]:::c1 --> B[ws message event\n按 \\n 分割]:::c2
    B --> C[每行 jsonParse\nisStdoutMessage 类型守卫]:::c3
    C --> D{分类路由}:::c4
    D -->|control_request can_use_tool| E[callbacks.onPermissionRequest]
    D -->|keep_alive / control_response| F[丢弃]
    D -->|SDKMessage assistant/result/...| G[callbacks.onMessage]



```

**消息发送格式：**
```typescript
// 必须匹配 --input-format stream-json 期望的 SDKUserMessage 格式
{
  type: 'user',
  message: { role: 'user', content: <RemoteMessageContent> },
  parent_tool_use_id: null,
  session_id: ''
}
```

---

### 三、核心实现走读

#### 3.1 关键流程（编号步骤）

**Direct Connect 会话建立（客户端侧）：**
1. 调用 `createDirectConnectSession({ serverUrl, authToken, cwd })`
2. 构造请求头：`Content-Type: application/json`，若有 `authToken` 则加 `Authorization: Bearer ...`
3. `fetch POST ${serverUrl}/sessions`，body 含工作目录及可选的 `dangerously_skip_permissions` 标志
4. HTTP 非 2xx → 抛出 `DirectConnectError`（携带状态码和文本）
5. 响应 JSON 经 `connectResponseSchema().safeParse()` 校验，校验失败再次抛出 `DirectConnectError`
6. 返回 `{ config: { serverUrl, sessionId, wsUrl, authToken }, workDir }`

**WebSocket 消息处理（DirectConnectSessionManager）：**
1. `connect()` 使用 Bun 原生 WebSocket（含 headers 选项传递 authToken）
2. `message` 事件中将 data 按 `\n` 分割，处理每行 NDJSON
3. 过滤 `control_response`、`keep_alive`、`streamlined_*`、`post_turn_summary` 等内部类型
4. `control_request` 类型路由到 `onPermissionRequest` 回调
5. 其余 SDK 消息转发至 `onMessage` 回调

#### 3.2 重要源码片段（带中文注释）

**会话创建请求封装（`src/server/createDirectConnectSession.ts`）：**
```typescript
export async function createDirectConnectSession({
  serverUrl, authToken, cwd, dangerouslySkipPermissions,
}: { ... }): Promise<{ config: DirectConnectConfig; workDir?: string }> {
  let resp: Response
  try {
    resp = await fetch(`${serverUrl}/sessions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json',
                 ...(authToken && { 'authorization': `Bearer ${authToken}` }) },
      body: jsonStringify({ cwd,
        ...(dangerouslySkipPermissions && { dangerously_skip_permissions: true }) }),
    })
  } catch (err) {
    // 网络层错误（DNS 解析失败、连接超时等）
    throw new DirectConnectError(`Failed to connect to server at ${serverUrl}: ${errorMessage(err)}`)
  }
  // 用 Zod 验证响应结构，确保 session_id 和 ws_url 存在
  const result = connectResponseSchema().safeParse(await resp.json())
  if (!result.success) {
    throw new DirectConnectError(`Invalid session response: ${result.error.message}`)
  }
  return { config: { serverUrl, sessionId: result.data.session_id,
                     wsUrl: result.data.ws_url, authToken },
           workDir: result.data.work_dir }
}
```

**NDJSON 消息处理（`src/server/directConnectManager.ts`）：**
```typescript
this.ws.addEventListener('message', event => {
  const data = typeof event.data === 'string' ? event.data : ''
  // 服务端以换行分隔的 NDJSON 格式推送多条消息
  const lines = data.split('\n').filter((l: string) => l.trim())

  for (const line of lines) {
    let raw: unknown
    try { raw = jsonParse(line) } catch { continue }
    if (!isStdoutMessage(raw)) continue

    if (parsed.type === 'control_request') {
      // 工具权限请求，转发给上层回调处理
      if (parsed.request.subtype === 'can_use_tool') {
        this.callbacks.onPermissionRequest(parsed.request, parsed.request_id)
      }
      continue
    }
    // 过滤协议内部消息，只转发业务消息
    if (parsed.type !== 'control_response' && parsed.type !== 'keep_alive' && ...) {
      this.callbacks.onMessage(parsed)
    }
  }
})
```

**类型定义（`src/server/types.ts`）：**
```typescript
// 服务器核心配置
export type ServerConfig = {
  port: number
  host: string
  authToken: string       // Bearer 认证令牌
  unix?: string           // 可选 Unix Domain Socket 路径
  idleTimeoutMs?: number  // 空闲会话超时（0 = 永不过期）
  maxSessions?: number    // 最大并发会话数
  workspace?: string      // 默认工作目录
}

// 会话持久化索引（跨重启恢复用）
export type SessionIndexEntry = {
  sessionId: string
  transcriptSessionId: string   // 用于 --resume 的会话 ID
  cwd: string
  permissionMode?: string
  createdAt: number
  lastActiveAt: number
}
```

#### 3.3 设计模式分析

- **工厂函数模式**：`createDirectConnectSession()` 封装了创建会话的全部细节（请求、校验、错误处理），返回一个随时可用的 `DirectConnectConfig`，符合简单工厂的思路
- **Schema 优先设计**：用 Zod 的 `lazySchema` 延迟构造校验器，避免在未实际调用时就初始化 Zod schema 的开销，同时保持强类型验证
- **策略模式（回调）**：`DirectConnectCallbacks` 将业务逻辑（如权限决策）委托给调用方，使 `DirectConnectSessionManager` 保持协议无关性

---

### 四、高频面试 Q&A

#### 设计决策题

**Q1：Direct Connect 模式与 CCR 远程模式有何本质区别？**

CCR 远程模式下，Claude Code 的实际执行发生在 Anthropic 云端容器中，本地 CLI 是纯展示/控制端，通过 claude.ai OAuth 鉴权；Direct Connect 模式下，Claude Code 在本地机器（或 CI 容器）中实际运行，Direct Connect 服务器只是将其包装成 HTTP+WebSocket API 供外部客户端消费（如 IDE 插件）。前者是"远程执行+本地显示"，后者是"本地执行+远程访问"。

**Q2：服务端为什么用 NDJSON 而不是纯 JSON 或 MessagePack 格式推送消息？**

NDJSON（换行分隔 JSON）在流式场景中易于解析，每行独立是一条完整消息，无需实现帧边界检测（WebSocket 本身有帧，但 NDJSON 允许服务端在一个 WebSocket 帧中批量发送多条消息）。纯 JSON 需要完整缓冲后才能解析，MessagePack 在工具生态上不如 JSON 通用。

#### 原理分析题

**Q3：`connectResponseSchema` 使用 `lazySchema` 的原因是什么？**

Zod schema 的构造函数会在模块加载时执行，若 schema 较复杂则产生不必要的启动开销。`lazySchema` 用 `memoize` 包装，首次调用时才真正构造 Zod 对象，后续复用缓存。对于 CLI 这种启动延迟敏感的程序，延迟初始化是优化手段之一。

**Q4：`SessionIndex` 持久化到 `~/.claude/server-sessions.json` 的目的是什么？**

在服务器重启后（如 `claude server` 崩溃恢复），通过 `SessionIndexEntry.transcriptSessionId` 可向子进程传递 `--resume` 参数，恢复之前的对话上下文。`lastActiveAt` 字段支持按最近活跃时间清理过期会话，避免索引文件无限增长。

**Q5：`dangerously_skip_permissions` 通过 POST body 而非 Header 传递，为什么？**

该标志是会话级配置，属于创建会话时的初始化参数，与其他会话属性（`cwd`）一起构成会话的构造参数，语义上属于请求体。作为 Header 则意味着该行为是请求级别的认证/路由策略，语义不准确。同时请求体参数可被服务端日志、监控记录为会话属性，便于审计哪些会话跳过了权限检查。

#### 权衡与优化题

**Q6：Direct Connect 的 Bearer Token 鉴权与 CCR 的 OAuth 相比，有哪些安全权衡？**

Bearer Token 是服务端启动时生成的随机密钥，适合本地/内网场景，简单但有固定令牌被截获的风险。CCR OAuth 是基于 claude.ai 账号的短期访问令牌（约 4 小时有效），带有账号级别的权限控制，适合多租户云端场景。Direct Connect 适合本地受信网络（如 localhost、VPN 内网），CCR 模式适合公网访问需求。

**Q7：为什么 `isStdoutMessage()` 只检查 `type` 是字符串而不做完整校验？**

完整校验意味着需要为每种 `StdoutMessage` 的联合类型维护校验逻辑，而且会在后端新增类型时导致校验失败（需要同步更新客户端）。轻量守卫（只验 `type` 存在且为字符串）加上 `switch/if` 分支路由，在性能和向前兼容性之间取得平衡。

#### 实战应用题

**Q8：如何为 Direct Connect 服务器实现会话级速率限制？**

在 `ServerConfig` 中增加 `rateLimit` 字段（如每秒最大消息数）；在 WebSocket message handler 中维护每个 `sessionId` 的令牌桶（Token Bucket），超出限制时返回 `control_response { subtype: 'error', error: 'rate_limit_exceeded' }`；同时在 `SessionInfo` 中记录 `messagesPerSecond` 指标用于监控。

**Q9：在 CI 环境中使用 Direct Connect 时，如何安全传递 `authToken`？**

推荐通过环境变量注入（如 `CLAUDE_SERVER_TOKEN`），服务端启动时从环境读取；CI 系统（GitHub Actions、GitLab CI）通过 Secret 机制注入，不写入代码仓库。避免将 token 放入 URL 参数（会出现在日志中）或 git 历史中。客户端在请求时通过 `Authorization: Bearer` Header 传递，Header 在 TLS 加密下传输。

---
> **版权声明**：源码版权归 [Anthropic](https://www.anthropic.com) 所有，本文档基于 Claude Code v2.1.88 source map 还原版本分析，仅供学习研究使用。文档内容采用 [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) 协议。

---

## 27.2　bridge 本地桥接

### 一、模块概述

`src/bridge/` 是 Claude Code Remote Control 功能（`claude remote-control` / `claude bridge`）的核心实现。它将本地机器注册为 CCR 平台的一个 **环境（Environment）**，持续轮询云端分配的工作任务（Work），并为每个任务派生独立的 Claude Code 子进程执行。子进程通过 WebSocket（v1）或 SSE + CCRClient（v2）将消息流双向传递给 claude.ai 前端。

模块包含约 30 个文件，核心文件：
- `bridgeMain.ts`：桥接主循环 `runBridgeLoop()`
- `bridgeMessaging.ts`：消息处理工具：类型守卫、入站路由、控制请求处理、`BoundedUUIDSet` 环形缓冲去重
- `replBridgeTransport.ts`：传输层抽象（v1 HybridTransport / v2 SSETransport+CCRClient）
- `bridgeApi.ts`：CCR REST API 客户端封装
- `types.ts`：全量类型定义

---

### 二、架构设计

#### 2.1 核心类/接口/函数

| 名称 | 类型 | 职责 |
|---|---|---|
| `runBridgeLoop()` | 函数 | 桥接主循环：注册环境、轮询工作、派生会话、管理生命周期 |
| `handleIngressMessage()` | 函数 | 解析入站 WebSocket 消息，路由到权限响应/控制请求/SDK消息处理器 |
| `handleServerControlRequest()` | 函数 | 响应服务端发起的控制请求（initialize、set_model、interrupt 等） |
| `BoundedUUIDSet` | 类 | 固定容量环形缓冲 UUID 集合，用于 echo 消息去重 |
| `ReplBridgeTransport` | 接口 | v1/v2 传输抽象：write/writeBatch/flush/connect/reportState |

#### 2.2 模块依赖关系图

```mermaid
graph TD
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    classDef c3 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    classDef c4 fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    classDef c5 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a
    WEB[claude.ai Web Frontend]:::c1
    CCR[CCR 云端平台\napi.anthropic.com\n环境注册 / 工作轮询 / heartbeat]:::c2

    subgraph bridge["src/bridge/"]
        MAIN[bridgeMain.ts\nrunBridgeLoop\nregisterBridgeEnvironment\npollForWork / spawner.spawn\nheartbeatWork]:::c3
        MSG[bridgeMessaging.ts\nhandleIngressMessage\nhandleServerControlRequest\nBoundedUUIDSet echo去重]:::c4
        TRANS[replBridgeTransport\nv1 WS / v2 SSE]:::c5
        SESSION[sessionRunner.ts\n派生子进程]:::c1
        JWT[jwtUtils.ts\nJWT 刷新调度]:::c2
        DEVICE[trustedDevice.ts\n设备信任令牌]:::c3
    end

    CHILD[Claude Code 子进程\n--sdk-url / --input-format stream-json]:::c4

    WEB -->|WebSocket/SSE| CCR
    CCR --> MAIN
    MSG --> TRANS
    bridge --> CHILD

```

#### 2.3 关键数据流

**工作分配与执行：**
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
    A[CCR 平台]:::c1 --> B[pollForWork\n返回 WorkResponse id/data/secret]:::c2
    B --> C[decodeWorkSecret\n解码 base64url WorkSecret]:::c3
    C --> D[获取 api_base_url\nsession_ingress_token / mcp_config]:::c4
    D --> E[spawner.spawn\nsessionId / sdkUrl / accessToken]:::c5
    E --> F[子进程建立 WebSocket\n连接到 session-ingress]:::c1
    F --> G[双向消息流\n通过 ReplBridgeTransport 传递]:::c2



```

**入站消息路由：**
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
    A[服务端 WebSocket 帧 JSON]:::c1 --> B[handleIngressMessage\nrecentPostedUUIDs / recentInboundUUIDs]:::c2
    B --> C{消息类型判断}:::c3
    C -->|isSDKControlResponse| D[onPermissionResponse]
    C -->|isSDKControlRequest| E[onControlRequest\n→ handleServerControlRequest]
    C -->|isSDKMessage| F{UUID 去重检查}
    F -->|UUID 在 recentPostedUUIDs| G[忽略 自己发的 echo]
    F -->|UUID 在 recentInboundUUIDs| H[忽略 重复投递]
    F -->|type === user| I[recentInboundUUIDs.add\n→ onInboundMessage]
    F -->|其他| J[logForDebugging 忽略]



```

---

### 三、核心实现走读

#### 3.1 关键流程（编号步骤）

**桥接启动与环境注册：**
1. `runBridgeLoop()` 接受 `BridgeConfig`（目录、机器名、分支、最大会话数等）
2. 调用 `api.registerBridgeEnvironment(config)` 获取 `environment_id` 和 `environment_secret`
3. 进入轮询循环：`api.pollForWork(environmentId, environmentSecret, signal)`
4. 收到 `WorkResponse` 后解码 `WorkSecret`，提取会话参数
5. 调用 `spawner.spawn()` 派生子进程，返回 `SessionHandle`
6. 每 30 秒调用 `api.heartbeatWork()` 延续任务租约
7. 子进程结束时调用 `api.stopWork()` 释放任务

**控制请求处理（服务端 → REPL）：**
1. claude.ai 发起 `control_request { subtype: 'initialize' }`
2. `handleServerControlRequest()` 构造响应：包含 `commands: []`、`pid: process.pid`
3. claude.ai 发起 `set_model` → 调用 `onSetModel` 回调切换模型
4. claude.ai 发起 `interrupt` → 调用 `onInterrupt` 中断当前任务
5. 所有响应通过 `transport.write(event)` 写回服务端

#### 3.2 重要源码片段（带中文注释）

**入站消息路由（`src/bridge/bridgeMessaging.ts`）：**
```typescript
export function handleIngressMessage(
  data: string,
  recentPostedUUIDs: BoundedUUIDSet,   // 我方发出的 UUID（过滤 echo）
  recentInboundUUIDs: BoundedUUIDSet,  // 已处理的入站 UUID（过滤重复投递）
  onInboundMessage: ..., onPermissionResponse?: ..., onControlRequest?: ...,
): void {
  const parsed = normalizeControlMessageKeys(jsonParse(data))

  if (isSDKControlResponse(parsed)) {
    onPermissionResponse?.(parsed)
    return
  }
  if (isSDKControlRequest(parsed)) {
    // 服务端要求必须在 ~10-14s 内响应，否则 WS 被断开
    onControlRequest?.(parsed)
    return
  }
  if (!isSDKMessage(parsed)) return

  const uuid = 'uuid' in parsed ? parsed.uuid : undefined
  if (uuid && recentPostedUUIDs.has(uuid)) return  // 自己发的，忽略 echo
  if (uuid && recentInboundUUIDs.has(uuid)) return  // 已处理过，忽略重复

  if (parsed.type === 'user') {
    if (uuid) recentInboundUUIDs.add(uuid)
    void onInboundMessage?.(parsed)  // fire-and-forget（可能含 async 附件解析）
  }
}
```

**BoundedUUIDSet 环形缓冲（`src/bridge/bridgeMessaging.ts`）：**
```typescript
export class BoundedUUIDSet {
  private readonly ring: (string | undefined)[]
  private readonly set = new Set<string>()
  private writeIdx = 0

  add(uuid: string): void {
    if (this.set.has(uuid)) return
    // 淘汰最老的条目（FIFO 语义）
    const evicted = this.ring[this.writeIdx]
    if (evicted !== undefined) this.set.delete(evicted)
    this.ring[this.writeIdx] = uuid
    this.set.add(uuid)
    this.writeIdx = (this.writeIdx + 1) % this.capacity  // 循环写指针
  }
}
```

**控制请求响应（`src/bridge/bridgeMessaging.ts`）：**
```typescript
case 'initialize':
  response = {
    type: 'control_response',
    response: {
      subtype: 'success',
      request_id: request.request_id,
      response: {
        commands: [],          // REPL 自己处理命令，不暴露给服务端
        output_style: 'normal',
        models: [],            // 模型信息由 REPL 管理
        account: {},
        pid: process.pid,      // 进程 ID 供服务端调试用
      },
    },
  }
  break
```

#### 3.3 设计模式分析

- **命令模式**：`handleServerControlRequest()` 将服务端的 `control_request` 按 `subtype` 分发到对应的处理逻辑，并通过统一接口返回 `control_response`，与命令模式的调度者-接收者分离相符
- **策略模式**：`ReplBridgeTransport` 接口隔离 v1（HybridTransport）和 v2（SSETransport + CCRClient）的实现差异，调用方（replBridge）无需感知版本
- **令牌桶（环形缓冲）**：`BoundedUUIDSet` 以固定内存实现 O(1) 的 add/has 操作，是标准环形缓冲（Circular Buffer）数据结构在消息去重场景的应用

---

### 四、高频面试 Q&A

#### 设计决策题

**Q1：为什么对入站 `control_request` 必须在 10-14 秒内响应？**

这是 CCR 平台的服务端超时机制：若 REPL 不响应 `initialize` 等控制请求，服务端认为客户端已断线并强制关闭 WebSocket。这是一种健康检查设计——确保连接的 REPL 实例是活跃可交互的，而不仅仅是网络层连通。`outboundOnly` 模式仍然对 `initialize` 响应成功（其他操作返回错误），正是因为不响应会导致连接被断开，从而失去消息接收能力。

**Q2：`recentPostedUUIDs` 和 `recentInboundUUIDs` 分别解决什么问题？**

- `recentPostedUUIDs`：存储本地发出消息的 UUID。服务端将所有消息广播给同一会话的所有订阅者（包括发送者自己），防止 REPL 将自己发出的消息作为"新消息"重复处理（echo 回声）。
- `recentInboundUUIDs`：存储已成功处理的入站消息 UUID。在 transport swap（切换传输层）时服务端会重放历史消息，通过记录已处理 UUID 防止同一条用户消息被重复执行（如重复调用工具）。

#### 原理分析题

**Q3：`WorkSecret` 为什么采用 base64url JSON 而非直接在 API 响应中返回字段？**

`WorkSecret` 包含敏感信息（`session_ingress_token`、API 密钥等），通过 base64url 编码的字符串字段传递有两个好处：① 服务端可在不修改 API 字段定义的情况下向 secret 添加新字段（向后兼容）；② 日志、监控工具在记录 API 响应时难以直接读取其内容（增加了一层混淆）。

**Q4：心跳（heartbeatWork）为什么用 SessionIngressAuth 而不是 EnvironmentSecretAuth？**

心跳是高频操作（每 30 秒一次），`SessionIngressAuth` 使用 JWT 令牌（无 DB 查询）验证，延迟更低；`EnvironmentSecretAuth` 需要数据库查找环境记录，开销更大。`SESSION_INGRESS_TOKEN` 绑定到具体会话，粒度更细，也符合最小权限原则——心跳只需证明"我持有这个会话的令牌"。

**Q5：`BackoffConfig` 为什么分 `conn*` 和 `general*` 两组参数？**

连接重建（WebSocket 断开后重连）和一般性错误重试的语义不同：连接重建通常需要更长的等待（避免 SYN flood），上限 2 分钟、放弃时间 10 分钟；一般性 API 错误（如 409 冲突）可以更快重试（初始 500ms、上限 30 秒）。分离配置使测试时可以单独调整两类退避行为，而不影响另一个。

#### 权衡与优化题

**Q6：`BoundedUUIDSet` 的容量如何选择？**

容量必须大于在"窗口时间"内可能并发的消息数量。对于 bridge 场景，echo 去重需覆盖从发送到收到回声的 RTT（通常 < 1 秒），按 100 条/秒的消息速率，容量 128 即可。`recentInboundUUIDs` 需覆盖 transport swap 的窗口（通常 < 30 秒的历史），按低速率 10 条/分钟，容量 64 足够。选择 2 的幂次（64/128）使模运算高效。

**Q7：为什么 `onInboundMessage` 使用 `void` 而不是 `await`？**

入站消息处理可能含异步操作（如附件 URL 解析，需要 HTTP 请求），若 `await`，消息处理器会阻塞 WebSocket 的 message 事件循环，导致后续消息积压。使用 `void` 让处理函数异步执行，WebSocket 可立即处理下一条消息。错误处理由处理函数内部的 `try-catch` 负责，不影响主循环。

#### 实战应用题

**Q8：如何为 bridge 模块添加多环境支持（同一机器注册为多个 CCR 环境）？**

当前 `runBridgeLoop()` 是单环境模型。扩展方案：① 为每个目录/Git 仓库调用一次 `runBridgeLoop()`，各自持有独立的 `environmentId`；② 共享同一个 `BridgeApiClient`（无状态）和 `spawner`（有状态，需加锁）；③ 在 `bridgeMain.ts` 外层添加环境发现逻辑（如扫描 `~/workspace/*` 的 git 仓库）；④ GrowthBook Gate `tengu_ccr_bridge_multi_environment` 已存在对应的功能开关。

**Q9：在网络抖动频繁的环境中，如何优化 bridge 的稳定性？**

1. 调小 `BackoffConfig.connInitialMs`（如 500ms）以更快重连，同时调大 `connCapMs`（如 5 分钟）以避免过于频繁的重连冲击；
2. 在 `runBridgeLoop()` 中检测系统睡眠（通过比较定时器实际间隔与预期间隔），睡眠唤醒后立即重置错误计数并重连（代码中 `pollSleepDetectionThresholdMs` 已实现此逻辑）；
3. 对 heartbeat 失败引入指数退避，避免在网络恢复瞬间洪泛 API；
4. 增加 `onReconnected` 事件统计 MTTR（平均恢复时间），接入可观测性系统。

---
> **版权声明**：源码版权归 [Anthropic](https://www.anthropic.com) 所有，本文档基于 Claude Code v2.1.88 source map 还原版本分析，仅供学习研究使用。文档内容采用 [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) 协议。



---

**上一章**：[第 26 章　网络与远程：KAIROS / upstreamProxy / context-native](/project/claude-code-annotated-main/26-网络-KAIROS与上游代理)  
**下一章**：[第 28 章　实战：从零搭建轻颗粒 Agent 客户端](/project/claude-code-annotated-main/28-实战-从零搭建轻颗粒Agent)
