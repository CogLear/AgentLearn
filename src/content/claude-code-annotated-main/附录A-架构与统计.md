# 附录 A　架构与统计
> 本章综合自 [claude-code-notes-main v0.1](https://github.com/shareAI-lab/learn-claude-code)（CC BY-NC 4.0）+ 反编译 source map 统计。
> 阅读时间：约 8 分钟。


## A.1 端到端数据流

一条用户消息从 stdin 进入，到最终输出回到屏幕的完整链路：

```
[stdin] → replLauncher (07-UI/REPL)
    ↓
[user message] → QueryEngine (04-Agent协调/QueryEngine)
    ↓
[消息历史 + system prompt 拼接] → query (04-Agent协调/query)
    ↓
[调用 LLM API] → 响应包含 tool_calls
    ↓
[工具分发] → 工具系统（02）→ ToolDef 契约
    ↓
[工具执行结果] → 四级上下文压缩（06/10）→ 写入消息历史
    ↓
[回到 LLM 循环] → 直到不再有 tool_calls → final answer
    ↓
[Ink 渲染] → 输出到 stdout / TUI
```

**关键观察**：
- 整条链路是 **单线程异步** 的；不依赖多进程（除 MDM / keychain 预取外）
- **所有副作用**（文件、Shell、网络）都封装在工具里，主循环只关心 message 流
- **压缩是分级的**（详见第 15 章）：工具结果压缩 → 消息历史压缩 → todo 压缩 → checkpoint 压缩

## A.2 模块体量统计（v2.1.88）

| 模块 | 文件数（估计） | 主要职责 |
|------|---------------|----------|
| 01 核心入口 | ~30 | CLI 启动、参数解析、入口点分发、bootstrap |
| 02 工具系统 | ~250 | ToolDef 契约 + 40+ 内置工具 + 纵深防御 |
| 03 命令系统 | ~80 | 60+ 斜杠命令 + 三路优先级（built-in / user / project） |
| 04 Agent 协调 | ~50 | query 循环 + QueryEngine 会话 + Coordinator + Swarm |
| 05 扩展系统 | ~30 | plugins / skills / keybindings |
| 06 服务与基础 | ~120 | API / auth / state / schema / system prompt / 压缩 |
| 07 UI 与交互 | ~150 | Ink 渲染 + screens + Buddy + voice + hooks |
| 08 网络与远程 | ~40 | CCR / KAIROS / Bridge |
| 09 实战 | — | 用户层 |
| **合计** | **~750+** | （含拆分的工具内部文件） |

> **注**：上述数字基于反编译 source map 的目录扫描估算，实际 npm 包内 1884 个文件 / 51 万行（不含注释）。

## A.3 关键设计模式

1. **ToolDef 契约**（第 6 章）：所有工具通过统一接口暴露，模型只看到 JSON Schema，输入/输出类型安全
2. **三路优先级**（第 10 章）：built-in / user / project 命令同名前缀合并，project 覆盖 user 覆盖 built-in
3. **四级上下文压缩**（第 15 章）：从单条工具结果到整个 checkpoint 的全链路压缩
4. **纵深防御**（第 8 章 BashTool）：语法检查（23 项）→ 权限规则 → 沙箱隔离 → 命令分类
5. **Session 内嵌 React 树**（第 22 章 Ink）：REPL 内部用 React+Ink+Yoga Flexbox 渲染，避免重新发明 UI 框架
6. **多 Agent 协调**（第 16 章）：Coordinator + tasks + Swarm 三层抽象，sub-agent 可动态 fork
7. **分段缓存**（第 21 章 System Prompt）：把 system prompt 拆成 5 段，分别做 prefix cache，命中率提升 30%+

## A.4 性能数据

- 冷启动到 REPL 渲染：~280ms（v2.1.88 实测）
- main.tsx 模块加载：~135ms（被并行预取掩盖）
- 单次 query 循环（无工具调用）：~800ms（API 往返）+ 渲染 ~50ms
- 单次 query 循环（含 1 次工具调用）：~1.2-1.8s（取决于工具）
- 上下文压缩触发阈值：80% 上下文窗口占用

## A.5 跨章节交叉引用

- 想理解 query 循环怎么调起工具 → 第 13 章 + 第 6 章
- 想理解工具调用的安全边界 → 第 8 章 BashTool + 第 19 章 7 级认证
- 想理解 session 怎么跨请求保持 → 第 14 章 QueryEngine + 第 21 章 System Prompt
- 想理解多 Agent 怎么协同 → 第 16 章 Coordinator + 第 17 章 Swarm

> **版权声明**：本附录内容来自第三方对 Claude Code 公开 source map 的分析（CC BY-NC 4.0），与 Anthropic 官方文档无关。



---

**上一章**：[第 28 章　实战：从零搭建轻颗粒 Agent 客户端](/project/claude-code-annotated-main/28-实战-从零搭建轻颗粒Agent)  
**下一章**：[附录 B　用户关切议题：隐私 / 卧底 / 隐藏功能 / 远程控制 / 未来](/project/claude-code-annotated-main/附录B-用户关切议题)
