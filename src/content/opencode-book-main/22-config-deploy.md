# 第 22 章　配置体系与生产部署

> **短标题**：配置与部署
> **本部分**：第九部分：配置与生产化
> **来源**：[_inbox/opencode-book-main/chapters/22-config-deploy.md](https://github.com/anomalyco/opencode)
> **在线阅读**：[https://opencode-book.myhubs.dev](https://opencode-book.myhubs.dev)
> **版本**：OpenCode v1.2.27 · **许可**：CC BY-NC-SA 4.0
> **阅读时间**：约 7-8 分钟


OpenCode 拥有一套精心设计的多层配置体系，支持从个人开发到企业级部署的各种场景。本章将全面解析配置文件的加载优先级、变量替换机制、权限系统、依赖管理以及生产环境部署方案。

> **[v1.18.20 校准 #32, #33]**：
> - v1.18 中 `packages/opencode/src/config/config.ts` 的 Config 模块从 zod 全面迁移到 Effect Schema。`@opencode-ai/core/v1/config/config` 提供 v1 兼容层。
> - v1.18 仓库根目录新增 `Dockerfile` / `docker-compose.yml` / `nix/` / `infra/` / `patches/` —— 部署路径从"二进制 + npm"扩展到 Docker 容器化 + Nix 包管理 + 基础设施即代码。

## 22.1 配置文件体系

### 22.1.1 核心配置 Schema

OpenCode 使用 JSONC（带注释的 JSON）格式，主配置文件为 `opencode.json` 或 `opencode.jsonc`。配置 schema 使用 Zod 定义，所有字段都是可选的：

> **源码位置**：`packages/opencode/src/config/config.ts`

```typescript
// 文件: packages/opencode/src/config/config.ts L43-76
export namespace Config {
  const ModelId = z.string().meta({
    $ref: "https://models.dev/model-schema.json#/$defs/Model"
  })

  export const Agent = z.object({
    model: ModelId.optional(),
    variant: z.string().optional(),
    temperature: z.number().optional(),
    top_p: z.number().optional(),
    prompt: z.string().optional(),
    disable: z.boolean().optional(),
    description: z.string().optional(),
    mode: z.enum(["subagent", "primary", "all"]).optional(),
    hidden: z.boolean().optional(),
    options: z.record(z.string(), z.any()).optional(),
    color: z.union([
      z.string().regex(/^#[0-9a-fA-F]{6}$/),
      z.enum(["primary", "secondary", "accent", "success", "warning", "error", "info"]),
    ]).optional(),
  })
}
```

`ModelId` 通过 `z.string().meta()` 引用了 `models.dev` 的 JSON Schema 定义，使得编辑器可以提供模型名称的自动补全。Agent 配置中的 `mode` 字段决定 Agent 的运行模式：`"primary"` 是主 Agent，`"subagent"` 是可被主 Agent 调用的子 Agent，`"all"` 则两者皆可。`color` 字段支持十六进制色值或语义化的主题色名称，用于在 UI 中区分不同的 Agent。

### 22.1.2 七层配置加载优先级

OpenCode 的配置来源有严格的优先级顺序，实现在 `Config.state` 的初始化函数中：

> **源码位置**：`packages/opencode/src/config/config.ts`

```typescript
// 文件: packages/opencode/src/config/config.ts L81-88
// Config loading order (low -> high precedence):
// 1) Remote .well-known/opencode (org defaults)
// 2) Global config (~/.config/opencode/opencode.json{,c})
// 3) Custom config (OPENCODE_CONFIG)
// 4) Project config (opencode.json{,c})
// 5) .opencode directories
// 6) Inline config (OPENCODE_CONFIG_CONTENT)
// Managed config directory is enterprise-only (highest priority)
```

| 优先级 | 来源 | 路径 | 用途 |
|-------|------|------|------|
| 1 (最低) | 远程配置 | `.well-known/opencode` | 组织级默认值 |
| 2 | 全局配置 | `~/.config/opencode/opencode.json` | 个人偏好 |
| 3 | 自定义路径 | `OPENCODE_CONFIG` 环境变量 | 特殊场景 |
| 4 | 项目配置 | `./opencode.json` | 项目级设置 |
| 5 | .opencode 目录 | `.opencode/opencode.json` | Agent、Command、Plugin |
| 6 | 内联配置 | `OPENCODE_CONFIG_CONTENT` | CI/CD 注入 |
| 7 (最高) | 企业管理 | 系统级目录 | 管理员强制 |

数组类型字段在合并时追加而非替换，通过 `mergeConfigConcatArrays` 实现：

```typescript
// 文件: packages/opencode/src/config/config.ts L67-76
function mergeConfigConcatArrays(target: Info, source: Info): Info {
  const merged = mergeDeep(target, source)
  if (target.plugin && source.plugin) {
    merged.plugin = Array.from(new Set([...target.plugin, ...source.plugin]))
  }
  if (target.instructions && source.instructions) {
    merged.instructions = Array.from(
      new Set([...target.instructions, ...source.instructions])
    )
  }
  return merged
}
```

使用 `Set` 去重确保同一个插件不会被重复加载。对于对象类型字段（如 `agent`、`provider`、`mcp`），使用 `mergeDeep` 进行深度合并——低优先级源的字段被保留，高优先级源的同名字段覆盖。

### 22.1.3 变量替换系统

配置文件支持 `{env:VAR}` 和 `{file:path}` 两种变量替换，在 JSONC 解析前执行：

> **源码位置**：`packages/opencode/src/config/paths.ts`

```typescript
// 文件: packages/opencode/src/config/paths.ts L85-141
async function substitute(text: string, input: ParseSource,
    missing: "error" | "empty" = "error") {
  // 环境变量替换：{env:GITHUB_TOKEN} → 实际值
  text = text.replace(/\{env:([^}]+)\}/g, (_, varName) => {
    return process.env[varName] || ""
  })

  // 文件内容替换：{file:./secret.txt} → 文件内容
  const fileMatches = Array.from(text.matchAll(/\{file:[^}]+\}/g))
  for (const match of fileMatches) {
    let filePath = match[0].replace(/^\{file:/, "").replace(/\}$/, "")
    if (filePath.startsWith("~/")) {
      filePath = path.join(os.homedir(), filePath.slice(2))
    }
    const resolvedPath = path.isAbsolute(filePath)
      ? filePath
      : path.resolve(configDir, filePath)
    const fileContent = await Filesystem.readText(resolvedPath)
    out += JSON.stringify(fileContent).slice(1, -1)  // 转义特殊字符
  }
  return out
}
```

`substitute` 函数有几个值得注意的细节。`{file:}` 引用的内容通过 `JSON.stringify().slice(1, -1)` 处理，自动转义换行符和引号等 JSON 特殊字符，确保嵌入后不破坏 JSON 结构。JSONC 注释中的变量引用会被跳过——通过检测 `prefix.startsWith("//")` 判断当前行是否为注释行。`missing` 参数控制文件不存在时的行为：`"error"` 模式抛出 `InvalidError`（默认），`"empty"` 模式返回空字符串（用于可选的密钥文件）。路径解析支持 `~/` 前缀（展开为 home 目录）和相对路径（相对于配置文件所在目录解析）。

### 22.1.4 .opencode 目录与依赖管理

`.opencode/` 目录是项目级扩展的核心。OpenCode 会自动管理该目录的依赖安装：

```typescript
// 文件: packages/opencode/src/config/config.ts L273-324
export async function installDependencies(dir: string) {
  const pkg = path.join(dir, "package.json")
  const targetVersion = Installation.isLocal() ? "*" : Installation.VERSION

  const json = await Filesystem.readJson<{
    dependencies?: Record<string, string>
  }>(pkg).catch(() => ({ dependencies: {} }))
  json.dependencies = {
    ...json.dependencies,
    "@opencode-ai/plugin": targetVersion,  // 自动注入 Plugin SDK
  }
  await Filesystem.writeJson(pkg, json)

  const gitignore = path.join(dir, ".gitignore")
  const hasGitIgnore = await Filesystem.exists(gitignore)
  if (!hasGitIgnore)
    await Filesystem.write(gitignore,
      ["node_modules", "package.json", "bun.lock", ".gitignore"].join("\n"))

  using _ = await Lock.write("bun-install")
  await BunProc.run(["install"], { cwd: dir })
}
```

依赖安装有几个精巧的设计。`targetVersion` 在本地开发环境下使用 `"*"`（通配符），在正式安装中使用 `Installation.VERSION`（当前 OpenCode 版本号），确保 Plugin SDK 版本与 OpenCode 运行时匹配。自动生成的 `.gitignore` 排除了 `node_modules`、`package.json` 和 `bun.lock`——这些都是自动生成的文件，不应提交到版本控制。`Lock.write("bun-install")` 获取写锁防止多个实例同时执行 `bun install` 导致文件冲突。安装前通过 `needsInstall` 检查是否真的需要重新安装：检查 `node_modules` 是否存在、`@opencode-ai/plugin` 版本是否匹配、通过 `PackageRegistry.isOutdated` 查询 npm 注册表判断缓存版本是否过期。

### 22.1.5 插件去重机制

当多个配置源声明了同一个插件时，OpenCode 使用基于优先级的去重算法：

```typescript
// 文件: packages/opencode/src/config/config.ts L543-561
export function deduplicatePlugins(plugins: string[]): string[] {
  const seenNames = new Set<string>()
  const uniqueSpecifiers: string[] = []

  for (const specifier of plugins.toReversed()) {
    const name = getPluginName(specifier)
    if (!seenNames.has(name)) {
      seenNames.add(name)
      uniqueSpecifiers.push(specifier)
    }
  }
  return uniqueSpecifiers.toReversed()
}
```

插件按低到高优先级顺序收集，反转后从高优先级开始去重，最后再反转恢复原始顺序。`getPluginName` 从 `file://` URL 中提取文件名、从 npm 包标识符中提取包名（去掉 `@version` 后缀），确保不同版本号的同名插件只保留高优先级那个。

## 22.2 权限配置

### 22.2.1 细粒度权限模型

OpenCode 的权限系统支持按工具和模式（glob 匹配）精细控制：

```typescript
// 文件: packages/opencode/src/config/config.ts L661-692
export const Permission = z.preprocess(
  permissionPreprocess,
  z.object({
    read: PermissionRule.optional(),
    edit: PermissionRule.optional(),
    glob: PermissionRule.optional(),
    grep: PermissionRule.optional(),
    bash: PermissionRule.optional(),
    task: PermissionRule.optional(),
    external_directory: PermissionRule.optional(),
    todowrite: PermissionAction.optional(),
    webfetch: PermissionAction.optional(),
    websearch: PermissionAction.optional(),
    codesearch: PermissionAction.optional(),
    lsp: PermissionRule.optional(),
    doom_loop: PermissionAction.optional(),
    skill: PermissionRule.optional(),
  }).catchall(PermissionRule).or(PermissionAction),
).transform(permissionTransform)
```

`PermissionRule` 是 `PermissionAction | PermissionObject` 的联合类型——既可以是简单的 `"allow"` / `"ask"` / `"deny"` 字符串，也可以是按模式匹配的对象（如 `{ "src/**": "allow", "*": "ask" }`）。`permissionPreprocess` 和 `permissionTransform` 配合保留原始 key 顺序，这对 glob 匹配至关重要——先匹配的规则优先生效。整个 Permission 还可以直接设置为单个 `PermissionAction` 字符串（如 `"permission": "allow"`），此时所有工具都应用同一策略。

### 22.2.2 企业管理目录

企业部署可通过系统级目录强制配置，该目录的配置优先级最高：

```typescript
// 文件: packages/opencode/src/config/config.ts L48-58
function systemManagedConfigDir(): string {
  switch (process.platform) {
    case "darwin":
      return "/Library/Application Support/opencode"
    case "win32":
      return path.join(
        process.env.ProgramData || "C:\\ProgramData", "opencode")
    default:
      return "/etc/opencode"
  }
}
```

管理员在此目录放置的 `opencode.json` 覆盖所有用户和项目配置。源码中特别注明：企业管理目录的加载与普通 `.opencode` 目录分离处理，不执行依赖安装——因为系统目录需要提升权限才能写入，执行 `bun install` 会失败。

## 22.3 配置文件搜索算法

OpenCode 使用向上遍历算法搜索配置文件和 `.opencode` 目录：

> **源码位置**：`packages/opencode/src/config/paths.ts`

```typescript
// 文件: packages/opencode/src/config/paths.ts L22-43
export async function directories(directory: string, worktree: string) {
  return [
    Global.Path.config,                    // ~/.config/opencode
    ...(!Flag.OPENCODE_DISABLE_PROJECT_CONFIG
      ? await Array.fromAsync(
          Filesystem.up({                  // 从当前目录向上搜索 .opencode
            targets: [".opencode"],
            start: directory,
            stop: worktree,                // 到 Git 根目录停止
          }),
        )
      : []),
    ...(await Array.fromAsync(
      Filesystem.up({                      // 从 HOME 搜索 .opencode
        targets: [".opencode"],
        start: Global.Path.home,
        stop: Global.Path.home,
      }),
    )),
    ...(Flag.OPENCODE_CONFIG_DIR ? [Flag.OPENCODE_CONFIG_DIR] : []),
  ]
}
```

`Filesystem.up` 从 `start` 目录开始向父目录逐级搜索 `.opencode` 目录，到 `stop`（Git worktree 根目录）为止。这意味着在 monorepo 结构中，子包目录里的 `.opencode/` 配置优先于根目录的 `.opencode/` 配置。`OPENCODE_DISABLE_PROJECT_CONFIG` 标志可以跳过项目级配置搜索，适用于需要隔离项目配置影响的场景。

Agent 和 Command 的加载同样使用文件系统扫描，支持嵌套目录结构：

```typescript
// 文件: packages/opencode/src/config/config.ts L384-420
async function loadCommand(dir: string) {
  const result: Record<string, Command> = {}
  for (const item of await Glob.scan("{command,commands}/**/*.md", {
    cwd: dir, absolute: true, dot: true, symlink: true,
  })) {
    const md = await ConfigMarkdown.parse(item)
    const patterns = [
      "/.opencode/command/", "/.opencode/commands/",
      "/command/", "/commands/"
    ]
    const file = rel(item, patterns) ?? path.basename(item)
    const name = trim(file)  // 去掉扩展名作为命令名
    result[config.name] = parsed.data
  }
  return result
}
```

命令名从文件路径推导——`commands/deploy.md` 的命令名为 `deploy`，`commands/ci/lint.md` 的命令名为 `ci/lint`，支持目录层级作为命名空间。

## 22.4 生产环境部署

### 22.4.1 服务端启动与 mDNS

OpenCode 服务端支持灵活的监听配置和局域网服务发现：

```typescript
// 文件: packages/opencode/src/server/server.ts L536-579
export function listen(opts: {
  port: number; hostname: string;
  mdns?: boolean; mdnsDomain?: string; cors?: string[]
}) {
  const tryServe = (port: number) => {
    try { return Bun.serve({ ...args, port }) }
    catch { return undefined }
  }
  const server = opts.port === 0
    ? (tryServe(4096) ?? tryServe(0))  // 优先尝试 4096 端口
    : tryServe(opts.port)

  const shouldPublishMDNS =
    opts.mdns && server.port &&
    opts.hostname !== "127.0.0.1" &&
    opts.hostname !== "localhost"
  if (shouldPublishMDNS) MDNS.publish(server.port!, opts.mdnsDomain)
}
```

端口 `0` 的处理逻辑是先尝试 4096（OpenCode 的默认端口），失败后退回到操作系统随机分配。mDNS 发布仅在监听非回环地址时生效——监听 `localhost` 时发布 mDNS 没有意义，因为只有本机可以访问。

### 22.4.2 CI/CD 集成

OpenCode 可以在 CI 流水线中以非交互模式运行，`OPENCODE_CONFIG_CONTENT` 环境变量是 CI/CD 集成的核心：

```yaml
# GitHub Actions 示例
name: OpenCode Review
on: [pull_request]

jobs:
  review:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: Install OpenCode
        run: curl -fsSL https://get.opencode.ai | bash
      - name: Run Code Review
        env:
          ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}
          OPENCODE_CONFIG_CONTENT: |
            {
              "permission": "allow",
              "agent": {
                "build": {
                  "prompt": "Review the PR changes and provide feedback."
                }
              }
            }
        run: opencode run "Review the changes in this PR"
```

`OPENCODE_CONFIG_CONTENT` 的优先级仅次于企业管理目录，这意味着它会覆盖项目仓库中 `opencode.json` 的配置——CI 环境可以设置 `"permission": "allow"` 跳过所有交互式确认，而不需要修改仓库代码。

### 22.4.3 Docker 部署

```dockerfile
FROM oven/bun:latest
RUN bun install -g opencode
RUN apt-get update && apt-get install -y git ripgrep \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /workspace
COPY opencode.json ./
COPY .opencode/ ./.opencode/
ENV OPENCODE_SERVER_PASSWORD=${OPENCODE_SERVER_PASSWORD}
EXPOSE 4096
CMD ["opencode", "serve", "--port", "4096", "--hostname", "0.0.0.0"]
```

### 22.4.4 远程配置分发

通过 `.well-known/opencode` 端点分发组织默认配置，配合 wellknown 认证类型实现自动 token 注入：

```typescript
// 文件: packages/opencode/src/config/config.ts L90-111
for (const [key, value] of Object.entries(auth)) {
  if (value.type === "wellknown") {
    const url = key.replace(/\/+$/, "")
    process.env[value.key] = value.token
    const response = await fetch(`${url}/.well-known/opencode`)
    const wellknown = (await response.json()) as any
    const remoteConfig = wellknown.config ?? {}
    result = mergeConfigConcatArrays(result,
      await load(JSON.stringify(remoteConfig), { dir: ..., source: ... }))
  }
}
```

远程配置加载时自动将认证 token 注入环境变量，下游的 Provider 配置可以通过 `{env:OPENCODE_CONSOLE_TOKEN}` 引用这个 token，无需用户手动管理。

### 22.4.5 配置优先级汇总

```text
管理员强制配置（最高）
  ↓ 覆盖
内联配置（OPENCODE_CONFIG_CONTENT）
  ↓ 覆盖
.opencode 目录配置
  ↓ 覆盖
项目 opencode.json
  ↓ 覆盖
自定义路径（OPENCODE_CONFIG）
  ↓ 覆盖
全局 ~/.config/opencode/opencode.json
  ↓ 覆盖
远程 .well-known/opencode（最低）
```

## 22.5 本章要点

- **七层配置优先级**：从远程 `.well-known` 到企业管理目录，层层覆盖，既支持组织级默认又允许个人自定义
- **JSONC 格式 + 变量替换**：`{env:VAR}` 读取环境变量，`{file:path}` 内联文件内容，注释行中的变量引用被自动跳过
- **依赖管理自动化**：`.opencode/` 目录的 `package.json` 和 `@opencode-ai/plugin` 版本自动维护，通过写锁防止并发安装冲突
- **插件去重按优先级**：高优先级配置源的同名插件覆盖低优先级的，通过 `getPluginName` 规范化名称进行匹配
- **细粒度权限系统**：每个工具可按路径模式配置 `allow`/`ask`/`deny`，保留原始 key 顺序确保 glob 匹配优先级正确
- **生产部署支持多种模式**：Docker 容器化、CI/CD 非交互运行（`OPENCODE_CONFIG_CONTENT`）、mDNS 局域网发现、远程 `.well-known` 配置分发

---

## 7 层配置优先级 + 4 种部署模式（v1.18.20）

> **本图主图源**：`packages/opencode/src/config/config.ts` + 22.5 节"七层配置优先级"

OpenCode 有 **7 层配置优先级**（从远程 `.well-known` 到企业管理目录）+ **4 种生产部署模式**。JSONC 格式支持变量替换 `{env:VAR}` / `{file:path}`。

```mermaid
flowchart TD
    classDef c1 fill:#dce4f5,stroke:#3860a8,color:#1f335e
    classDef c2 fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    classDef c3 fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    classDef c4 fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    classDef c5 fill:#ece9f7,stroke:#5a4d8a,color:#2d264a

    User([<b>用户/管理员</b>]):::c1

    subgraph CONFIG["<b>7 层配置优先级（后覆盖先）</b>"]
        direction TB
        C1[<b>1 远程 .well-known</b><br/>互联网托管]:::c2
        C2[<b>2 企业管理目录</b><br/>IT 部门分发]:::c2
        C3[<b>3 全局</b><br/>~/.config/opencode/]:::c2
        C4[<b>4 自定义 --config</b>]:::c2
        C5[<b>5 项目</b><br/>项目根 config.json]:::c2
        C6[<b>6 .opencode/</b><br/>项目配置目录]:::c2
        C7[<b>7 内联 OPENCODE_CONFIG_CONTENT</b>]:::c2
        C1 --> C2 --> C3 --> C4 --> C5 --> C6 --> C7
    end

    Final([<b>最终 Config</b>]):::c1

    subgraph DEPLOY["<b>4 种生产部署模式</b>"]
        direction LR
        D1[<b>Docker 容器化</b>]:::c2
        D2[<b>CI/CD 非交互</b><br/>OPENCODE_CONFIG_CONTENT]:::c2
        D3[<b>mDNS 局域网发现</b><br/>Server 自动暴露]:::c2
        D4[<b>远程 .well-known 分发</b>]:::c2
    end

    Perm[<b>细粒度权限</b><br/>按工具 + 路径模式<br/>allow/ask/deny]:::c3

    User --> CONFIG
    CONFIG --> Final
    DEPLOY -.使用.-> Final
    Final --> Perm
```

**3 个关键观察**：

1. **7 层是"由远到近"的优先级**。`C1 远程 .well-known → C7 内联` 越往后的覆盖前面的——**这与 03 章 6 级配置合并的"方向相反"**：3 章是"由内到外"（内联最具体），22 章是"由远到近"（远程最通用）。**两种设计都有道理，OpenCode 偏向"组织级默认优先于个人覆盖"**。
2. **4 种部署模式（紫 5 号 `DEPLOY` sub-graph）覆盖主要场景**。Docker 容器化、CI/CD 非交互、mDNS 局域网、远程分发——**4 模式 = 4 部署环境**。每个模式用不同的配置入口（容器化用 mount，CI/CD 用环境变量，mDNS 用服务发现，远程用 .well-known）。
3. **黄菱形 `Perm` 是"运行时权限控制"**。`按工具 + 路径模式` 的 3 值（allow/ask/deny）——**这是 9 章"ToolRegistry 三级权限"在 Config 层的具象**。

### 22 实践应用

OpenCode 的 7 层配置 + 4 种部署模式为"如何给复杂 Agent 工具做配置系统"提供了四条可迁移的模式。

**7 层覆盖组织级部署。** `C1 远程 .well-known → C7 内联` 7 层从"远程托管"到"进程内 inline"全覆盖——**大型组织需要 C1/C2（远程 .well-known + 企业目录）做组织级默认，个人开发者只需要 C3-C7**。它解决的问题是：要么只支持项目级（个人够用，组织不行），要么只支持全局（无法做团队配置）。**7 层 = 适配从个人到全球的所有部署规模**。

**数组字段拼接而非覆盖。** `plugin` / `tool` / `skill` 数组字段是累积的（`[...prev, ...next]`）而不是替换的——多个 `.opencode/plugin/` 目录下的插件能合并成一个工具集。**这是"配置 = 数据合并"的物理实现**。它解决的问题是：要么每个配置源只贡献自己（用户得手动合并），要么后写覆盖前写（前面的配置丢失）。**数组拼接 = 配置合并的天然语义**。

**`{env:VAR}` + `{file:path}` 变量替换。** JSONC 格式支持 `{env:VAR}` 读取环境变量、`{file:path}` 内联文件内容、注释行中的变量引用被自动跳过。**3 种变量来源 = 3 种配置注入路径**。它解决的问题是：要么硬编码密钥（git 暴露），要么每个值都开环境变量（啰嗦）。**变量替换 = 配置的"动态层"**。

**4 部署模式覆盖全场景。** Docker 容器化 / CI/CD 非交互 / mDNS 局域网发现 / 远程 .well-known 分发——**4 模式 = 4 部署环境**。每个模式用不同的配置入口（容器化用 mount，CI/CD 用 `OPENCODE_CONFIG_CONTENT` 环境变量，mDNS 用服务发现，远程用 .well-known）。它解决的问题是：每个环境写一套配置（重复 / 易错）。**4 模式 = 4 入口统一到同一份配置 schema**。

### 22 总结

OpenCode 的配置是"**7 层瀑布 + 4 种部署**"模式：7 层覆盖从远程 .well-known 到进程内 inline 的所有配置来源，4 种部署模式覆盖从个人 Docker 到全球远程分发的所有部署环境。整套设计把"配置系统的复杂度"切到 7+4=11 个独立维度——每个维度可以独立配置、独立扩展。

4 部署模式（Docker / CI/CD / mDNS / 远程）/ 7 层配置优先级——这套规模足够覆盖"个人项目 → 团队 → 企业 → 全球"的所有场景。**对比 pi-main 第 10 章"6 级瀑布 + 3 模式资源加载"和 openclaw 第 12 章"3 层 + 12 个命令"，OpenCode 是"配置层级最深 + 部署模式最全"的项目**——它的产品定位是"跨厂商 + 可扩展"，所以需要为"大型组织"准备好 7 层 + 远程 .well-known。下一章是附录 A：3 条推荐阅读路径。

### 22 与其他章对应

- [pi-main 第 10 章　系统提示词与资源组装](/project/pi-main/10-系统提示词与资源组装) — pi-main 5 段式 + 3 模式资源加载与 OpenCode 7 层 + 4 部署是"提示词维度"vs"配置维度"
- [openclaw 第 12 章　配置系统模块](/project/openclaw-analysis-main/12-配置系统模块) — openclaw 3 层合并与 OpenCode 7 层是"3 层够用"vs"7 层精细"
- [openclaw 第 21 章　配置向导模块](/project/openclaw-analysis-main/21-配置向导模块) — openclaw 12 文件配置向导是"可视化配置"与 OpenCode YAML 是"声明式配置"对照
- [agent-system-patterns 第 4 章　权限模型](/project/agent-system-patterns-main/04-permissions) — 5 项目权限横比

---

**上一节**：[第 21 章　Plugin 系统与社区生态](21-plugin.md)
**下一节**：[附录 A　推荐阅读路径](appendix-a-reading-path.md)
