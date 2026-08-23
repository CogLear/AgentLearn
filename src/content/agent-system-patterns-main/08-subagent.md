# 第 8 章　Sub-Agent 编排

> **本部分**：第二部分：九大模块
> **来源**：综合对比（基于已写完的 5 个项目）
> **覆盖项目**：Claude Code v2.1.88 · OpenCode v1.2.27 · Pi Agent v0.83.0 · DeerFlow 2.0 · OpenClaw
> **阅读时间**：约 5 分钟
> **上一章**：[第 7 章　长期记忆（跨会话）](/project/agent-system-patterns-main/07-memory)
> **下一章**：[第 9 章　存储后端](/project/agent-system-patterns-main/09-storage)

> 上下文隔离是"职责分离"在 Agent 系统的自然映射——隔离即压缩

### 8.1　实现对比

| 项目 | Sub-Agent 形态 | 上下文隔离 | 通信 | 并发控制 |
|------|----------------|----------|------|----------|
| **Claude Code** | Coordinator + Swarm + TaskCreate 工具 | 子 Agent 不共享父上下文 | 工具调用返回值 | 受 taskBudget 限制 |
| **OpenCode** | `task` 工具 + 独立 Session | 父子各自上下文 | Task 工具的 result | 默认并行 |
| **Pi Agent** | **暂无内建** | — | — | — |
| **DeerFlow** | Lead / Sub 双层 + SubagentLimit | Sub-agent 独立 ThreadState | Task 工具返回值 | `max_concurrent=4` |
| **OpenClaw** | Sub-agent session key 隔离 | 父子各自 session | 消息总线 | 通道级 |

### 8.2　上下文隔离即压缩

5 个项目里 3 个（OpenCode / DeerFlow / OpenClaw）把"Sub-agent 隔离"理解为"结构化的上下文压缩"：

> 一个可能占据数千 tokens 的研究过程，最终只以几百 tokens 的结果摘要形式出现在父 Agent 的上下文中。

OpenCode 的 Task 工具：父 Agent 看不到子 Agent 的中间工具调用历史，只能拿到最终文本回复。

DeerFlow 的 `SubagentLimitMiddleware` 进一步通过硬性限制并发数（默认 4）来控制上下文的膨胀速度——即使所有 Sub-agent 同时返回结果，最多也只有 4 个结果需要被整合到 Lead Agent 的上下文中。

把 Sub-agent 的"上下文隔离即压缩"画出来，物理边界就清楚了：

```mermaid
flowchart TB
    subgraph P["<b>父 Agent 上下文</b><br/>(Lead Agent)"]
        P1["任务: 研究 3 个数据库选型"]
        P2["调 task 工具 3 次<br/>(subagent1, subagent2, subagent3)"]
        P3["拿到 3 份结果摘要<br/>(每份 200-500 tokens)"]
        P1 --> P2 --> P3
    end

    subgraph S1["<b>子 Agent 1 上下文</b><br/>(PostgreSQL 研究)"]
        S1A["调 read / grep / webfetch<br/>~5000 tokens 工具调用"]
        S1B["产出 400 tokens 摘要"]
        S1A --> S1B
    end

    subgraph S2["<b>子 Agent 2 上下文</b><br/>(MySQL 研究)"]
        S2A["调 read / grep / webfetch<br/>~5000 tokens 工具调用"]
        S2B["产出 400 tokens 摘要"]
        S2A --> S2B
    end

    subgraph S3["<b>子 Agent 3 上下文</b><br/>(SQLite 研究)"]
        S3A["调 read / grep / webfetch<br/>~5000 tokens 工具调用"]
        S3B["产出 400 tokens 摘要"]
        S3A --> S3B
    end

    P2 -.->|"spawn"| S1
    P2 -.->|"spawn"| S2
    P2 -.->|"spawn"| S3

    S1B -.->|"result (截断到 500 tokens)"| P3
    S2B -.->|"result (截断到 500 tokens)"| P3
    S3B -.->|"result (截断到 500 tokens)"| P3

    style P fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style P1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style P2 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style P3 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style S1 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    style S1A fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    style S1B fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    style S2 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    style S2A fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    style S2B fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    style S3 fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    style S3A fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    style S3B fill:#fadcdc,stroke:#a83838,color:#5e1f1f
```

**关键数字**：

- **父 Agent 上下文**：3 个任务描述 + 3 份结果摘要 = 3 × 500 + 任务描述 ≈ 2000 tokens
- **每个子 Agent 上下文**：5000 tokens 工具调用 → 压缩成 400 tokens 摘要
- **总节省**：从 3 × 5000 = 15000 tokens 降到 3 × 500 = 1500 tokens（**节省 90%**）

**关键设计**：

- 父子 Agent **不共享消息历史**（物理隔离）
- 父 Agent 拿到的 **只是文本返回值**，不是子 Agent 的内部状态
- 工具调用 / 文件读取 / 网络请求的所有细节**对父 Agent 不可见**
- 上下文隔离 = 结构化压缩：把"几千 tokens 的研究"折叠成"几百 tokens 的结论"

### 8.3　Pi Agent 为什么没有 Sub-Agent

Pi 的设计哲学"最小化赌注"——它故意**不实现** Sub-agent，而是把它留给 extension 和产品层。理由是：

- Sub-agent 是"实现细节"，不是"核心抽象"
- 不同任务对 Sub-agent 的需求差异极大（并行研究、串行管道、树形调度）
- 把 Sub-agent 放在核心会污染 `pi-agent-core` 的"最小化"承诺

### 8.4　共同的设计要点

1. **Sub-agent 必然上下文隔离**：父子 Agent 不共享消息历史。这既是"避免污染"，也是"结构化压缩"。
2. **Sub-agent 通过工具调用触发**：父 Agent 通过 `task` 或 `SendMessage` 工具触发子 Agent，而不是直接调用——保持"一切都是工具"的一致性。
3. **结果回灌要限额**：子 Agent 的完整结果可能很大，要截断到模型能消化的范围。
4. **并发要硬性限制**：Sub-agent 的并发数必须有上限（DeerFlow 默认 4），否则父上下文会快速膨胀。

### 8.5　实战陷阱：Sub-Agent 最常踩的 5 个坑

Sub-Agent 的"上下文隔离即压缩"听上去优雅，落地时会撞到 5 个具体的工程问题：

1. **子 Agent 结果回灌没有截断 → 父上下文瞬间爆炸**  
   最常见：父 Agent 调 4 个研究子 Agent，每个返回 5000 tokens 的研究报告，父上下文**一次性**增加 20000 tokens——还没来得及消化就触发压缩。  
   三个项目的对策：  
   - OpenCode 的 Task 工具：硬截断到 `MAX_TASK_TOKENS`（默认 50000），超出部分标记为 `[truncated]` 让父 Agent 主动再调用细化  
   - DeerFlow 的 `SubagentLimitMiddleware`：硬上限 4 个并发 + 每个结果再截断到 `result_max_tokens`（默认 8000）  
   - Claude Code 的 `taskBudget`：父 Agent 看到子 Agent 完整消息流，按 token 数计费控制

2. **子 Agent 工具集没收紧 → 子 Agent 比父 Agent 更危险**  
   父 Agent 通过 04 章的权限系统 deny 了 `write` 工具，但 spawn 出子 Agent 时，**默认给了子 Agent 全套工具**——子 Agent 现在能删文件。  
   5 个项目的对策：子 Agent 触发时**显式指定 `tools` 白名单**（OpenCode 的 `task` 工具接受 `tools: ['grep', 'glob', 'read']`），而不是"继承父的全部工具，再 deny"。  
   关键区别是"白名单 vs 黑名单"——继承 + deny 永远有漏网之鱼，白名单天然 fail-safe。

3. **嵌套深度无限制 → 递归调用栈溢出**  
   父 Agent → 子 Agent → 孙 Agent → ... → 嵌套到第 10 层时，事件总线已经传不动了。  
   4 个项目有显式限制：OpenCode 默认 3 层、DeerFlow 默认 2 层、OpenClaw 按 channel 配置（一般 2-3 层）、Claude Code 通过 `Swarm` 限定深度。  
   Pi 不实现 Sub-agent，反而**自动免疫**这个坑——这是"不做"的安全价值。

4. **凭据 / 环境变量"看似隔离实际共享"**  
   子 Agent 跑在子进程里 ≠ 它没法访问父进程的 API key。  
   5 个项目的正确做法：  
   - 凭据在**调用 LLM 时**才注入，子 Agent 持有的 `getApiKey()` 回调返回**仅够子任务用的权限范围**（Pi 的 `ExecutionEnv` 模式）  
   - 环境变量按子 Agent 需求**显式挑选**（OpenClaw 的 `subagentEnv` 字段）  
   - 不直接 fork 进程 fork 文件描述符——子 Agent 用 IPC 与父通信

5. **并发不限制 → 父 Agent 决策变迟钝**  
   DeerFlow 默认 `max_concurrent_subagents=4` 不是随便定的——是"父 Agent 整合 4 个结果所需注意力"的实测上限。  
   5 个项目里 4 个有显式并发限制（OpenCode 默认 5、Claude Code 通过 taskBudget 间接限、OpenClaw 通道级）。  
   工程经验：`max_concurrent` ≈ `父上下文窗口 / 单个结果平均长度 × 0.5`——留一半给系统提示和后续轮次。

### 8.6　源码定位：5 个项目的 Sub-Agent 实现在哪里

| 项目 | 核心文件 | 关键类型 / 入口 |
|------|----------|-----------------|
| **Claude Code** | `src/tools/TaskTool/TaskTool.ts` + `src/services/agent/Coordinator.ts` | `TaskTool` / `Coordinator` / `Swarm` / `taskBudget` |
| **OpenCode** | `packages/opencode/src/tool/task.ts` + `session/subagent.ts` | `TaskTool` / `MAX_TASK_TOKENS` / `subagentSession()` |
| **Pi Agent** | 无（核心故意不实现，扩展在 `extensions/` 下） | extension 模式：自定义 `AgentTool` 触发器 |
| **DeerFlow** | `src/agents/lead_agent.py` + `src/agents/subagents/orchestrator.py` | `LeadAgent` / `SubagentOrchestrator` / `SubagentLimitMiddleware` |
| **OpenClaw** | `packages/infra/src/subagent.ts` + `packages/agent/src/manager.ts` | `subagent()` 工厂 / `SubagentSessionKey` / 通道级 `maxDepth` |

**快速读法建议**：
- 想看"工具白名单怎么传给子 Agent" → 读 OpenCode 的 `tool/task.ts`，找 `tools` 参数解析
- 想看"并发限制 + 上下文限额的协同" → 读 DeerFlow 的 `SubagentLimitMiddleware`，找 `acquire/release` 逻辑
- 想看"上下文隔离的物理边界" → 读 Claude Code 的 `Coordinator.ts`，找子 session 的 `parentId` 字段
- 想看"为什么 Pi 不实现" → 读 Pi 的 `AGENTS.md` 与 `packages/pi-agent-core/README.md`，找"minimal"段落

### 8.7　决策记录：3 个关键路线分歧

5 个项目在 Sub-Agent 上有 3 个根本性分歧，了解这些分歧能帮你快速判断"我的项目该选哪条路"：

**分歧 1：要不要做 Sub-Agent 抽象？**

- **做**（Claude Code / OpenCode / DeerFlow / OpenClaw）：用户能直接 spawn 子 Agent
- **不做**（Pi Agent）：把 Sub-Agent 留给 extension 和产品层

Pi 的理由：Sub-Agent 的"使用方式"差异极大（并行研究 / 串行管道 / 树形调度 / 树形 + 重试），把它放进核心会污染 `pi-agent-core` 的"最小化"承诺。

**什么时候选 Pi 路线**：你的目标是"提供骨架，让别人构建应用"。  
**什么时候选 Claude Code 路线**：你的目标是"提供完整产品，开箱即用"。

**分歧 2：父 Agent 看到的子 Agent 是什么？**

- **工具返回值**（OpenCode / Claude Code）：父 Agent 通过 `task` 工具调用，子 Agent 的最终回复是工具返回值。**父 Agent 看不到子 Agent 的中间过程**——这就是"上下文隔离即压缩"的物理实现。
- **消息总线事件**（OpenClaw）：子 Agent 的事件通过 `Bus.publish` 转发，父 Agent 可选择订阅或不订阅。粒度更细但实现复杂。
- **State 字段**（DeerFlow）：子 Agent 的状态进入 LangGraph 的 `ThreadState`，父 Agent 完整看到。**上下文污染风险最高**——必须有主动过滤层。

**经验法则**：返回值模式适合"短结果"（< 2000 tokens），消息总线模式适合"流式进度反馈"，State 字段模式适合"长任务的中间检查点"。

**分歧 3：并发上限的位置？**

- **全局上限**（DeerFlow）：整个 Agent 系统一共 N 个并发子 Agent
- **每父 Agent 上限**（OpenCode / Claude Code）：每个父 Agent 最多 N 个并发
- **每通道上限**（OpenClaw）：每个 IM 渠道最多 N 个并发
- **无限**（Pi）：extension 自己决定

每通道上限在多通道机器人场景（OpenClaw）特别重要——一个 Discord 渠道的爆量不能拖垮 Telegram 渠道。

---

**上一章**：[第 7 章　长期记忆（跨会话）](/project/agent-system-patterns-main/07-memory)
**下一章**：[第 9 章　存储后端](/project/agent-system-patterns-main/09-storage)
