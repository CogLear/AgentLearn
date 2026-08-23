export interface ProjectChapter {
  /** 章节 id：与文件名（不含 .md）和 URL 段一致 */
  id: string
}

export interface ProjectPart {
  name: string
  chapters: ProjectChapter[]
}

export interface ProjectMeta {
  /** url 段，必须与 src/content 下的文件位置一致 */
  slug: string
  /** 卡片/页面展示名 */
  name: string
  /** 一句话定位 */
  summary: string
  /** 用于首页 tag 过滤与卡片角标 */
  tags: string[]
  /** 原始仓库在用户本地的位置（仅显示） */
  sourcePath: string
  /** 可选：简要阅读时长（分钟） */
  readMinutes?: number
  /** 排序：数字小者靠前 */
  order: number
  /** 卡片/详情页头图描述（暂未启用图，保留字段） */
  hero?: string
  /**
   * 可选：章节型项目的分组。chapter id = src/content/<slug>/<id>.md 的文件名
   * （不含 .md）。这种项目渲染为 /project/<slug>/<id> 多页路由；
   * 不填则单文档项目，渲染为 /project/<slug> 单页。
   */
  parts?: ProjectPart[]
}

export const projects: ProjectMeta[] = [
  {
    slug: 'platform',
    name: '平台总览',
    summary:
      'AgentLearn 平台级总览。1 章说明 5 个 Agent 项目的对比学习区如何组织、3 条学习路径（应用 / 理解 / 研究）、~200 张 5 色 mermaid 图速查索引、4 个 sprint 节奏。从 0 速览这个平台。',
    tags: ['meta', 'platform', 'index', 'overview'],
    sourcePath: 'D:\\Desktop\\学习开发\\AgentLearn\\src\\content\\platform',
    readMinutes: 5,
    order: 0,
  },
  {
    slug: 'agent-system-patterns-main',
    name: 'Agent 系统模式',
    summary:
      '对 5 个开源 Agent 项目（Claude Code / OpenCode / Pi / DeerFlow / OpenClaw）的 9 大模块做横向对比——Provider 抽象、Agent 循环、工具系统、权限模型、上下文压缩、Session、长期记忆、Sub-Agent、存储后端——提炼共性原理与差异路线，解释"为什么 5 个不同团队收敛在同一套骨架"。',
    tags: [
      'comparison',
      'patterns',
      'agent-architecture',
      'module-design',
      'synthesis',
      'meta-analysis',
      'cross-project',
    ],
    sourcePath: 'D:\\Desktop\\学习开发\\AgentLearn\\src\\content\\agent-system-patterns-main',
    readMinutes: 40,
    order: 6,
    parts: [
      { name: '第一部分：基础', chapters: [
        { id: 'overview' },
      ]},
      { name: '第二部分：九大模块', chapters: [
        { id: '01-provider' },
        { id: '02-agent-loop' },
        { id: '03-tools' },
        { id: '04-permissions' },
        { id: '05-compression' },
        { id: '06-session' },
        { id: '07-memory' },
        { id: '08-subagent' },
        { id: '09-storage' },
      ]},
      { name: '第三部分：交叉主题', chapters: [
        { id: '10-sandbox' },
        { id: '11-error-recovery' },
        { id: '12-observability' },
        { id: '13-design-philosophy' },
      ]},
      { name: '第四部分：综合分析', chapters: [
        { id: '14-convergence' },
        { id: '15-practice' },
        { id: '16-isomorphism-deep' },
      ]},
    ],
  },
  {
    slug: 'opencode-book-main',
    name: 'OpenCode',
    summary:
      '22 章 + 3 附录的完整中文源码解析（v1.2.27）。Bun 运行时 + SolidJS TUI + Hono HTTP，100% 开源（MIT），Provider 无关的 Claude Code 替代品，4 大支柱：Agent / Session / 工具生态 / ACP 协议。',
    tags: [
      'open-source',
      'bun',
      'typescript',
      'solidjs',
      'opentui',
      'hono',
      'acp',
      'mcp',
      'provider-agnostic',
      'mit-license',
    ],
    sourcePath: 'E:\\learning\\AgentLearn\\_inbox\\opencode-book-main',
    readMinutes: 180,
    order: 4,
    parts: [
      { name: '第一部分：宏观认知', chapters: [
        { id: '01-overview' },
        { id: '02-repo-structure' },
        { id: '03-quick-start' },
      ]},
      { name: '第二部分：Agent 核心', chapters: [
        { id: '04-agent' },
        { id: '05-session' },
        { id: '06-compaction' },
      ]},
      { name: '第三部分：工具集', chapters: [
        { id: '07-file-tools' },
        { id: '08-exec-tools' },
        { id: '09-tool-registry' },
      ]},
      { name: '第四部分：Skills 系统', chapters: [
        { id: '10-skill-arch' },
        { id: '11-skill-custom' },
      ]},
      { name: '第五部分：ACP 协议', chapters: [
        { id: '12-acp-design' },
        { id: '13-acp-practice' },
      ]},
      { name: '第六部分：Server 与 Bus', chapters: [
        { id: '14-server' },
        { id: '15-bus' },
      ]},
      { name: '第七部分：高级功能', chapters: [
        { id: '16-worktree' },
        { id: '17-mcp' },
        { id: '18-provider' },
      ]},
      { name: '第八部分：界面与生态', chapters: [
        { id: '19-tui' },
        { id: '20-desktop-web' },
        { id: '21-plugin' },
      ]},
      { name: '第九部分：配置与生产化', chapters: [
        { id: '22-config-deploy' },
      ]},
      { name: '附录', chapters: [
        { id: 'appendix-a-reading-path' },
        { id: 'appendix-b-tool-reference' },
        { id: 'appendix-c-glossary' },
      ]},
    ],
  },
  {
    slug: 'openclaw-analysis-main',
    name: 'OpenClaw',
    summary:
      '36 份 OpenClaw 完整源码分析（基于 2,664 个 TS 文件 / 52 个核心模块 / 35 插件 / 52 AI 技能）。多通道 AI Agent 平台，覆盖 40+ 通信渠道、Agent / Channels / Plugins / Gateway 全栈。',
    tags: [
      'multi-channel',
      'agent-platform',
      'typescript',
      'bun-runtime',
      'monorepo',
      'discord',
      'telegram',
      'whatsapp',
      'plugin-system',
    ],
    sourcePath: 'E:\\learning\\AgentLearn\\_inbox\\openclaw-analysis-main',
    readMinutes: 180,
    order: 3,
    parts: [
      { name: '第一部分：架构总览', chapters: [
        { id: '01-OpenClaw 整体架构' },
      ]},
      { name: '第二部分：核心系统', chapters: [
        { id: '02-300+ 文件的 Agent 核心' },
        { id: '03-通道系统入门' },
        { id: '04-渠道实现模块' },
        { id: '05-Channels 插件' },
        { id: '06-40+ 通信渠道综合' },
        { id: '07-Telegram 频道模块' },
        { id: '08-插件开发系统' },
        { id: '09-API 与 Web 模块' },
        { id: '10-核心网关模块' },
        { id: '11-守护进程模块' },
        { id: '12-配置系统模块' },
        { id: '13-会话管理模块' },
      ]},
      { name: '第三部分：功能模块', chapters: [
        { id: '14-Media Understanding 系统' },
        { id: '15-媒体核心模块' },
        { id: '16-浏览器控制系统' },
        { id: '17-浏览器核心模块' },
        { id: '18-配对、链接理解、Markdown、TTS' },
        { id: '19-记忆系统' },
        { id: '20-Cron 定时任务' },
        { id: '21-配置向导模块' },
        { id: '22-自动回复系统' },
        { id: '23-路由 - Discord - TTS 综合' },
        { id: '24-安全审计与防护' },
        { id: '25-13 个生命周期钩子' },
      ]},
      { name: '第四部分：基础设施', chapters: [
        { id: '26-命令行入口' },
        { id: '27-终端 UI 模块' },
        { id: '28-命令、日志、macOS、终端' },
        { id: '29-进程管理与运行时' },
        { id: '30-核心工具与类型' },
        { id: '31-Infra 基础设施层' },
        { id: '32-Providers 与 Web 模块' },
      ]},
      { name: '附录', chapters: [
        { id: '附录A-扩展 - 技能 - 应用层' },
        { id: '附录B-分析进度与文档导航' },
        { id: '附录C-完成检查报告与质量验证' },
      ]},
    ],
  },
  {
    slug: 'pi-main',
    name: 'Pi Agent Harness',
    summary:
      '17 章 + 序言的源码深度解析（v0.83.0）。九包分层 monorepo、pi-ai 统一 LLM 层、agent 循环、工具与会话树、AgentHarness 持久化、pi-tui 自研渲染、扩展系统、行为评估。',
    tags: [
      'agent-harness',
      'multi-runtime',
      'python',
      'typescript',
      'minimalist',
      'session-tree',
      'cbor-rpc',
      'canvas-figs',
    ],
    sourcePath: 'E:\\learning\\AgentLearn\\_inbox\\pi-agent-from-source-main',
    readMinutes: 120,
    order: 2,
    parts: [
      { name: '第一部分：基础', chapters: [
        { id: '01-架构总览——最小化 Agent 的设计哲学' },
        { id: '02-与模型对话——pi-ai 统一 LLM 层' },
      ]},
      { name: '第二部分：Agent 核心', chapters: [
        { id: '03-Agent 循环——两层嵌套的状态机' },
        { id: '04-工具系统——从定义到执行' },
        { id: '05-状态、消息与会话树' },
      ]},
      { name: '第三部分：持久化编排', chapters: [
        { id: '06-AgentHarness——可持久化编排器' },
        { id: '07-上下文压缩与分支摘要' },
      ]},
      { name: '第四部分：编码 Agent 产品', chapters: [
        { id: '08-启动流水线——从 cli.ts 到模式分发' },
        { id: '09-AgentSession——中央编排器' },
        { id: '10-系统提示词与资源组装' },
        { id: '11-三种运行模式' },
      ]},
      { name: '第五部分：终端界面', chapters: [
        { id: '12-pi-tui——自研的差分渲染器' },
        { id: '13-输入、键位与编辑器' },
      ]},
      { name: '第六部分：扩展与连接', chapters: [
        { id: '14-扩展系统——扩展最小化核心' },
        { id: '15-远程控制——守护进程、RPC 与协议' },
      ]},
      { name: '第七部分：质量与结语', chapters: [
        { id: '16-行为评估——pi-evals' },
        { id: '17-结语——最小化赌注' },
      ]},
    ],
  },
  {
    slug: 'deerflow-book-main',
    name: 'DeerFlow 2.0',
    summary:
      'ByteDance 开源 Super Agent Harness：LangGraph 编排 + 沙箱执行 + Skills 渐进式加载 + Sub-Agent 调度。',
    tags: ['harness', 'langgraph', 'python', 'skills', 'subagent', 'sandbox'],
    sourcePath: 'E:\\learning\\deerflow-book-main',
    readMinutes: 60,
    order: 5,
    parts: [
      { name: '第一部分：宏观认知', chapters: [
        { id: '01-what-is-deerflow' },
        { id: '02-repo-overview' },
        { id: '03-quick-start' },
      ]},
      { name: '第二部分：核心引擎', chapters: [
        { id: '04-langgraph-engine' },
        { id: '05-lead-agent' },
        { id: '06-middleware-pipeline' },
        { id: '07-context-engineering' },
      ]},
      { name: '第三部分：Sub-Agent 系统', chapters: [
        { id: '08-subagent-overview' },
        { id: '09-subagent-executor' },
        { id: '10-orchestration' },
      ]},
      { name: '第四部分：记忆系统', chapters: [
        { id: '11-memory-architecture' },
        { id: '12-memory-pipeline' },
      ]},
      { name: '第五部分：沙箱与执行环境', chapters: [
        { id: '13-sandbox-abstraction' },
        { id: '14-sandbox-implementations' },
      ]},
      { name: '第六部分：工具生态与 MCP', chapters: [
        { id: '15-builtin-tools' },
        { id: '16-mcp-extensions' },
      ]},
      { name: '第七部分：Skills 体系', chapters: [
        { id: '17-skills-system' },
        { id: '18-custom-skills' },
      ]},
      { name: '第八部分：通信层与 Gateway', chapters: [
        { id: '19-fastapi-gateway' },
        { id: '20-im-channels' },
      ]},
      { name: '第九部分：配置与生产化', chapters: [
        { id: '21-config-system' },
        { id: '22-model-config' },
        { id: '23-deployment' },
      ]},
      { name: '附录', chapters: [
        { id: 'appendix-a-reading-path' },
        { id: 'appendix-b-config-reference' },
        { id: 'appendix-c-glossary' },
      ]},
    ],
  },
  {
    slug: 'claude-code-annotated-main',
    name: 'Claude Code',
    summary:
      '8 大模块、56 篇文章、28 章 + 3 附录的源码深度解析，含 mermaid 架构图、7 大设计决策与 484 题 Q&A。',
    tags: [
      'cli',
      'agent-loop',
      'tools',
      'typescript',
      'notes-main',
      'mermaid',
      'design-decisions',
      'qa',
    ],
    sourcePath: 'E:\\learning\\AgentLearn\\_inbox\\claude-code-notes-main',
    readMinutes: 180,
    order: 1,
    parts: [
      { name: '第一部分：全局架构', chapters: [
        { id: '01-全局架构总览' },
      ]},
      { name: '第二部分：核心入口', chapters: [
        { id: '02-核心入口-main启动管线' },
        { id: '03-核心入口-cli参数解析' },
        { id: '04-核心入口-入口点体系' },
        { id: '05-核心入口-bootstrap引导' },
      ]},
      { name: '第三部分：工具系统', chapters: [
        { id: '06-工具系统-总览与ToolDef契约' },
        { id: '07-工具系统-文件类工具' },
        { id: '08-工具系统-执行类BashTool' },
        { id: '09-工具系统-Agent与MCP工具' },
      ]},
      { name: '第四部分：命令系统', chapters: [
        { id: '10-命令系统-总览与三路优先级' },
        { id: '11-命令系统-Git与会话管理命令' },
        { id: '12-命令系统-AI辅助与调试命令' },
      ]},
      { name: '第五部分：Agent 协调（核心）', chapters: [
        { id: '13-Agent协调-query循环内核' },
        { id: '14-Agent协调-QueryEngine会话层' },
        { id: '15-Agent协调-四级上下文压缩' },
        { id: '16-Agent协调-Coordinator多Agent' },
        { id: '17-Agent协作-SwarmFork与PromptCache' },
      ]},
      { name: '第六部分：服务与基础', chapters: [
        { id: '18-服务-API客户端与多云' },
        { id: '19-服务-7级认证链' },
        { id: '20-服务-全局状态与ZodSchema' },
        { id: '21-服务-SystemPrompt分段缓存' },
      ]},
      { name: '第七部分：UI 与交互', chapters: [
        { id: '22-UI-Ink渲染引擎' },
        { id: '23-UI-核心组件与screens路由' },
        { id: '24-UI-Buddy与多模态' },
      ]},
      { name: '第八部分：网络与远程', chapters: [
        { id: '25-网络-CCR远程会话' },
        { id: '26-网络-KAIROS与上游代理' },
        { id: '27-网络-Bridge本地桥接' },
      ]},
      { name: '第九部分：实战', chapters: [
        { id: '28-实战-从零搭建轻颗粒Agent' },
      ]},
      { name: '附录', chapters: [
        { id: '附录A-架构与统计' },
        { id: '附录B-用户关切议题' },
        { id: '附录C-484面试题精选' },
      ]},
    ],
  },
]

export function getProject(slug: string): ProjectMeta | undefined {
  return projects.find((p) => p.slug === slug)
}

export const allTags = Array.from(
  new Set(projects.flatMap((p) => p.tags)),
).sort()
