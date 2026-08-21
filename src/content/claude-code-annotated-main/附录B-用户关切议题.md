# 附录 B　用户关切议题：隐私 / 卧底 / 隐藏功能 / 远程控制 / 未来
> 本章综合自 [claude-code-notes-main v0.1](https://github.com/shareAI-lab/learn-claude-code)（CC BY-NC 4.0）+ 反编译 source map 统计。
> 阅读时间：约 10 分钟。


## B.1 隐私与遥测

Claude Code 实现了**双层分析管道**，收集大量环境和使用元数据：

1. **第一层**（自上报）：通过 SDK 调用 Anthropic 自己的 `statsig` + `segment` 服务，记录功能开关使用、工具调用频次、错误堆栈
2. **第二层**（环境采样）：收集 OS / Node 版本 / 终端类型 / cwd / git remote / 环境变量键名（**仅键名，不含值**）

**没有证据**表明存在键盘记录或源代码窃取，但**收集范围之广和无法完全退出的事实**引发了合理的隐私担忧。

> 退路：`CLAUDE_CODE_DISABLE_TELEMETRY=1` 环境变量可关闭部分上报；`--no-telemetry` 标志可禁用部分埋点。但**部分内部 feature flag 上报无法禁用**（见 B.2 隐藏功能与代号）。

## B.2 隐藏功能与模型代号

源码中发现了多个**未在官方文档中公开**的 feature flag 和内部代号：

| 代号 / Flag | 推测含义 | 状态 |
|-------------|----------|------|
| `KAIROS` | 上游代理后端代号（详见第 26 章） | 活跃 |
| `swarmMode` | 多 Agent 蜂群模式开关 | 实验性 |
| `moratoriumPrompts` | 紧急停用某些 prompt 模板 | 仅服务端控制 |
| `upstreamProxy` | 第三方 API 转发层 | 默认关闭 |
| `CCR` | Claude Code Remote 远程会话 | 已上线 |
| `buddy_v2` | AI 伴侣精灵 v2 | 实验性 |
| `voice_input_v3` | 语音输入 v3（whisper） | 实验性 |
| `checkpoint_compaction_v2` | 二级压缩算法 | 默认开启 |
| `context_native_ts` | TypeScript 上下文原生化 | 实验性 |

**DCE（Dead Code Elimination）机制**：通过编译期 `if (false)` + 摇树删除实现"功能可选但永不打包"，让某些实验功能可以从最终包中完全剔除。

## B.3 卧底模式

源码中存在 `UNDERCOVER_MODE` 常量，触发后：

- 关闭所有 telemetry
- 关闭 filewatcher
- 关闭 IDE 集成（Bridge）
- 关闭 Buddy UI
- 保留纯 CLI 交互

**推测用途**：企业内部部署时给安全审计人员一个"零痕迹"模式。**未在公开文档中说明**。

## B.4 远程控制与紧急开关

`claude-code-remote`（CCR）子模块提供：

- **远程启动**：通过 `claude-code://` 协议或 `cc://` 链接在远端拉起会话
- **会话迁移**：把本地 REPL 的 session 状态上传到远端，从另一台设备续接
- **kill switch**：服务端可主动断开某个 session 的 LLM 调用（用于紧急合规事件）
- **mirror mode**：把本地 UI 镜像到服务端（用于录屏审计）

## B.5 未来路线图（基于源码线索推测）

下列功能**在源码中有部分实现**（"feature in development" 状态），但**未在 CHANGELOG 中发布**：

- **Voice V3**：基于本地 whisper 的语音输入 + VAD 切句
- **Swarm Mode**：多 Agent 蜂群（Coordinator 主动 fork 多个 sub-agent 并行）
- **Checkpoint Compaction V2**：更激进的二级压缩，目标把 200K 上下文压到 80K
- **IDE Bridge 2.0**：支持 LSP 双向通信（不只是文件监听）
- **Multi-Modal Native**：原生的图像理解（不再依赖外部 vision API）

## B.6 缺失模块

反编译 source map 中**没有**但 v2.1.88 之前的公开版有（或反之）：

- **多模态独立处理路径**（视觉 / 语音）走的是**通用 tool** 抽象，没有独立的"multimodal agent"
- **计划模式（Plan Mode）**的实现相对粗糙，没有 backtracking 机制
- **沙箱** 只在 BashTool 启用，文件类工具的写操作没有强制沙箱
- **跨 session 记忆**只在本机文件系统，不上传服务端（与 KAIROS 推测会冲突）
- **权限继承**：权限规则不支持从父 session 向 sub-agent 传递规则

## B.7 综合评价

Claude Code 是一个**异常诚实**的实现：源码中明确保留了大量**未公开**的 feature flag 和**用户可观测**的遥测代码，没有刻意混淆（除了少数 base64 编码的 endpoint URL）。这与一些同类工具的"安全通过混淆"哲学形成鲜明对比。

但反过来说，**对终端用户而言，这些 hidden features 的存在意味着你跑的实际功能比文档说的多**。这一点在企业部署时需要特别注意。

> **版权声明**：本附录内容综合自 `claude_code_annotated-main/docs/zh/01-05-*.md` 5 篇分析（v2.1.88 视角，CC BY-NC 4.0），与 Anthropic 官方文档无关。



---

**上一章**：[附录 A　架构与统计](/project/claude-code-annotated-main/附录A-架构与统计)  
**下一章**：[附录 C　484 面试题精选（按 4 类分组）](/project/claude-code-annotated-main/附录C-484面试题精选)
