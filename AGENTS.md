# Repository Guidelines

## 项目结构与模块组织
本仓库是一个 PNPM monorepo，围绕桌面端 Bug 修复工作流构建。`apps/` 下是应用入口：`apps/desktop` 为 Electron + Vite 前端，`apps/local-service` 为本地服务层，`apps/runner` 负责执行流程编排。共享能力放在 `packages/`，包括 `db`、`executor`、`git-runtime`、`prompt-builder`、`config`、`logger`、`source-adapters` 和 `shared-types`。数据库模型在 `packages/db/prisma`，本地 Prisma 脚本在 `packages/db/scripts`，产品与方案文档位于仓库根目录。

## 构建、开发与校验命令
先执行 `pnpm install` 安装依赖。使用 `pnpm desktop:dev` 启动桌面应用，`pnpm desktop:dev:sdk` 和 `pnpm desktop:dev:fake` 可切换 provider。使用 `pnpm service:dev` 单独启动本地服务。数据库相关命令包括 `pnpm db:generate` 和 `pnpm db:push`。默认情况下不要跑 `pnpm build`；除非有特殊说明，提交前只需要执行 `pnpm typecheck` 作为基础校验。

## 代码风格与命名约定
项目使用严格模式 TypeScript、ES Modules、React 19 与 Prisma。保持现有风格：2 空格缩进、保留分号、字符串优先使用双引号，并在已有位置保留尾随逗号。React 组件和类型使用 `PascalCase`，函数、变量和状态使用 `camelCase`。跨包引用优先使用 `tsconfig.base.json` 中定义的 `@bugfix/*` 路径别名。每个包通常以 `src/index.ts` 作为统一出口。

## 测试与验证要求
仓库当前没有配置独立测试框架，因此 `pnpm typecheck` 是默认质量门禁。涉及 UI 的改动，可按需通过 `pnpm desktop:dev` 做手工验证；涉及服务或数据库的改动，可按需结合 `pnpm service:dev`、`pnpm db:generate`、`pnpm db:push` 验证流程。后续如果补充自动化测试，建议放在功能附近或 `src/__tests__` 下，并采用 `*.test.ts` 或 `*.test.tsx` 命名。

## 提交与 Pull Request 规范
当前工作区快照不包含 `.git` 历史，无法从本地推断仓库既有提交规范。建议使用简短、祈使句式的提交信息，例如 `desktop: guard missing run logs` 或 `db: add runtime lock index`。Pull Request 应说明用户可见改动、列出受影响的应用或包、写明手工验证步骤；如果修改了渲染层界面，附上截图。涉及 schema、环境变量或 provider 切换时，需在描述中明确标注。
