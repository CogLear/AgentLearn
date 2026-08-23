# 第 9 章　存储后端

> **本部分**：第二部分：九大模块
> **来源**：综合对比（基于已写完的 5 个项目）
> **覆盖项目**：Claude Code v2.1.88 · OpenCode v1.2.27 · Pi Agent v0.83.0 · DeerFlow 2.0 · OpenClaw
> **阅读时间**：约 5 分钟
> **上一章**：[第 8 章　Sub-Agent 编排](/project/agent-system-patterns-main/08-subagent)
> **下一章**：[第 10 章　安全沙箱与执行隔离](/project/agent-system-patterns-main/10-sandbox)

> 内存层 + 持久层是分工的两层——选哪种后端只看你需要"单机文件"还是"分布式数据库"

### 9.1　共同的存储原语

5 个项目都支持某种形式的"会话可持久化"。存储后端的选择反映了"单机 vs 分布式"的取舍：

| 后端 | 适用场景 | 持久性 | 代表项目 |
|------|----------|--------|----------|
| **InMemory** | 开发、测试、临时 | 进程退出即丢 | Pi / DeerFlow / OpenClaw |
| **JSON/JSONL** | 单机部署 | 持久化文件 | Pi / OpenCode / OpenClaw |
| **SQLite** | 单机、强查询需求 | 持久化文件 + 索引 | Pi / OpenCode / DeerFlow |
| **Postgres** | 分布式、生产 | 数据库 | DeerFlow |

### 9.2　Pi 的可插拔后端（最优雅）

Pi 的 `SessionStorage` 接口让 3 个后端可插拔：

```typescript
interface SessionStorage {
  appendEntry(entry: SessionTreeEntry): Promise<void>
  setLeafId(leafId: EntryId): Promise<void>
  getPathToRootOrCompaction(fromId?: EntryId): Promise<SessionTreeEntry[]>
  // ...
}
```

3 个实现：
- **JsonlSessionStorage**：默认，append 一行 JSON，简单可读
- **SqliteSessionStorage**：用关系表存条目 + 物化聚合 + FTS5 全文搜索
- **InMemorySessionStorage**：测试用

**关键**：核心代码（`Session` 类、`buildSessionContext`）完全不知道底层是文件还是数据库。这就是接口抽象的价值。

把 Pi 的可插拔架构画出来，3 个后端如何共享同一套核心代码就清楚了：

```mermaid
flowchart TB
    Core["<b>核心代码</b><br/>Session 类 · buildSessionContext<br/>(对存储后端无知)"]

    Interface["<b>SessionStorage 接口</b><br/>appendEntry() · setLeafId()<br/>getPathToRootOrCompaction()"]

    subgraph Impls["<b>3 个实现</b>"]
        direction TB
        Mem["<b>InMemorySessionStorage</b><br/>· Map<id, entry><br/>· 零持久化<br/>· 用于测试"]
        Jsl["<b>JsonlSessionStorage</b><br/>· append 一行 JSON<br/>· git-friendly<br/>· 默认"]
        Sql["<b>SqliteSessionStorage</b><br/>· 关系表存条目<br/>· 物化聚合<br/>· FTS5 全文搜索"]
    end

    Core --> Interface
    Interface --> Mem
    Interface --> Jsl
    Interface --> Sql

    Sql --> Opt1["SessionMaterializedState<br/>(messageCount / tokens / cost)"]
    Sql --> Opt2["FTS5 索引<br/>(trigram + bm25)"]

    style Core fill:#fff3d6,stroke:#b88a1a,color:#5e4410
    style Interface fill:#dce4f5,stroke:#3860a8,color:#1f335e
    style Mem fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    style Jsl fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    style Sql fill:#dcf2dc,stroke:#2d7a3a,color:#1a4a23
    style Opt1 fill:#fadcdc,stroke:#a83838,color:#5e1f1f
    style Opt2 fill:#fadcdc,stroke:#a83838,color:#5e1f1f
```

**3 个后端的使用场景**：

- **InMemory**——开发、测试、临时会话，进程退出即丢
- **JSONL**——单机部署、git-friendly、调试方便
- **SQLite**——长会话、强查询需求（"在我所有会话里搜 '那个 auth bug'"）

**SQLite 后端的两个优化**：

- **物化聚合**：`SessionMaterializedState` 缓存 `messageCount`、token 数、成本总和——打开会话不需要重放所有条目
- **FTS5 全文搜索**：用 trigram 分词 + `bm25()` 排序，让"在我所有会话里搜 '那个 auth bug'"成为可能

### 9.3　共同的设计要点

1. **接口抽象 > 具体实现**：4/5 项目把存储抽象成接口，后端可插拔。
2. **SQLite 是甜蜜点**：3/5 项目（Pi / OpenCode / DeerFlow）支持 SQLite——既持久化又有索引能力，单文件部署友好。
3. **内存层 + 持久层分离**：内存里维护当前转录的"热数据"，磁盘存"冷数据"，定期同步。
4. **物化 vs 重放**：SQLite 后端倾向物化（`applyEntryToMaterializedState` 增量更新），JSON 后端倾向重放（每次打开从头解析）。前者快，后者简单。

### 9.4　实战陷阱：存储后端最常踩的 5 个坑

存储后端"看起来是工程问题"，但 5 个项目里 4 个的 bug 报告都和存储有关：

1. **SQLite 物化状态与原始条目不同步**  
   Pi 的 `SessionMaterializedState` 缓存 `messageCount` / token 数 / 成本总和。  
   **坑**：当外部脚本（比如备份恢复工具）直接改 SQLite 表，物化字段没更新，`messageCount` 永远显示 0。  
   **对策**：物化字段必须**只能通过 `applyEntryToMaterializedState` 写入**，并在 schema migration 里强制校验。Pi 用 trigger 实现"任何 INSERT/UPDATE 都会触发物化重算"。

2. **JSONL 重放 N 次后变慢**  
   Pi 的 `JsonlSessionStorage.appendEntry` 是 O(1)，但 `getPathToRootOrCompaction` 要从头扫描到目标条目——**O(N)**。  
   会话长了之后（> 10000 条），打开会话卡顿 5-10 秒。  
   **对策**：  
   - 加一层"每 1000 条写一个索引文件"（Pi 没做）  
   - 或者用 SQLite 索引替代 JSONL（Pi 给了这个选项）  
   - 关键启示：**append-only 存储不等于可扩展存储**，必须预估"读放大"

3. **文件锁在 NFS / Docker 共享卷 / WSL 上失效**  
   OpenClaw 的"tmp + rename"原子重命名在本地文件系统（ext4 / NTFS / APFS）可靠，但在**网络文件系统**（NFS、SMB、CIFS）上**可能丢失 atomicity**——POSIX 规范允许 NFS 看到中间状态。  
   Docker 共享卷（`-v /host/path:/container/path`）如果是 NFS 后端，同样会失效。  
   WSL2 的 9P 协议有已知的"rename 不是原子的"问题。  
   **对策**：跨进程并发安全必须**显式用 `flock` 或 SQLite 的 WAL 模式**，不要依赖 OS 文件系统保证原子性。

4. **mtime 精度不够导致缓存失效逻辑出错**  
   OpenCode / OpenClaw 用文件 mtime 做"外部修改检测"。  
   **坑**：FAT32 文件系统 mtime 精度只有 2 秒——同一秒内的两次保存可能 mtime 相同，缓存"误判"为未修改。  
   NTFS 精度 100ns、ext4 精度 ns、APFS 精度 ns——只有 FAT32 / exFAT 有问题，但**U 盘和部分 SD 卡**默认还是 FAT32。  
   **对策**：用 mtime + size 双重判断，或者直接上 inotify / FileSystemWatcher（但**跨平台** inotify 实现复杂度极高）。

5. **备份轮转时 active session 被卷走**  
   OpenClaw 的"文件 > 10MB 触发轮转"在 active 会话上做会**破坏会话完整性**——`session.json5` 被改名，新会话写到新文件，但 `LeafEntry` 指针还指向旧文件。  
   **对策**：轮转前必须**先 fsync + atomic rename 旧文件**，并用"轮转期间拒绝写入"或者"轮转时把当前指针迁移到新文件"。

### 9.5　源码定位：5 个项目的存储实现在哪里

| 项目 | 核心文件 | 关键类型 / 函数 |
|------|----------|-----------------|
| **Pi Agent** | `packages/pi-agent-core/src/session/storage/{jsonl,sqlite,inmemory}.ts` | `SessionStorage` 接口 / `applyEntryToMaterializedState` / `getPathToRootOrCompaction` |
| **OpenCode** | `packages/opencode/src/storage/db.ts` + `packages/opencode/src/session/index.ts` | `MessageV2` schema / `MessageTable` / `SessionTable` |
| **Claude Code** | `src/utils/session.ts` + `src/utils/messageHistory.ts` | `mutableMessages` / 消息数组序列化 / 工具结果缓存 |
| **DeerFlow** | `src/storage/{memory,sqlite,postgres}_checkpointer.py` + `src/storage/thread_state.py` | `BaseCheckpointer` / `PostgresCheckpointer` / LangGraph `State` |
| **OpenClaw** | `packages/infra/src/session-store.ts` + `packages/infra/src/json5-store.ts` | `SessionStore` / 文件锁 + mtime 校验 / 备份轮转策略 |

**快速读法建议**：
- 想看"可插拔存储接口" → 读 Pi 的 `packages/pi-agent-core/src/session/storage/types.ts`
- 想看"SQLite 物化聚合" → 读 Pi 的 `sqlite.ts` 的 `applyEntryToMaterializedState` 函数
- 想看"原子重命名 + 文件锁" → 读 OpenClaw 的 `json5-store.ts` 的 `writeAtomic()` 函数
- 想看"多后端 Checkpointer" → 读 DeerFlow 的 `storage/base.py` 的接口定义
- 想看"JSONL 重放的开销" → 读 Pi 的 `jsonl.ts` 的 `getPathToRootOrCompaction`，注意它每次从头扫描

### 9.6　决策记录：4 个存储路线的取舍

5 个项目里 4 个支持多种后端（Pi / OpenCode / DeerFlow / OpenClaw），但**默认后端**的选择有清晰规律：

| 默认后端 | 项目 | 选择理由 |
|----------|------|----------|
| **JSONL** | Pi | git-friendly / 可读 / append 简单 / 教学价值 |
| **SQLite** | OpenCode / DeerFlow（部分） | 强查询 + 单文件 + 物化聚合 + FTS5 |
| **InMemory** | Pi 测试 / DeerFlow 默认（开发模式） | 零配置 / 零持久化风险 |
| **Postgres** | DeerFlow（生产） | 分布式 + 多副本 + 事务 |

**关键判断**：选默认后端时，问自己 3 个问题：

1. **用户会不会在会话里搜？**  
   会 → SQLite / Postgres（FTS5 / 全文索引）  
   不会 → JSONL（最简）

2. **会话会不会长到 10000+ 条？**  
   会 → SQLite / Postgres（重放太慢）  
   不会 → JSONL 够用

3. **会不会有跨进程并发写？**  
   会 → SQLite WAL / Postgres（文件锁在 NFS 上失效）  
   不会 → JSONL + 文件锁

**为什么不选 Postgres 作为默认**：3 个项目（Pi / OpenCode / OpenClaw）默认不选 Postgres，因为"让用户装 Postgres"是巨大的采用门槛。SQLite 是"零依赖 + 单文件 + 性能足够"的甜蜜点。

**DeerFlow 为什么是异类**：它把 Postgres 作为生产级推荐——因为 DeerFlow 定位是"研究类长任务 Harness"，跑在服务器上，运维是已知前提。

---

**上一章**：[第 8 章　Sub-Agent 编排](/project/agent-system-patterns-main/08-subagent)
**下一章**：[第 10 章　安全沙箱与执行隔离](/project/agent-system-patterns-main/10-sandbox)
