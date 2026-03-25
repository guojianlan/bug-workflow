# 多项目 Bug 自动修复系统开发任务清单

## 1. 文档目标

本文档基于 [prd.md](/Users/apple/Desktop/test/bug-workflow/prd.md) 和 [technical-solution.md](/Users/apple/Desktop/test/bug-workflow/technical-solution.md) 拆分开发任务，目的是把当前方案转成可排期、可分工、可验收的实施清单。

本文默认面向桌面端 MVP，技术前提如下：

- 桌面端采用 `Electron + React`
- 本地后台采用 `Node.js`
- 本地数据库采用 `SQLite + Prisma`
- UI 与后台优先通过 `Electron IPC` 通信
- 单次 run 采用 `git worktree` 隔离

---

## 2. 使用方式

### 2.1 任务粒度原则

每个任务都尽量满足以下条件：

- 可以由单个开发者独立完成
- 有明确输入输出
- 有可验证的完成标准
- 能看出前置依赖

### 2.2 状态建议

建议在实际执行时给每个任务标记以下状态：

- `todo`
- `in_progress`
- `blocked`
- `done`

### 2.3 优先级说明

- `P0`
  MVP 主链路必需，缺少则无法形成闭环

- `P1`
  明显提升稳定性或可用性，建议在 MVP 同期完成

- `P2`
  后续增强项，不影响 MVP 首轮可交付

---

## 3. 完成定义

MVP 完成的判断标准如下：

1. 用户可以在桌面端创建和管理项目。
2. 用户可以在桌面端创建 Bug、查看 Bug，并将 Bug 入队。
3. 本地后台可以调度 `pending` run 并拉起执行器。
4. 执行器可以完成 `git worktree -> Codex -> verify -> commit -> 回写状态` 的闭环。
5. 用户可以查看 run 详情、验证结果和日志。
6. 系统重启后不会丢失元数据，且 `pending` run 可恢复调度。

---

## 4. 开发阶段总览

### Phase 1：工程骨架与基础模型

目标：

- 搭建 monorepo 与桌面端基础结构
- 建立 SQLite、Prisma、共享类型
- 打通项目和 Bug 的基础数据读写

### Phase 2：本地服务与调度

目标：

- 建立本地后台服务
- 打通 IPC
- 建立入队、任务扫描、项目级锁

### Phase 3：执行闭环

目标：

- 完成 run pipeline
- 接入 git worktree、Codex CLI、验证命令和 commit

### Phase 4：结果查看与稳定性

目标：

- 完善 run 详情、日志查看、失败分类、重启恢复和清理

### Phase 5：外部接入

目标：

- 暴露最小 localhost HTTP 接口
- 支持统一外部来源注入

---

## 5. 任务清单

## 5.1 Phase 1：工程骨架与基础模型

### T-001 建立 monorepo 基础结构

- 优先级：`P0`
- 模块：`repo / desktop / local-service / runner / packages`
- 目标：创建与技术方案一致的目录结构和包管理方式。
- 产出：
  - `apps/desktop`
  - `apps/local-service`
  - `apps/runner`
  - `packages/shared-types`
  - `packages/db`
  - `packages/executor`
  - `packages/git-runtime`
  - `packages/prompt-builder`
  - `packages/source-adapters`
  - `packages/logger`
- 依赖：无
- 验收标准：
  - 所有 package 可被统一安装依赖
  - 根目录可执行统一开发命令
  - TypeScript path / workspace 配置可正常工作

### T-002 搭建桌面应用基础骨架

- 优先级：`P0`
- 模块：`apps/desktop`
- 目标：搭建 Electron 主进程和 React 渲染进程基础工程。
- 产出：
  - Electron 主进程入口
  - React 应用入口
  - 开发环境热更新方案
  - 基础路由和布局
- 依赖：`T-001`
- 验收标准：
  - 本地可启动桌面窗口
  - 渲染进程可正常显示基础页面
  - 主进程和渲染进程能稳定联动

### T-003 建立共享类型包

- 优先级：`P0`
- 模块：`packages/shared-types`
- 目标：统一核心枚举、DTO 和领域类型，避免前后端状态不一致。
- 产出：
  - `BugStatus`
  - `RunStatus`
  - `VerificationStatus`
  - `ProjectDTO`
  - `BugDTO`
  - `RunDTO`
  - IPC 事件名常量
- 依赖：`T-001`
- 验收标准：
  - 桌面端、后台服务、执行器可共享同一套类型
  - 状态枚举与技术方案保持一致

### T-004 初始化 SQLite 与 Prisma

- 优先级：`P0`
- 模块：`packages/db`
- 目标：搭建本地数据库访问层，形成最小可迁移的数据能力。
- 产出：
  - Prisma 配置
  - SQLite 连接
  - 迁移目录
  - 初始化脚本
- 依赖：`T-001`
- 验收标准：
  - 应用首次启动可自动初始化数据库
  - 本地可执行 Prisma migration
  - 应用重启后数据持久存在

### T-005 实现核心数据表

- 优先级：`P0`
- 模块：`packages/db`
- 目标：落地技术方案中的核心表结构。
- 产出：
  - `projects`
  - `bugs`
  - `runs`
  - `run_steps`
  - `verify_results`
  - `inbound_requests`
  - `project_runtime_locks`
- 依赖：`T-004`
- 验收标准：
  - 所有核心表可正常迁移
  - 主键、唯一键、基础索引可用
  - JSON 字段存储策略已明确

### T-006 建立应用数据目录管理器

- 优先级：`P0`
- 模块：`packages/config` 或 `packages/logger` 附近实现
- 目标：统一管理 `app.db`、`runs/`、`logs/`、`tmp/` 等目录。
- 产出：
  - 应用数据根目录解析
  - 目录自动创建逻辑
  - 平台兼容处理
- 依赖：`T-001`
- 验收标准：
  - macOS 下目录创建正确
  - 后续 Runner 可依赖该目录管理器

### T-007 建立 Project Repository 与 Bug Repository

- 优先级：`P0`
- 模块：`packages/db`
- 目标：封装项目和 Bug 的基础 CRUD 数据访问。
- 产出：
  - Project Repository
  - Bug Repository
  - 基础查询方法
- 依赖：`T-005`
- 验收标准：
  - 可创建、更新、查询项目
  - 可创建、更新、查询 Bug

### T-008 实现项目管理 UI 基础页

- 优先级：`P0`
- 模块：`apps/desktop`
- 目标：支持项目列表、项目创建、项目详情的桌面界面。
- 产出：
  - 项目列表页
  - 项目创建弹窗或页面
  - 项目详情页
- 依赖：`T-002`, `T-003`
- 验收标准：
  - 可通过 UI 创建项目
  - 可查看项目列表和详情
  - 页面状态与数据库实际数据一致

### T-009 实现 Bug 管理 UI 基础页

- 优先级：`P0`
- 模块：`apps/desktop`
- 目标：支持 Bug 列表、创建 Bug、查看 Bug 详情。
- 产出：
  - Bug 列表页
  - Bug 创建表单
  - Bug 详情页
- 依赖：`T-002`, `T-003`
- 验收标准：
  - 可通过 UI 创建 Bug
  - 可按项目查看 Bug
  - 新建 Bug 默认状态为 `new`

### T-010 打通最小项目/ Bug 数据读写链路

- 优先级：`P0`
- 模块：`desktop + local-service + db`
- 目标：让 UI 创建项目和 Bug 时真正写入本地数据库。
- 产出：
  - 创建项目链路
  - 查询项目链路
  - 创建 Bug 链路
  - 查询 Bug 链路
- 依赖：`T-007`, `T-008`, `T-009`
- 验收标准：
  - UI 操作后数据库记录真实变化
  - 重启应用后数据仍存在

## 5.2 Phase 2：本地服务与调度

### T-011 建立本地后台服务骨架

- 优先级：`P0`
- 模块：`apps/local-service`
- 目标：搭建本地业务服务，作为桌面端控制面。
- 产出：
  - 服务启动入口
  - 模块注册机制
  - 基础日志
  - 生命周期管理
- 依赖：`T-001`
- 验收标准：
  - 桌面应用启动时可拉起本地服务
  - 本地服务异常时有日志可查

### T-012 建立 Electron IPC 通信层

- 优先级：`P0`
- 模块：`apps/desktop + apps/local-service`
- 目标：建立 UI 和本地后台之间的主通信通道。
- 产出：
  - IPC handler 注册
  - IPC 调用封装
  - 错误处理统一格式
- 依赖：`T-011`, `T-002`, `T-003`
- 验收标准：
  - UI 可通过 IPC 调用后台服务
  - 请求失败时可返回明确错误

### T-013 实现 ProjectService

- 优先级：`P0`
- 模块：`apps/local-service`
- 目标：封装项目相关业务逻辑，而不是直接在 UI 里拼数据库调用。
- 产出：
  - `createProject`
  - `listProjects`
  - `getProjectById`
  - `updateProject`
  - `validateProjectRepo`
- 依赖：`T-007`, `T-011`
- 验收标准：
  - 项目校验规则统一在服务层生效
  - UI 和未来本地 HTTP 复用相同业务逻辑

### T-014 实现 BugService

- 优先级：`P0`
- 模块：`apps/local-service`
- 目标：统一封装 Bug 创建、列表查询、详情查询和入队逻辑。
- 产出：
  - `createBug`
  - `listBugs`
  - `getBugDetail`
  - `enqueueBug`
- 依赖：`T-007`, `T-011`
- 验收标准：
  - 入队前状态检查和项目启用校验在服务层完成
  - Bug 主状态流转符合技术方案

### T-015 实现 Run Repository 与 RunService

- 优先级：`P0`
- 模块：`packages/db + apps/local-service`
- 目标：支持创建 run、更新 run 状态、记录 run 详情和步骤。
- 产出：
  - Run Repository
  - RunService
  - `createPendingRun`
  - `startRun`
  - `finishRunSuccess`
  - `finishRunFailure`
- 依赖：`T-005`, `T-011`
- 验收标准：
  - Bug 入队时会创建对应 run
  - run 状态变更可持久化

### T-016 实现 Bug 入队动作

- 优先级：`P0`
- 模块：`desktop + local-service`
- 目标：让用户可以在 Bug 列表或详情页触发入队，并创建 `pending` run。
- 产出：
  - 入队按钮
  - 入队确认交互
  - 入队成功提示
- 依赖：`T-014`, `T-015`, `T-009`
- 验收标准：
  - 入队后 Bug 状态变为 `queued`
  - 生成 `pending` run
  - 非法状态 Bug 无法重复入队

### T-017 建立本地调度器骨架

- 优先级：`P0`
- 模块：`apps/runner`
- 目标：实现定时扫描 `pending` run 的基础能力。
- 产出：
  - 调度循环
  - 扫描器
  - 停止与重启机制
- 依赖：`T-011`, `T-015`
- 验收标准：
  - 调度器可识别待执行 run
  - 调度器可周期性工作

### T-018 实现项目级锁

- 优先级：`P0`
- 模块：`runner + db`
- 目标：避免同一项目并发执行多个 run。
- 产出：
  - `project_runtime_locks` 表读写
  - 进程内互斥控制
  - 锁释放逻辑
- 依赖：`T-017`, `T-005`
- 验收标准：
  - 同一项目同时最多一个 `running` run
  - 任务异常结束时锁可正确释放或回收

### T-019 实现 `queued -> running` 状态推进

- 优先级：`P0`
- 模块：`local-service + runner`
- 目标：让调度器真正拉起可执行 run，并推进 Bug 与 Run 状态。
- 产出：
  - 待执行 run 选择器
  - 状态推进逻辑
  - 调度日志
- 依赖：`T-017`, `T-018`
- 验收标准：
  - 被选中的 run 状态改为 `running`
  - 对应 Bug 状态改为 `running`
  - 不可执行的 run 不会误启动

## 5.3 Phase 3：执行闭环

### T-020 建立统一日志组件

- 优先级：`P0`
- 模块：`packages/logger`
- 目标：统一应用日志、run 日志和命令日志写入。
- 产出：
  - Logger 工具
  - run 日志目录管理
  - 命名规范
- 依赖：`T-006`
- 验收标准：
  - 应用层与执行层都能写统一格式日志
  - run 目录下能生成对应日志文件

### T-021 建立 CommandRunner

- 优先级：`P0`
- 模块：`packages/executor`
- 目标：封装本地命令执行能力，供 git、Codex、验证命令复用。
- 产出：
  - `spawn` 封装
  - 超时控制
  - stdout/stderr 捕获
  - 日志输出
- 依赖：`T-020`
- 验收标准：
  - 可指定工作目录与环境变量
  - 超时后能主动终止
  - 返回退出码、耗时和日志文件路径

### T-022 建立 Git Runtime

- 优先级：`P0`
- 模块：`packages/git-runtime`
- 目标：把所有 git 相关行为封装成可复用运行时。
- 产出：
  - 仓库校验
  - 分支检查
  - worktree 创建
  - worktree 删除
  - diff 收集
  - commit 执行
- 依赖：`T-021`
- 验收标准：
  - 输入合法项目路径后可完成完整 git 生命周期操作
  - 失败信息足够明确

### T-023 实现 Prompt Builder

- 优先级：`P0`
- 模块：`packages/prompt-builder`
- 目标：将 Bug、项目配置和执行限制转换成标准 Prompt。
- 产出：
  - Prompt 模板
  - Prompt 渲染器
  - Prompt 文件写入
- 依赖：`T-003`, `T-006`
- 验收标准：
  - Prompt 包含项目上下文、允许修改范围、验证命令和完成标准
  - Prompt 快照被保存到 run 目录

### T-024 抽象 CodexClient

- 优先级：`P0`
- 模块：`packages/executor`
- 目标：将真实 Codex 调用与执行编排解耦，便于测试和替换。
- 产出：
  - `CodexClient` 接口
  - CLI 实现
  - Fake 实现
- 依赖：`T-021`, `T-023`
- 验收标准：
  - 执行器可通过接口调用真实或假实现
  - 测试环境无需真实 Codex 也能跑通链路

### T-025 实现 ExecutionService 骨架

- 优先级：`P0`
- 模块：`packages/executor + apps/runner`
- 目标：建立 run pipeline 的主编排器。
- 产出：
  - `executeRun(runId)`
  - 步骤调用框架
  - 统一异常捕获
- 依赖：`T-022`, `T-023`, `T-024`, `T-015`
- 验收标准：
  - 可按固定步骤运行 run
  - 任意一步失败时有统一失败出口

### T-026 实现 `validate_project` 步骤

- 优先级：`P0`
- 模块：`executor`
- 目标：在 run 启动时校验项目启用状态、仓库路径、默认分支和验证命令。
- 产出：
  - 项目校验步骤
  - 错误分类
- 依赖：`T-025`
- 验收标准：
  - 非法项目配置会直接中断 run
  - 失败原因进入 `error_stage` 和 `error_message`

### T-027 实现 `prepare_worktree` 步骤

- 优先级：`P0`
- 模块：`git-runtime + executor`
- 目标：为单次 run 创建独立任务分支和 worktree。
- 产出：
  - 分支命名规则
  - worktree 创建逻辑
  - workspace 目录记录
- 依赖：`T-022`, `T-025`
- 验收标准：
  - run 启动时会获得独立工作目录
  - 原仓库目录不会被直接修改

### T-028 实现 `build_prompt` 与 `invoke_codex` 步骤

- 优先级：`P0`
- 模块：`prompt-builder + executor`
- 目标：让执行器能生成 Prompt 并调用 Codex 尝试修复。
- 产出：
  - Prompt 文件
  - Codex 执行结果
  - `codex.log`
- 依赖：`T-023`, `T-024`, `T-025`
- 验收标准：
  - 执行器可在 worktree 中调用 Codex
  - Codex 标准输出和错误输出被记录

### T-029 实现 diff 收集与路径审计

- 优先级：`P0`
- 模块：`git-runtime + executor`
- 目标：收集变更文件并严格检查是否越过 `allowedPaths`。
- 产出：
  - `diff-summary.json`
  - 变更文件清单
  - 越界校验器
- 依赖：`T-027`, `T-028`
- 验收标准：
  - 变更文件清单可生成
  - 越界文件会让 run 失败

### T-030 实现验证命令执行器

- 优先级：`P0`
- 模块：`executor`
- 目标：支持按顺序执行 `verifyCmds`，并记录详细结果。
- 产出：
  - 验证命令串行执行逻辑
  - 每条命令单独日志
  - `verify_results` 写入
- 依赖：`T-021`, `T-025`
- 验收标准：
  - 命令按顺序执行
  - 任一命令失败时中断提交流程
  - 每条命令都有独立结果记录

### T-031 实现 commit 步骤

- 优先级：`P0`
- 模块：`git-runtime + executor`
- 目标：在验证通过后自动提交本地 commit，并回写 `commitHash`。
- 产出：
  - `git add`
  - `git commit`
  - commit message 模板
- 依赖：`T-029`, `T-030`
- 验收标准：
  - 验证成功后可产生本地 commit
  - `commitHash` 被写入 run 记录

### T-032 实现 `finalize` 与 `cleanup` 步骤

- 优先级：`P0`
- 模块：`executor + git-runtime`
- 目标：统一处理成功/失败回写、工作区清理和步骤收尾。
- 产出：
  - 成功回写
  - 失败回写
  - worktree 清理
- 依赖：`T-031`, `T-025`
- 验收标准：
  - 成功 run 最终状态为 `succeeded`
  - 成功 Bug 最终状态为 `fixed`
  - 失败时错误阶段和摘要可追踪

### T-033 打通完整执行闭环

- 优先级：`P0`
- 模块：`desktop + local-service + runner + executor + db`
- 目标：从 UI 入队到最终执行完成形成完整闭环。
- 产出：
  - MVP 主链路联调
  - 端到端验证清单
- 依赖：`T-016` 到 `T-032`
- 验收标准：
  - 可在桌面端看到一个 Bug 从 `new` 到 `fixed` 或 `failed`
  - 成功时可看到 run、验证结果、commit hash

## 5.4 Phase 4：结果查看与稳定性

### T-034 实现 Run 详情页

- 优先级：`P0`
- 模块：`apps/desktop`
- 目标：支持查看 run 状态、步骤状态、验证结果和 commit 信息。
- 产出：
  - Run 详情页
  - 步骤列表
  - 验证结果区域
- 依赖：`T-015`, `T-033`
- 验收标准：
  - 用户可看到每次 run 的关键结果
  - 失败时能定位到失败步骤

### T-035 实现日志查看能力

- 优先级：`P0`
- 模块：`desktop + local-service`
- 目标：支持在桌面端查看日志文件列表和具体内容。
- 产出：
  - 日志文件列表接口
  - 日志内容读取接口
  - 日志查看 UI
- 依赖：`T-020`, `T-034`
- 验收标准：
  - 用户可查看 `run.log`、`codex.log`、`verify-*.log`
  - 日志打开失败时有明确提示

### T-036 实现打开日志目录与工作区目录

- 优先级：`P1`
- 模块：`apps/desktop`
- 目标：提升排障效率，让用户可直接打开本地文件目录。
- 产出：
  - “打开日志目录”操作
  - “打开工作区目录”操作
- 依赖：`T-034`
- 验收标准：
  - 可从 run 详情页打开对应目录

### T-037 实现失败分类与错误展示

- 优先级：`P1`
- 模块：`runner + desktop`
- 目标：将失败原因标准化，避免所有失败都只显示一条模糊错误。
- 产出：
  - `error_stage` 映射
  - 错误文案规范
  - UI 错误展示
- 依赖：`T-026` 到 `T-032`
- 验收标准：
  - 失败 run 可区分项目校验失败、Codex 失败、验证失败、commit 失败等类型

### T-038 实现应用重启恢复

- 优先级：`P1`
- 模块：`local-service + runner`
- 目标：应用退出或崩溃后，重新启动时能恢复合理状态。
- 产出：
  - 启动恢复扫描器
  - 锁回收策略
  - `running` 悬挂 run 处理逻辑
- 依赖：`T-018`, `T-019`, `T-033`
- 验收标准：
  - 应用重启后 `pending` run 可重新调度
  - 异常中断的 `running` run 不会永久卡住

### T-039 实现清理失败补偿

- 优先级：`P1`
- 模块：`runner + git-runtime`
- 目标：当 worktree 清理失败时，不影响主结果，同时保留后续处理能力。
- 产出：
  - cleanup warning 记录
  - 后台清理任务或手动清理入口
- 依赖：`T-032`
- 验收标准：
  - 清理失败不会覆盖本次 run 主结果
  - 用户或系统能后续清理遗留目录

### T-040 实现设置页

- 优先级：`P1`
- 模块：`apps/desktop`
- 目标：提供基础应用设置和调试入口。
- 产出：
  - 应用数据目录展示
  - 日志目录展示
  - 本地服务端口配置
  - 调试开关
- 依赖：`T-006`, `T-012`
- 验收标准：
  - 用户能看到关键本地路径和基本配置

## 5.5 Phase 5：外部接入

### T-041 建立 Source Adapter 抽象

- 优先级：`P1`
- 模块：`packages/source-adapters`
- 目标：统一不同来源的输入归一化策略。
- 产出：
  - `SourceAdapter` 接口
  - `manual` 适配器
  - `local-api` 适配器
- 依赖：`T-003`, `T-014`
- 验收标准：
  - 不同来源可转成统一 `CreateBugCommand`

### T-042 暴露最小 localhost HTTP 服务

- 优先级：`P1`
- 模块：`apps/local-service`
- 目标：为浏览器插件、CLI 或外部脚本提供本地接入入口。
- 产出：
  - localhost server
  - 基础路由
  - 仅监听 `127.0.0.1`
- 依赖：`T-011`, `T-041`
- 验收标准：
  - 本地可调用 `POST /local/inbound/bugs`
  - 未经允许不会监听外部网卡地址

### T-043 实现外部 Bug 注入链路

- 优先级：`P1`
- 模块：`local-service + source-adapters + db`
- 目标：让外部请求进入系统并创建标准 Bug。
- 产出：
  - 接入请求记录
  - 归一化处理
  - Bug 创建复用链路
- 依赖：`T-042`, `T-041`, `T-014`
- 验收标准：
  - 外部注入后生成标准 Bug
  - `inbound_requests` 中保留原始请求与处理结果

### T-044 接入第一个外部来源示例

- 优先级：`P2`
- 模块：`source-adapters`
- 目标：验证整个接入设计不是纸面设计，而是真能扩展。
- 产出：
  - 示例接入器，例如浏览器脚本或 webhook
- 依赖：`T-043`
- 验收标准：
  - 不修改核心执行链路即可完成新增来源接入

## 5.6 测试与质量保障

### T-045 建立单元测试基础设施

- 优先级：`P0`
- 模块：`all`
- 目标：为共享类型、服务层、执行器和适配器提供稳定单元测试能力。
- 产出：
  - 测试框架配置
  - 覆盖率脚本
- 依赖：`T-001`
- 验收标准：
  - 可对 packages 和 apps 运行单元测试

### T-046 覆盖状态机与业务校验测试

- 优先级：`P0`
- 模块：`local-service + shared-types`
- 目标：确保状态流转和入队规则不被破坏。
- 产出：
  - Bug 状态流转测试
  - Run 状态流转测试
  - 入队条件测试
- 依赖：`T-014`, `T-015`, `T-045`
- 验收标准：
  - 非法状态流转会被测试拦截

### T-047 覆盖 Git Runtime 与路径审计测试

- 优先级：`P0`
- 模块：`git-runtime + executor`
- 目标：确保工作区隔离和越界校验稳定可依赖。
- 产出：
  - worktree 生命周期测试
  - 分支命名测试
  - `allowedPaths` 审计测试
- 依赖：`T-022`, `T-029`, `T-045`
- 验收标准：
  - 越界修改能被稳定识别

### T-048 覆盖验证命令与执行器测试

- 优先级：`P0`
- 模块：`executor`
- 目标：确保执行器在成功、失败、超时等场景下行为一致。
- 产出：
  - CommandRunner 测试
  - verify 执行测试
  - cleanup 测试
- 依赖：`T-021`, `T-030`, `T-032`, `T-045`
- 验收标准：
  - 命令超时与失败情况均有测试覆盖

### T-049 建立端到端测试仓库与 Fake Codex

- 优先级：`P1`
- 模块：`test infra`
- 目标：构建稳定的 E2E 测试环境，不依赖真实 Codex 成功率。
- 产出：
  - 测试仓库样例
  - Fake Codex 实现
  - E2E 运行脚本
- 依赖：`T-024`, `T-033`
- 验收标准：
  - 可以在 CI 或本地重复跑通主链路测试

### T-050 建立主链路端到端测试

- 优先级：`P1`
- 模块：`desktop + local-service + runner`
- 目标：验证 MVP 主链路在真实应用层面的可用性。
- 产出：
  - 创建项目 -> 创建 Bug -> 入队 -> 执行 -> 查看 run 的 E2E 用例
- 依赖：`T-049`
- 验收标准：
  - 至少覆盖一条成功链路和两条失败链路

## 5.7 打包与交付

### T-051 建立本地开发脚本

- 优先级：`P0`
- 模块：`repo`
- 目标：让开发者能一键启动桌面端、本地服务和执行器。
- 产出：
  - `dev`
  - `build`
  - `test`
  - `db:migrate`
- 依赖：`T-001`, `T-002`, `T-011`
- 验收标准：
  - 新开发者可以按文档快速跑起项目

### T-052 建立桌面应用打包流程

- 优先级：`P1`
- 模块：`apps/desktop`
- 目标：生成可安装或可分发的桌面应用包。
- 产出：
  - 打包配置
  - 应用图标
  - 安装包输出
- 依赖：`T-002`, `T-011`, `T-033`
- 验收标准：
  - 可在目标系统上完成安装与启动

### T-053 编写开发与运行文档

- 优先级：`P1`
- 模块：`docs`
- 目标：让研发和测试知道如何启动、调试、验证该系统。
- 产出：
  - 开发启动说明
  - 环境依赖说明
  - 本地目录说明
  - 常见故障排查
- 依赖：`T-051`, `T-052`
- 验收标准：
  - 新同事按文档可完成本地启动和基本验证

---

## 6. 推荐实施顺序

为减少阻塞，建议按以下顺序推进：

1. `T-001` 到 `T-007`
   先把仓库结构、数据库和共享模型打稳。

2. `T-011` 到 `T-016`
   打通桌面 UI、后台服务和基础业务操作。

3. `T-017` 到 `T-019`
   让入队后的 run 能真正进入可调度状态。

4. `T-020` 到 `T-033`
   完成执行闭环，这是 MVP 最关键的主链路。

5. `T-034` 到 `T-040`
   补齐结果查看、稳定性和运维体验。

6. `T-041` 到 `T-044`
   最后接入外部来源。

7. `T-045` 到 `T-053`
   贯穿全程推进，但最晚必须在 MVP 收尾前补齐。

---

## 7. 建议并行分工

如果有多人协作，建议按以下方式分流：

### 7.1 方向 A：桌面端

负责任务：

- `T-002`
- `T-008`
- `T-009`
- `T-012`
- `T-016`
- `T-034`
- `T-035`
- `T-036`
- `T-040`
- `T-052`

### 7.2 方向 B：本地服务与数据层

负责任务：

- `T-004`
- `T-005`
- `T-007`
- `T-011`
- `T-013`
- `T-014`
- `T-015`
- `T-041`
- `T-042`
- `T-043`

### 7.3 方向 C：执行器与调度

负责任务：

- `T-017`
- `T-018`
- `T-019`
- `T-020`
- `T-021`
- `T-022`
- `T-023`
- `T-024`
- `T-025`
- `T-026`
- `T-027`
- `T-028`
- `T-029`
- `T-030`
- `T-031`
- `T-032`
- `T-038`
- `T-039`

### 7.4 方向 D：测试与交付

负责任务：

- `T-045`
- `T-046`
- `T-047`
- `T-048`
- `T-049`
- `T-050`
- `T-051`
- `T-053`

---

## 8. MVP 最小任务集

如果你希望先跑出最小可演示版本，建议第一批只保留以下任务：

- `T-001`
- `T-002`
- `T-003`
- `T-004`
- `T-005`
- `T-007`
- `T-008`
- `T-009`
- `T-010`
- `T-011`
- `T-012`
- `T-013`
- `T-014`
- `T-015`
- `T-016`
- `T-017`
- `T-018`
- `T-019`
- `T-020`
- `T-021`
- `T-022`
- `T-023`
- `T-024`
- `T-025`
- `T-026`
- `T-027`
- `T-028`
- `T-029`
- `T-030`
- `T-031`
- `T-032`
- `T-033`
- `T-034`
- `T-035`
- `T-045`
- `T-046`
- `T-047`
- `T-048`

这组任务完成后，系统就已经具备可演示的主闭环。

---

## 9. 下一步建议

在这份任务清单基础上，建议下一步继续产出两份材料：

1. 数据库 schema 草案
   直接把 `projects / bugs / runs / run_steps / verify_results` 转成 Prisma schema。

2. API / IPC 契约文档
   把 `project:create`、`bug:enqueue`、`run:get` 等接口的输入输出定义细化，避免 UI 和本地服务对不上。

这样做之后，就可以开始真正进入代码实现阶段。
