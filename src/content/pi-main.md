# Pi Agent Harness · Provider-agnostic Agent Runtime

> 自托管的 AI 编码 agent，从 provider 到终端 UI 全栈开源。
> Pi 把自己做成「一个不绑定任何 provider / 任何 UI 的 agent 内核」，
> 9 个 npm 包 + 1 个 Python 包，分层堆叠成完整 CLI。

## 是什么

Pi 是 badlogic（libGDX 作者 Mario Zechner）个人主导的 agent harness 框架，
定位是「我不关心你用哪家模型，我也不关心你用 IDE 还是 TUI」：

- **Provider 抽象**让 Claude / OpenAI / Gemini / 任意兼容 OpenAI API 的服务都通过同一套 interface 接入。
- **TUI 与 agent runtime 解耦**：可以单独把 `coding-agent` 包嵌进自己的桌面应用。
- **三层扩展**：Tool（最轻）→ Skill（带提示的复合工具）→ Extension（运行时加载的包）。

## 架构一览

```
┌────────────────────────────────────────┐
│ TUI / CLI / 第三方宿主                   │
├────────────────────────────────────────┤
│  coding-agent (REPL + agent loop)       │
├────────────────────────────────────────┤
│  agent  │  tools  │  skills  │ extensions│
├────────────────────────────────────────┤
│  provider (model-agnostic adapter)      │
├────────────────────────────────────────┤
│  ai / anthropic / openai / gemini / ... │
└────────────────────────────────────────┘
        │
        ▼
   pi-agent-py (Python runtime, 同样的 API)
```

## 核心包

| 包 | 职责 |
| --- | --- |
| `@mariozechner/pi-ai` | 极薄的 provider 接口 + 流式响应类型 |
| `@mariozechner/pi-agent` | 单一 agent 循环：消息 → tool → 回流 |
| `@mariozechner/pi-agent-core` | 与 UI 无关的 agent 核心，供其他前端嵌入 |
| `@mariozechner/pi-coding-agent` | 拼装 agent + tool registry + REPL |
| `@mariozechner/pi-tui` | 终端渲染、输入、streaming |
| `@mariozechner/pi-mcp` | MCP client 集成 |
| `@mariozechner/pi-sandbox` | 沙箱执行（OS-level + Docker + WASM 三选一） |
| `@mariozechner/pi-skills` | Skill 注册与发现 |
| `@mariozechner/pi-extensions` | Extension 注册与发现 |
| `pi-agent-py` | Python 镜像实现，复用同一套协议 |

## 关键能力

### 多 provider 抽象

```ts
// 极简形态
interface Provider {
  stream(req: Request): AsyncIterable<Delta>
  complete(req: Request): Promise<Response>
}
```

所有 provider 都实现这两个方法，agent 层只看到统一的 delta 流，
切换 provider 不需要改任何 agent 业务代码。

### 扩展机制（三层）

| 层 | 形态 | 加载时机 | 隔离 |
| --- | --- | --- | --- |
| **Tool** | 函数 + JSON Schema | REPL 启动 | 进程内 |
| **Skill** | 一个目录，含 `SKILL.md` + 工具组合 | 启动扫描 | 进程内 |
| **Extension** | 独立 npm 包，提供工具/事件 | 启动时 require | 独立 module 命名空间 |

### 三种沙箱方案

- **OS 级**：macOS sandbox-exec / Linux bubblewrap / Windows AppContainer
- **Docker**：把每个 tool 调用丢进一次性容器
- **WASM**：把 JS/TS 工具编译为 WASM 在 V8 isolate 跑

### 供应商中立 telemetry

所有遥测事件都先经过一道 `TelemetrySink` 抽象，平台方按需转发到
OpenTelemetry、Langfuse、自家后端，Pi 自己不收集任何东西。

### 客户端 / 服务端分离

agent runtime 与 TUI 通过 stdin/stdout + JSON 消息通信，
所以同一个 `coding-agent` 既能本地起，也能跑成远端 daemon。

### 供应链加固

- 依赖锁文件 + 完整性哈希
- 关键包提供 SLSA provenance
- 默认不 npm postinstall 钩子

## Agent 运行时

```python
# Python 端（pi-agent-py）API 与 TS 端一一对应
from pi_agent import Agent, Tool, tool

@tool
def read_file(path: str) -> str:
    """读取本地文件内容"""
    return open(path).read()

agent = Agent(
    provider="anthropic",
    model="claude-sonnet-4-5",
    tools=[read_file],
)

async for event in agent.run("把 src/api.go 里的 handle 函数加上超时"):
    print(event)
```

要点：

- **流式事件**：`text_delta` / `tool_call` / `tool_result` / `done` 四类。
- **取消语义**：传 `CancelToken`，所有 await 都能被打断。
- **上下文压缩**：内置 `compact(messages, target_tokens)`，
  策略和 Claude Code 类似但暴露出来便于测试。

## 模块地图

按 `pi-modules.html` 的 9 包 5 层依赖：

```
level 0  pi-ai           (provider interface)
level 1  agent-core      (无 UI 的 agent 核心)
level 2  tools / skills  (扩展机制)
level 3  coding-agent    (REPL 装配)
level 4  tui / mcp / sandbox / extensions
```

依赖方向严格自底向上，禁止反向 import；每个包都能独立发版。

## 源码地图

| 目录 | 职责 |
| --- | --- |
| `packages/ai/` | provider interface + 类型 + 流式 |
| `packages/agent/` | 单 agent 循环，Tool 注册 |
| `packages/agent-core/` | agent 与 UI 解耦的核心 |
| `packages/coding-agent/` | CLI / REPL 主程序，文件/搜索/编辑工具 |
| `packages/tui/` | Ink-based TUI 渲染 |
| `packages/mcp/` | MCP client |
| `packages/sandbox/` | 沙箱适配（OS / Docker / WASM） |
| `packages/skills/` | Skill 注册与发现 |
| `packages/extensions/` | Extension 注册与发现 |
| `pi-agent-py/` | Python 镜像实现 |

## TUI / CLI 入口

```bash
# 启动 REPL
pi

# 单次任务
pi -p "给 src/api.go 的 handle 函数加超时"

# 切换 provider
pi --provider openai --model gpt-5

# 列出可用 skill
pi skills list

# 启用 sandbox
pi --sandbox docker
```

## 评价 / 适用场景

**值得借鉴**：

- Provider 接口只暴露 `stream` + `complete` 两个方法，足够简单。
- 客户端 / 服务端用 stdin/stdout 解耦，让"远程 agent daemon"几乎免费得到。
- Skill 目录 = 提示 + 工具组合的物理形态，思路和 Claude Code 的 slash commands 一脉相承。

**别扭**：

- 个人主导项目，节奏快但 API 稳定性一般；做长期集成要锁定版本。
- 文档以 README + 一些 HTML 介绍页为主，没有像 Claude Code 那种专门的学习前端（直到你做了 AgentLearn 😄）。

**适用**：想自己写一个"不绑 provider / 不绑 UI"的 agent 内核，Pi 的分层方式是很干净的范本。

## 参考链接

- 项目主页：<https://github.com/badlogic/pi-mono>
- 本地仓库：`E:\learning\pi-main`
- 介绍页：`E:\learning\pi-main\pi-intro.html` / `pi-modules.html` / `pi-agent-py-intro.html` / `pi-agent-py-runtime.html`
- Claude Code 对照：见 [整合区 → Claude Code](/project/claude-code-annotated-main)
