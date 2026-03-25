# 多项目 Bug 自动修复系统技术方案

## 1. 文档目标

本文档基于当前的产品需求文档 [prd.md](/Users/apple/Desktop/test/bug-workflow/prd.md)，给出一份面向“桌面端 + 本地后台服务”方案的技术设计，用于指导 MVP 研发落地。

本文重点回答以下问题：

- 系统在桌面端场景下如何拆分架构。
- MVP 阶段推荐采用哪些技术栈。
- 本地项目、Bug、Run、日志、工作区如何管理。
- 如何在本机安全地调用 Codex、git 与验证命令。
- 如何同时兼顾单机体验、执行稳定性与后续扩展能力。

本文是技术方案，不是代码实现细节文档。它会锁定关键实现决策，但不会展开到代码级类设计和方法实现。

---

## 2. 方案结论

本项目推荐采用“桌面端壳 + 本地后台服务”的第一种方案，而不是纯 Web 管理台或纯桌面一体化脚本式实现。

### 2.1 核心判断

这个系统的核心约束不是“多人在线协作”，而是：

- 需要访问本机真实仓库路径。
- 需要调用本机 `git`。
- 需要调用本机 `codex` CLI。
- 需要运行项目自己的验证命令。
- 需要查看本地日志、worktree、commit 结果。

这些能力天然更适合“本地桌面应用”作为入口，而不是优先围绕远程服务端设计。

### 2.2 推荐落地形态

推荐结构如下：

1. 桌面端应用负责管理界面。
2. 本地后台服务负责业务逻辑与执行编排。
3. 本地任务执行器负责 run pipeline。
4. 本地数据库负责存储项目、Bug、Run 等元数据。
5. 本地文件系统负责保存 worktree、日志、Prompt 和派生产物。

### 2.3 为什么不做“纯桌面一体化脚本”

不建议把所有逻辑都塞进渲染进程或单个 Electron 页面脚本中，原因是：

- 命令执行和页面生命周期耦合太重。
- 页面关闭、崩溃或刷新可能影响运行中的任务。
- 日志、重试、状态一致性和错误恢复会变差。
- 后续如果要加本地 HTTP 接口、浏览器插件接入或飞书接入，会被迫重构。

因此，MVP 仍然建议保留“控制面”和“执行面”的边界，只是它们都运行在用户自己的电脑上。

---

## 3. 设计原则

### 3.1 设计目标

围绕 PRD，本方案优先保证以下能力：

1. 多项目隔离。
2. 自动修复闭环稳定。
3. 本地仓库执行安全可控。
4. 所有关键步骤可追踪、可审计、可回放。
5. 新增 Bug 来源时不影响核心执行链路。
6. 单机安装和使用成本尽可能低。

### 3.2 关键技术原则

- 桌面入口与执行后台分离。
  桌面 UI 只负责展示、录入和触发；真正访问仓库、调用 Codex、执行命令的逻辑放在本地后台服务中。

- 元数据与工作区分离。
  `Project`、`Bug`、`Run` 等元数据保存在本地数据库；日志、Prompt、工作目录和 diff 摘要保存在文件系统。

- 单次执行强隔离。
  每个 run 使用独立 git worktree 或等价隔离目录，避免污染项目原始工作区。

- 状态驱动。
  以 `Bug`、`Run`、`RunStep` 状态推进系统，不依赖页面内存状态。

- 本地优先，扩展兼容。
  MVP 主要服务本机用户，但接口与模型仍需兼容未来的 localhost HTTP、浏览器插件和外部来源接入。

---

## 4. 推荐技术选型

本方案默认推荐使用 TypeScript 全栈，原因如下：

- 桌面端、后台服务、执行器可共用类型定义。
- Node.js 对文件系统、命令执行、日志流和 git shell 集成成熟。
- 后续增加本地 HTTP 接口、浏览器插件或 webhook 时扩展成本低。

### 4.1 技术栈总览

| 层级 | 推荐技术 | 作用 |
| --- | --- | --- |
| 桌面端壳 | Electron + React + TypeScript | 应用窗口、导航、表单、列表、日志查看 |
| 桌面 UI | React + Tailwind CSS + TanStack Query | 项目管理、Bug 管理、Run 详情和日志展示 |
| 本地后台服务 | Node.js + NestJS 或轻量模块化服务层 | 业务编排、状态管理、接口暴露、任务调度 |
| 本地任务执行器 | Node Worker Thread / 独立后台进程 | 执行 git worktree、Codex、验证命令、commit |
| 数据库 | SQLite | 本机存储项目、Bug、Run、步骤、审计数据 |
| ORM | Prisma | 数据模型、迁移、查询封装 |
| 本地调度 | 数据库任务表 + 内存调度器 | 入队、轮询、串行执行、重试控制 |
| 日志 | Pino + 文件日志 | 应用日志、run 日志、命令日志 |
| 命令执行 | Node `child_process.spawn` 封装层 | 调用 git、Codex、验证命令 |
| 进程通信 | Electron IPC 为主，localhost HTTP 为辅 | UI 与本地后台通信，预留外部接入能力 |

### 4.2 为什么推荐 Electron

Electron 更适合当前场景，原因包括：

- Node 能力成熟，调用本地命令和文件系统更直接。
- 与 React 集成稳定，后台进程与渲染进程边界清晰。
- 若后续要保留本地常驻服务、系统托盘、日志目录打开等能力，实现成本较低。

### 4.3 Tauri 是否可行

Tauri 也可行，但不作为当前默认推荐。原因是本项目的复杂度主要在本地执行引擎，不在窗口性能。MVP 更看重工程实现稳定性和本地 Node 生态集成，Electron 会更顺手。

### 4.4 不推荐的 MVP 方案

- 不建议直接使用远程 PostgreSQL + Redis。
  当前系统主要是单机运行，本地 SQLite 和本地任务调度已经足够，复杂基础设施会拖慢落地。

- 不建议把任务执行放在 React 页面里。
  页面关闭或刷新会直接影响任务稳定性。

- 不建议直接修改项目原始工作目录。
  容易污染用户工作区，也不利于失败恢复。

---

## 5. 总体架构

### 5.1 架构概览

```mermaid
flowchart LR
    U[用户]
    UI[桌面 UI]
    IPC[Electron IPC / Local API]
    APP[本地后台服务]
    DB[(SQLite)]
    SCH[本地调度器]
    EXE[本地任务执行器]
    FS[本地文件系统]
    GIT[本地 Git 仓库]
    CX[Codex CLI]

    U --> UI
    UI --> IPC
    IPC --> APP
    APP --> DB
    APP --> SCH
    SCH --> EXE
    EXE --> DB
    EXE --> FS
    EXE --> GIT
    EXE --> CX
```

### 5.2 架构分层

系统分为四层：

1. 表现层
   桌面 UI，负责项目管理、Bug 管理、Run 查看、日志查看。

2. 应用服务层
   本地后台服务，负责参数校验、状态变更、调度触发、数据读写。

3. 执行层
   本地任务执行器，负责 run pipeline，包括 worktree、Prompt、Codex、验证、commit。

4. 本地基础设施层
   包括 SQLite、文件日志、本地 git 环境、Codex CLI、项目依赖环境。

### 5.3 为什么保留本地后台服务

即使是桌面端，也推荐保留本地后台服务，原因是：

- 页面与任务执行生命周期解耦。
- 任务执行不依赖某个窗口保持打开。
- 状态一致性、日志留存和失败恢复更容易做稳。
- 将来可直接对外开放 localhost API，而不必重写核心逻辑。

### 5.4 服务职责划分

#### 桌面 UI

- 项目创建与配置。
- Bug 创建、列表、筛选、入队。
- Run 列表、Run 详情、日志查看。
- 手动重试、打开日志目录、打开工作区目录。
- 不直接执行 git、Codex 或验证命令。

#### 本地后台服务

- 校验输入参数。
- 管理本地数据库中的项目、Bug、Run 状态。
- 提供给 UI 的 IPC 接口或本地 HTTP 接口。
- 将待执行 Bug 放入本地任务表。
- 拉起或唤醒本地任务执行器。

#### 本地任务执行器

- 从任务表中取出 `pending` run。
- 申请项目级执行锁。
- 创建隔离工作区。
- 生成 Prompt 并调用 Codex。
- 运行验证命令。
- 执行 commit。
- 回写 `Run`、`Bug`、`RunStep`、`VerifyResult` 状态。

---

## 6. 代码仓库结构建议

由于当前项目还没有代码，建议使用 monorepo 组织，结构如下：

```text
apps/
  desktop/
  local-service/
  runner/
packages/
  shared-types/
  db/
  executor/
  git-runtime/
  prompt-builder/
  source-adapters/
  logger/
docs/
  prd.md
  technical-solution.md
```

### 6.1 各模块职责

#### `apps/desktop`

- Electron 主进程。
- React 渲染进程。
- IPC 通道注册。
- 桌面窗口、菜单、系统托盘、打开目录等桌面能力。

#### `apps/local-service`

- 本地业务服务。
- IPC handler 或 localhost HTTP handler。
- 项目、Bug、Run 的管理逻辑。
- 任务入队和调度入口。

#### `apps/runner`

- 本地后台执行器。
- 周期性扫描待执行 run。
- 运行标准化 pipeline。

#### `packages/shared-types`

- 共享枚举、DTO、接口类型。
- 共享状态定义，例如 `BugStatus`、`RunStatus`、`VerificationStatus`。

#### `packages/db`

- Prisma schema。
- SQLite 访问封装。
- Repository 层。

#### `packages/executor`

- run 执行编排器。
- 命令执行器。
- 超时控制、日志写入、步骤状态更新。

#### `packages/git-runtime`

- git 仓库校验。
- worktree 创建和清理。
- branch 创建。
- diff 收集。
- commit 执行。

#### `packages/prompt-builder`

- 将项目配置、Bug 描述、限制条件转换为标准化 Prompt。

#### `packages/source-adapters`

- `manual`、`local-api`、未来 `feishu`、`browser-extension` 等来源适配。

---

## 7. 本地部署与运行方式

### 7.1 MVP 推荐运行形态

MVP 推荐“单应用安装 + 本地多进程协作”：

- 用户安装一个桌面应用。
- 启动后，Electron 主进程拉起本地后台服务。
- 本地后台服务启动或唤醒任务执行器。
- 所有数据和日志都保存在当前用户本机目录。

### 7.2 进程建议

建议至少有三个逻辑角色：

1. Electron 主进程
2. 本地服务进程
3. 执行器进程

对于 MVP，也可以把“本地服务进程”和“执行器进程”先放在同一个 Node 进程里，只要内部明确区分模块边界和生命周期。

### 7.3 本地目录规划

建议在当前用户目录下建立工作目录，例如：

```text
~/Library/Application Support/bugfix-desktop/
  app.db
  runs/
    <runId>/
      workspace/
      logs/
      prompt/
      artifacts/
  config/
  tmp/
```

在非 macOS 环境中，可按各平台标准应用数据目录映射。

说明：

- `app.db` 是 SQLite 数据库。
- `workspace/` 存放当前 run 的 git worktree。
- `logs/` 存放执行日志和命令输出。
- `prompt/` 存放 Prompt 快照。
- `artifacts/` 存放 diff 摘要、验证结果 JSON 等派生产物。

### 7.4 为什么采用 SQLite

SQLite 更适合当前桌面端方案，原因是：

- 无需额外安装数据库服务。
- 单机场景足够稳定。
- Prisma 支持成熟。
- 项目、Bug、Run 数据量在 MVP 阶段很小。
- 安装和升级成本低。

---

## 8. 核心执行模型

### 8.1 为什么使用 git worktree

本系统最大的技术风险之一，是如何在不污染原仓库工作区的前提下执行自动修复。

推荐方案：每次 run 使用独立 `git worktree`。

优点：

- 不直接修改原项目工作目录。
- 同一仓库可为多个 run 建立独立目录。
- 分支天然隔离，便于提交和后续审查。
- 失败时只需清理 worktree，不影响主仓库状态。

### 8.2 单次 run 的标准目录结构

```text
<app-data>/runs/<runId>/
  workspace/
  logs/
    run.log
    codex.log
    verify-01.log
    verify-02.log
  prompt/
    prompt.md
  artifacts/
    diff-summary.json
    verify-results.json
```

### 8.3 单次 run 的执行步骤

每个 run 固定执行以下步骤：

1. `validate_project`
2. `prepare_worktree`
3. `build_prompt`
4. `invoke_codex`
5. `collect_diff`
6. `validate_allowed_paths`
7. `run_verify_cmds`
8. `commit_changes`
9. `finalize`
10. `cleanup`

### 8.4 Run Pipeline 详细说明

#### 步骤 1：校验项目配置

检查项：

- 项目是否存在。
- 项目是否启用。
- `repoPath` 是否存在。
- `repoPath` 是否为 git 仓库。
- `defaultBranch` 是否存在。
- 生效后的 `verifyCmds` 是否为空。

失败处理：

- 直接将 `Run.status` 置为 `failed`。
- `Bug.status` 回写为 `failed`。
- 记录 `errorMessage`。

#### 步骤 2：准备 worktree

执行逻辑：

- 基于 `defaultBranch` 创建任务分支。
- 分支命名建议：`autofix/<projectKey>/<bugId>/<runId>`。
- 使用 `git worktree add` 在 run 目录下创建独立工作区。

注意事项：

- 若分支已存在，应先判断是否为系统遗留。
- 若 worktree 创建失败，立即停止执行。

#### 步骤 3：构造 Prompt

Prompt 必须包含：

- Bug 标题和描述。
- 项目名称、分支名、仓库根路径。
- 允许修改路径。
- 验证命令。
- 明确要求仅修复当前问题，不做无关重构。
- 明确要求输出应可通过验证。

Prompt 产物：

- 保存一份完整 Prompt 到 `prompt/prompt.md`。
- 数据库存储 `promptPath` 或 `promptHash`。

#### 步骤 4：调用 Codex

执行方式：

- 在 `workspace/` 目录下启动 `codex` CLI。
- 标准输出和标准错误统一写入 `logs/codex.log`。
- 执行器监听退出码并记录耗时。

约束控制：

- Prompt 中声明 `allowedPaths`。
- 执行后再做一次 diff 审计，作为第二层限制。

#### 步骤 5：收集变更

执行逻辑：

- 获取 `git status --porcelain`。
- 获取 `git diff --name-only`。
- 生成变更文件清单。
- 输出 diff 摘要到 `artifacts/diff-summary.json`。

#### 步骤 6：校验允许修改路径

执行逻辑：

- 检查所有变更文件是否都位于 `allowedPaths` 内。
- 若任何文件超出范围，立即失败。

失败策略：

- 不进行 commit。
- 保留日志和 diff 摘要。
- 清理 worktree。

#### 步骤 7：执行验证命令

执行逻辑：

- 按顺序串行执行。
- 每条命令使用单独日志文件保存输出。
- 记录开始时间、结束时间、退出码和输出摘要。

默认策略：

- 单条命令默认超时 15 分钟。
- 命令之间不并行，避免资源竞争和日志混乱。

#### 步骤 8：提交变更

执行逻辑：

- 使用固定 commit message 模板。
- 执行 `git add` 和 `git commit`。
- 获取 commit hash。

建议 commit message：

```text
fix(bug): auto-fix <bugId> for <projectKey>
```

#### 步骤 9：回写结果

成功时：

- `Run.status = succeeded`
- `Bug.status = fixed`
- `Bug.verificationStatus = verified_basic`

失败时：

- `Run.status = failed`
- `Bug.status = failed`
- `Bug.verificationStatus` 保持原值或回写 `unverified`

#### 步骤 10：清理

执行逻辑：

- 移除 worktree。
- 保留日志和 artifacts。
- 如果配置了保留调试现场，可在失败时延迟清理。

---

## 9. 并发与调度策略

### 9.1 MVP 调度原则

MVP 阶段建议采用“全局可并发、单项目串行”的调度策略：

- 系统总体可同时执行多个 run。
- 同一个项目同一时刻只允许一个 `running` run。

这样设计的原因：

- 同一项目若同时执行多个 run，容易争抢同一仓库资源。
- 虽然 worktree 能做目录隔离，但验证命令、依赖缓存和项目锁文件仍可能冲突。

### 9.2 本地任务队列设计

桌面端方案不再依赖 Redis + BullMQ，而是使用“数据库任务表 + 本地调度器”。

推荐方式：

- `runs` 表中的 `status = pending` 作为待执行任务来源。
- 本地调度器周期性扫描待执行 run。
- 调度器按项目锁与全局并发限制选择下一个可执行 run。

示例任务载荷：

```json
{
  "runId": "run_xxx",
  "bugId": "bug_xxx",
  "projectId": "proj_xxx",
  "triggeredBy": "local-user"
}
```

### 9.3 单项目锁

建议使用“数据库锁记录 + 进程内互斥”双保险：

- `project_runtime_locks` 表记录当前项目是否被占用。
- 执行器进程内维护一层 `Map<projectId, lock>`。

获取不到锁时：

- 当前 run 保持 `pending` 或标记为 `blocked`。
- 由本地调度器下一轮再次尝试。

### 9.4 调度器建议

建议每 2 到 5 秒轮询一次数据库：

- 扫描 `pending` run。
- 过滤掉项目已锁定的任务。
- 按创建时间升序执行。

MVP 暂不需要复杂优先级系统。

---

## 10. 数据模型设计

本节是对 PRD 中概念模型的技术化展开。数据库默认采用 SQLite，因此字段类型按 SQLite / Prisma 友好的方式描述。

### 10.1 `projects` 表

| 字段 | 类型 | 约束 | 说明 |
| --- | --- | --- | --- |
| `id` | text | PK | 项目主键 |
| `name` | text | not null | 项目名称 |
| `key` | text | unique | 项目唯一标识 |
| `repo_path` | text | not null | 本地仓库路径 |
| `default_branch` | text | not null | 默认分支 |
| `verify_cmds_json` | text | not null | 默认验证命令 JSON |
| `allowed_paths_json` | text | not null | 允许修改路径 JSON |
| `enabled` | integer | not null default 1 | 是否启用 |
| `created_at` | datetime | not null | 创建时间 |
| `updated_at` | datetime | not null | 更新时间 |

索引：

- `uk_projects_key`
- `idx_projects_enabled`

### 10.2 `bugs` 表

| 字段 | 类型 | 约束 | 说明 |
| --- | --- | --- | --- |
| `id` | text | PK | Bug 主键 |
| `project_id` | text | FK | 所属项目 |
| `title` | text | not null | 标题 |
| `description` | text | not null | 描述 |
| `status` | text | not null | `new/queued/running/failed/fixed` |
| `verification_status` | text | not null | `unverified/verified_basic/verified_strict` |
| `source_type` | text | not null | `manual/local-api/...` |
| `verify_cmds_override_json` | text | not null | 覆盖验证命令 JSON |
| `metadata_json` | text | not null | 附加信息 JSON |
| `latest_run_id` | text | nullable | 最新 run |
| `created_at` | datetime | not null | 创建时间 |
| `updated_at` | datetime | not null | 更新时间 |

索引：

- `idx_bugs_project_id`
- `idx_bugs_status`
- `idx_bugs_project_status`
- `idx_bugs_created_at`

### 10.3 `runs` 表

| 字段 | 类型 | 约束 | 说明 |
| --- | --- | --- | --- |
| `id` | text | PK | Run 主键 |
| `bug_id` | text | FK | 关联 Bug |
| `project_id` | text | FK | 冗余项目 ID |
| `status` | text | not null | `pending/running/failed/succeeded` |
| `branch_name` | text | nullable | 任务分支 |
| `workspace_path` | text | nullable | worktree 路径 |
| `log_path` | text | nullable | 日志目录 |
| `prompt_path` | text | nullable | Prompt 路径 |
| `commit_hash` | text | nullable | commit hash |
| `error_stage` | text | nullable | 失败阶段 |
| `error_message` | text | nullable | 失败摘要 |
| `started_at` | datetime | nullable | 开始时间 |
| `ended_at` | datetime | nullable | 结束时间 |
| `created_at` | datetime | not null | 创建时间 |
| `updated_at` | datetime | not null | 更新时间 |

索引：

- `idx_runs_bug_id`
- `idx_runs_project_id`
- `idx_runs_status`
- `idx_runs_created_at`

### 10.4 `run_steps` 表

该表用于把 run 的每个步骤显式化，便于定位失败点。

| 字段 | 类型 | 约束 | 说明 |
| --- | --- | --- | --- |
| `id` | text | PK | 步骤主键 |
| `run_id` | text | FK | 所属 run |
| `step_name` | text | not null | 步骤名 |
| `status` | text | not null | `pending/running/succeeded/failed/skipped` |
| `started_at` | datetime | nullable | 开始时间 |
| `ended_at` | datetime | nullable | 结束时间 |
| `log_file` | text | nullable | 步骤日志文件 |
| `error_message` | text | nullable | 错误摘要 |
| `metadata_json` | text | not null | 扩展信息 JSON |

索引：

- `idx_run_steps_run_id`
- `idx_run_steps_step_name`

### 10.5 `verify_results` 表

| 字段 | 类型 | 约束 | 说明 |
| --- | --- | --- | --- |
| `id` | text | PK | 验证记录主键 |
| `run_id` | text | FK | 所属 run |
| `command_index` | integer | not null | 命令顺序 |
| `command` | text | not null | 验证命令 |
| `status` | text | not null | `succeeded/failed/timeout` |
| `exit_code` | integer | nullable | 退出码 |
| `log_file` | text | nullable | 日志文件 |
| `output_summary` | text | nullable | 输出摘要 |
| `started_at` | datetime | nullable | 开始时间 |
| `ended_at` | datetime | nullable | 结束时间 |

索引：

- `idx_verify_results_run_id`
- `idx_verify_results_run_id_command_index`

### 10.6 `inbound_requests` 表

该表用于记录外部注入来源，便于审计与排障。

| 字段 | 类型 | 约束 | 说明 |
| --- | --- | --- | --- |
| `id` | text | PK | 接入请求 ID |
| `source_type` | text | not null | 来源类型 |
| `request_payload_json` | text | not null | 原始请求体 JSON |
| `normalized_payload_json` | text | nullable | 归一化后内容 JSON |
| `bug_id` | text | nullable | 成功生成的 Bug ID |
| `status` | text | not null | `accepted/rejected` |
| `error_message` | text | nullable | 失败原因 |
| `created_at` | datetime | not null | 创建时间 |

### 10.7 `project_runtime_locks` 表

该表用于记录项目级运行锁，避免同一项目并发执行。

| 字段 | 类型 | 约束 | 说明 |
| --- | --- | --- | --- |
| `project_id` | text | PK | 项目 ID |
| `run_id` | text | not null | 当前持锁 run |
| `locked_at` | datetime | not null | 加锁时间 |
| `expires_at` | datetime | nullable | 锁过期时间 |

---

## 11. 领域服务拆分

### 11.1 ProjectService

职责：

- 创建项目。
- 校验仓库路径和 git 仓库合法性。
- 读取与更新项目配置。
- 提供项目状态查询。

关键方法建议：

- `createProject()`
- `listProjects()`
- `getProjectById()`
- `updateProject()`
- `validateProjectRepo()`

### 11.2 BugService

职责：

- 创建 Bug。
- 列表查询。
- 详情查询。
- 入队控制。
- Bug 与 Run 状态联动。

关键方法建议：

- `createBug()`
- `listBugs()`
- `getBugDetail()`
- `enqueueBug()`
- `markBugRunning()`
- `markBugFixed()`
- `markBugFailed()`

### 11.3 RunService

职责：

- 创建 run。
- 管理步骤状态。
- 写入运行结果。
- 汇总运行信息给 UI 展示。

关键方法建议：

- `createPendingRun()`
- `startRun()`
- `finishRunSuccess()`
- `finishRunFailure()`
- `recordRunStep()`
- `recordVerifyResult()`

### 11.4 SchedulerService

职责：

- 扫描待执行 run。
- 申请项目锁。
- 选择可执行 run。
- 调用执行器。

关键方法建议：

- `scanPendingRuns()`
- `pickRunnableRuns()`
- `acquireProjectLock()`
- `releaseProjectLock()`

### 11.5 ExecutionService

职责：

- 组织 run pipeline。
- 调用 git runtime、Prompt builder、命令执行器和日志器。

关键方法建议：

- `executeRun(runId)`
- `prepareWorkspace()`
- `invokeCodex()`
- `validateDiffPaths()`
- `runVerifyCommands()`
- `commitChanges()`

### 11.6 SourceAdapterService

职责：

- 将外部来源映射到统一 `CreateBugCommand`。
- 记录原始请求。
- 处理来源级校验。

关键方法建议：

- `normalizeInboundRequest()`
- `createBugFromSource()`

---

## 12. 本地接口设计

桌面端方案中，接口分为两层：

1. UI 到本地后台的内部接口
2. 外部来源到本地后台的扩展接口

### 12.1 UI 内部接口

推荐优先采用 Electron IPC。原因是：

- 类型约束更直接。
- 不需要额外暴露网络端口。
- 更适合本地桌面 UI 与后台通信。

建议使用统一命令风格：

- `project:create`
- `project:list`
- `project:get`
- `project:update`
- `project:validate`
- `bug:create`
- `bug:list`
- `bug:get`
- `bug:enqueue`
- `run:get`
- `run:listByBug`
- `run:listLogs`
- `run:readLog`

### 12.2 本地 localhost API

为未来浏览器插件、CLI 或外部脚本接入，建议在 MVP 就预留 localhost HTTP 接口层，但可以先只暴露最小集。

建议默认监听：

```text
http://127.0.0.1:<port>
```

端口可在配置文件中管理。

### 12.3 推荐的本地 HTTP 路由

#### `POST /local/projects`

作用：
创建项目。

请求示例：

```json
{
  "name": "Web Admin",
  "key": "web-admin",
  "repoPath": "/Users/apple/projects/web-admin",
  "defaultBranch": "main",
  "verifyCmds": ["pnpm lint", "pnpm test"],
  "allowedPaths": ["src/", "tests/"]
}
```

#### `GET /local/projects`

作用：
获取项目列表。

#### `GET /local/projects/:id`

作用：
获取项目详情。

#### `PATCH /local/projects/:id`

作用：
更新项目信息与默认执行配置。

#### `POST /local/projects/:id/validate`

作用：
手动校验仓库路径、分支和基础执行环境。

### 12.4 Bug 接口

#### `POST /local/bugs`

作用：
手动创建 Bug。

请求示例：

```json
{
  "projectId": "proj_123",
  "title": "登录页提交后白屏",
  "description": "用户点击提交按钮后页面空白，控制台提示 undefined is not a function",
  "verifyCmdsOverride": ["pnpm test login-form"],
  "metadata": {
    "priority": "high"
  }
}
```

#### `GET /local/bugs`

支持参数：

- `projectId`
- `status`
- `page`
- `pageSize`

#### `GET /local/bugs/:id`

作用：
获取 Bug 详情。

#### `POST /local/bugs/:id/enqueue`

作用：
将 Bug 入队并创建 run。

响应示例：

```json
{
  "bugId": "bug_123",
  "runId": "run_123",
  "status": "queued"
}
```

### 12.5 Run 接口

#### `GET /local/runs/:id`

作用：
获取 run 详情。

#### `GET /local/bugs/:id/runs`

作用：
获取某个 Bug 的历史 run 列表。

#### `GET /local/runs/:id/logs`

作用：
获取日志目录下的文件索引。

#### `GET /local/runs/:id/logs/:fileName`

作用：
读取单个日志文件内容。

#### `POST /local/runs/:id/retry`

作用：
基于失败 run 对应的 Bug 发起重试入队。

### 12.6 外部接入接口

#### `POST /local/inbound/bugs`

作用：
外部系统注入 Bug。

请求示例：

```json
{
  "projectKey": "web-admin",
  "title": "订单页保存失败",
  "description": "调用保存接口返回 500",
  "sourceType": "local-api",
  "metadata": {
    "from": "feishu"
  }
}
```

---

## 13. 状态流转设计

### 13.1 Bug 状态流转

```mermaid
stateDiagram-v2
    [*] --> new
    new --> queued
    queued --> running
    running --> fixed
    running --> failed
    failed --> queued
```

规则：

- `new -> queued` 仅允许通过入队动作触发。
- `queued -> running` 仅允许调度器成功拉起 run 时触发。
- `running -> fixed` 需要验证通过且 commit 成功。
- `running -> failed` 可发生在任意执行步骤。
- `failed -> queued` 表示重试。

### 13.2 Run 状态流转

```mermaid
stateDiagram-v2
    [*] --> pending
    pending --> running
    running --> succeeded
    running --> failed
```

### 13.3 验证状态流转

```mermaid
stateDiagram-v2
    [*] --> unverified
    unverified --> verified_basic
    verified_basic --> verified_strict
```

---

## 14. Prompt 设计

### 14.1 Prompt 目标

Prompt 不是简单拼接 Bug 描述，而是把运行环境和约束明确交给 Codex，尽量减少无关修改和越界操作。

### 14.2 Prompt 组成

建议拆成五段：

1. 任务背景
2. Bug 描述
3. 项目上下文
4. 修改约束
5. 完成标准

### 14.3 Prompt 模板示意

```text
你正在修复一个项目中的单个 Bug。

【项目】
- 项目名: {{projectName}}
- 仓库路径: {{repoPath}}
- 当前任务分支: {{branchName}}

【Bug】
- 标题: {{bugTitle}}
- 描述: {{bugDescription}}

【允许修改范围】
{{allowedPaths}}

【验证命令】
{{verifyCmds}}

【要求】
1. 只修复当前 Bug，不做无关重构。
2. 仅修改允许范围内的文件。
3. 修改后需要保证验证命令可通过。
4. 如果无法完成，请保留可诊断信息。
```

### 14.4 Prompt 安全策略

- Prompt 是第一层限制。
- diff 路径校验是第二层限制。
- 执行器不信任 Prompt 自身的约束效果，必须做结果审计。

---

## 15. Git 与工作区管理

### 15.1 项目校验

创建项目和执行 run 时都需要执行一次轻量校验：

- `test -d <repoPath>`
- `git -C <repoPath> rev-parse --is-inside-work-tree`
- `git -C <repoPath> show-ref --verify refs/heads/<defaultBranch>` 或兼容远程分支解析

### 15.2 分支策略

建议命名：

```text
autofix/<projectKey>/<bugId>/<runId>
```

优点：

- 唯一性高。
- 容易从分支名反查 Bug 和 Run。

### 15.3 worktree 生命周期

创建：

- 从 `defaultBranch` 切出任务分支。
- 挂载到 run 专属目录。

运行：

- 所有命令都在 worktree 根目录执行。

销毁：

- run 完成后执行 `git worktree remove`。
- 如清理失败，标记为 `cleanup_warning` 并告警，但不影响 run 主结果。

### 15.4 变更文件审计

建议使用：

- `git diff --name-only`
- `git status --porcelain`

审计规则：

- 改动文件必须全部位于 `allowedPaths`。
- 若 `allowedPaths` 为空，默认按“高风险配置”处理，MVP 直接拒绝执行。

说明：
PRD 中 `allowedPaths` 允许为空，但从技术安全角度更建议在 MVP 中禁止为空。这样实现更稳，也更符合自动修复系统的风险控制。

---

## 16. 命令执行与日志设计

### 16.1 命令执行器封装

建议封装统一 `CommandRunner`，屏蔽所有 git、Codex、验证命令执行细节。

核心能力：

- 指定工作目录。
- 指定环境变量。
- 捕获 stdout/stderr。
- 实时写日志。
- 超时终止。
- 返回退出码和耗时。

### 16.2 日志分层

建议分三层日志：

#### 应用日志

用途：

- 本地服务和执行器自身行为日志。
- 例如入队、出队、状态切换、异常栈。

#### Run 日志

用途：

- 针对某个 run 的总日志。

#### 命令日志

用途：

- 针对 Codex 和每条验证命令的原始输出。

### 16.3 日志文件命名

建议：

- `run.log`
- `codex.log`
- `verify-01.log`
- `verify-02.log`

### 16.4 日志读取

桌面 UI 不直接访问任意文件路径。

由本地后台服务提供：

- 日志文件列表接口。
- 指定日志文件内容读取接口。

后续可扩展：

- 执行中的日志流式展示。

---

## 17. 外部来源适配设计

### 17.1 适配目标

不论 Bug 从哪里来，最终都转换成统一命令对象：

```ts
type CreateBugCommand = {
  projectId: string;
  title: string;
  description: string;
  sourceType: string;
  metadata?: Record<string, unknown>;
  verifyCmdsOverride?: string[];
};
```

### 17.2 适配器接口

```ts
interface SourceAdapter {
  sourceType: string;
  normalize(payload: unknown): Promise<CreateBugCommand>;
}
```

### 17.3 MVP 来源

- `manual`
- `local-api`

### 17.4 后续来源

- `feishu`
- `browser-extension`
- `webhook`

这样做的好处：

- 核心执行链路完全不知道 Bug 的来源细节。
- 来源扩展不影响 `BugService`、`RunService`、`ExecutionService` 的主要逻辑。

---

## 18. 权限与安全设计

虽然 PRD 没有要求复杂权限体系，但技术方案仍建议保留最小安全边界。

### 18.1 最小角色

- `admin`
  可以管理项目、创建 Bug、入队、查看所有结果。

- `operator`
  可以创建 Bug、入队、查看结果，但不能修改项目关键配置。

如果 MVP 暂不做登录，也建议在本地数据库中预留 `actorId` 和 `actorRole` 字段，便于后续扩展。

### 18.2 路径安全

- `repoPath` 必须是白名单根目录下的路径。
- `allowedPaths` 必须位于仓库内。
- 禁止使用 `..` 等相对路径逃逸。

### 18.3 命令安全

- 验证命令来自项目配置或 Bug 覆盖配置，因此必须被视为受信但有风险的输入。
- 执行器进程应在受控用户下运行，不应使用 root。
- 为每条命令设置超时和输出大小限制。

### 18.4 本地服务安全

- localhost HTTP 如果开放，默认仅监听 `127.0.0.1`。
- 可选增加本地 token 校验，防止其他本地进程随意调用。
- 对桌面 UI 使用 IPC 时，严格限制可调用的方法白名单。

### 18.5 密钥与环境变量

若未来需要 Codex token 或其他接入凭证，建议：

- 通过环境变量或本机系统钥匙串注入。
- 不写入数据库明文。
- 不写入 run 日志。

---

## 19. 失败恢复与补偿策略

### 19.1 失败分类

建议按阶段分类失败：

- `project_validation_failed`
- `workspace_prepare_failed`
- `codex_failed`
- `diff_validation_failed`
- `verify_failed`
- `commit_failed`
- `cleanup_failed`

### 19.2 补偿原则

- run 主流程失败时，不自动重试 commit 或验证。
- 对于本地进程瞬时异常，可允许调度器重新扫描 `pending` run。
- 对于仓库状态、验证命令失败、越界修改等业务错误，不自动重试。

### 19.3 清理失败处理

若 run 已有主结果，但清理 worktree 失败：

- 不应覆盖主结果为失败。
- 在 `Run` 扩展字段中记录清理告警。
- 提供“后台清理任务”或“手动清理”入口。

### 19.4 应用重启恢复

桌面端方案必须处理“应用重启后如何恢复”的问题。

建议策略：

- 应用启动时扫描 `runs.status in ('pending', 'running')` 的记录。
- 对 `running` 但无活动锁的 run，标记为 `failed` 或 `interrupted`。
- 对 `pending` run 重新进入调度器。

---

## 20. 可观测性设计

### 20.1 本地可观测性目标

桌面端不要求一开始接 Prometheus，但仍需要最小可观测性：

- 能看到最近运行情况。
- 能知道失败集中在哪个步骤。
- 能快速定位某次 run 的日志目录和错误原因。

### 20.2 建议指标

建议在本地数据库或应用统计模块中保存以下指标：

- `bug_runs_total`
- `bug_runs_success_total`
- `bug_runs_failed_total`
- `bug_run_duration_ms`
- `verify_command_duration_ms`
- `project_lock_wait_ms`

### 20.3 告警与提示

MVP 可先用桌面通知和应用内告警代替完整监控：

- 连续 N 次 run 失败。
- 某项目长时间处于锁定状态。
- 执行器心跳异常。
- SQLite 数据库损坏或不可写。

---

## 21. 测试方案

### 21.1 单元测试

覆盖：

- DTO 参数校验。
- 状态机转换。
- `allowedPaths` 校验。
- 来源适配器归一化。
- Prompt 构造。
- 调度器选择逻辑。

### 21.2 集成测试

覆盖：

- 创建项目 -> 创建 Bug -> 入队 -> run 成功。
- 项目无效 -> run 失败。
- Codex 产生越界文件 -> run 失败。
- 验证命令失败 -> run 失败。
- commit 失败 -> run 失败。
- 应用重启后 `pending` run 可继续执行。

### 21.3 端到端测试

建议使用一个专门的测试仓库：

- 仓库中预置可确定复现的 Bug。
- 使用 mock Codex 或伪执行器替代真实 Codex。
- 通过桌面端界面或本地接口驱动完整流程。

### 21.4 Mock 策略

MVP 阶段建议抽象 `CodexClient` 接口：

```ts
interface CodexClient {
  run(promptPath: string, workspacePath: string): Promise<{
    exitCode: number;
    durationMs: number;
  }>;
}
```

这样：

- 测试环境可用 Fake Codex。
- 线上环境使用真实 Codex CLI 实现。

---

## 22. 桌面端 UI 设计建议

### 22.1 主要页面

建议 MVP 至少包含以下页面：

1. 项目列表页
2. 项目详情页
3. Bug 列表页
4. Bug 详情页
5. Run 详情页
6. 设置页

### 22.2 项目列表页

展示：

- 项目名
- `key`
- 仓库路径
- 默认分支
- 启用状态

操作：

- 新建项目
- 编辑项目
- 校验项目环境

### 22.3 Bug 列表页

展示：

- 标题
- 所属项目
- Bug 状态
- 验证状态
- 创建时间
- 最新 run 状态

操作：

- 创建 Bug
- 项目筛选
- 入队
- 重试

### 22.4 Run 详情页

展示：

- run 状态
- 分支名
- commit hash
- 步骤执行情况
- 验证命令结果
- 日志文件列表

操作：

- 查看日志
- 打开日志目录
- 打开工作区目录

---

## 23. 实施计划

### Phase 1：桌面端基础骨架

目标：

- 搭建 Electron + React 工程。
- 建立 SQLite 和 Prisma。
- 实现项目、Bug、Run 基础模型。

交付：

- 桌面窗口和基础导航。
- 项目创建 / 列表 / 详情。
- Bug 创建 / 列表 / 详情。

### Phase 2：本地服务与调度

目标：

- 实现本地后台服务。
- 打通 IPC。
- 实现数据库任务表和本地调度器。

交付：

- Bug 入队能力。
- `pending -> running` 的基础状态流转。
- 项目级锁。

### Phase 3：执行闭环

目标：

- 打通 run pipeline。
- 接入 git worktree。
- 接入 Codex CLI。
- 接入验证命令和 commit。

交付：

- 从 `queued` 到 `fixed/failed` 的完整执行链路。
- 结构化日志与 run step。

### Phase 4：结果查看与稳定性

目标：

- 补齐 run 详情页和日志查看。
- 增加失败分类、重启恢复和清理能力。

交付：

- run 详情、步骤详情、日志查看。
- 更稳定的本地执行体验。

### Phase 5：外部接入

目标：

- 暴露最小 localhost HTTP 接口。
- 接入第一个外部来源。

交付：

- `POST /local/inbound/bugs`
- `SourceAdapter` 框架

---

## 24. MVP 边界内的关键实现决策

为减少实施时反复做决策，建议直接锁定以下默认方案：

1. 桌面端采用 Electron + React，后台采用本地 Node 服务。
2. 数据库采用 SQLite，使用 Prisma 管理模型和迁移。
3. UI 与后台优先通过 Electron IPC 通信。
4. 外部接入通过 localhost HTTP 作为扩展入口。
5. 单次 run 采用 git worktree 隔离，不直接修改原仓库目录。
6. 单项目同一时刻只允许一个运行中的 run。
7. `allowedPaths` 在 MVP 中要求非空，否则拒绝执行。
8. 验证命令串行执行，默认单条超时 15 分钟。
9. 成功标准是“Codex 成功 + 路径审计通过 + 所有验证命令通过 + commit 成功”。
10. 成功后仅保留本地 commit，不自动 push。
11. run 日志和 Prompt 快照落文件系统，元数据落 SQLite。
12. 外部来源统一收口到 `CreateBugCommand`，不得绕过标准 Bug 创建流程。

---

## 25. 主要风险与对应方案

| 风险 | 影响 | 应对方案 |
| --- | --- | --- |
| 直接修改原仓库导致污染 | 高 | 使用 git worktree 隔离 |
| 同项目并发执行导致冲突 | 高 | 项目级锁 + 本地调度器串行控制 |
| Codex 越界修改文件 | 高 | Prompt 约束 + diff 路径审计双重控制 |
| 验证命令不可控或过慢 | 高 | 串行执行 + 超时 + 日志记录 |
| 本地应用异常退出导致状态悬挂 | 中 | 启动恢复扫描 + 锁清理机制 |
| 日志不完整无法排障 | 高 | 步骤日志、命令日志、错误阶段字段 |
| 外部来源污染核心模型 | 中 | 适配器归一化 + `inbound_requests` 审计表 |

---

## 26. 结论

这套技术方案的核心是：用桌面端承载管理体验，用本地后台服务管理状态和调度，用本地执行器操作仓库，用 git worktree 做强隔离，用 SQLite 管理元数据，用日志和步骤表保证可追踪，用来源适配层保证未来扩展。

对于当前 PRD，这是一条更贴合真实使用场景的实现路径。它既保留了工程上的分层和稳定性，又避免了为远程部署、Redis、PostgreSQL 和多人在线协作提前付出过高复杂度。真正的实施重点仍然不在页面，而在本地执行链路、工作区隔离、路径审计、调度恢复和失败追踪。只要这五部分设计稳，整个桌面端版本就会具备很强的可用性。
