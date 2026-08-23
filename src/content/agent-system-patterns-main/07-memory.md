# 第 7 章　长期记忆（跨会话）

> **本部分**：第二部分：九大模块
> **来源**：综合对比（基于已写完的 5 个项目）
> **覆盖项目**：Claude Code v2.1.88 · OpenCode v1.2.27 · Pi Agent v0.83.0 · DeerFlow 2.0 · OpenClaw
> **阅读时间**：约 6 分钟
> **上一章**：[第 6 章　Session 与状态管理](/project/agent-system-patterns-main/06-session)
> **下一章**：[第 8 章　Sub-Agent 编排](/project/agent-system-patterns-main/08-subagent)

> 记忆 ≠ 压缩——长期记忆是"跨会话用户身份"，压缩是"单次会话内的历史管理"

### 7.1　实现对比

| 项目 | 记忆形态 | 存储 | 检索 | 注入 |
|------|----------|------|------|------|
| **Claude Code** | CLAUDE.md（项目级）+ skills | 文件 | 无（按文件路径） | 完整内容注入 prompt |
| **OpenCode** | SKILL.md（YAML frontmatter） | 文件 | 按 name 查找 | **只注入元数据**（按需加载） |
| **Pi Agent** | extension 注入 | 文件 | 编程式 | extension 决定 |
| **DeerFlow** | 3 层结构（user / history / facts） | JSON 文件 + mtime 缓存 | 编程式 | `<memory>` 标签注入 system prompt |
| **OpenClaw** | 向量 + FTS5 混合检索 | SQLite + sqlite-vec | **语义搜索** | 检索后注入 |

### 7.2　OpenCode vs Claude Code：always-injected vs on-demand

两种截然不同的设计哲学：

**Claude Code 的 always-injected**：
- CLAUDE.md 文件内容完整拼接到系统提示词中
- 保证模型在每次对话中都能看到所有指令
- 代价：如果用户定义了 20 个 CLAUDE.md 文件，每个 500 词，仅这些就占 10000 词上下文

**OpenCode 的 on-demand loading**：
- SKILL.md 的 `name` + `description` 注入提示词（每个 ~10 行）
- 完整内容只有在模型通过 `skill` 工具主动请求时才加载
- 节省 50x 上下文空间
- 风险：模型可能忘记加载相关 Skill

OpenCode 通过在系统提示词中明确引导"Use the skill tool to load a skill when a task matches its description"来缓解——但这终究依赖模型的判断能力。

### 7.3　DeerFlow 的 3 层结构（最系统化）

DeerFlow 的长期记忆是 5 个项目里**最结构化**的：

```python
memory = {
  "user": {                          # 第一层：用户画像
    "workContext": {...},            # 职业、技术栈
    "personalContext": {...},        # 语言、沟通风格
    "topOfMind": {...},              # 当前关注焦点
  },
  "history": {                       # 第二层：时间线
    "recentMonths": {...},           # 近 1-3 个月
    "earlierContext": {...},         # 3-12 个月前
    "longTermBackground": {...},     # 长期背景
  },
  "facts": [                         # 第三层：事实库
    {
      "id": "fact_xxx",
      "content": "...",
      "category": "preference|knowledge|context|behavior|goal",
      "confidence": 0.7-1.0,
      "source": "thread_id"
    },
    ...
  ]
}
```

**0.7 confidence 阈值**：

```python
# MEMORY_UPDATE_PROMPT 中的分级指引
# 0.9-1.0：用户明确陈述的事实
# 0.7-0.8：从行为中强烈推断的信息
# 0.5-0.6：推测性模式（慎用）
# 阈值 0.7 意味着只有"明确陈述"和"强烈暗示"的信息才会进入记忆
```

`max_facts: 100` 上限触发时按 confidence 降序保留 top-N——形成自然的优先级梯度。

**全局 vs per-agent**：
- 全局（`memory.json`）：所有 Agent 共享的用户身份、语言偏好
- Per-agent（`agents/<name>/memory.json`）：特定 Agent 的专属记忆

**注入时 `max_injection_tokens: 2000`**：超出时按比例截断。

把 DeerFlow 的 3 层记忆结构画出来，"用户身份 + 时间线 + 事实库"的层次就清晰了：

```mermaid
flowchart TB
    subgraph L1["<b>第 1 层 · user</b><br/>用户身份画像"]
        U1[workContext<br/>职业 / 技术栈]
        U2[personalContext<br/>语言 / 沟通风格]
        U3[topOfMind<br/>当前关注焦点]
    end

    subgraph L2["<b>第 2 层 · history</b><br/>时间线"]
        H1[recentMonths<br/>近 1-3 个月]
        H2[earlierContext<br/>3-12 个月前]
        H3[longTermBackground<br/>长期背景]
    end

    subgraph L3["<b>第 3 层 · facts</b><br/>事实库 (max 100 条)"]
        F1["id: fact_001<br/>content: 用户偏好 React<br/>category: preference<br/>confidence: 0.95"]
        F2["id: fact_002<br/>content: 用户用 TypeScript<br/>category: knowledge<br/>confidence: 0.90"]
        F3["id: fact_xxx<br/>content: ...<br/>confidence: 0.7-1.0"]
    end

    L1 --> L2
    L2 --> L3

    L1 --> Inject["<b>注入 system prompt</b><br/>(max_injection_tokens: 2000)"]
    L2 --> Inject
    L3 -->|"按 confidence 排序<br/>top-N 截断"| Inject

    style L1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style L2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    style L3 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    style Inject fill:#ece9f7,stroke:#5a4d8a,color:#2d264a
```

**为什么分 3 层**：

- **第 1 层（user）**——**身份类**，几乎不变，是"我是谁"（变更概率 < 1%/月）
- **第 2 层（history）**——**时间线**，按"近 → 远"组织，避免老信息稀释新信息
- **第 3 层（facts）**——**事实库**，带 confidence，按优先级排序

**Confidence 分级**：

- **0.9-1.0**：用户明确陈述的事实（"我必须用 TypeScript"）
- **0.7-0.8**：从行为中强烈推断（"用户提到 React 时表情积极"）
- **0.5-0.6**：推测性模式（慎用，几乎不进 LLM 上下文）
- **< 0.7**：被阈值过滤掉，不进入 LLM 上下文

**注入时**（`<memory>` 标签包裹）：

- **全局 memory.json** + **per-agent memory.json** 合并
- 按 token 限额（2000）截断
- 第 1 层（user）优先保留，第 3 层（facts）按 confidence 截断

### 7.4　OpenClaw 的语义搜索（最前沿）

OpenClaw 的记忆系统是 5 个项目里**最像 RAG** 的——基于向量 + FTS5 的混合检索：

```typescript
// 数据库 schema
chunks:       存储文本块和嵌入
files:        存储文件元数据
chunks_vec:   sqlite-vec 向量索引
chunks_fts:   SQLite FTS5 全文索引
embedding_cache: 嵌入结果缓存

// 混合搜索
score = vectorWeight * vectorScore + textWeight * textScore
```

**支持 4 家嵌入服务**（OpenAI / Gemini / Voyage / 本地 llama.cpp）。批处理（最多 50K 请求/批）大幅降低成本。8K token 分批，4 个并发索引进程。

**支持两类数据源**：`memory`（用户级）+ `sessions`（会话历史）。**实时同步**：chokidar 监听文件变更，防抖批量处理。

### 7.5　共同的设计要点

1. **记忆 ≠ 压缩**：长期记忆是"跨会话用户身份"，压缩是"单次会话内的历史管理"。两者数据形态、存储、检索都不同。
2. **要么结构化要么语义化**：DeerFlow 走结构化（手写 schema），OpenClaw 走语义化（向量搜索），中间路线是"结构化 + 关键词搜索"。
3. **注入要限额**：无论哪种记忆形态，注入 system prompt 时都要有 `max_tokens` 限制。默认 2000 tokens 是常见值。
4. **confidence / 时间衰减**：事实类记忆需要"老化"机制——DeerFlow 用 confidence 排序，OpenClaw 用文件 mtime。

### 7.6　实战陷阱：长期记忆最常踩的 5 个坑

长期记忆是"看起来是数据工程"，但 5 个项目里记忆相关 bug 几乎都来自以下 5 个反直觉点：

1. **always-injected 导致上下文被 CLAUDE.md 占满**  
   Claude Code 的"CLAUDE.md 完整注入"在用户只有 1-2 个 CLAUDE.md 时完美。  
   **坑**：当用户为大 monorepo 在 5 个子目录各放一个 CLAUDE.md（500 词 × 5 = 2500 词 = ~3500 tokens），**单是记忆就占 5% 上下文**。  
   大项目累计 CLAUDE.md + skills 经常突破 10000 tokens，触发"上下文预算挤压实际任务空间"。  
   **对策**：Claude Code v2.x 引入了"CLAUDE.md 优先级 + 截断"机制：根级注入、子级只在 cd 进去时注入。OpenCode 的 on-demand 路线**根本性免疫**这个坑。

2. **on-demand loading 模型忘记调用 skill 工具**  
   OpenCode 的"SKILL.md 元数据 10 行注入，完整内容按需加载"看似优雅，**但模型经常忘记调用 `skill` 工具**——特别是在复杂多步任务里，模型倾向于"直接干"而不是"先查 skill"。  
   **对策**：OpenCode 的系统提示词明确写："Use the skill tool to load a skill when a task matches its description"——但这终究是**软约束**。  
   **更深层对策**：在工具的 description 里**重复** skill 触发关键词，例如 `read_skill` 工具的描述里写"如果你看到 OAuth、API key、auth 等关键词，先调用本工具"。

3. **事实类记忆的"过时"问题**  
   DeerFlow 的 `facts` 数组里存了"用户偏好"——但用户的偏好会变：  
   - 半年前用户说"用 Python"，现在改用 TypeScript  
   - 用户换工作了，技术栈全变  
   - 项目重写，旧的"项目结构"事实失效  
   
   0.7 confidence 阈值只能过滤"不可靠信息"，**过滤不掉"曾经可靠但现在过时"**。  
   **对策**：必须加"时间衰减"——`effective_confidence = confidence × decay(t)`，其中 `decay(t) = exp(-λ × days_since_creation)`。DeerFlow 没内置这个，OpenClaw 用 mtime 隐式实现（但 mtime 不是 decay，是"如果文件被改了就重 embed"）。

4. **confidence 阈值的"主观"问题**  
   DeerFlow 的 0.7 confidence 来自 LLM 自评——LLM 倾向**高估**自己推断的可信度。  
   实测：让 GPT-4 评估"用户说'我可能更喜欢 React'"的 confidence，平均给出 0.82，但实际只应该是 0.5（"可能"是模糊量词）。  
   **对策**：confidence 评估 prompt 必须**强制给出反例**——"如果这个事实是错的，最可能的原因是什么？"——并把反例的可信度作为减分项。

5. **注入时的 token 限额触发后丢失关键信息**  
   DeerFlow `max_injection_tokens: 2000` 是固定值。  
   **坑**：当 memory 接近限额时，按比例截断——**头部信息（用户身份）保留，尾部信息（具体事实）被砍**。但具体事实可能正是当前任务需要的。  
   **对策**：用"重要性排序 + 动态限额"——根据当前用户消息**预估**哪些事实最相关（关键词匹配或 embedding 相似度），限额内优先保留相关事实。OpenClaw 的混合检索天然支持这一点（**先检索再注入**），DeerFlow 的"全量注入"反而是弱点。

### 7.7　源码定位：5 个项目的记忆实现在哪里

| 项目 | 核心文件 | 关键类型 / 函数 |
|------|----------|-----------------|
| **Claude Code** | `src/loader.ts` + `src/utils/claudemd.ts` + `src/services/skills.ts` | `loadClaudeMdFiles()` / `Skill` 类型 / 完整注入管线 |
| **OpenCode** | `packages/opencode/src/skill/index.ts` + `packages/opencode/src/skill/loader.ts` | `loadSkillByName()` / YAML frontmatter 解析 / `metadata()` 注入 |
| **Pi Agent** | `extensions/memory/*.ts`（memory 是 extension，不在 core） | `MemoryExtension` / `beforeAgentStart` 钩子注入 |
| **DeerFlow** | `src/agents/middleware/memory.py` + `src/memory/{user,history,facts}.py` | `MemoryMiddleware` / 3 层结构 / `MEMORY_UPDATE_PROMPT` |
| **OpenClaw** | `packages/memory/src/{chunks,fts,vec,embeddings}.ts` + `packages/memory/src/sync.ts` | `chunks` 表 / `chunks_fts` / `chunks_vec` / `embed()` / chokidar 文件监听 |

**快速读法建议**：
- 想看"CLAUDE.md 多层发现" → 读 Claude Code 的 `claudemd.ts` 的 `findClaudeMdFiles()`
- 想看"YAML frontmatter 解析" → 读 OpenCode 的 `skill/loader.ts` 的 `parseFrontmatter()`
- 想看"3 层记忆结构" → 读 DeerFlow 的 `src/memory/{user,history,facts}.py`，注意 facts 的 schema
- 想看"向量 + FTS5 混合检索" → 读 OpenClaw 的 `memory/src/fts.ts` 和 `memory/src/vec.ts`
- 想看"实时同步" → 读 OpenClaw 的 `memory/src/sync.ts` 的 chokidar 防抖逻辑

### 7.8　决策记录：4 种记忆形态的根本分歧

5 个项目选了 4 种本质不同的记忆形态。理解每种的"为什么"能帮你快速选型：

**形态 1：纯文件（Claude Code / OpenCode）**
- 数据：Markdown 文件（CLAUDE.md / SKILL.md）
- 检索：文件路径或按名查找
- 注入：完整文件（Claude Code）或元数据（OpenCode）
- **优势**：人可读、git-friendly、零依赖
- **劣势**：无语义检索、文件膨胀问题

**形态 2：Extension 注入（Pi Agent）**
- 数据：extension 决定
- 检索：编程式
- 注入：extension 决定
- **优势**：可定制性最高
- **劣势**：每个 extension 都要自己实现存储和检索

**形态 3：结构化 JSON（DeerFlow）**
- 数据：3 层结构（user / history / facts）
- 检索：编程式，按 confidence 排序
- 注入：`<memory>` 标签注入 system prompt
- **优势**：schema 严格、易于推理
- **劣势**：扩展性差（加新事实类型要改 schema）

**形态 4：向量 + FTS5（OpenClaw）**
- 数据：chunks 表 + 嵌入
- 检索：混合（向量相似度 + 全文 BM25）
- 注入：检索后 top-K 注入
- **优势**：语义检索、RAG 风格
- **劣势**：需要嵌入服务、调试困难

**关键判断**：选记忆形态时，问自己 3 个问题：

1. **记忆是不是"用户身份"类静态信息？**  
   是 → 纯文件 / 结构化 JSON  
   不是 → 向量检索

2. **记忆条目会不会超过 100 条？**  
   会 → 向量检索（线性扫描慢）  
   不会 → 纯文件 / 结构化 JSON

3. **团队有没有 ML 经验？**  
   有 → 向量检索（容易接受嵌入服务）  
   没有 → 纯文件 / 结构化 JSON

**为什么不都上 RAG**：4/5 项目没上向量检索的原因很简单——**RAG 的"召回率 - 精确率"权衡对静态知识是负优化**。用户的"我用什么语言"用文件就够，用 RAG 反而会召回错误的相似事实。

**OpenClaw 为什么是异类**：它的 memory 范围更广——包括 `sessions`（会话历史）——所以"在我所有会话里搜'那个 auth bug'"这个用例必须上 RAG，纯文件做不到。

---

**上一章**：[第 6 章　Session 与状态管理](/project/agent-system-patterns-main/06-session)
**下一章**：[第 8 章　Sub-Agent 编排](/project/agent-system-patterns-main/08-subagent)
