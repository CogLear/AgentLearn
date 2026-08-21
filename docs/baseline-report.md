# AgentLearn 整合区 · 源码基线报告

> 生成时间: 2026-08-21T14:58:05.642Z
> 由 `scripts/scan-source.cjs` 产出;每个项目同时写入 `docs/source-entry-map/<slug>.json`(`source_code/` 本身不入 git,见 .gitignore)。

## 摘要表

| 项目 | 版本 | 文件数 | 大小 | 估算行数 | 顶部目录 | 备注 |
|------|------|------|------|---------|---------|------|
| **Claude Code** (claude-code-main) | (none) | 192 | 1.7 MB | 45,007 | `examples` `plugins` `Script` `scripts` | 主程序为闭源 npm 包;此目录只有 plugins/hooks/examples/CHANGELOG 周边。 |
| **OpenCode** (opencode-dev) | 1.18.20 | 6,359 | 48.1 MB | 1,331,941 | `artifacts` `github` `infra` `nix` `packages` `patches` | dev 分支主战场。 |
| **Pi Agent Harness** (pi-agent-from-source-main) | 0.84.2 | 1,405 | 11.9 MB | 317,971 | `book` `pi-agent-src` | pi-agent-src 原本是空 submodule;Sprint 0 已 git clone 落地。 |
| **DeerFlow 2.0** (deerflow2.0-enhanced-main) | 0.1.0 | 634 | 4.8 MB | 105,335 | `backend` `docker` `docs` `frontend` `scripts` `skills` | LangGraph 编排 + 沙箱 + Skills。 |
| **OpenClaw** (openclaw-main) | 2026.8.1 | 33,063 | 289.9 MB | 8,491,782 | `apps` `config` `custodian-skills` `deploy` `docs` `examples` | 巨型 monorepo;实际 .ts 数量级与文档标称差异较大。 |

## 扩展名分布(每个项目 top 6)

- **Claude Code**: `.md`×103  ·  `.py`×21  ·  `.sh`×20  ·  `.json`×12  ·  `.ts`×5  ·  `.ps1`×2
- **OpenCode**: `.ts`×2667  ·  `.svg`×1251  ·  `.mdx`×627  ·  `.tsx`×602  ·  `.json`×321  ·  `.css`×174
- **Pi Agent Harness**: `.ts`×1147  ·  `.md`×94  ·  `.json`×47  ·  `.html`×37  ·  `.mjs`×28  ·  `.sh`×9
- **DeerFlow 2.0**: `.py`×201  ·  `.tsx`×135  ·  `.md`×96  ·  `.ts`×84  ·  `.json`×18  ·  `.sh`×13
- **OpenClaw**: `.ts`×27221  ·  `.md`×1216  ·  `.json`×582  ·  `.yaml`×568  ·  `.mjs`×267  ·  `.sh`×219

## 关键文件候选(根目录起 3 层以内)

### OpenCode (`opencode-dev`)
- `packages/tui/src/app.tsx` (.tsx, 36.9 KB)
- `packages/tui/src/index.tsx` (.tsx, 0.0 KB)
- `packages/slack/src/index.ts` (.ts, 4.5 KB)
- `packages/sdk-next/src/index.ts` (.ts, 0.4 KB)
- `packages/sdk-next/src/tool.ts` (.ts, 0.2 KB)
- `packages/script/src/index.ts` (.ts, 2.5 KB)
- `packages/schema/src/agent.ts` (.ts, 1.3 KB)
- `packages/schema/src/index.ts` (.ts, 1.1 KB)
- `packages/schema/src/provider.ts` (.ts, 2.3 KB)
- `packages/schema/src/schema.ts` (.ts, 1.2 KB)
- `packages/plugin/src/index.ts` (.ts, 8.8 KB)
- `packages/plugin/src/tool.ts` (.ts, 1.2 KB)
- `packages/plugin/src/tui.ts` (.ts, 16.3 KB)
- `packages/opencode/src/index.ts` (.ts, 4.3 KB)
- `packages/opencode/script/schema.ts` (.ts, 2.7 KB)

### DeerFlow 2.0 (`deerflow2.0-enhanced-main`)
- `docker/provisioner/app.py` (.py, 19.1 KB)
- `backend/app/gateway/app.py` (.py, 6.0 KB)
- `backend/app/gateway/config.py` (.py, 0.9 KB)
- `backend/app/channels/store.py` (.py, 5.3 KB)

### OpenClaw (`openclaw-main`)
- `ui/src/main.ts` (.ts, 2.0 KB)
- `ui/src/i18n/index.ts` (.ts, 0.2 KB)
- `ui/src/app/config.ts` (.ts, 9.0 KB)
- `ui/src/app/gateway.ts` (.ts, 1.9 KB)
- `ui/src/api/gateway.ts` (.ts, 26.8 KB)
- `ui/src/api/types.ts` (.ts, 21.2 KB)
- `src/index.ts` (.ts, 5.8 KB)
- `src/wizard/i18n/index.ts` (.ts, 3.4 KB)
- `src/wizard/i18n/types.ts` (.ts, 0.4 KB)
- `src/video-generation/types.ts` (.ts, 7.0 KB)
- `src/tui/tui.ts` (.ts, 60.2 KB)
- `src/transcripts/config.ts` (.ts, 2.5 KB)
- `src/transcripts/store.ts` (.ts, 21.9 KB)
- `src/trajectory/types.ts` (.ts, 1.9 KB)
- `src/tools/types.ts` (.ts, 2.6 KB)

## Pi Agent 实际包结构(Sprint 0 新发现)

真源版本: 0.84.2 · 实际 10 个包(原 plan 标注 9 个):

- `packages/agent`
- `packages/ai`
- `packages/client`
- `packages/coding-agent`
- `packages/evals`
- `packages/protocol`
- `packages/server`
- `packages/session-backends`
- `packages/telemetry`
- `packages/tui`

> 与原 plan 差异:`session-backends/`(新)和 `telemetry/`(新)未在 plan 中提及;原 9 包中的 storage 移到了 `session-backends/`。

## 与原 plan 标注版本的差距(用于校准决策)

| 文档 slug | 文档标注版本 | 真源版本 | 差距 | 备注 |
|----------|------------|---------|------|------|
| claude-code-annotated-main | v2.1.88(source map) | (none) | 不一致 | 主程序闭源,真源仅周边 |
| opencode-book-main | v1.2.27 | 1.18.20 | 不一致 | 跨 ~16 个 minor;部分 API 已变更(zod → Effect Schema) |
| pi-main | v0.83.0 | 0.84.2 | 不一致 | Sprint 0 落地后比 v0.83.0 更新到 0.84.2;需校准 |
| deerflow-book-main | (二手书) | 0.1.0 | 不一致 | 需做"二手→真源"路径核对 |
| openclaw-analysis-main | 2,664 TS(标称) | 2026.8.1 | 不一致 | 真源约 27,221 个 .ts,文档标称 2,664 |

## 后续 Sprint 入口提示

- **Sprint 1**: opencode 校准主要看 `opencode-dev/packages/opencode/src/agent/agent.ts`(已用 Effect Schema 重写)。
- **Sprint 2**: pi-main 校准看 `pi-agent-src/packages/{agent,ai,tui,coding-agent,protocol,client,server,evals,session-backends,telemetry}/`。
- **Sprint 3**: 三个候选(3A DeerFlow / 3B OpenClaw / 3C Claude Code 周边)在 Sprint 2 收口时再问。