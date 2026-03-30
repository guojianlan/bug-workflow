import fs from "node:fs";
import fsPromises from "node:fs/promises";
import { spawn } from "node:child_process";
import path from "node:path";
import OpenAI from "openai";
import { ensureRunDirectories } from "@bugfix/config";
import { BugRepository, ProjectRepository, RunRepository, RunStepRepository, VerifyResultRepository } from "@bugfix/db";
import { appendLine, createRunFileLogger } from "@bugfix/logger";
import { buildPrompt, savePrompt } from "@bugfix/prompt-builder";
import type { BugRecord, ProjectRecord, VerifyCommandResult } from "@bugfix/shared-types";

export type CommandRunInput = {
  command: string;
  args?: string[];
  cwd: string;
  env?: NodeJS.ProcessEnv;
  stdin?: string;
  logFile?: string;
  timeoutMs?: number;
  onStdoutChunk?: (chunk: string) => void;
  onStderrChunk?: (chunk: string) => void;
};

export type CommandRunResult = {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  timedOut: boolean;
};

export class CommandRunner {
  async run(input: CommandRunInput): Promise<CommandRunResult> {
    const startedAt = Date.now();
    const stdoutParts: string[] = [];
    const stderrParts: string[] = [];
    const child = spawn(input.command, input.args ?? [], {
      cwd: input.cwd,
      env: {
        ...process.env,
        ...input.env
      }
    });

    const writeLog = input.logFile ? createRunFileLogger(input.logFile) : null;
    writeLog?.(`$ ${input.command} ${(input.args ?? []).join(" ")}`);

    if (typeof input.stdin === "string") {
      child.stdin.write(input.stdin);
    }
    child.stdin.end();

    child.stdout.on("data", (chunk) => {
      const value = chunk.toString();
      stdoutParts.push(value);
      writeLog?.(value.trimEnd());
      input.onStdoutChunk?.(value);
    });

    child.stderr.on("data", (chunk) => {
      const value = chunk.toString();
      stderrParts.push(value);
      writeLog?.(value.trimEnd());
      input.onStderrChunk?.(value);
    });

    const timeoutMs = input.timeoutMs ?? 15 * 60 * 1000;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGTERM");
    }, timeoutMs);

    const exitCode = await new Promise<number | null>((resolve) => {
      child.on("close", (code) => resolve(code));
    });
    clearTimeout(timer);

    const stderr = `${stderrParts.join("")}${timedOut ? "\nProcess timed out." : ""}`;

    return {
      exitCode,
      stdout: stdoutParts.join(""),
      stderr,
      durationMs: Date.now() - startedAt,
      timedOut
    };
  }

  async runOrThrow(input: CommandRunInput): Promise<CommandRunResult> {
    const result = await this.run(input);
    if (result.exitCode !== 0) {
      throw new Error(result.stderr || result.stdout || `Command failed: ${input.command}`);
    }
    return result;
  }
}

export interface CodexClient {
  run(
    promptPath: string,
    workspacePath: string,
    logFile: string,
    hooks?: {
      onStdoutChunk?: (chunk: string) => void;
      onStderrChunk?: (chunk: string) => void;
      onEvent?: (message: string) => void;
    }
  ): Promise<{
    exitCode: number | null;
    durationMs: number;
  }>;
}

export class ExecutionStageError extends Error {
  constructor(
    readonly stage: string,
    message: string
  ) {
    super(message);
    this.name = "ExecutionStageError";
  }
}

export type CodexProvider = "cli" | "sdk" | "fake";

export class CliCodexClient implements CodexClient {
  constructor(private readonly commandRunner = new CommandRunner()) {}

  async run(
    promptPath: string,
    workspacePath: string,
    logFile: string,
    hooks?: {
      onStdoutChunk?: (chunk: string) => void;
      onStderrChunk?: (chunk: string) => void;
      onEvent?: (message: string) => void;
    }
  ): Promise<{
    exitCode: number | null;
    durationMs: number;
  }> {
    const promptContents = await fsPromises.readFile(promptPath, "utf8");
    const result = await this.commandRunner.run({
      command: "codex",
      args: ["exec", "-"],
      cwd: workspacePath,
      stdin: promptContents,
      logFile,
      onStdoutChunk: hooks?.onStdoutChunk,
      onStderrChunk: hooks?.onStderrChunk
    });
    return {
      exitCode: result.exitCode,
      durationMs: result.durationMs
    };
  }
}

type SdkCodexPlan = {
  summary: string;
  changes: Array<{
    path: string;
    action: "create" | "update" | "delete";
    content?: string;
  }>;
};

const sdkCodexPlanSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    summary: {
      type: "string"
    },
    changes: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          path: {
            type: "string"
          },
          action: {
            type: "string",
            enum: ["create", "update", "delete"]
          },
          content: {
            type: "string"
          }
        },
        required: ["path", "action"]
      }
    }
  },
  required: ["summary", "changes"]
} as const;

type SdkCodexClientOptions = {
  model?: string;
  reasoningEffort?: "low" | "medium" | "high";
  timeoutMs?: number;
  maxContextFiles?: number;
  maxContextChars?: number;
  maxFileChars?: number;
};

export class SdkCodexClient implements CodexClient {
  private readonly client: OpenAI;
  private readonly options: Required<SdkCodexClientOptions>;

  constructor(options: SdkCodexClientOptions = {}) {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      throw new Error("OPENAI_API_KEY is required when BUGFIX_CODEX_PROVIDER=sdk.");
    }

    this.client = new OpenAI({ apiKey });
    this.options = {
      model: options.model ?? process.env.BUGFIX_CODEX_MODEL ?? "gpt-5.4",
      reasoningEffort: options.reasoningEffort ?? readReasoningEffortFromEnv(process.env.BUGFIX_CODEX_REASONING_EFFORT),
      timeoutMs: options.timeoutMs ?? Number(process.env.BUGFIX_CODEX_TIMEOUT_MS || 15 * 60 * 1000),
      maxContextFiles: options.maxContextFiles ?? Number(process.env.BUGFIX_CODEX_SDK_MAX_CONTEXT_FILES || 40),
      maxContextChars: options.maxContextChars ?? Number(process.env.BUGFIX_CODEX_SDK_MAX_CONTEXT_CHARS || 200000),
      maxFileChars: options.maxFileChars ?? Number(process.env.BUGFIX_CODEX_SDK_MAX_FILE_CHARS || 16000)
    };
  }

  async run(
    promptPath: string,
    workspacePath: string,
    logFile: string,
    hooks?: {
      onStdoutChunk?: (chunk: string) => void;
      onStderrChunk?: (chunk: string) => void;
      onEvent?: (message: string) => void;
    }
  ): Promise<{
    exitCode: number | null;
    durationMs: number;
  }> {
    const startedAt = Date.now();
    const writeLog = createRunFileLogger(logFile);

    try {
      const promptContents = await fsPromises.readFile(promptPath, "utf8");
      const allowedPaths = extractPromptListSection(promptContents, "【允许修改范围】", "【验证命令】");
      const repositoryContext = await collectWorkspaceContext(workspacePath, allowedPaths, {
        maxContextFiles: this.options.maxContextFiles,
        maxContextChars: this.options.maxContextChars,
        maxFileChars: this.options.maxFileChars
      });
      const requestPrompt = buildSdkPrompt(promptContents, repositoryContext);

      writeLog(`[sdk] model=${this.options.model}`);
      writeLog(`[sdk] allowedPaths=${allowedPaths.join(", ") || "(none)"}`);
      writeLog(`[sdk] contextFiles=${repositoryContext.fileCount}`);
      hooks?.onEvent?.(`[sdk] model=${this.options.model}`);
      hooks?.onEvent?.(`[sdk] allowedPaths=${allowedPaths.join(", ") || "(none)"}`);
      hooks?.onEvent?.(`[sdk] contextFiles=${repositoryContext.fileCount}`);

      const response = await withTimeout(
        this.client.responses.create({
          model: this.options.model,
          reasoning: { effort: this.options.reasoningEffort },
          input: requestPrompt,
          text: {
            format: {
              type: "json_schema",
              name: "sdk_codex_plan",
              strict: true,
              schema: sdkCodexPlanSchema
            }
          }
        }),
        this.options.timeoutMs,
        "SDK Codex request timed out."
      );

      const outputText = response.output_text?.trim() ?? "";
      if (!outputText) {
        throw new Error("SDK Codex returned empty output.");
      }

      writeLog("[sdk] raw response:");
      writeLog(outputText);
      hooks?.onEvent?.("[sdk] raw response:");
      hooks?.onStdoutChunk?.(outputText);

      const plan = parseSdkCodexPlan(outputText);
      writeLog(`[sdk] summary=${plan.summary || "(no summary)"}`);
      writeLog(`[sdk] changeCount=${plan.changes.length}`);
      hooks?.onEvent?.(`[sdk] summary=${plan.summary || "(no summary)"}`);
      hooks?.onEvent?.(`[sdk] changeCount=${plan.changes.length}`);

      await applySdkPlan(workspacePath, allowedPaths, plan);
      return {
        exitCode: 0,
        durationMs: Date.now() - startedAt
      };
    } catch (error) {
      writeLog(`[sdk:error] ${error instanceof Error ? error.message : "Unknown SDK Codex error."}`);
      hooks?.onEvent?.(`[sdk:error] ${error instanceof Error ? error.message : "Unknown SDK Codex error."}`);
      return {
        exitCode: 1,
        durationMs: Date.now() - startedAt
      };
    }
  }
}

export class FakeCodexClient implements CodexClient {
  async run(
    _promptPath: string,
    _workspacePath: string,
    logFile: string,
    hooks?: {
      onStdoutChunk?: (chunk: string) => void;
      onStderrChunk?: (chunk: string) => void;
      onEvent?: (message: string) => void;
    }
  ): Promise<{
    exitCode: number | null;
    durationMs: number;
  }> {
    fs.writeFileSync(logFile, "Fake Codex execution.\n", "utf8");
    hooks?.onEvent?.("Fake Codex execution.");
    return {
      exitCode: 0,
      durationMs: 1
    };
  }
}

export function createCodexClientFromEnv(): CodexClient {
  const provider = readCodexProvider(process.env.BUGFIX_CODEX_PROVIDER);
  if (provider === "fake") {
    return new FakeCodexClient();
  }

  if (provider === "sdk") {
    return new SdkCodexClient();
  }

  return new CliCodexClient();
}

export type ExecutionDependencies = {
  runRepository?: RunRepository;
  projectRepository?: ProjectRepository;
  bugRepository?: BugRepository;
  runStepRepository?: RunStepRepository;
  verifyResultRepository?: VerifyResultRepository;
  codexClient?: CodexClient;
};

export class ExecutionService {
  private readonly runs: RunRepository;
  private readonly projects: ProjectRepository;
  private readonly bugs: BugRepository;
  private readonly runSteps: RunStepRepository;
  private readonly verifyResults: VerifyResultRepository;
  private readonly codexClient: CodexClient;
  private readonly commandRunner = new CommandRunner();

  constructor(dependencies: ExecutionDependencies = {}) {
    this.runs = dependencies.runRepository ?? new RunRepository();
    this.projects = dependencies.projectRepository ?? new ProjectRepository();
    this.bugs = dependencies.bugRepository ?? new BugRepository();
    this.runSteps = dependencies.runStepRepository ?? new RunStepRepository();
    this.verifyResults = dependencies.verifyResultRepository ?? new VerifyResultRepository();
    this.codexClient = dependencies.codexClient ?? createCodexClientFromEnv();
  }

  async prepareExecutionArtifacts(runId: string, project: ProjectRecord, bug: BugRecord): Promise<{
    branchName: string;
    runRoot: string;
    workspacePath: string;
    logPath: string;
    promptPath: string;
  }> {
    const directories = ensureRunDirectories(runId);
    const branchName = `fix/${project.key}/${bug.id}/${runId}`;
    const promptContents = buildPrompt({ project, bug, branchName });
    const promptPath = await savePrompt(directories.prompt, promptContents);
    await this.runs.updatePaths(runId, {
      workspacePath: directories.workspace,
      logPath: directories.logs,
      promptPath,
      branchName
    });

    return {
      branchName,
      runRoot: directories.root,
      workspacePath: directories.workspace,
      logPath: directories.logs,
      promptPath
    };
  }

  getRunLogFile(runId: string): string {
    const directories = ensureRunDirectories(runId);
    return path.join(directories.logs, "run.log");
  }

  writeRunLog(runId: string, message: string): void {
    appendLine(this.getRunLogFile(runId), message);
  }

  writeRunEvent(runId: string, event: Record<string, unknown>): void {
    appendLine(this.getRunLogFile(runId), `[@event] ${JSON.stringify(event)}`);
  }

  private writeChunkEvents(
    runId: string,
    source: string,
    stream: "stdout" | "stderr",
    chunk: string,
    command?: string
  ): void {
    const lines = chunk
      .replace(/\r\n/g, "\n")
      .replace(/\r/g, "\n")
      .split("\n")
      .map((line) => line.trimEnd())
      .filter(Boolean);

    for (const line of lines) {
      this.writeRunEvent(runId, {
        type: "command_chunk",
        source,
        stream,
        command: command ?? null,
        message: line.slice(0, 4000)
      });
    }
  }

  async markRunRunning(runId: string, bugId: string): Promise<void> {
    await this.runs.markRunning(runId);
    await this.bugs.updateStatus(bugId, "running");
    this.writeRunLog(runId, `[run] ${runId} is running.`);
    this.writeRunEvent(runId, {
      type: "run_status",
      status: "running",
      message: "Run 已开始执行。"
    });
  }

  async markRunFailed(runId: string, bugId: string, stage: string, message: string): Promise<void> {
    await this.runs.markFailed(runId, stage, message);
    await this.bugs.updateStatus(bugId, "failed");
    this.writeRunLog(runId, `[failed] ${stage}: ${message}`);
    this.writeRunEvent(runId, {
      type: "run_status",
      status: "failed",
      stage,
      message
    });
  }

  async markRunSucceeded(runId: string, bugId: string, commitHash?: string): Promise<void> {
    await this.runs.markSucceeded(runId, commitHash);
    await this.bugs.updateStatus(bugId, "fixed", runId);
    await this.bugs.updateVerificationStatus(bugId, "verified_basic");
    this.writeRunLog(runId, `[succeeded] commit=${commitHash ?? "none"}`);
    this.writeRunEvent(runId, {
      type: "run_status",
      status: "succeeded",
      commitHash: commitHash ?? null,
      message: "Run 已成功完成。"
    });
  }

  async invokeCodex(runId: string, workspacePath: string, promptPath: string): Promise<void> {
    const directories = ensureRunDirectories(runId);
    const codexLogFile = path.join(directories.logs, "codex.log");
    this.writeRunLog(runId, `[codex] invoking codex in ${workspacePath}`);
    this.writeRunEvent(runId, {
      type: "command_start",
      source: "codex",
      command: "codex exec -",
      cwd: workspacePath
    });
    const result = await this.codexClient.run(promptPath, workspacePath, codexLogFile, {
      onStdoutChunk: (chunk) => this.writeChunkEvents(runId, "codex", "stdout", chunk, "codex exec -"),
      onStderrChunk: (chunk) => this.writeChunkEvents(runId, "codex", "stderr", chunk, "codex exec -"),
      onEvent: (message) =>
        this.writeRunEvent(runId, {
          type: "command_chunk",
          source: "codex",
          stream: "stdout",
          command: "codex exec -",
          message
        })
    });
    this.writeRunEvent(runId, {
      type: "command_end",
      source: "codex",
      command: "codex exec -",
      exitCode: result.exitCode,
      durationMs: result.durationMs
    });
    if (result.exitCode !== 0) {
      throw new Error(`Codex execution failed with exit code ${result.exitCode ?? "unknown"}`);
    }
  }

  async recordStep(input: {
    runId: string;
    stepName: string;
    status: "succeeded" | "failed" | "skipped";
    startedAt: Date;
    endedAt?: Date;
    logFile?: string | null;
    errorMessage?: string | null;
    metadata?: Record<string, unknown>;
  }): Promise<void> {
    await this.runSteps.create({
      runId: input.runId,
      stepName: input.stepName,
      status: input.status,
      startedAt: input.startedAt,
      endedAt: input.endedAt ?? new Date(),
      logFile: input.logFile ?? null,
      errorMessage: input.errorMessage ?? null,
      metadata: input.metadata ?? {}
    });
  }

  async executeStep<T>(
    runId: string,
    stepName: string,
    operation: (context: { logFile: string }) => Promise<T>,
    errorStage?: string
  ): Promise<T> {
    const startedAt = new Date();
    const stepLogFile = path.join(ensureRunDirectories(runId).logs, `${stepName}.log`);
    this.writeRunLog(runId, `[step:start] ${stepName}`);
    this.writeRunEvent(runId, {
      type: "step",
      stepName,
      status: "running",
      startedAt: startedAt.toISOString()
    });

    try {
      const result = await operation({ logFile: stepLogFile });
      await this.recordStep({
        runId,
        stepName,
        status: "succeeded",
        startedAt,
        endedAt: new Date(),
        logFile: stepLogFile
      });
      this.writeRunLog(runId, `[step:success] ${stepName}`);
      this.writeRunEvent(runId, {
        type: "step",
        stepName,
        status: "succeeded",
        endedAt: new Date().toISOString()
      });
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown step error.";
      await this.recordStep({
        runId,
        stepName,
        status: "failed",
        startedAt,
        endedAt: new Date(),
        logFile: stepLogFile,
        errorMessage: message
      });
      this.writeRunLog(runId, `[step:failed] ${stepName}: ${message}`);
      this.writeRunEvent(runId, {
        type: "step",
        stepName,
        status: "failed",
        endedAt: new Date().toISOString(),
        message
      });
      if (errorStage) {
        throw new ExecutionStageError(errorStage, message);
      }
      throw error;
    }
  }

  async validateAllowedPaths(runId: string, changedFiles: string[], allowedPaths: string[]): Promise<void> {
    const directories = ensureRunDirectories(runId);
    const diffSummaryPath = path.join(directories.artifacts, "diff-summary.json");
    fs.writeFileSync(diffSummaryPath, JSON.stringify({ changedFiles, allowedPaths }, null, 2), "utf8");

    if (allowedPaths.length === 0) {
      throw new Error("allowedPaths is empty, execution rejected for safety.");
    }

    const invalidFiles = changedFiles.filter((file) => {
      return !allowedPaths.some((allowedPath) => file === allowedPath || file.startsWith(`${allowedPath}/`) || file.startsWith(allowedPath));
    });

    if (invalidFiles.length > 0) {
      throw new Error(`Changed files exceeded allowedPaths: ${invalidFiles.join(", ")}`);
    }
  }

  getEffectiveVerifyCommands(project: ProjectRecord, bug: BugRecord): string[] {
    return bug.verifyCmdsOverride.length > 0 ? bug.verifyCmdsOverride : project.verifyCmds;
  }

  async runVerifyCommands(runId: string, workspacePath: string, commands: string[]): Promise<VerifyCommandResult[]> {
    if (commands.length === 0) {
      throw new Error("No verify commands configured.");
    }

    const directories = ensureRunDirectories(runId);
    const results: VerifyCommandResult[] = [];

    for (const [index, command] of commands.entries()) {
      const logFile = path.join(directories.logs, `verify-${String(index + 1).padStart(2, "0")}.log`);
      const startedAt = new Date();
      this.writeRunEvent(runId, {
        type: "command_start",
        source: "verify",
        command,
        commandIndex: index,
        cwd: workspacePath
      });
      const result = await this.commandRunner.run({
        command: process.platform === "win32" ? "cmd" : "sh",
        args: process.platform === "win32" ? ["/c", command] : ["-lc", command],
        cwd: workspacePath,
        logFile,
        onStdoutChunk: (chunk) => this.writeChunkEvents(runId, "verify", "stdout", chunk, command),
        onStderrChunk: (chunk) => this.writeChunkEvents(runId, "verify", "stderr", chunk, command)
      });
      const endedAt = new Date();
      this.writeRunEvent(runId, {
        type: "command_end",
        source: "verify",
        command,
        commandIndex: index,
        exitCode: result.exitCode,
        timedOut: result.timedOut,
        durationMs: result.durationMs
      });

      const verifyResult: VerifyCommandResult = {
        command,
        status: result.timedOut ? "timeout" : result.exitCode === 0 ? "succeeded" : "failed",
        exitCode: result.exitCode,
        logFile,
        outputSummary: summarizeCommandOutput(result.stdout, result.stderr),
        startedAt: startedAt.toISOString(),
        endedAt: endedAt.toISOString()
      };

      await this.verifyResults.create({
        runId,
        commandIndex: index,
        result: verifyResult
      });
      results.push(verifyResult);

      if (verifyResult.status !== "succeeded") {
        const outputPath = path.join(directories.artifacts, "verify-results.json");
        fs.writeFileSync(outputPath, JSON.stringify(results, null, 2), "utf8");
        throw new Error(`Verify command failed: ${command}`);
      }
    }

    const outputPath = path.join(directories.artifacts, "verify-results.json");
    fs.writeFileSync(outputPath, JSON.stringify(results, null, 2), "utf8");
    return results;
  }

  async commitChanges(workspacePath: string, message: string): Promise<string> {
    const addResult = await this.commandRunner.run({
      command: "git",
      args: ["add", "."],
      cwd: workspacePath
    });
    if (addResult.exitCode !== 0) {
      throw new Error(addResult.stderr || "git add failed");
    }

    const statusResult = await this.commandRunner.run({
      command: "git",
      args: ["status", "--porcelain"],
      cwd: workspacePath
    });
    if (!statusResult.stdout.trim()) {
      throw new Error("No changes available to commit.");
    }

    const commitResult = await this.commandRunner.run({
      command: "git",
      args: ["commit", "-m", message],
      cwd: workspacePath
    });
    if (commitResult.exitCode !== 0) {
      throw new Error(commitResult.stderr || "git commit failed");
    }

    const hashResult = await this.commandRunner.run({
      command: "git",
      args: ["rev-parse", "HEAD"],
      cwd: workspacePath
    });
    if (hashResult.exitCode !== 0) {
      throw new Error(hashResult.stderr || "git rev-parse failed");
    }
    return hashResult.stdout.trim();
  }

  async getExecutionContext(runId: string): Promise<{
    bug: BugRecord;
    project: ProjectRecord;
  }> {
    const run = await this.runs.getById(runId);
    if (!run) {
      throw new Error(`Run ${runId} not found`);
    }

    const bug = await this.bugs.getById(run.bugId);
    if (!bug) {
      throw new Error(`Bug ${run.bugId} not found`);
    }

    const project = await this.projects.getById(run.projectId);
    if (!project) {
      throw new Error(`Project ${run.projectId} not found`);
    }

    return { bug, project };
  }

  async recordCleanupWarning(runId: string, message: string, workspacePath?: string | null): Promise<void> {
    await this.recordStep({
      runId,
      stepName: "cleanup_warning",
      status: "failed",
      startedAt: new Date(),
      endedAt: new Date(),
      errorMessage: message,
      metadata: {
        workspacePath: workspacePath ?? null
      }
    });
    this.writeRunLog(runId, `[cleanup:warning] ${message}`);
    this.writeRunEvent(runId, {
      type: "cleanup_warning",
      message,
      workspacePath: workspacePath ?? null
    });
  }
}

function readCodexProvider(value: string | undefined): CodexProvider {
  if (value === "sdk" || value === "fake") {
    return value;
  }

  return "cli";
}

function readReasoningEffortFromEnv(value: string | undefined): "low" | "medium" | "high" {
  if (value === "low" || value === "high") {
    return value;
  }

  return "medium";
}

function extractPromptListSection(prompt: string, startHeading: string, endHeading: string): string[] {
  const start = prompt.indexOf(startHeading);
  const end = prompt.indexOf(endHeading);
  if (start === -1 || end === -1 || end <= start) {
    return [];
  }

  return prompt
    .slice(start + startHeading.length, end)
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

async function collectWorkspaceContext(
  workspacePath: string,
  allowedPaths: string[],
  limits: {
    maxContextFiles: number;
    maxContextChars: number;
    maxFileChars: number;
  }
): Promise<{ contents: string; fileCount: number }> {
  const fileEntries = await collectContextFiles(workspacePath, allowedPaths, limits.maxContextFiles);
  const chunks: string[] = [];
  let consumedChars = 0;
  let includedCount = 0;

  for (const entry of fileEntries) {
    const raw = await fsPromises.readFile(entry.absolutePath);
    if (!isProbablyText(raw)) {
      continue;
    }

    let content = raw.toString("utf8");
    if (content.length > limits.maxFileChars) {
      content = `${content.slice(0, limits.maxFileChars)}\n... [truncated]`;
    }

    const block = [`FILE: ${entry.relativePath}`, "```", content, "```", ""].join("\n");
    if (consumedChars + block.length > limits.maxContextChars) {
      break;
    }

    chunks.push(block);
    consumedChars += block.length;
    includedCount += 1;
  }

  return {
    contents: chunks.join("\n"),
    fileCount: includedCount
  };
}

async function collectContextFiles(workspacePath: string, allowedPaths: string[], maxFiles: number): Promise<Array<{ relativePath: string; absolutePath: string }>> {
  const candidates = new Set<string>();

  for (const defaultFile of ["package.json", "pnpm-lock.yaml", "tsconfig.json", "README.md"]) {
    const absolutePath = path.join(workspacePath, defaultFile);
    if (fs.existsSync(absolutePath) && fs.statSync(absolutePath).isFile()) {
      candidates.add(defaultFile);
    }
  }

  const roots = allowedPaths.length > 0 ? allowedPaths : ["."];
  for (const root of roots) {
    const absoluteRoot = path.resolve(workspacePath, root);
    if (!absoluteRoot.startsWith(path.resolve(workspacePath))) {
      continue;
    }

    if (!fs.existsSync(absoluteRoot)) {
      continue;
    }

    const stats = await fsPromises.stat(absoluteRoot);
    if (stats.isFile()) {
      candidates.add(path.relative(workspacePath, absoluteRoot));
      continue;
    }

    for await (const filePath of walkFiles(absoluteRoot)) {
      candidates.add(path.relative(workspacePath, filePath));
      if (candidates.size >= maxFiles) {
        break;
      }
    }

    if (candidates.size >= maxFiles) {
      break;
    }
  }

  return Array.from(candidates)
    .filter(Boolean)
    .sort()
    .slice(0, maxFiles)
    .map((relativePath) => ({
      relativePath,
      absolutePath: path.resolve(workspacePath, relativePath)
    }));
}

async function* walkFiles(root: string): AsyncGenerator<string> {
  const entries = await fsPromises.readdir(root, { withFileTypes: true });
  for (const entry of entries) {
    if (shouldIgnoreContextEntry(entry.name)) {
      continue;
    }

    const absolutePath = path.join(root, entry.name);
    if (entry.isDirectory()) {
      yield* walkFiles(absolutePath);
      continue;
    }

    if (entry.isFile()) {
      yield absolutePath;
    }
  }
}

function shouldIgnoreContextEntry(name: string): boolean {
  return [".git", "node_modules", "dist", "build", ".next", "coverage"].includes(name);
}

function isProbablyText(buffer: Buffer): boolean {
  const sample = buffer.subarray(0, Math.min(buffer.length, 4096));
  for (const byte of sample) {
    if (byte === 0) {
      return false;
    }
  }
  return true;
}

function buildSdkPrompt(promptContents: string, repositoryContext: { contents: string; fileCount: number }): string {
  return [
    "You are the SDK-backed Codex implementation for a local bugfix runner.",
    "Return a structured result that matches the provided schema.",
    "",
    "Rules:",
    "- Keep the fix minimal and focused on the bug.",
    "- Only include files that actually need to change.",
    "- For update/create, return the full new file contents.",
    "- Paths must be relative to the provided workspace.",
    "- If you cannot make a safe fix, return an empty changes array and explain why in summary.",
    "",
    "Original task prompt:",
    promptContents,
    "",
    `Repository context files included: ${repositoryContext.fileCount}`,
    repositoryContext.contents
  ].join("\n");
}

function parseSdkCodexPlan(outputText: string): SdkCodexPlan {
  const jsonText = extractJsonObject(outputText);
  const parsed = JSON.parse(jsonText) as Partial<SdkCodexPlan>;

  if (!parsed || typeof parsed !== "object") {
    throw new Error("SDK Codex output was not a valid JSON object.");
  }

  const changes = Array.isArray(parsed.changes) ? parsed.changes : [];
  return {
    summary: typeof parsed.summary === "string" ? parsed.summary : "",
    changes: changes.map((change) => ({
      path: String(change.path ?? ""),
      action: readSdkAction(change.action),
      content: typeof change.content === "string" ? change.content : undefined
    }))
  };
}

function extractJsonObject(outputText: string): string {
  const fencedMatch = outputText.match(/```json\s*([\s\S]*?)```/i);
  if (fencedMatch?.[1]) {
    return fencedMatch[1].trim();
  }

  const start = outputText.indexOf("{");
  const end = outputText.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) {
    throw new Error("SDK Codex output did not contain a JSON object.");
  }

  return outputText.slice(start, end + 1);
}

function readSdkAction(value: unknown): "create" | "update" | "delete" {
  if (value === "create" || value === "delete") {
    return value;
  }

  return "update";
}

async function applySdkPlan(workspacePath: string, allowedPaths: string[], plan: SdkCodexPlan): Promise<void> {
  if (plan.changes.length === 0) {
    throw new Error(plan.summary || "SDK Codex returned no file changes.");
  }

  for (const change of plan.changes) {
    const relativePath = normalizeRelativePath(change.path);
    if (!relativePath) {
      throw new Error("SDK Codex returned an empty path.");
    }

    if (!isAllowedPath(relativePath, allowedPaths)) {
      throw new Error(`SDK Codex attempted to modify a path outside allowedPaths: ${relativePath}`);
    }

    const absolutePath = path.resolve(workspacePath, relativePath);
    if (!absolutePath.startsWith(path.resolve(workspacePath))) {
      throw new Error(`SDK Codex attempted to escape the workspace: ${relativePath}`);
    }

    if (change.action === "delete") {
      if (fs.existsSync(absolutePath)) {
        await fsPromises.unlink(absolutePath);
      }
      continue;
    }

    if (typeof change.content !== "string") {
      throw new Error(`SDK Codex did not provide file contents for ${relativePath}.`);
    }

    await fsPromises.mkdir(path.dirname(absolutePath), { recursive: true });
    await fsPromises.writeFile(absolutePath, change.content, "utf8");
  }
}

function normalizeRelativePath(value: string): string {
  return value.replace(/\\/g, "/").replace(/^\.?\//, "").trim();
}

function isAllowedPath(filePath: string, allowedPaths: string[]): boolean {
  if (allowedPaths.length === 0) {
    return false;
  }

  return allowedPaths.some((allowedPath) => {
    const normalizedAllowed = normalizeRelativePath(allowedPath);
    return filePath === normalizedAllowed || filePath.startsWith(`${normalizedAllowed}/`) || filePath.startsWith(normalizedAllowed);
  });
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(message));
    }, timeoutMs);

    void promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

function summarizeCommandOutput(stdout: string, stderr: string): string {
  const merged = `${stdout}\n${stderr}`.trim();
  if (!merged) {
    return "";
  }

  return merged.length > 400 ? `${merged.slice(0, 397)}...` : merged;
}
