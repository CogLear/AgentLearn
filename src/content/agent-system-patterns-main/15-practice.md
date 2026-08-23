# 第 15 章　实践指导与评价

> **本部分**：第四部分：综合分析
> **来源**：综合对比（基于已写完的 5 个项目）
> **覆盖项目**：Claude Code v2.1.88 · OpenCode v1.2.27 · Pi Agent v0.83.0 · DeerFlow 2.0 · OpenClaw
> **阅读时间**：约 10 分钟
> **上一章**：[第 14 章　共性原理与差异路线](/project/agent-system-patterns-main/14-convergence)

> 从零做一个 Agent 的 4 步路径 + 5 个项目的"性格"画像

## 15.1　第一版：模仿 Pi 的最小化骨架

```typescript
async function runAgentLoop(config) {
  while (true) {
    let hasMoreToolCalls = true
    while (hasMoreToolCalls) {
      const response = await streamLLM(config.context, config.tools)
      const toolCalls = extractToolCalls(response)
      if (toolCalls.length === 0) break
      const results = await Promise.all(toolCalls.map(c => execute(c)))
      config.context.messages.push(...results)
      hasMoreToolCalls = !results.every(r => r.terminate)
    }
    if (!config.getFollowUpMessages().length) break
  }
}
```

**先跑通最小循环**。再考虑：
- 流式响应（`async iterable`）
- 工具自描述（Zod schema + execute）
- 失败编码进数据（不抛异常）

把 4 步路径画成"渐进式添加"流程图，每步的"产出物 + 关键决策"就清楚了：

```mermaid
flowchart LR
    Start(["从 0 开始"]) --> V1
    V1["<b>v1 · 最小骨架</b><br/>模仿 Pi 的循环<br/>~100 行"]
    V2["<b>v2 · Provider 抽象</b><br/>Vercel AI SDK / LangChain<br/>~500 行"]
    V3["<b>v3 · 上下文压缩</b><br/>3 步渐进<br/>~800 行"]
    V4["<b>v4 · 权限模型</b><br/>三级 + 通配符<br/>~1100 行"]
    Done(["可发布 MVP"])

    V1 -->|"+ Vercel AI SDK"| V2
    V2 -->|"+ 截断 + 摘要 + 断路器"| V3
    V3 -->|"+ 三级规则合并"| V4
    V4 -->|"小范围内测"| Done

    subgraph V1d["v1 产出"]
        V1A[能跑通对话<br/>~5 个内置工具<br/>1 家 LLM]
    end
    V1 -.-> V1d

    subgraph V2d["v2 产出"]
        V2A[切换模型零成本<br/>20+ Provider<br/>usage 统计]
    end
    V2 -.-> V2d

    subgraph V3d["v3 产出"]
        V3A[长任务能跑<br/>零成本截断<br/>结构化摘要]
    end
    V3 -.-> V3d

    subgraph V4d["v4 产出"]
        V4A[用户能控制 Agent 行为<br/>三级 + 规则合并<br/>deny 即不可见]
    end
    V4 -.-> V4d

    style Start fill:#ece9f7,stroke:#5a4d8a,color:#2d264a
    style Done fill:#ece9f7,stroke:#5a4d8a,color:#2d264a
    style V1 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    style V2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    style V3 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    style V4 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    style V1d fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style V2d fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style V3d fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style V4d fill:#dce4f5,stroke:#3860a8,color:#1f335e
```

**4 步路径的"为什么"**：

- **v1 最小骨架** —— 验证循环能跑，**不验证 LLM 智能**。一旦骨架能跑，剩下都是工程问题
- **v2 Provider 抽象** —— 借 SDK 而非自实现，**节省 2-3 周**
- **v3 上下文压缩** —— 长任务的基础，从"零成本截断"开始而非"LLM 摘要"
- **v4 权限模型** —— 用户信任的底线，**先 4 个最小特性**而非"OpenCode 完整版"

**反模式**（**不要**一上来就做）：

- ❌ **Sub-agent 编排** —— 先有单 Agent 跑通
- ❌ **长期记忆的语义搜索** —— 先有 SKILL.md / CLAUDE.md 这种"按需加载的知识包"
- ❌ **可逆压缩** —— 先有"删掉旧历史"
- ❌ **多种存储后端** —— 先有 JSONL
- ❌ **完整中间件链** —— 先有"1-2 个 hook"

**总时间**：4 步大概 2-3 个月（单人开发）。第 1 步只要 1 周——**别在"完美骨架"上花超过 1 周**。

## 15.2　第二版：加 Provider 抽象

不要从零写——用 Vercel AI SDK（如果 TypeScript）或 LangChain（如果 Python）。它们已经处理了 20+ 提供商。

或者像 Pi 那样自己写，但只支持 2-3 家（OpenAI / Anthropic / 一个 OpenAI 兼容）。

## 15.3　第三版：加上下文压缩

从最简单的"token 超过阈值就 LLM 摘要"开始。然后逐步加：

1. **零成本截断**：工具结果超过 N tokens 就截断
2. **结构化摘要**：按模板生成（目标/约束/进度/决策/下一步/关键上下文）
3. **断路器**：连续 3 次摘要失败就停

## 15.4　第四版：加权限模型

三级（allow/deny/ask）+ 通配符匹配 + 三级规则合并（Config / Agent / Session）。

可以抄 OpenCode 的 `evaluate()` 函数——15 行就够。

## 15.5　不要一上来就做的事

- **不要做 Sub-agent 编排**——先有单 Agent 跑通
- **不要做长期记忆的语义搜索**——先有 SKILL.md / CLAUDE.md 这种"按需加载的知识包"
- **不要做可逆压缩**——先有"删掉旧历史"
- **不要做多种存储后端**——先有 JSONL

## 15.6　必须做的取舍

| 取舍 | 推荐 | 理由 |
|------|------|------|
| 循环内 vs 循环外 | 中间路线 | 不要 Claude Code 也不要 Pi |
| 工具 schema | Zod（TypeScript）/ Pydantic（Python） | 生态成熟 |
| 流式响应 | `async iterable` | 标准 TS/JS 范式 |
| 失败处理 | 编码进数据 | 5/5 项目都这么做 |
| 状态分层 | 内存 + 持久 | 5/5 项目都这么做 |
| 权限模型 | 三级 + 通配符 | 4/5 项目都这么做 |

---

## 15.7　五个项目的"性格"

| 项目 | 性格 | 适合谁 |
|------|------|--------|
| **Claude Code** | 旗舰、功能最全、复杂度最高 | 想要"开箱即用最强 CLI"的人 |
| **OpenCode** | 开放、跨厂商、有完整 Plugin 体系 | 想要"开源 MIT + 跨厂商 + 可扩展"的人 |
| **Pi Agent** | 极简、骨架式、易于学习 | 想要"理解 Agent 核心"或"做自己的 Agent"的人 |
| **DeerFlow** | Harness 思路、LangGraph 编排、研究类长任务 | 想要"Super Agent Harness"做研究类工作的人 |
| **OpenClaw** | 多通道、聊天机器人、复杂插件 | 想要"跨平台聊天机器人"的人 |

## 15.8　值得借鉴的设计

- **Pi 的契约纪律**（"must not throw"）：让循环保持简单
- **OpenCode 的 4 源工具发现**（内置/文件/Plugin/MCP）：最完整的扩展性
- **DeerFlow 的 Reducer 模式**（`merge_artifacts` / `merge_viewed_images`）：优雅的多源状态合并
- **OpenClaw 的 13 个生命周期钩子**：完整的可观测性 + 可扩展性
- **Claude Code 的 4 级渐进压缩**：最精细的"先轻后重"策略
- **Pi 的可逆树状摘要**：把"存储"和"视图"分离的优雅
- **OpenCode 的 mtime 缓存 + 物化聚合**：SQLite 后端的优化典范
- **DeerFlow 的 DanglingToolCallMiddleware**：对中断场景的容错
- **OpenClaw 的 15 个 overflow 正则**：跨 provider 错误识别的工程化

## 15.9　觉得别扭的地方

- **Claude Code 的 1700 行循环**：复杂度太高，新人难以上手
- **Pi 故意不实现 Sub-agent**：可能对很多场景不够用
- **DeerFlow 依赖 LangGraph**：被图框架的复杂度绑架
- **OpenClaw 的 JSON5 + 文件锁**：在分布式场景下会失效
- **OpenCode 的 Effect 框架**：学习曲线陡，新人需要先学 Effect

## 15.10　如果只能推荐一个

- **想学 Agent 原理** → **Pi Agent**（骨架最干净）
- **想要马上能用的 CLI** → **Claude Code**（功能最全）或 **OpenCode**（开源替代）
- **想研究 LangGraph Harness** → **DeerFlow**
- **想搭多通道机器人** → **OpenClaw**
- **想从零做一个** → **先模仿 Pi，再加 OpenCode 的 4 源工具，最后抄 DeerFlow 的中间件链**

---

## 15.11　关键收获（一句话总结）

> 5 个项目独立演化，却收敛在**"Provider 抽象 + 事件流循环 + 自描述工具 + 三级权限 + 渐进压缩 + 两层状态 + 长期记忆"** 这套九大模块上。差异只在"复杂性放在循环里还是外推到协作者"——综合体路线（Claude Code）和最小化路线（Pi Agent）都"能 work"，中间路线（OpenCode / DeerFlow）更值得借鉴。

> "为什么 5 个不同的团队、5 套不同的语言、5 种不同的设计哲学，最终都长出了几乎一样的骨架？"——因为 Agent 系统的形态由"模型 I/O 是双工的""工具的 schema 即协议""失败必须编码进数据""上下文是稀缺资源"这些**硬约束**决定，不是设计选择。

### 15.12　从模仿 Pi 开始——会遇到的 5 个真实挑战

15.1 给的"模仿 Pi 的最小化骨架"是简化版——实际落地时会撞到 5 个挑战：

**挑战 1：流式响应 + 工具执行的协调**  
Pi 的 `EventStream` 把"流式"和"执行"分开，但**实际写起来**你需要在 3 个地方管状态：  
- 流式事件处理（`MessageUpdate`）  
- 工具执行队列（`executeToolCalls`）  
- 上下文更新（`messages.push`）  
  
**对策**：用"单向数据流"模式——所有状态变更通过 reducer，事件流是输入，context 是输出。参考 React/Redux 的设计。

**挑战 2：6 个回调的"must not throw"契约**  
"must not throw"说起来简单，**写起来新人会忘**——他们习惯性地在回调里 `throw new Error()`。  
**对策**：  
- 用 `ts-pattern` 或 `match` 强制每个分支 return  
- ESLint 规则禁止 `throw` 在 `pi-agent-core` 目录  
- 单元测试每个回调都跑"故意 throw"的反例，验证它返回 error 事件

**挑战 3：会话树的"修改 = 插入"语义反直觉**  
新人会想"删掉某条消息"——但 Pi 的语义是"插入新 Entry 标记删除"。  
**对策**：  
- 文档明确：每种"修改"操作对应插入哪种 Entry  
- 提供 `session.redactMessage(id, reason)` 这种语义化 API 而不是暴露原始 Entry 树  
- 让 API 名字"暗示语义"：`archiveEntry` 不是 `addEntry({ type: 'archived' })`

**挑战 4：可逆压缩的"移动 Leaf"语义**  
`session.moveTo(entryId)` 是"回溯"操作，但**多窗口 UI** 经常会忘记同步所有窗口的 Leaf。  
**对策**：  
- 单一 session 在 UI 里只能开一个窗口（强制）  
- 或者引入 `sessionObserver` 模式，Leaf 变更时通知所有订阅者  
- Pi 选择前者——更简单

**挑战 5：测试"循环"本身**  
循环是最难测的——它依赖 LLM、流式响应、工具执行。  
**对策**：  
- **不要**测 LLM 输出——那靠 eval  
- **只**测循环骨架：mock 6 个回调，断言调用顺序  
- "黄金场景测试"：给 3-5 个典型输入，断言循环在 N 步后达到预期状态

### 15.13　Provider 抽象选 Vercel AI SDK 还是自实现？

15.2 给了"用 Vercel AI SDK 或 LangChain"的建议，但**实际选型**取决于 4 个因素：

| 因素 | Vercel AI SDK | 自实现（Pi 路线） | LangChain |
|------|---------------|-------------------|-----------|
| **开发时间** | 1 周接入 20+ provider | 2-3 个月搭框架 | 2 周接入 10+ provider |
| **长期控制** | 低（被 SDK 锁） | 高（自己掌握） | 低 |
| **特殊功能支持** | 一般（被 SDK API 限制） | 强（完全自定义） | 强（Python 生态） |
| **社区贡献** | 活跃 | 自己承担 | 活跃 |
| **学习曲线** | 中 | 高 | 中 |
| **总成本（年）** | 中 | 高（前期）/ 低（后期） | 中 |

**推荐**：

- **第 1 版 / MVP / 内部工具** → Vercel AI SDK（最快出活儿）  
- **长期旗舰产品 / 教学 / 框架** → 自实现（一次投入，长期受益）  
- **Python 生态** → LangChain（没得选）

**关键判断**：

- 你的产品**会被 SDK 升级绑架**吗？是 → 自实现
- 你的产品**需要 prompt cache / extended thinking 等特殊功能**吗？是 → 自实现
- 你的产品**会被多个 SDK 限制锁死**吗？是 → 自实现

### 15.14　上下文压缩的"从简到繁"具体步骤

15.3 给的"加上下文压缩"是简化版——实际工程上分 5 步走：

```text
Step 1（0 成本）: 工具结果截断
  工具返回 > N tokens → 自动截断 + 标记 truncated
  实现成本：1 天
  
Step 2（0 成本）: 图片替换
  内联图片 → 描述文本
  实现成本：半天
  
Step 3（LLM 调用）: 简单摘要
  context > 阈值 → 调 LLM 生成摘要替换旧消息
  实现成本：2-3 天
  
Step 4（LLM 调用）: 结构化摘要
  按模板生成（目标/约束/进度/决策/下一步/关键上下文）
  实现成本：3-5 天
  
Step 5（可选）: 可逆压缩
  插入 CompactionEntry，原始历史保留
  实现成本：1-2 周
```

**关键判断**：

- 你的产品**长任务**吗（> 100 轮）？  
  不是 → Step 3 够用  
  是 → Step 4  
  还要"回看" → Step 5

- 你的产品**对话密度**大吗（每轮很多工具调用）？  
  大 → Step 1 + Step 2 必做  
  小 → Step 3 起步

**Pi 的可逆压缩（Step 5）值得抄吗**：  
**值得**——如果你的产品是"长任务 + 用户会试错 + 需要回溯"  
**不值得**——如果你的产品是"短任务 + 线性流"（短任务不需要可逆）

### 15.15　权限系统的 4 个最小可用特性

15.4 给了"三级 + 通配符 + 三级规则合并"的建议——但**最小可用版本**只要 4 个特性：

1. **`allow` / `deny` 二选一**（不要 `ask`）—— MVP 阶段不弹窗
2. **glob 模式匹配**（`*` / `?`）—— 不需要正则
3. **单层规则列表**（不分 Config / Agent / Session）—— 后期再分层
4. **`deny` 即不可见**（从 tools 列表移除，不是运行时拦截）—— 关键

**这个最小版本能 work 吗**：能。但有 2 个限制：

- 不能在 headless 环境跑（没有 `ask` 弹窗）  
- 没有"项目级 / 全局级"配置区分

**什么时候升级到完整版**（OpenCode 的三级 + 三层）：

- 有用户反馈"我需要分项目配置" → 加 Config / Agent / Session 分层
- 有用户反馈"我需要确认敏感操作" → 加 `ask` + UI 弹窗

**反模式**：

- **不要**一开始就用 OpenCode 的完整规则系统——新人懵，先用 4 个特性
- **不要**把"按用户分组"加进 v1——增加 5x 实现复杂度

### 15.16　何时才需要"上 Sub-agent"

15.5 说"不要一上来就做 Sub-agent"——但**什么时候该做**？看 5 个信号：

**信号 1：单 Agent 跑超过 200 轮还没完成任务**  
- 触发：用户反馈"我让它跑半天没结果"
- 对策：拆 Sub-agent，**每个 Sub-agent 限制 30-50 轮**

**信号 2：单 Agent 上下文反复触发压缩**  
- 触发：每 30 轮压缩一次
- 对策：拆 Sub-agent，**长任务隔离到 Sub-agent 上下文**

**信号 3：用户明确"我希望并发研究 X 和 Y"**  
- 触发：用户多次说"能不能同时做这两个"
- 对策：加 `parallel` Sub-agent 调度

**信号 4：工具调用密集但结果只有摘要**  
- 触发：模型调 20 次工具但最终只要"是 / 否"
- 对策：把"调 20 次工具"挪到 Sub-agent，父 Agent 只看结果

**信号 5：项目阶段进入"做产品"**  
- 触发：从 MVP 到 v1.0 之后
- 对策：完整的 Sub-agent 编排（taskBudget / 上下文限额 / 嵌套深度限制）

**反模式**：

- 不要"为了用而用"——如果单 Agent 30 轮能搞定，**就别上 Sub-agent**
- 不要"无限嵌套"——限制在 2-3 层
- 不要"和工具调用混着来"——Sub-agent 触发**只能**通过 `task` 工具，不要直接调用

### 15.17　5 个项目作为"模板"的适用场景

| 项目 | 作为模板 | 不作为模板 |
|------|----------|------------|
| **Claude Code** | 旗舰产品 / 多错误恢复 / 4 级压缩 | 不作为可扩展框架 / 不作为教学 |
| **OpenCode** | 多厂商支持 / 4 源工具发现 / Plugin 体系 | 不作为最小骨架（太大） |
| **Pi Agent** | 教学 / 最小骨架 / 自己做 Agent | 不作为生产级产品（缺很多） |
| **DeerFlow** | 研究类 Harness / LangGraph 编排 | 不作为 CLI / 不作为教学 |
| **OpenClaw** | 多通道机器人 / 插件系统 | 不作为通用 Agent（太复杂） |

**做选型**：先看你的产品在哪个场景，再选对应项目作为模板。

**反模式**：**不要**试图"5 个项目都参考"——5 个项目哲学不同，混用会自相矛盾。

---

## 15.18　参考链接：已写完的 5 个项目解析

- **Claude Code**：[`/project/claude-code-annotated-main`](/project/claude-code-annotated-main)（28 章 + 3 附录）
- **OpenCode**：[`/project/opencode-book-main`](/project/opencode-book-main)（22 章 + 3 附录）
- **Pi Agent Harness**：[`/project/pi-main`](/project/pi-main)（17 章 + 序言）
- **DeerFlow 2.0**：[`/project/deerflow-book-main`](/project/deerflow-book-main)（23 章 + 3 附录）
- **OpenClaw**：[`/project/openclaw-analysis-main`](/project/openclaw-analysis-main)（32 章 + 3 附录）

## 15.13　参考链接：5 个项目的 GitHub

- Claude Code: [github.com/anthropics/claude-code](https://github.com/anthropics/claude-code)
- OpenCode: [github.com/anomalyco/opencode](https://github.com/anomalyco/opencode)
- Pi Agent: [github.com/kuwii/pi-agent-from-source](https://github.com/kuwii/pi-agent-from-source)
- DeerFlow: [github.com/bytedance/deerflow](https://github.com/bytedance/deerflow)
- OpenClaw: 开源多通道 AI Agent 平台

## 15.14　参考链接：模型元数据

- [models.dev](https://models.dev)：5 个项目中的 4 个都从它拉取模型元数据

## 15.15　下一章：同构深度对比

本对比板的最后两章（ch14 共性原理 + ch15 实践指导）是"宽而浅"——9 模块 × 5 项目的速查表 + 1 张决策树。**Phase 2 完成后**才有可能做的"窄而深"是 ch16 [Phase 2 完成后的同构深度——4 套架构的 8 个对比视角](/project/agent-system-patterns-main/16-isomorphism-deep)：对 pi-main / opencode / openclaw / deerflow 4 套深度补图后的实现做 8 个新角度的同构对比（核心循环 / 工具抽象 / 持久化 / MCP / RPC / TUI / 配置合并 / 5 个 mermaid 陷阱）。

如果你已经读完前面 15 章，**强烈建议接着读 ch16**——它会把你从"知道有 5 个项目"升级到"看懂 5 个项目的代码同构与差异"，这才是真正能迁移到你自己项目的洞察。
