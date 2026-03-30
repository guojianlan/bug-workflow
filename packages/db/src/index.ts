import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { PrismaClient } from "@prisma/client";
import { ensureAppDirectories } from "@bugfix/config";
import type {
  BugRecord,
  BugStatus,
  CreateBugInput,
  CreateProjectInput,
  MergeStatus,
  UpdateBugInput,
  ProjectRecord,
  RunDetail,
  RunRecord,
  RunStepRecord,
  RunStatus,
  VerifyCommandResult,
  VerificationStatus
} from "@bugfix/shared-types";

let prismaClient: PrismaClient | null = null;

function getDatabaseUrl(): string {
  const directories = ensureAppDirectories();
  return pathToFileURL(directories.databaseFile).href;
}

export function createPrismaClient(): PrismaClient {
  return new PrismaClient({
    datasources: {
      db: {
        url: getDatabaseUrl()
      }
    }
  });
}

export function getPrismaClient(): PrismaClient {
  if (!prismaClient) {
    prismaClient = createPrismaClient();
  }

  return prismaClient;
}

export function stringifyJson(value: unknown): string {
  return JSON.stringify(value ?? null);
}

export function parseJson<T>(value: string, fallback: T): T {
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function toIso(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

function toProjectRecord(project: Awaited<ReturnType<PrismaClient["project"]["create"]>>): ProjectRecord {
  return {
    id: project.id,
    name: project.name,
    key: project.key,
    repoPath: project.repoPath,
    defaultBranch: project.defaultBranch,
    verifyCmds: parseJson<string[]>(project.verifyCmdsJson, []),
    allowedPaths: parseJson<string[]>(project.allowedPathsJson, []),
    enabled: project.enabled,
    createdAt: project.createdAt.toISOString(),
    updatedAt: project.updatedAt.toISOString()
  };
}

function toBugRecord(bug: Awaited<ReturnType<PrismaClient["bug"]["create"]>>): BugRecord {
  const acceptanceCriteriaValue = "acceptanceCriteria" in bug ? (bug as { acceptanceCriteria?: unknown }).acceptanceCriteria : "";
  const rawMetadata = parseJson<Record<string, unknown>>(bug.metadataJson, {});
  const promptOverrideValue = typeof rawMetadata.promptOverride === "string" ? rawMetadata.promptOverride : "";
  const { promptOverride: _promptOverride, ...metadata } = rawMetadata;
  return {
    id: bug.id,
    projectId: bug.projectId,
    title: bug.title,
    description: bug.description,
    acceptanceCriteria: typeof acceptanceCriteriaValue === "string" ? acceptanceCriteriaValue : "",
    promptOverride: promptOverrideValue,
    status: bug.status as BugStatus,
    verificationStatus: bug.verificationStatus as VerificationStatus,
    sourceType: bug.sourceType,
    verifyCmdsOverride: parseJson<string[]>(bug.verifyCmdsOverrideJson, []),
    metadata,
    latestRunId: bug.latestRunId,
    createdAt: bug.createdAt.toISOString(),
    updatedAt: bug.updatedAt.toISOString()
  };
}

function toRunRecord(run: Awaited<ReturnType<PrismaClient["run"]["create"]>>): RunRecord {
  const mergeFields = run as {
    mergeStatus?: unknown;
    mergeCommitHash?: unknown;
    mergeRevertCommitHash?: unknown;
    mergedAt?: unknown;
    mergeRevertedAt?: unknown;
  };

  return {
    id: run.id,
    bugId: run.bugId,
    projectId: run.projectId,
    status: run.status as RunStatus,
    mergeStatus: typeof mergeFields.mergeStatus === "string" ? (mergeFields.mergeStatus as MergeStatus) : "unmerged",
    branchName: run.branchName,
    workspacePath: run.workspacePath,
    logPath: run.logPath,
    promptPath: run.promptPath,
    commitHash: run.commitHash,
    mergeCommitHash: typeof mergeFields.mergeCommitHash === "string" ? mergeFields.mergeCommitHash : null,
    mergeRevertCommitHash: typeof mergeFields.mergeRevertCommitHash === "string" ? mergeFields.mergeRevertCommitHash : null,
    errorStage: run.errorStage,
    errorMessage: run.errorMessage,
    startedAt: toIso(run.startedAt),
    endedAt: toIso(run.endedAt),
    mergedAt: mergeFields.mergedAt instanceof Date ? toIso(mergeFields.mergedAt) : null,
    mergeRevertedAt: mergeFields.mergeRevertedAt instanceof Date ? toIso(mergeFields.mergeRevertedAt) : null,
    createdAt: run.createdAt.toISOString(),
    updatedAt: run.updatedAt.toISOString()
  };
}

function toRunStepRecord(step: Awaited<ReturnType<PrismaClient["runStep"]["create"]>>): RunStepRecord {
  return {
    id: step.id,
    runId: step.runId,
    stepName: step.stepName,
    status: step.status as RunStepRecord["status"],
    startedAt: toIso(step.startedAt),
    endedAt: toIso(step.endedAt),
    logFile: step.logFile,
    errorMessage: step.errorMessage,
    metadata: parseJson<Record<string, unknown>>(step.metadataJson, {})
  };
}

function toVerifyCommandResult(result: Awaited<ReturnType<PrismaClient["verifyResult"]["create"]>>): VerifyCommandResult {
  return {
    command: result.command,
    status: result.status as VerifyCommandResult["status"],
    exitCode: result.exitCode,
    logFile: result.logFile,
    outputSummary: result.outputSummary,
    startedAt: toIso(result.startedAt),
    endedAt: toIso(result.endedAt)
  };
}

export async function initializeDatabase(): Promise<void> {
  ensureAppDirectories();
  const prisma = getPrismaClient();
  await prisma.$connect();
  await ensureDatabaseSchema(prisma);
}

async function ensureDatabaseSchema(prisma: PrismaClient): Promise<void> {
  const statements = [
    `CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      key TEXT NOT NULL UNIQUE,
      repo_path TEXT NOT NULL,
      default_branch TEXT NOT NULL,
      verify_cmds_json TEXT NOT NULL,
      allowed_paths_json TEXT NOT NULL,
      enabled BOOLEAN NOT NULL DEFAULT 1,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE INDEX IF NOT EXISTS idx_projects_enabled ON projects(enabled)`,
    `CREATE TABLE IF NOT EXISTS bugs (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      acceptance_criteria TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL,
      verification_status TEXT NOT NULL,
      source_type TEXT NOT NULL,
      verify_cmds_override_json TEXT NOT NULL,
      metadata_json TEXT NOT NULL,
      latest_run_id TEXT,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
    )`,
    `CREATE INDEX IF NOT EXISTS idx_bugs_project_id ON bugs(project_id)`,
    `CREATE INDEX IF NOT EXISTS idx_bugs_status ON bugs(status)`,
    `CREATE INDEX IF NOT EXISTS idx_bugs_project_status ON bugs(project_id, status)`,
    `CREATE INDEX IF NOT EXISTS idx_bugs_created_at ON bugs(created_at)`,
    `CREATE TABLE IF NOT EXISTS runs (
      id TEXT PRIMARY KEY NOT NULL,
      bug_id TEXT NOT NULL,
      project_id TEXT NOT NULL,
      status TEXT NOT NULL,
      merge_status TEXT NOT NULL DEFAULT 'unmerged',
      branch_name TEXT,
      workspace_path TEXT,
      log_path TEXT,
      prompt_path TEXT,
      commit_hash TEXT,
      merge_commit_hash TEXT,
      merge_revert_commit_hash TEXT,
      error_stage TEXT,
      error_message TEXT,
      started_at DATETIME,
      ended_at DATETIME,
      merged_at DATETIME,
      merge_reverted_at DATETIME,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (bug_id) REFERENCES bugs(id) ON DELETE CASCADE,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
    )`,
    `CREATE INDEX IF NOT EXISTS idx_runs_bug_id ON runs(bug_id)`,
    `CREATE INDEX IF NOT EXISTS idx_runs_project_id ON runs(project_id)`,
    `CREATE INDEX IF NOT EXISTS idx_runs_status ON runs(status)`,
    `CREATE INDEX IF NOT EXISTS idx_runs_created_at ON runs(created_at)`,
    `CREATE TABLE IF NOT EXISTS run_steps (
      id TEXT PRIMARY KEY NOT NULL,
      run_id TEXT NOT NULL,
      step_name TEXT NOT NULL,
      status TEXT NOT NULL,
      started_at DATETIME,
      ended_at DATETIME,
      log_file TEXT,
      error_message TEXT,
      metadata_json TEXT NOT NULL,
      FOREIGN KEY (run_id) REFERENCES runs(id) ON DELETE CASCADE
    )`,
    `CREATE INDEX IF NOT EXISTS idx_run_steps_run_id ON run_steps(run_id)`,
    `CREATE INDEX IF NOT EXISTS idx_run_steps_step_name ON run_steps(step_name)`,
    `CREATE TABLE IF NOT EXISTS verify_results (
      id TEXT PRIMARY KEY NOT NULL,
      run_id TEXT NOT NULL,
      command_index INTEGER NOT NULL,
      command TEXT NOT NULL,
      status TEXT NOT NULL,
      exit_code INTEGER,
      log_file TEXT,
      output_summary TEXT,
      started_at DATETIME,
      ended_at DATETIME,
      FOREIGN KEY (run_id) REFERENCES runs(id) ON DELETE CASCADE
    )`,
    `CREATE INDEX IF NOT EXISTS idx_verify_results_run_id ON verify_results(run_id)`,
    `CREATE INDEX IF NOT EXISTS idx_verify_results_run_id_command_index ON verify_results(run_id, command_index)`,
    `CREATE TABLE IF NOT EXISTS inbound_requests (
      id TEXT PRIMARY KEY NOT NULL,
      source_type TEXT NOT NULL,
      request_payload_json TEXT NOT NULL,
      normalized_payload_json TEXT,
      bug_id TEXT,
      status TEXT NOT NULL,
      error_message TEXT,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS project_runtime_locks (
      project_id TEXT PRIMARY KEY NOT NULL,
      run_id TEXT NOT NULL,
      locked_at DATETIME NOT NULL,
      expires_at DATETIME,
      FOREIGN KEY (run_id) REFERENCES runs(id) ON DELETE CASCADE
    )`
  ];

  for (const statement of statements) {
    await prisma.$executeRawUnsafe(statement);
  }

  await ensureColumn(prisma, "bugs", "acceptance_criteria", "ALTER TABLE bugs ADD COLUMN acceptance_criteria TEXT NOT NULL DEFAULT ''");
  await ensureColumn(prisma, "runs", "merge_status", "ALTER TABLE runs ADD COLUMN merge_status TEXT NOT NULL DEFAULT 'unmerged'");
  await ensureColumn(prisma, "runs", "merge_commit_hash", "ALTER TABLE runs ADD COLUMN merge_commit_hash TEXT");
  await ensureColumn(prisma, "runs", "merge_revert_commit_hash", "ALTER TABLE runs ADD COLUMN merge_revert_commit_hash TEXT");
  await ensureColumn(prisma, "runs", "merged_at", "ALTER TABLE runs ADD COLUMN merged_at DATETIME");
  await ensureColumn(prisma, "runs", "merge_reverted_at", "ALTER TABLE runs ADD COLUMN merge_reverted_at DATETIME");
}

async function ensureColumn(prisma: PrismaClient, tableName: string, columnName: string, statement: string): Promise<void> {
  const rows = await prisma.$queryRawUnsafe<Array<{ name: string }>>(`PRAGMA table_info(${tableName})`);
  if (rows.some((row) => row.name === columnName)) {
    return;
  }

  await prisma.$executeRawUnsafe(statement);
}

export class ProjectRepository {
  constructor(private readonly prisma: PrismaClient = getPrismaClient()) {}

  async create(input: CreateProjectInput): Promise<ProjectRecord> {
    const created = await this.prisma.project.create({
      data: {
        name: input.name,
        key: input.key,
        repoPath: input.repoPath,
        defaultBranch: input.defaultBranch,
        verifyCmdsJson: stringifyJson(input.verifyCmds),
        allowedPathsJson: stringifyJson(input.allowedPaths),
        enabled: input.enabled ?? true
      }
    });
    return toProjectRecord(created);
  }

  async list(): Promise<ProjectRecord[]> {
    const projects = await this.prisma.project.findMany({
      orderBy: { createdAt: "desc" }
    });
    return projects.map((project) => toProjectRecord(project));
  }

  async getById(id: string): Promise<ProjectRecord | null> {
    const project = await this.prisma.project.findUnique({ where: { id } });
    return project ? toProjectRecord(project) : null;
  }

  async getByKey(key: string): Promise<ProjectRecord | null> {
    const project = await this.prisma.project.findUnique({ where: { key } });
    return project ? toProjectRecord(project) : null;
  }

  async update(id: string, input: Partial<CreateProjectInput>): Promise<ProjectRecord> {
    const updated = await this.prisma.project.update({
      where: { id },
      data: {
        name: input.name,
        key: input.key,
        repoPath: input.repoPath,
        defaultBranch: input.defaultBranch,
        verifyCmdsJson: input.verifyCmds ? stringifyJson(input.verifyCmds) : undefined,
        allowedPathsJson: input.allowedPaths ? stringifyJson(input.allowedPaths) : undefined,
        enabled: input.enabled
      }
    });
    return toProjectRecord(updated);
  }

  async delete(id: string): Promise<void> {
    await this.prisma.project.delete({
      where: { id }
    });
  }
}

export class BugRepository {
  constructor(private readonly prisma: PrismaClient = getPrismaClient()) {}

  async create(input: CreateBugInput): Promise<BugRecord> {
    const metadata = serializeBugMetadata(input.metadata, input.promptOverride);
    const created = await this.prisma.bug.create({
      data: {
        projectId: input.projectId,
        title: input.title,
        description: input.description,
        acceptanceCriteria: input.acceptanceCriteria ?? "",
        status: "new",
        verificationStatus: "unverified",
        sourceType: input.sourceType ?? "manual",
        verifyCmdsOverrideJson: stringifyJson(input.verifyCmdsOverride ?? []),
        metadataJson: stringifyJson(metadata)
      }
    });
    return toBugRecord(created);
  }

  async list(projectId?: string): Promise<BugRecord[]> {
    const bugs = await this.prisma.bug.findMany({
      where: projectId ? { projectId } : undefined,
      orderBy: { createdAt: "desc" }
    });
    return bugs.map((bug) => toBugRecord(bug));
  }

  async getById(id: string): Promise<BugRecord | null> {
    const bug = await this.prisma.bug.findUnique({ where: { id } });
    return bug ? toBugRecord(bug) : null;
  }

  async update(id: string, input: UpdateBugInput): Promise<BugRecord> {
    const metadata = input.metadata ? serializeBugMetadata(input.metadata, input.promptOverride) : undefined;
    const updated = await this.prisma.bug.update({
      where: { id },
      data: {
        title: input.title,
        description: input.description,
        acceptanceCriteria: input.acceptanceCriteria,
        verifyCmdsOverrideJson: input.verifyCmdsOverride ? stringifyJson(input.verifyCmdsOverride) : undefined,
        metadataJson: metadata ? stringifyJson(metadata) : undefined
      }
    });
    return toBugRecord(updated);
  }

  async delete(id: string): Promise<void> {
    await this.prisma.bug.delete({
      where: { id }
    });
  }

  async updateStatus(id: string, status: BugStatus, latestRunId?: string | null): Promise<BugRecord> {
    const updated = await this.prisma.bug.update({
      where: { id },
      data: {
        status,
        latestRunId
      }
    });
    return toBugRecord(updated);
  }

  async updateVerificationStatus(id: string, verificationStatus: VerificationStatus): Promise<BugRecord> {
    const updated = await this.prisma.bug.update({
      where: { id },
      data: {
        verificationStatus
      }
    });
    return toBugRecord(updated);
  }
}

export class RunRepository {
  constructor(private readonly prisma: PrismaClient = getPrismaClient()) {}

  async createPendingRun(bugId: string, projectId: string): Promise<RunRecord> {
    const created = await this.prisma.run.create({
      data: {
        bugId,
        projectId,
        status: "pending"
      }
    });
    return toRunRecord(created);
  }

  async listByBug(bugId: string): Promise<RunRecord[]> {
    const runs = await this.prisma.run.findMany({
      where: { bugId },
      orderBy: { createdAt: "desc" }
    });
    return runs.map((run) => toRunRecord(run));
  }

  async getById(id: string): Promise<RunRecord | null> {
    const run = await this.prisma.run.findUnique({ where: { id } });
    return run ? toRunRecord(run) : null;
  }

  async getDetailById(id: string): Promise<RunDetail | null> {
    const run = await this.prisma.run.findUnique({
      where: { id },
      include: {
        steps: {
          orderBy: { startedAt: "asc" }
        },
        verifyResults: {
          orderBy: { commandIndex: "asc" }
        }
      }
    });

    if (!run) {
      return null;
    }

    return {
      run: toRunRecord(run),
      steps: run.steps.map((step) => toRunStepRecord(step)),
      verifyResults: run.verifyResults.map((result) => toVerifyCommandResult(result))
    };
  }

  async listPendingRuns(): Promise<RunRecord[]> {
    const runs = await this.prisma.run.findMany({
      where: { status: "pending" },
      orderBy: { createdAt: "asc" }
    });
    return runs.map((run) => toRunRecord(run));
  }

  async listRunningRuns(): Promise<RunRecord[]> {
    const runs = await this.prisma.run.findMany({
      where: { status: "running" },
      orderBy: { createdAt: "asc" }
    });
    return runs.map((run) => toRunRecord(run));
  }

  async hasActiveRunsForBug(bugId: string): Promise<boolean> {
    const count = await this.prisma.run.count({
      where: {
        bugId,
        status: {
          in: ["pending", "running"]
        }
      }
    });
    return count > 0;
  }

  async hasActiveRunsForProject(projectId: string): Promise<boolean> {
    const count = await this.prisma.run.count({
      where: {
        projectId,
        status: {
          in: ["pending", "running"]
        }
      }
    });
    return count > 0;
  }

  async markRunning(id: string): Promise<RunRecord> {
    const updated = await this.prisma.run.update({
      where: { id },
      data: {
        status: "running",
        startedAt: new Date()
      }
    });
    return toRunRecord(updated);
  }

  async markFailed(id: string, errorStage: string, errorMessage: string): Promise<RunRecord> {
    const updated = await this.prisma.run.update({
      where: { id },
      data: {
        status: "failed",
        errorStage,
        errorMessage,
        endedAt: new Date()
      }
    });
    return toRunRecord(updated);
  }

  async markSucceeded(id: string, commitHash?: string): Promise<RunRecord> {
    const updated = await this.prisma.run.update({
      where: { id },
      data: {
        status: "succeeded",
        commitHash,
        endedAt: new Date()
      }
    });
    return toRunRecord(updated);
  }

  async markMerged(id: string, mergeCommitHash: string): Promise<RunRecord> {
    await this.prisma.$executeRawUnsafe(
      "UPDATE runs SET merge_status = ?, merge_commit_hash = ?, merge_revert_commit_hash = NULL, merged_at = ?, merge_reverted_at = NULL WHERE id = ?",
      "merged",
      mergeCommitHash,
      new Date().toISOString(),
      id
    );

    const updated = await this.getById(id);
    if (!updated) {
      throw new Error("Run not found after merge update.");
    }

    return updated;
  }

  async markMergeReverted(id: string, mergeRevertCommitHash: string): Promise<RunRecord> {
    await this.prisma.$executeRawUnsafe(
      "UPDATE runs SET merge_status = ?, merge_revert_commit_hash = ?, merge_reverted_at = ? WHERE id = ?",
      "reverted",
      mergeRevertCommitHash,
      new Date().toISOString(),
      id
    );

    const updated = await this.getById(id);
    if (!updated) {
      throw new Error("Run not found after revert update.");
    }

    return updated;
  }

  async updatePaths(id: string, input: {
    workspacePath?: string | null;
    logPath?: string | null;
    promptPath?: string | null;
    branchName?: string | null;
  }): Promise<RunRecord> {
    const updated = await this.prisma.run.update({
      where: { id },
      data: {
        workspacePath: input.workspacePath,
        logPath: input.logPath,
        promptPath: input.promptPath,
        branchName: input.branchName
      }
    });
    return toRunRecord(updated);
  }
}

export class RunStepRepository {
  constructor(private readonly prisma: PrismaClient = getPrismaClient()) {}

  async create(input: {
    runId: string;
    stepName: string;
    status: RunStepRecord["status"];
    startedAt?: Date | null;
    endedAt?: Date | null;
    logFile?: string | null;
    errorMessage?: string | null;
    metadata?: Record<string, unknown>;
  }): Promise<RunStepRecord> {
    const created = await this.prisma.runStep.create({
      data: {
        runId: input.runId,
        stepName: input.stepName,
        status: input.status,
        startedAt: input.startedAt ?? null,
        endedAt: input.endedAt ?? null,
        logFile: input.logFile ?? null,
        errorMessage: input.errorMessage ?? null,
        metadataJson: stringifyJson(input.metadata ?? {})
      }
    });

    return toRunStepRecord(created);
  }
}

export class VerifyResultRepository {
  constructor(private readonly prisma: PrismaClient = getPrismaClient()) {}

  async create(input: {
    runId: string;
    commandIndex: number;
    result: VerifyCommandResult;
  }): Promise<VerifyCommandResult> {
    const created = await this.prisma.verifyResult.create({
      data: {
        runId: input.runId,
        commandIndex: input.commandIndex,
        command: input.result.command,
        status: input.result.status,
        exitCode: input.result.exitCode,
        logFile: input.result.logFile,
        outputSummary: input.result.outputSummary,
        startedAt: input.result.startedAt ? new Date(input.result.startedAt) : null,
        endedAt: input.result.endedAt ? new Date(input.result.endedAt) : null
      }
    });

    return toVerifyCommandResult(created);
  }
}

export class InboundRequestRepository {
  constructor(private readonly prisma: PrismaClient = getPrismaClient()) {}

  async create(input: {
    sourceType: string;
    requestPayload: unknown;
    normalizedPayload?: unknown;
    bugId?: string | null;
    status: "accepted" | "rejected";
    errorMessage?: string | null;
  }): Promise<void> {
    await this.prisma.inboundRequest.create({
      data: {
        sourceType: input.sourceType,
        requestPayloadJson: stringifyJson(input.requestPayload),
        normalizedPayloadJson: input.normalizedPayload ? stringifyJson(input.normalizedPayload) : null,
        bugId: input.bugId ?? null,
        status: input.status,
        errorMessage: input.errorMessage ?? null
      }
    });
  }
}

function serializeBugMetadata(
  metadata: Record<string, unknown> | undefined,
  promptOverride: string | undefined
): Record<string, unknown> {
  const nextMetadata = { ...(metadata ?? {}) };
  if (typeof promptOverride === "string") {
    const normalizedPromptOverride = promptOverride.trim();
    if (normalizedPromptOverride) {
      nextMetadata.promptOverride = normalizedPromptOverride;
    } else {
      delete nextMetadata.promptOverride;
    }
  }

  return nextMetadata;
}

export class ProjectRuntimeLockRepository {
  constructor(private readonly prisma: PrismaClient = getPrismaClient()) {}

  async acquire(projectId: string, runId: string, ttlMs = 30 * 60 * 1000): Promise<boolean> {
    try {
      await this.prisma.projectRuntimeLock.create({
        data: {
          projectId,
          runId,
          lockedAt: new Date(),
          expiresAt: new Date(Date.now() + ttlMs)
        }
      });
      return true;
    } catch {
      return false;
    }
  }

  async release(projectId: string): Promise<void> {
    await this.prisma.projectRuntimeLock.deleteMany({
      where: { projectId }
    });
  }

  async releaseByRun(runId: string): Promise<void> {
    await this.prisma.projectRuntimeLock.deleteMany({
      where: { runId }
    });
  }

  async refresh(projectId: string, runId: string, ttlMs = 30 * 60 * 1000): Promise<void> {
    await this.prisma.projectRuntimeLock.updateMany({
      where: {
        projectId,
        runId
      },
      data: {
        lockedAt: new Date(),
        expiresAt: new Date(Date.now() + ttlMs)
      }
    });
  }

  async findByProjectId(projectId: string): Promise<{ projectId: string; runId: string } | null> {
    const lock = await this.prisma.projectRuntimeLock.findUnique({
      where: { projectId }
    });
    return lock
      ? {
          projectId: lock.projectId,
          runId: lock.runId
        }
      : null;
  }

  async clearExpired(now = new Date()): Promise<void> {
    await this.prisma.projectRuntimeLock.deleteMany({
      where: {
        expiresAt: {
          not: null,
          lt: now
        }
      }
    });
  }

  async clearAll(): Promise<void> {
    await this.prisma.projectRuntimeLock.deleteMany();
  }
}

export async function readLogFile(filePath: string): Promise<string> {
  return fs.promises.readFile(path.resolve(filePath), "utf8");
}
