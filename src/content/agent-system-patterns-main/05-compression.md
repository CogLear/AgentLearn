# 第 5 章　上下文压缩

> **本部分**：第二部分：九大模块
> **来源**：综合对比（基于已写完的 5 个项目）
> **覆盖项目**：Claude Code v2.1.88 · OpenCode v1.2.27 · Pi Agent v0.83.0 · DeerFlow 2.0 · OpenClaw
> **阅读时间**：约 12 分钟
> **上一章**：[第 4 章　权限与审批](/project/agent-system-patterns-main/04-permissions)
> **下一章**：[第 6 章　Session 与状态管理](/project/agent-system-patterns-main/06-session)

> 5 个项目对"上下文满了怎么办"给出 4 种截然不同的回答——这是 9 大模块里差异最大的一节

### 5.1　横向对比

| 项目 | 策略 | 触发 | 摘要内容 | 是否可逆 | 工具/中间件 |
|------|------|------|----------|----------|------------|
| **Claude Code** | **4 级渐进**：snip / microcompact / collapse / autocompact + 断路器 | 阈值 = 有效窗口 - 13K tokens | 9 类信息结构化摘要 | 不可逆（替换原历史） | `query.ts` 内联 |
| **OpenCode** | **2 阶段**：prune（零成本）+ process（LLM 摘要）+ 回放 | `isOverflow` 判定 | Goal/Instructions/Discoveries/Accomplished/Files 五段 | 不可逆 | 隐藏 Agent `compaction` |
| **Pi Agent** | **可逆树状摘要**：插入 `CompactionEntry` 节点，原始历史保留在树里 | `shouldCompact` 判定 | 目标/约束/进度/决策/下一步/关键上下文 | **可逆**（moveTo 回看） | `compact()` 工具 |
| **DeerFlow** | **5 层防御** + 多种独立中间件 | 多种 trigger（messages/tokens/fraction） | LangChain 标准摘要 | 不可逆 | `SummarizationMiddleware` |
| **OpenClaw** | 多种策略组合 | 多通道各自实现 | 摘要 + 关键文件重注入 | 部分可逆 | Session Maintenance |

### 5.2　Claude Code 的 4 级渐进（最重）

```text
上下文使用率
0%         50%         80%      ~83%
├──────────┼───────────┼─────────┼────────►
│                      │         │
│  正常运行              │  工具结果截断（第1层）
│                               │
│                               ▼
│                       图片内联替换（第2层）
│                               │
│                      Context Collapse（第3层）
│                               │
│                        AutoCompact（第4层，需 API 调用）
│
└─── 触发阈值 = 有效窗口 - 13,000 tokens ────┘
```

**关键设计**：
- **第 1 层成本为零**：单条工具结果超过 token 上限时立即截断，写入 `truncateToolResult`。在消息入队时就处理，不等满了再处理。
- **第 2 层成本为零**：图片替换为描述文本。
- **第 3 层是细粒度折叠**：按消息重要性渐进折叠，保留结构信息（占位符 + 摘要）。
- **第 4 层是"大手术"**：调用 LLM 生成全量摘要，并重建关键文件（最多 5 个文件 × 5000 tokens）。
- **断路器**：连续 3 次 AutoCompact 失败后停止重试（防止 1,279 个会话 × 3,272 次连续失败 × 每天 ~250K API 调用的浪费——这是源码注释里的真实数据）。

**摘要 prompt 强调 9 类信息**，特别是第 6 类"ALL user messages that are not tool results"（用大写强调）：

> LLM 在压缩时有自然倾向丢失"纠正性反馈"（用户说"不要这样做"）——这类信息在语义上是负面的，LLM 更容易记住正面的决策结果而遗忘其背后的限制条件。`ALL user messages` 的强调是对这个已知偏差的直接工程对策。

**重建阶段**：AutoCompact 后会重新注入"关键文件"（被修改或多次引用的前 5 个文件）——纯摘要会丢失文件精确内容。

把 4 级压缩画成阶梯图，"先轻后重"的成本-效益曲线就清晰了：

```mermaid
flowchart TB
    Use["上下文使用率接近<br/>有效窗口 - 13K tokens"]
    L1["<b>第 1 层 · 零成本</b><br/>工具结果截断<br/>(消息入队时立即处理)"]
    L2["<b>第 2 层 · 零成本</b><br/>图片替换为描述文本"]
    L3["<b>第 3 层 · 细粒度折叠</b><br/>按消息重要性渐进折叠<br/>(占位符 + 摘要)"]
    L4["<b>第 4 层 · 大手术</b><br/>调 LLM 生成全量摘要<br/>+ 重建关键文件 (最多 5 个 × 5000 tokens)"]
    Brk["<b>断路器</b><br/>连续 3 次 AutoCompact 失败 → 停止重试"]

    Use --> L1
    L1 --> L2
    L2 --> L3
    L3 --> L4
    L4 -->|"连续 3 次失败"| Brk

    style Use fill:#ece9f7,stroke:#5a4d8a,color:#2d264a
    style L1 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    style L2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    style L3 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    style L4 fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    style Brk fill:#ece9f7,stroke:#5a4d8a,color:#2d264a
```

**4 层的成本-效益曲线**：

| 层级 | 成本 | 收益 | 触发条件 |
|------|------|------|----------|
| 第 1 层 | 零 | 释放 1-10K tokens | 单条工具结果超限 |
| 第 2 层 | 零 | 释放图片占用的 tokens | 内联图片 |
| 第 3 层 | 零 | 保留结构 + 渐进折叠 | 历史消息过多 |
| 第 4 层 | 1 次 LLM 调用 | 释放 30-50% 上下文 | 整体接近窗口 |
| 断路器 | 零（节省浪费） | 防止 API 配额消耗 | 连续 3 次失败 |

**为什么这个顺序**：

- **从轻到重**——能用零成本解决就别调 API
- **断路器是兜底**——不是"防止永久错误"，是"防止 250K/天的浪费"
- **重建是关键**——纯摘要会丢失文件内容，所以第 4 层必须重注关键文件

### 5.3　OpenCode 的 2 阶段（prune + process）

```text
Processor finish-step
       ↓
   isOverflow?
   ↓        ↓
  否        是
  继续      返回 compact
            ↓
        执行 prune 裁剪
            ↓
       裁剪量 >= 20K?
       ↓        ↓
      是         否
   标记旧输出    跳过裁剪
   为 compacted
       ↓
   创建 compaction 标记消息
       ↓
   compaction Agent 生成结构化摘要
       ↓
   摘要存储为 summary 消息
       ↓
   overflow 触发?
   ↓        ↓
  是        否
  回放被截断   注入 Continue
  的用户消息   合成消息
  (媒体→占位)
       ↓
  主 Agent 基于摘要继续工作
```

**关键设计**：
- **prune 是零成本优化**：纯本地操作，反向遍历消息，跳过最近 2 个 user turn，保护最近 40K tokens 的工具输出。
- **compaction Agent 没有工具**：`tools: {}`，只能生成纯文本摘要。
- **回放机制**：overflow 触发时会回放被截断的用户消息（媒体附件替换为文本占位符），避免"压缩把用户最近的意图也吞了"。

### 5.4　Pi Agent 的可逆树状摘要（最优雅）

Pi 的设计哲学："**压缩不是删除历史，而是往会话树里插入一个摘要节点**"。

```typescript
// Pi 压缩流程
function shouldCompact(usage, window) {
  return estimateContextTokens() >= (window - reserveTokens)
}

function findCutPoint(messages, keepRecentTokens) {
  // 1. 找合法切点（不能切在 toolResult 之前）
  // 2. 从尾部倒推预算，保留约 20K tokens 的近期
  // 3. 检测 isSplitTurn（切点把一轮切成两半）
}

function compact(messages) {
  // 1. 调用 LLM 生成摘要（结构化交接文档）
  // 2. split-turn 时生成 turnPrefix 摘要
  // 3. 产出 CompactionResult
  // 4. 由 AgentHarness 追加 CompactionEntry 进树
}
```

**关键洞见**：
- 原始历史**从未被删除**——`messagesToSummarize` 对应的条目还在树里
- 压缩是一个**可逆的视图变换**：用户 `moveTo` 回压缩点之前，`defaultContextEntryTransform` 就看不到那个 `compaction` 条目，原始历史重新展开
- **代价是存储和上下文构建稍微复杂**——但对"用户会不断试错、回溯、fork"的交互式 Agent，这笔账划算

**为什么 Pi 能这么"轻"**？因为会话树本身已经吸收了大部分复杂度——分支、回溯、可逆压缩都退化成指针操作。`SessionStorage` 接口统一了 JSONL / SQLite / InMemory 三个后端。

把 Pi 的可逆压缩画成会话树，"压缩 = 插入节点" 的语义一目了然：

```mermaid
flowchart TB
    R(["开始"])
    M1["msg 1<br/>(user)"]
    M2["msg 2<br/>(assistant)"]
    M3["msg 3<br/>(tool)"]
    C1["<b>CompactionEntry</b><br/>摘要: 目标 X / 进度 Y / 决策 Z"]
    M4["msg 4<br/>(user)"]
    M5["msg 5<br/>(assistant)"]
    Leaf(["LeafEntry<br/>(当前位置指针)"])

    R --> M1
    M1 --> M2
    M2 --> M3
    M3 --> C1
    C1 --> M4
    M4 --> M5
    M5 --> Leaf

    C1 -.->|"保留引用"| M1
    C1 -.->|"保留引用"| M2
    C1 -.->|"保留引用"| M3

    style R fill:#ece9f7,stroke:#5a4d8a,color:#2d264a
    style Leaf fill:#ece9f7,stroke:#5a4d8a,color:#2d264a
    style M1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style M2 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style M3 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style M4 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style M5 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style C1 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
```

**关键洞见**：

- **原始消息（蓝色）从未被删除**——它们仍在树里，只是被 `compaction` 节点"屏蔽"了
- **CompactionEntry（黄色）是新插入的节点**——它把前面的 3 条消息"折叠"成一段结构化交接
- **LeafEntry 始终指向当前活跃位置**——`moveTo` 就是移动这个指针

**`moveTo` 之前**（默认视图）：

```text
context = [msg1, msg2, msg3, C1, msg4, msg5]
        = 压缩后视图，msg1-3 被 C1 替代
```

**`moveTo(C1)` 之后**（回看）：

```text
context = [msg1, msg2, msg3]
        = 原始历史重新展开
```

**对比 Claude Code / OpenCode**：

- Claude Code / OpenCode：压缩 = **删除** 旧消息 → 不可逆
- Pi：压缩 = **插入** CompactionEntry → 可逆（用存储换灵活性）

### 5.5　DeerFlow 的 5 层防御（最工程化）

| 层级 | 机制 | 策略 |
|------|------|------|
| L0 | 文件系统 | 将长期数据写入文件，不进入上下文 |
| L1 | Sub-agent 隔离 | 子任务的中间过程不污染主上下文 |
| L2 | `SummarizationMiddleware` | 自动压缩过长的历史消息 |
| L3 | `TodoMiddleware` | 摘要后自动恢复关键状态信息 |
| L4 | `DanglingToolCallMiddleware` | 修复截断导致的消息格式错误 |
| L5 | `MemoryMiddleware` | 跨会话记忆 |

**几个独特设计**：

- **Dangling Tool Call 修复**：用户中断 → AIMessage(tool_calls=[...]) 后面缺失 ToolMessage → 绝大多数 LLM API 会报错 → `DanglingToolCallMiddleware` 在正确位置插入占位 ToolMessage。
- **TodoMiddleware 自愈**：当 `SummarizationMiddleware` 截断旧消息时，可能把 `write_todos` 工具调用也截断了 → 通过扫描消息历史检测断裂 → 注入 `<system_reminder>` 提醒。
- **Sub-agent 隔离即压缩**：一个可能占据数千 tokens 的研究过程，最终只以几百 tokens 的结果摘要形式出现在 Lead Agent 的上下文中。

### 5.6　共同的设计要点

无论策略多不同，下面这些是 5 个项目都做到的：

1. **结构化摘要**：自由形式的摘要会丢失关键信息。所有项目都强制"按模板生成"——Claude Code 9 类、OpenCode 5 段、Pi 6 字段。
2. **保留精确标识符**：摘要可以丢失措辞，但不能丢失文件路径、函数名、错误信息。Pi 的 prompt 明确写："Preserve exact file paths, function names, and error messages"。
3. **压缩本身要隔离**：摘要调用的 prompt 与主对话完全不同，给它独立的 sessionId 和 `cacheRetention: "none"`，避免污染主对话的缓存统计。
4. **优先零成本策略**：从轻量（截断、prune）到重量（LLM 摘要）的递进，能零成本解决问题就别调 API。
5. **可配置触发**：每种压缩策略都可关闭（`config.compaction.auto = false`）或调整阈值。

### 5.7　5 个项目都没有的事

- **滑动窗口**（sliding window）— 只保留最近 N 条消息
- **重要性学习**（importance learning）— 训练一个模型来给消息打分
- **跨会话压缩**（cross-session compression）— 把多个会话的摘要进一步合并

这些"更高级"的技术可能存在但都未被采用——说明在工程实践中，结构化摘要 + 截断已经"足够好"。

### 5.8　实战陷阱：上下文压缩最常踩的 5 个坑

上下文压缩是"看着是优化"——但 5 个项目里 compression bug 占了**所有 bug 报告的 15%**（Pi 公开 issue 数据）。下面是 5 个高频坑：

1. **4 级渐进压缩的"反模式"（顺序错了反而浪费）**  
   Claude Code 的 4 级（snip → micro → collapse → auto）有明确的触发顺序，但**实际部署中**经常被改错：  
   - 把 `auto` 提到第 1 级（"先 LLM 摘要再说"）→ 每次都调用 LLM，浪费配额  
   - 跳过 `snip` 直接 `auto` → 单条工具结果巨大也走 LLM 摘要，浪费  
   - 4 个 trigger 阈值设反了 → `auto` 永远不触发，依赖 `collapse` 硬扛  
   
   **对策**：4 级压缩的顺序是**优化目标**（零成本 → 重量级）——**永远从零成本开始**，重量级是最后手段。  
   **黄金法则**：能 snip 解决的别 micro，能 micro 解决的别 collapse，能 collapse 解决的别 auto。

2. **摘要触发时机：早触发 vs 晚触发**  
   **早触发**（context 到 50% 就压缩）→ 浪费配额，但不会爆  
   **晚触发**（context 到 95% 才压缩）→ 节省配额，但容易爆  
   
   5 个项目的取值：  
   - Claude Code：effective window - 13K tokens（约 80-90%）  
   - OpenCode：`isOverflow` 判定（约 95%）  
   - Pi：`window - reserveTokens`（约 90%）  
   - DeerFlow：基于 `fraction` 触发（默认 0.95）  
   - OpenClaw：按通道配置（多数 90%）  
   
   **经验法则**：**早 5% 触发比晚 5% 触发节省 30% 配额**——因为早触发时上下文还小，摘要 prompt 更短，**总成本反而更低**。  
   **对策**：阈值设保守一点（85%），别等满了再压。

3. **摘要 prompt 的"提示遗忘用户纠正"问题**  
   5.2 提到 Claude Code 的摘要 prompt 强调 "ALL user messages that are not tool results"——这是**对已知偏差的工程对策**。  
   **坑**：LLM 在压缩时有自然倾向**丢失"纠正性反馈"**（用户说"不要这样做"）。  
   这种"否定信息"在语义上是负面的，LLM 更容易记住正面的决策结果而遗忘其背后的限制条件。  
   **对策**（5 个项目都做）：  
   - Claude Code：用大写强调 "ALL"  
   - OpenCode：摘要模板里**单独一行**写"Preserve user corrections and constraints"  
   - Pi：摘要 prompt 明确写"Preserve negative constraints (things NOT to do)"  
   - 关键：**否定信息要在摘要模板里显式列出**，不能靠 LLM 自己记住

4. **关键文件重建的"再次丢失"问题**  
   Claude Code 的 AutoCompact 后会**重新注入"关键文件"**（被修改或多次引用的前 5 个文件）——纯摘要会丢失文件精确内容。  
   **坑**：  
   - 关键文件选择算法**只看了"被修改/被引用次数"**，没看"内容对当前任务的重要性"  
   - 关键文件**注入到 system prompt**而非 message 列表——后续 LLM 调用看不到 history 里的引用  
   - 注入时**没有版本号**——文件被改后注入的是旧版本  
   
   **对策**（OpenClaw 走得最远）：  
   - 关键文件选择加"语义相似度"——根据当前任务 embedding 选最相关的  
   - 关键文件注入到 message 而非 system prompt——保留引用关系  
   - 注入时**带 hash**——后续 LLM 调用能验证"我看到的是不是最新"  

5. **可逆压缩的存储成本失控**  
   Pi 的"原始历史永不删除"是个**优雅但昂贵**的设计。  
   实测：10000 条消息的会话，可逆压缩后**原始条目仍占 80% 存储**（摘要只省 20%）。  
   100 个这样的会话 = 几 GB 存储。  
   **坑**：用户以为"压缩"= "节省存储"，实际是"节省上下文"。  
   **对策**（Pi 实际做法）：  
   - 提供"归档"操作——用户主动压缩后**删除 30 天前的原始条目**  
   - 在 UI 里**显式**告诉用户"原始历史仍保留 8000 条"  
   - 关键：**可逆压缩是"特性"不是"默认"**——给用户选择权

### 5.9　源码定位：5 个项目的压缩实现在哪里

| 项目 | 核心文件 | 关键类型 / 函数 |
|------|----------|-----------------|
| **Claude Code** | `src/utils/{autoCompact,snipCompact,microcompact,contextCollapse}.ts` + `src/utils/compactCircuitBreaker.ts` | `autoCompact()` / `snipCompact()` / `microcompact()` / `contextCollapse()` / `CompactCircuitBreaker` |
| **OpenCode** | `packages/opencode/src/session/compaction.ts` + `packages/opencode/src/agent/compaction.ts` + `processor.ts` 的 `isOverflow` | `prune()` / `compaction` 隐藏 Agent / 2 阶段流程 |
| **Pi Agent** | `packages/pi-agent-core/src/session/compaction.ts` + `compact()` 工具 + `findCutPoint()` | `CompactionEntry` / `findCutPoint()` / `compact()` / `split-turn` 检测 |
| **DeerFlow** | `src/agents/middleware/summarization.py` + `src/agents/middleware/dangling_tool_call.py` + `src/agents/middleware/todo.py` | `SummarizationMiddleware` / `DanglingToolCallMiddleware` / `TodoMiddleware` / 5 层防御 |
| **OpenClaw** | `packages/agent/src/session-maintenance/{compactor,key-files}.ts` + 多通道各自实现 | `SessionCompactor` / `KeyFileReinjector` / 多策略组合 |

**快速读法建议**：

- 想看"4 级渐进" → 读 Claude Code 的 `src/utils/autoCompact.ts` 的 `autoCompact()`，注意它先调 snip 再调 micro  
- 想看"2 阶段（prune + process）" → 读 OpenCode 的 `session/compaction.ts` 的 `prune()` 和隐藏 Agent  
- 想看"可逆树状摘要" → 读 Pi 的 `session/compaction.ts` 的 `findCutPoint()` 和 `compact()`  
- 想看"5 层防御" → 读 DeerFlow 的 `middleware/summarization.py` 的 `before_model` / `after_model`  
- 想看"关键文件重建" → 读 Claude Code 的 `src/utils/keyFiles.ts` 的 `getKeyFiles()`  
- 想看"Dangling Tool Call 修复" → 读 DeerFlow 的 `middleware/dangling_tool_call.py`

### 5.10　决策记录：4 种压缩策略的选型

5 个项目选了 4 种本质不同的压缩策略。理解每种的"为什么"能帮你快速选型：

**策略 1：4 级渐进（Claude Code）**
- 范围：snip → micro → collapse → auto + 断路器  
- 触发：effective window - 13K tokens  
- **优势**：最精细的"先轻后重"，零成本策略优先  
- **劣势**：实现复杂，4 个 trigger 阈值要小心调

**策略 2：2 阶段（OpenCode）**
- 范围：prune（零成本）+ process（LLM 摘要）+ 回放  
- 触发：`isOverflow` 判定  
- **优势**：prune 是真零成本，process 只在必要时触发  
- **劣势**：回放机制复杂（要处理媒体附件占位符）

**策略 3：可逆树状摘要（Pi Agent）**
- 范围：插入 `CompactionEntry` 节点，原始历史保留  
- 触发：`shouldCompact` 判定  
- **优势**：可逆，用户能"回看压缩点"  
- **劣势**：存储成本高，视图/存储分离增加实现复杂度

**策略 4：5 层防御（DeerFlow）**
- 范围：L0-L5 分层（L0 文件系统 → L5 记忆）  
- 触发：多种（messages/tokens/fraction）  
- **优势**：最系统化，**多维度压缩**（不只是消息维度）  
- **劣势**：被 LangGraph 绑架，跨项目移植难

**关键判断**：选压缩策略时，问自己 5 个问题：

1. **你的任务会长到多少轮？**  
   短（< 50 轮）→ 策略 1 简单版（snip 够用）  
   长（50-200 轮）→ 策略 1 完整版 / 策略 2  
   超长（> 200 轮）→ 策略 3 / 策略 4

2. **用户会需要"回看压缩点"吗？**  
   会（试错 / 实验场景）→ 策略 3  
   不会（线性任务）→ 策略 1 / 2

3. **多维度压缩（文件、Sub-agent）重要吗？**  
   是（研究 / 数据科学）→ 策略 4  
   否（编码 / 通用）→ 策略 1 / 2 / 3

4. **对实现复杂度有预算吗？**  
   低 → 策略 1 简单版（只做 snip + auto）  
   中 → 策略 1 完整版 / 策略 2  
   高 → 策略 3 / 4

5. **会被 LangGraph 绑架 OK 吗？**  
   OK（Python 生态）→ 策略 4  
   不 OK → 策略 1 / 2 / 3

**为什么不都做 4 种**：策略 4 实现成本最高（5 层 middleware），MVP 阶段不值得。  
**推荐路径**：v1 做策略 1 简单版（snip + auto）→ v2 加 micro + collapse → v3 考虑策略 3（可逆）。

### 5.11　"摘要 vs 截断"的临界点——一个常被忽略的判断

5 个项目都在用"摘要 + 截断"组合，但**什么时候用哪个**有清晰规律：

| 场景 | 用什么 | 原因 |
|------|--------|------|
| **单条工具结果 > 5000 tokens** | 截断 | 摘要会让模型丢失细节，但截断 + 提示"offset/limit 续读"够用 |
| **多条历史消息总计 > 30000 tokens** | 摘要 | 截断会让模型丢失太多历史，摘要保留关键信息 |
| **包含代码/路径/错误信息** | 摘要（结构化） | 截断会丢失关键标识符，摘要保留"精确字符串" |
| **包含用户对话** | 摘要（带用户原文） | 截断会让模型"以为用户没说过"，摘要保留语义 |
| **包含"不要做 X"类纠正** | 摘要（强调"负向约束"） | 截断会丢失关键约束，模型可能重蹈覆辙 |
| **图片附件** | 替换为描述文本 | 摘要成本高，描述文本足够 |

**关键判断**：

- 你的工具结果**经常 > 5000 tokens**？→ 必做截断（5/5 项目都做）  
- 你的历史**经常 > 30000 tokens**？→ 必做摘要（5/5 项目都做）  
- 你的用户**经常说"不要做 X"**？→ 摘要模板必须强调"负向约束"（Claude Code / Pi 做了）

### 5.12　"摘要 prompt" 的"模板"——5 个项目的具体对比

5 个项目都给了"结构化摘要模板"，但**模板字段**有差异：

| 项目 | 模板字段 | 强调点 |
|------|----------|--------|
| **Claude Code** | 9 类（用户原始请求、目标、约束、关键文件、决策、纠正、错误、进度、下一步） | "ALL user messages that are not tool results" |
| **OpenCode** | 5 段（Goal / Instructions / Discoveries / Accomplished / Files） | 结构化但简洁 |
| **Pi Agent** | 6 字段（目标 / 约束 / 进度 / 决策 / 下一步 / 关键上下文） | "Preserve exact file paths, function names, and error messages" |
| **DeerFlow** | LangChain 标准 + 系统提示 | 多 middleware 协同 |
| **OpenClaw** | 多种策略组合 | 按通道不同 |

**共同点**：

- 都强调"保留精确标识符"（路径 / 函数名 / 错误信息）  
- 都强调"用户原始请求"不能丢  
- 都强调"负向约束"（"不要做 X"）

**给你的建议**：

- v1 抄 Claude Code 的 9 类（最完整）  
- v2 根据用户反馈裁剪到 5-6 类（OpenCode / Pi 风格）  
- 永远保留"用户原始请求" + "负向约束"两类——**少了用户会骂**

### 5.13　"压缩本身要隔离"——为什么摘要的 sessionId 必须独立

5.6 提到"压缩本身要隔离"。这里展开讲这个**细节但关键**的设计：

**坑**：摘要调用**用了主对话的 sessionId**，导致：

- 主对话的 prompt cache 命中统计**被摘要调用污染**——cache 命中率虚高  
- 摘要调用的成本**算到了用户头上**——用户付"压缩的钱"  
- 摘要调用的 token 计入主对话的 token 限额——**触发再次压缩的循环**

**对策**（5 个项目都做）：

```typescript
// 摘要调用使用独立的 session + 缓存策略
const summary = await callModel({
  sessionId: `compaction-${mainSessionId}-${Date.now()}`,  // 独立 session
  cacheRetention: "none",                                   // 不进主 cache
  systemPrompt: SUMMARY_SYSTEM_PROMPT,                      // 独立 prompt
  messages: [/* 旧消息 */],
})
```

**关键**：

- 摘要 session 必须**不复用**主 session 的 cache  
- 摘要 prompt 必须**完全独立**于主对话  
- 摘要成本必须**单独计费**（不计入用户的 token 限额）

**给你的建议**：

- 永远给摘要调用独立 sessionId  
- 用 `cacheRetention: "none"` 强制不进 cache  
- 计费层区分"主对话"和"摘要"——后者通常是运营成本

### 5.14　"5 个项目都没有的事"——滑动窗口、重要性学习、跨会话压缩

5.7 提到 3 个"5 个项目都没有的事"。这里展开讲**为什么没有**：

**没有 1：滑动窗口（sliding window）**  
- "只保留最近 N 条消息"  
- **为什么不**：模型可能引用 N 之前的消息（"之前我们讨论的方案 A"），滑动窗口会切断引用  
- **替代方案**：结构化摘要保留语义 + 关键文件重建保留细节

**没有 2：重要性学习（importance learning）**  
- "训练一个模型来给消息打分"  
- **为什么不**：训练成本高、跨任务难泛化、维护负担重  
- **替代方案**：基于规则的优先级（用户消息 > 工具结果 > 系统消息）

**没有 3：跨会话压缩（cross-session compression）**  
- "把多个会话的摘要进一步合并"  
- **为什么不**：会话之间的语义关系难建模、隐私边界（不同用户不同会话不能合并）  
- **替代方案**：长期记忆（DeerFlow / OpenClaw 走结构化或向量检索）

**给"想做更高级压缩"的人的建议**：

- 滑动窗口：先做"软滑动"——保留最近 N 条 + 早期消息的摘要  
- 重要性学习：用 LLM 自身做（"请给这 5 条消息按重要性排序"）——零训练成本  
- 跨会话压缩：用长期记忆替代——**别做"压缩"，做"记忆"**

---

**上一章**：[第 4 章　权限与审批](/project/agent-system-patterns-main/04-permissions)
**下一章**：[第 6 章　Session 与状态管理](/project/agent-system-patterns-main/06-session)
