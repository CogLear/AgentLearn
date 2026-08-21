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
    slug: 'pi-main',
    name: 'Pi Agent Harness',
    summary:
      '多 runtime（TS + Python）模型无关的 agent 框架，强调可组合的 Tool / Skill / Extension。',
    tags: ['agent-harness', 'multi-runtime', 'python', 'typescript'],
    sourcePath: 'E:\\learning\\pi-main',
    readMinutes: 14,
    order: 3,
  },
  {
    slug: 'deerflow-book-main',
    name: 'DeerFlow 2.0',
    summary:
      'ByteDance 开源 Super Agent Harness：LangGraph 编排 + 沙箱执行 + Skills 渐进式加载 + Sub-Agent 调度。',
    tags: ['harness', 'langgraph', 'python', 'skills', 'subagent', 'sandbox'],
    sourcePath: 'E:\\learning\\deerflow-book-main',
    readMinutes: 60,
    order: 4,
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
