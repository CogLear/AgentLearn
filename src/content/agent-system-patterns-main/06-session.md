# 第 6 章　Session 与状态管理

> **本部分**：第二部分：九大模块
> **来源**：综合对比（基于已写完的 5 个项目）
> **覆盖项目**：Claude Code v2.1.88 · OpenCode v1.2.27 · Pi Agent v0.83.0 · DeerFlow 2.0 · OpenClaw
> **阅读时间**：约 7 分钟
> **上一章**：[第 5 章　上下文压缩](/project/agent-system-patterns-main/05-compression)
> **下一章**：[第 7 章　长期记忆（跨会话）](/project/agent-system-patterns-main/07-memory)

> Pi 的会话树把"存储"和"视图"分离开——这是 5 个项目里最优雅的状态设计

### 6.1　两层分离

5 个项目都把"状态"分成两层：

| 层次 | 用途 | 生命周期 | 数据形态 |
|------|------|----------|----------|
| **内存状态** | 当前运行的转录、运行时标志 | 一次运行 | 可变对象 + 访问器 |
| **持久状态** | 跨运行、跨重启的会话历史 | 跨进程 | 不可变条目 / 序列化 |

### 6.2　实现对比

| 项目 | 内存状态 | 持久状态 | 存储后端 |
|------|----------|----------|----------|
| **Claude Code** | `mutableMessages` 可变数组 | 消息数组序列化 | 文件 |
| **OpenCode** | `MessageV2` + `Part` | `MessageV2` + `Part`（按 Session 分） | JSON + SQLite |
| **Pi Agent** | `Agent` 类 + 防御性复制 | **不可变条目树**（11 种 Entry） + Leaf 指针 | JSONL / SQLite / InMemory |
| **DeerFlow** | LangGraph `ThreadState` + Reducer | LangGraph Checkpointer | Memory / SQLite / Postgres |
| **OpenClaw** | `SessionEntry` JSON + 45s 内存缓存 | JSON5 + 文件锁 + 备份轮转 | 文件 |

### 6.3　Pi 的会话树（最独特的设计）

Pi 把转录建模为**一棵可追加、可分支的不可变条目树**：

```typescript
// 11 种 SessionTreeEntry
type SessionTreeEntry =
  | MessageEntry                // user/assistant/tool message
  | ModelChangeEntry            // 切换模型
  | ThinkingLevelChangeEntry    // 调整 thinking 级别
  | ActiveToolsChangeEntry      // 工具集变化
  | CompactionEntry             // 压缩摘要
  | BranchSummaryEntry          // 分支摘要
  | CustomEntry
  | CompactionGenerationEntry
  | SessionMetaEntry
  | LabelEntry
  | LeafEntry                   // 当前位置指针
```

每个条目都有 `id`、`parentId`（树的边）、`timestamp`、`type`。注意这里**不只存消息**——模型切换、thinking 级别变更、工具集变更都是条目。"会话的完整历史"包括配置的变化，而不仅仅是对话内容。

`LeafEntry` 是一个**导航标记**——只记录"当前活跃叶是哪个条目"。会话的"当前位置"就是 leaf 指向的地方。

```typescript
// 会话操作
session.appendMessage(msg)  // 追加条目
session.moveTo(entryId)     // 移动 leaf（= 分支）
session.getBranch()         // 从 leaf 到根的路径
```

**带来的能力**：
- **回溯** = 移动 leaf 指针
- **fork** = 从某个节点长出新分支
- **可逆压缩** = 插入摘要节点，原始历史保留

把 Pi 的会话树画出来，"指针 + 不可变条目"的设计就清楚了：

```mermaid
flowchart TB
    Meta["SessionMetaEntry<br/>(会话元信息)"]
    Lbl1["LabelEntry: '尝试方案 A'"]
    M1["MessageEntry: user Q1"]
    R1["MessageEntry: assistant A1"]
    M2["MessageEntry: user Q2"]
    R2["MessageEntry: assistant A2"]
    M3["MessageEntry: user Q3"]
    Lbl2["LabelEntry: '回退到 A2'"]
    M4["MessageEntry: user Q4'"]
    Lf1["LeafEntry<br/>(活跃指针)"]
    Lf2["LeafEntry<br/>(活跃指针)"]

    Meta --> Lbl1
    Lbl1 --> M1
    M1 --> R1
    R1 --> M2
    M2 --> R2
    R2 --> M3
    M3 -.->|"fork"| M4
    R2 --> Lbl2
    Lbl2 --> M4

    M4 --> Lf1
    Lf2 --> R2

    style Meta fill:#ece9f7,stroke:#5a4d8a,color:#2d264a
    style M1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style R1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style M2 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style R2 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style M3 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style M4 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style Lbl1 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    style Lbl2 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    style Lf1 fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    style Lf2 fill:#fadcdc,stroke:#a83838,color:#5e1f1f
```

**11 种 SessionTreeEntry 各司其职**：

- **MessageEntry**（蓝色）—— user/assistant/tool 消息本体
- **LabelEntry**（黄色）—— 用户打的标签，标注"我走到这里想做 X"
- **ModelChangeEntry** —— 切换模型时记录（OpenCode 风格的模型切换）
- **CompactionEntry** —— 压缩节点（详见 5.4）
- **LeafEntry**（红色）—— 当前活跃指针，唯一可移动的节点

**3 个核心操作**：

- **appendMessage(msg)** → 在 leaf 后追加新 MessageEntry，leaf 自动前移
- **moveTo(entryId)** → 把 leaf 移动到任意 entry（= 回溯 / fork）
- **getBranch()** → 从 leaf 沿 parentId 反向走到根，得到当前分支

**带来的能力**：

- **回溯** = `moveTo(M3)`，leaf 跳到 M3
- **fork** = 从 M4 开始长出新分支（"尝试方案 A" → 失败 → 回到 R2 → 试"方案 B"）
- **可逆压缩** = 插入 CompactionEntry（详见 5.4）

### 6.4　OpenClaw 的多通道 Session 管理（最复杂）

OpenClaw 的 Session 系统要处理 40+ 通信渠道（Discord / Telegram / WhatsApp / ...），每个渠道都有自己的 session key 解析规则：

```typescript
// Session Key 解析
parseAgentSessionKey("agent:my-agent:user-id")
  // → { agentId: "my-agent", rest: "user-id" }

isCronRunSessionKey("agent:default:cron:daily:run:12345")
  // → true

isSubagentSessionKey("subagent:...")
  // → true

isAcpSessionKey("acp:...")
  // → true
```

**45s TTL 内存缓存 + mtime 校验**：避免每次都读盘，但又能在文件被外部修改时立即失效。

**文件锁 + 原子重命名**：跨进程并发写保护。`tmp → rename` 保证原子性。Windows 特殊处理（直接写入，避免重命名问题）。

**维护机制**：过期条目清理（>30 天）、条目数量限制（max 500）、文件轮转（>10MB）、warn 模式（不强制执行只警告）。

把 OpenClaw 的 session key 解析流程画出来，40+ 渠道的"统一标识"如何工作就清楚了：

```mermaid
flowchart LR
    Key["session key 字符串<br/>'agent:default:discord:channel:12345'"]
    Split[":" 分隔为段]
    P1{第 1 段 = 'agent'?}
    P2{第 2 段是 agentId?}
    P3{第 3 段是 'cron'?}
    P4{第 3 段是 'subagent'?}
    P5{第 3 段是 'acp'?}
    Normal[普通 agent 会话]
    CronRun["Cron 定时任务会话<br/>(agent:default:cron:...)"]
    Sub[子 Agent 会话]
    ACP[ACP 协议会话]

    Key --> Split
    Split --> P1
    P1 -->|否| Other[其他类型]
    P1 -->|是| P2
    P2 --> P3
    P2 --> P4
    P2 --> P5
    P2 -->|否| Normal

    style Key fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    style Split fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style P1 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    style P2 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    style P3 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    style P4 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    style P5 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    style Normal fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    style CronRun fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    style Sub fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    style ACP fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    style Other fill:#ece9f7,stroke:#5a4d8a,color:#2d264a
```

**4 种 session 类型**：

| 类型 | key 模式 | 隔离策略 |
|------|----------|----------|
| **普通 agent 会话** | `agent:<agentId>:<userId>` | 每用户独立 session |
| **Cron 定时任务** | `agent:<agentId>:cron:<jobId>:run:<runId>` | 每次运行独立 session |
| **子 Agent 会话** | `subagent:<parentId>:<childId>` | 父子上下文隔离 |
| **ACP 协议会话** | `acp:<clientId>:<sessionId>` | 跨进程协议桥接 |

**为什么需要 key 解析**：

- 40+ 渠道（Discord / Telegram / WhatsApp / Slack / ...）都有不同的"对话 ID"语义
- 统一用 `:` 分隔的字符串 key，让上层业务代码**与渠道无关**
- `isCronRun / isSubagent / isAcp` 三个判断函数 + parseAgentSessionKey 一套，覆盖所有场景

**关键洞见**：

- 解析逻辑**不解析协议细节**——只解析"类型 + ID"
- 协议细节由各渠道适配器自己处理
- 这样新增渠道只需要"实现适配器 + 给出标准 key"，**不动核心**

### 6.5　共同的设计要点

1. **会话不是一条线**（除 Claude Code 外）：Pi / OpenCode / DeerFlow / OpenClaw 都支持某种形式的"分支"或"独立 session"。
2. **存储是配置化的**（除 Claude Code 外）：4/5 项目都支持多种后端（InMemory / SQLite / Postgres），按场景选择。
3. **原子写入**：4/5 项目用"tmp + rename"或"事务"避免半写状态。OpenClaw 还加了文件锁处理跨进程并发。
4. **mtime 缓存**：3/5 项目用文件 mtime 做缓存失效（DeerFlow 没用文件、Pi 的 InMemory 不用、OpenClaw / OpenCode / Claude Code 用）。

### 6.6　实战陷阱：Session 状态最常踩的 5 个坑

Session 是"看起来是数据层的事"，但 5 个项目里 Session bug 占了**所有 bug 报告的 30%+**（Pi 公开 issue 数据）。下面是 5 个高频坑：

1. **不可变条目树 vs 字符串数组的"删除消息"语义差异**  
   Claude Code 的 `mutableMessages: Message[]` 是经典可变数组——要"删除消息"直接 `splice()`。  
   Pi 的 `SessionTreeEntry` 不可变——**没有删除语义**，只有"插入新条目"。要"删除"必须插入一个 `CompactionEntry` 节点，原始条目仍在树里。  
   **坑**：从 Claude Code 思维迁移到 Pi 思维，会写出"找到条目 → 删掉"的代码，但**根本不存在删除 API**。  
   **对策**：在 Pi 风格的项目里，"修改" = "插入新 Entry"；在 Claude Code 风格里，"修改" = "操作数组"。**两套语义不能混用**。

2. **分支创建但 Leaf 没切换，导致写错位置**  
   Pi 的 `session.fork(fromId)` 返回一个新 session，但**Leaf 还在原位置**——如果忘了调用 `session.moveTo(newBranchTip)`，新写入会落到原分支。  
   OpenCode 的 `createSession({ parentID })` 类似：子 session 独立，但 `parentID` 字段只用于树形展示，不影响写入。  
   **对策**：fork API 的**契约必须强制 Leaf 切换**，或者返回的 session 是 frozen 的，必须显式 `moveTo` 才能用。Pi 选了前者。

3. **多进程同时写一个 session 文件**  
   Claude Code 的 TUI + Claude Desktop 客户端同时打开同一个会话时，**两个进程都在写 `~/.claude/sessions/xxx.json`**。  
   `tmp + rename` 在本地文件系统是原子的，但**两个进程同时 rename 会产生两个文件**，最终只有一个被读——**数据静默丢失**。  
   **对策**：必须用 `flock` / SQLite WAL / Postgres 显式互斥。OpenClaw 的 `acquireLock()` + `releaseLock()` 是这套机制的清晰实现。

4. **会话损坏后的恢复策略**  
   SQLite WAL 模式下 `*-wal` 文件残留、JSON5 写到一半进程被杀、NFS 断网后留下半个 session 文件——5 个项目都有"启动时检测 session 完整性"的逻辑：  
   - Pi：启动时跑 `verifySessionIntegrity()`，损坏则提示用户选择"恢复"或"新建"  
   - OpenCode：检测 `MessageV2` schema 不匹配，自动升级 schema  
   - OpenClaw：JSON5 parse 失败时读 `.bak` 备份  
   - Claude Code：消息数组异常时截断到上一个 valid message  
   - DeerFlow：LangGraph 自带 `checkpoint_validators` 钩子

5. **跨平台路径问题导致 session 文件找不到**  
   Windows 的 `C:\Users\foo`、macOS 的 `/Users/foo`、Linux 的 `/home/foo`、WSL 的 `/mnt/c/Users/foo`——5 个项目里只有 OpenClaw 完整处理了 4 种情况。  
   **坑**：用户在 Windows 装 OpenCode，但 session 文件在 WSL 的 `/mnt/c/...` 下被 Linux 进程创建——路径分隔符、文件大小写（Windows 不敏感、Linux 敏感）、换行符（CRLF vs LF）三个维度都错位。  
   **对策**：用 `path.posix` / `path.win32` 显式转换，**禁用**字符串拼接路径。

### 6.7　源码定位：5 个项目的 Session 实现在哪里

| 项目 | 核心文件 | 关键类型 / 函数 |
|------|----------|-----------------|
| **Claude Code** | `src/services/queryEngine.ts` + `src/utils/messageHistory.ts` + `src/utils/session.ts` | `QueryEngine` / `mutableMessages` / 消息数组序列化 |
| **OpenCode** | `packages/opencode/src/session/index.ts` + `packages/opencode/src/session/message-v2.ts` | `Session` / `MessageV2` / `Part` / `createSession()` |
| **Pi Agent** | `packages/pi-agent-core/src/session/{tree,storage,builder}.ts` + `packages/coding-agent/src/core/session.ts` | `Session` 类 / `SessionTreeEntry` / `LeafEntry` / `appendMessage()` / `moveTo()` / `fork()` |
| **DeerFlow** | `src/agents/state/thread_state.py` + `src/storage/checkpointer.py` | `ThreadState` TypedDict / `BaseCheckpointer` / Reducer 函数 |
| **OpenClaw** | `packages/infra/src/session-store.ts` + `packages/infra/src/session-key.ts` + `packages/infra/src/json5-store.ts` | `SessionStore` / `parseAgentSessionKey()` / `isCronRunSessionKey()` / `acquireLock()` |

**快速读法建议**：
- 想看"不可变条目树怎么实现 append" → 读 Pi 的 `session/tree.ts` 的 `appendEntry()`，注意它只 push 不 mutate
- 想看"分支操作" → 读 Pi 的 `session/builder.ts` 的 `fork()`，看它怎么返回带新 Leaf 的 session
- 想看"多进程并发" → 读 OpenClaw 的 `json5-store.ts` 的 `acquireLock()` / `releaseLock()`，注意它的 `tryLock + retry`
- 想看"LangGraph Reducer" → 读 DeerFlow 的 `state/thread_state.py` 的 `merge_artifacts` 函数
- 想看"原子 rename + 文件锁的协同" → 读 OpenClaw 的 `json5-store.ts` 的 `writeAtomic()` 函数

### 6.8　决策记录：5 个 Session 模型的取舍

5 个项目选了 5 种 Session 模型。理解每种模型的"为什么"能帮你快速判断"我的项目该选哪个"：

**模型 1：可变消息数组（Claude Code）**
- 优点：最简单，append/insert/delete 全部 O(1) 或 O(N)
- 缺点：无分支、无回溯、无可逆压缩
- 适合：单用户 CLI，不需要"回退到上一步"的场景

**模型 2：不可变条目树（Pi Agent）**
- 优点：天然支持分支、回溯、可逆压缩
- 缺点：实现复杂，"修改" = "插入新 Entry"对新人反直觉
- 适合：交互式 Agent（用户会试错、回滚）

**模型 3：MessageV2 + Part（OpenCode）**
- 优点：消息与"内容片段"解耦，工具调用 / 文件编辑 / 图片都是 Part
- 缺点：Part 类型多（10+），理解成本高
- 适合：复杂工具生态 + 多模态

**模型 4：LangGraph State + Reducer（DeerFlow）**
- 优点：图抽象吸收复杂度，自动支持分支
- 缺点：被 LangGraph 绑架，学习曲线陡
- 适合：Harness 形态的多 Agent 调度

**模型 5：JSON5 + 文件锁（OpenClaw）**
- 优点：人可读，调试方便
- 缺点：分布式失效，索引缺失
- 适合：单机多通道机器人

**关键判断**：选 Session 模型时，问自己 3 个问题：

1. **用户会不会"回到上一步"？**  
   会 → 不可变条目树 / LangGraph State  
   不会 → 可变消息数组

2. **消息里要不要带文件 / 图片 / 工具调用？**  
   要 → MessageV2 + Part  
   不要 → 简单 Message 数组

3. **会不会有跨进程并发？**  
   会 → 文件锁 / SQLite WAL / Postgres  
   不会 → 简单 append-only 文件

**为什么 Claude Code 选最简单的可变数组**：Anthropic 的目标用户是"开发者用 CLI 跑一次任务"，**回退场景少**。简单模型 → 简单实现 → 更少 bug → 更好体验。这是"为场景选模型"的典范。

---

**上一章**：[第 5 章　上下文压缩](/project/agent-system-patterns-main/05-compression)
**下一章**：[第 7 章　长期记忆（跨会话）](/project/agent-system-patterns-main/07-memory)
