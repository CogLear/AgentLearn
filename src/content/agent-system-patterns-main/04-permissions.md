# 第 4 章　权限与审批

> **本部分**：第二部分：九大模块
> **来源**：综合对比（基于已写完的 5 个项目）
> **覆盖项目**：Claude Code v2.1.88 · OpenCode v1.2.27 · Pi Agent v0.83.0 · DeerFlow 2.0 · OpenClaw
> **阅读时间**：约 6 分钟
> **上一章**：[第 3 章　工具系统](/project/agent-system-patterns-main/03-tools)
> **下一章**：[第 5 章　上下文压缩](/project/agent-system-patterns-main/05-compression)

> 三级动作、四种实现、一个通配符语义——权限模型是最容易被"各家都有"误导的模块

### 4.1　三级动作：allow / deny / ask

5 个项目中 4 个（Claude Code / OpenCode / Pi / OpenClaw）使用同一组核心动作：

| 动作 | 含义 | 触发场景 |
|------|------|----------|
| **allow** | 静默放行 | 大多数常用工具（read / grep / ...） |
| **deny** | 工具从模型可见列表中消失 | 危险工具（write / bash）默认对 explore 子 Agent 禁用 |
| **ask** | 保留可见性但弹窗确认 | 敏感操作（git push、rm -rf、...） |

DeerFlow 的实现更"中间件化"——通过 LangChain Middleware 链而非显式三级。

### 4.2　三级规则合并

OpenCode 的实现是 5 个项目里**最纯粹的规则系统**：

```typescript
// opencode permission/evaluate.ts
function evaluate(permission, pattern, ...rulesets) {
  const rules = rulesets.flat()
  return rules.findLast(rule => match(permission, rule.permission) && match(pattern, rule.pattern))
       ?? { action: "ask", permission, pattern: "*" }
}
```

**关键设计**：
- 多个 ruleset 通过 `flat()` 拼接为一个数组
- `findLast` 从末尾向前搜索 → **后传入的优先级更高**
- 调用方按 `Config → Agent → Session` 顺序传入 → Session 级（最具体）优先于 Config 级（最通用）
- 默认是 `ask`（拒绝沉默）

Wildcard 匹配支持 `*` 和 `?`，还支持"以 ` *` 结尾时尾部可选"（`ls *` 也匹配 `ls`）。Windows 上用大小写不敏感标志。

把 OpenCode 的 `evaluate()` 流程画出来，"后传入优先级更高"如何工作就清晰了：

```mermaid
flowchart TB
    Call["evaluate(permission, pattern, ...rulesets)"]
    Flat["rulesets.flat()<br/>拼接为单一数组"]
    Order["按传入顺序排列:<br/>Config → Agent → Session"]
    Loop["findLast 遍历<br/>(从末尾向前)"]
    Match{"当前 rule 匹配<br/>permission + pattern?"}
    Yes[采纳该 rule 的 action]
    No[继续向前找]
    Default["fallback: action = 'ask'"]

    Call --> Flat
    Flat --> Order
    Order --> Loop
    Loop --> Match
    Match -->|是| Yes
    Match -->|否| No
    No -->|"已遍历完"| Default
    No -->|"还有 rule"| Loop

    style Call fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    style Flat fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style Order fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style Loop fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    style Match fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    style Yes fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    style No fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    style Default fill:#fadcdc,stroke:#a83838,color:#5e1f1f
```

**调用顺序决定优先级**：

```text
调用方：evaluate("bash", "ls *", config, agent, session)
                            ^^^^^^  ^^^^^  ^^^^^^^
                            通用    角色   具体

flat() 之后：[config_rule, agent_rule, session_rule, ...]

findLast 从末尾向前：
  session_rule 匹配？→ 是 → 采纳
  agent_rule 匹配？  → 跳过
  config_rule 匹配？ → 跳过

结果：Session 级胜出（"最具体的规则胜出"）
```

**3 个关键设计**：

- **`flat()` 拼接**——多个 ruleset 合并为一个数组，无层级
- **`findLast` 反向**——后传入优先级更高，符合"局部覆盖全局"直觉
- **fallback = ask**——拒绝沉默，没匹配就问用户

### 4.3　"先拒绝再白名单"模式

OpenCode 的 `explore` Agent 用这个模式天然兼容未来新增工具：

```typescript
explore: {
  permission: Permission.merge(
    defaults,
    Permission.fromConfig({
      "*": "deny",        // 先禁止一切
      grep: "allow",      // 再逐一开放只读工具
      glob: "allow",
      list: "allow",
      bash: "allow",
      // ... 注意 write/edit 不在白名单中
    }),
    user,
  ),
}
```

**意义**：即使系统未来新增了 `delete` 工具，explore 也不会意外获得删除权限——白名单比黑名单更安全。

### 4.4　共同的设计要点

1. **"deny 即不可见"**：被 deny 的工具从 LLM 的 tools 列表里消失，模型根本不知道有这工具。这比"deny 后模型看到拒绝错误"更安全。
2. **"always" 选项**：用户可选"本次允许 / 总是允许 / 拒绝"——3/5 实现（OpenCode / OpenClaw / Pi）。"总是允许"被持久化到 `approved` 规则集。
3. **子 Agent 权限继承**：子 Agent 默认继承父 Agent 的权限，可被收紧（OpenCode 的 Session 级规则）。DeerFlow 的 Sub-agent 通过不同的 `permission` 字段隔离。
4. **doom loop 检测**：3 个项目（OpenCode / Claude Code / Pi）都检测"连续 N 次完全相同的工具调用"——这是模型卡死或被 prompt injection 攻击的早期信号。

### 4.5　实战陷阱：权限系统最常踩的 5 个坑

权限系统是"看起来很简单、实际上每条规则都有反直觉的边角"。下面是 5 个项目里**真实出现过**的问题：

1. **deny 工具不"消失"，等于没 deny**  
   最常见的错误：把工具的 `deny` 实现为"运行时拦截"，模型仍然在 `tools` 列表里看到这个工具。模型可能继续生成调用，框架运行时再拒绝——这就把"信息泄露"的渠道**一直开着**。  
   正确做法（OpenCode / Claude Code / Pi / OpenClaw 都做对了）：deny 的工具在**生成 tools 列表时**就剔除掉，模型根本不知道它存在。

2. **`ask` 弹窗在 headless 环境 = 死锁**  
   4 个项目的"ask"实现都是同步等待用户输入。在 CI / 自动化测试 / Agent 嵌套调用场景下，UI 没有人类，弹窗永远等不到回应。  
   OpenCode 的对策：`Permission.ask()` 在非 TTY 环境自动降级为"deny + 报错"；Claude Code 走"`--yes` / `--dangerously-skip-permissions`"显式开关。  
   **工程教训**：权限系统必须显式区分"交互模式"和"批处理模式"，不能假设永远有终端。

3. **通配符的贪婪陷阱**  
   `*` 在不同实现里行为不同：
   - OpenCode 的 `match(pattern, rule.pattern)`：`*` 匹配"任意字符序列（包括 `/`）"，`?` 匹配"任意单字符（不包括 `/`）"
   - Claude Code 的 glob 走 minimatch：`*.ts` **不**匹配嵌套目录里的 `.ts`
   - Pi 的 `beforeToolCall` 钩子：用 `picomatch` 库，行为类似 minimatch
   
   跨项目迁移规则时，**先写 3 个测试 case 确认语义**——`/foo/bar` 匹不匹配 `/*/bar` 在不同实现下结论可能相反。

4. **规则合并顺序与"局部覆盖全局"**  
   OpenCode 的 `findLast` 是"后传入优先级更高"，对应"Config → Agent → Session"的"局部覆盖全局"直觉。  
   但 Claude Code 早期版本曾用"先匹配先生效"，导致 Session 级白名单无法覆盖 Agent 级 deny。  
   **设计纪律**：永远以"最具体的规则胜出"为原则，**不要用"配置数组顺序"暗示优先级**——把优先级编码进规则的"层"或"作用域"字段。

5. **doom loop 阈值的"误报 vs 漏报"**  
   阈值太低（N=2）→ 正常的多步操作被误判为卡死，强制打断。  
   阈值太高（N=10）→ 真正的 prompt injection 有充足时间完成攻击。  
   5 个项目的取值在 3-5 之间：OpenCode 默认 3、Claude Code 默认 3、Pi 默认 3。  
   配套要做"相似度判定"——`exact match` 太严，`hash match` 太松，实际项目都用"标准化参数的 Jaccard 相似度 ≥ 0.9"。

### 4.6　源码定位：5 个项目的权限实现在哪里

| 项目 | 核心文件 | 关键函数 / 类型 |
|------|----------|-----------------|
| **Claude Code** | `src/permissions.ts` + `src/utils/permissions/ruleMatcher.ts` | `evaluateRule()` / `RulePermissionDecision` |
| **OpenCode** | `packages/opencode/src/permission/evaluate.ts` + `permission/rules.ts` | `evaluate()` / `Permission.merge()` / `Permission.fromConfig()` |
| **Pi Agent** | `packages/coding-agent/src/core/agents/built-in.ts` + `pi-agent-core/src/tools/tool.ts` | `beforeToolCall` 钩子 / `canUseTool` 回调 |
| **DeerFlow** | `src/agents/middleware/permissions.py` + `src/agents/config/permission.py` | `PermissionMiddleware` / Pydantic `PermissionRule` |
| **OpenClaw** | `packages/infra/src/security/exec.ts` + `runExec` 三参 | `execHost` / `execSecurity` / `execAsk` |

**快速读法建议**：
- 想看"deny 即不可见"怎么实现 → 读 OpenCode 的 `permission/registry.ts`，找 `filterToolsByPermission()`
- 想看"ask 弹窗怎么降级" → 读 OpenCode 的 `permission/ask.ts`，找 `TTY.check()` 分支
- 想看"doom loop 检测" → 读 Pi 的 `pi-ai/src/utils/dedupe.ts` 或 OpenCode 的 `processor.ts` 的 `doomLoop` 字段

### 4.7　决策记录：为什么这 5 个项目最终都选了"三级 + 通配符"

把"权限动作"分成 `allow / deny / ask` 是 5 个项目里 4 个的共同选择（DeerFlow 走中间件抽象）。这个选择背后有 3 个不可见的权衡：

1. **不选"二级"（allow / deny）**—— 缺 `ask` 等于"用户失去敏感操作的最高决定权"，`bash` 工具将无法安全使用
2. **不选"四级"（allow / deny / ask / always）**—— `always`（"总是允许"）实际是 `ask` 的快捷方式，加一级会让 UI 复杂度上升而收益有限
3. **不选"规则链 / DSL"**—— `if condition then ...` 看似灵活，实际带来"规则顺序""循环依赖""难以静态分析"三个新问题

**Wildcard 选择**：3 个项目（OpenCode / Pi / OpenClaw）用 glob 风格，1 个（Claude Code）用 minimatch，1 个（DeerFlow）用 Python 风格 fnmatch。glob 在 TS 生态里最常见，所以"新写一个 Agent 选 glob"是阻力最小的路径。

**DeerFlow 为什么是异类**：因为 LangGraph Middleware 的设计哲学是"用统一的 before/after 钩子表达一切"，权限只是其中一种 middleware。如果你的项目已经有 Middleware 抽象，沿用这个路线；否则照搬 OpenCode 的"三级 + 通配符"是阻力最小的方案。

---

**上一章**：[第 3 章　工具系统](/project/agent-system-patterns-main/03-tools)
**下一章**：[第 5 章　上下文压缩](/project/agent-system-patterns-main/05-compression)
