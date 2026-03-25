# Codex Provider 切换说明

当前桌面端支持三种 Codex provider：

- `cli`
  - 默认模式
  - 依赖本机可执行的 `codex` CLI
- `sdk`
  - 通过官方 `openai` JavaScript SDK 调用 Responses API
  - 需要设置 `OPENAI_API_KEY`
- `fake`
  - 仅用于本地链路调试
  - 不会真正调用 Codex

## 启动方式

默认 CLI：

```bash
pnpm desktop:dev
```

SDK 模式：

```bash
OPENAI_API_KEY=your_key pnpm desktop:dev:sdk
```

Fake 模式：

```bash
pnpm desktop:dev:fake
```

## 可选环境变量

- `BUGFIX_CODEX_PROVIDER`
  - 可选值：`cli`、`sdk`、`fake`
- `BUGFIX_CODEX_MODEL`
  - SDK 模式下使用的模型，默认 `gpt-5.4`
- `BUGFIX_CODEX_REASONING_EFFORT`
  - 可选值：`low`、`medium`、`high`
- `BUGFIX_CODEX_TIMEOUT_MS`
  - SDK 请求超时时间，单位毫秒
- `BUGFIX_CODEX_SDK_MAX_CONTEXT_FILES`
  - SDK 模式读取的最大上下文文件数
- `BUGFIX_CODEX_SDK_MAX_CONTEXT_CHARS`
  - SDK 模式最大上下文字符数
- `BUGFIX_CODEX_SDK_MAX_FILE_CHARS`
  - 单文件最大读取字符数

## 当前实现说明

- CLI 模式会在 worktree 目录里执行 `codex exec --input <prompt>`
- SDK 模式会读取 prompt 和允许修改路径，收集部分仓库上下文，再让模型返回结构化文件变更计划
- SDK 模式仍然会经过后续的 `allowedPaths` 校验、验证命令执行和 `git commit`
