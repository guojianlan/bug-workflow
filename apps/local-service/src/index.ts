import fs from "node:fs/promises";
import path from "node:path";
import {
  BugRepository,
  InboundRequestRepository,
  ProjectRepository,
  RunRepository,
  initializeDatabase
} from "@bugfix/db";
import { GitRuntime } from "@bugfix/git-runtime";
import { LocalApiSourceAdapter, ManualSourceAdapter } from "@bugfix/source-adapters";
import type {
  BugRecord,
  CleanupRunWorkspaceResult,
  CreateBugInput,
  CreateBugCommand,
  CreateProjectInput,
  DeleteProjectResult,
  DeleteBugResult,
  MergeRunResult,
  ProjectRecord,
  RunDetail,
  RunDiffResult,
  RunLogFile,
  RunRecord,
  UpdateBugInput,
  UpdateProjectInput,
  ValidateProjectResult
} from "@bugfix/shared-types";
import { LocalHttpServer } from "./http";

export class ProjectService {
  constructor(
    private readonly projects = new ProjectRepository(),
    private readonly runs = new RunRepository(),
    private readonly gitRuntime = new GitRuntime()
  ) {}

  async createProject(input: CreateProjectInput): Promise<ProjectRecord> {
    const normalized = normalizeProjectInput(input);
    const validation = await this.validateProjectDraft(normalized);
    if (!validation.ok) {
      throw new Error(validation.message);
    }

    return this.projects.create(normalized);
  }

  async listProjects(): Promise<ProjectRecord[]> {
    return this.projects.list();
  }

  async getProjectById(id: string): Promise<ProjectRecord | null> {
    return this.projects.getById(id);
  }

  async updateProject(id: string, input: UpdateProjectInput): Promise<ProjectRecord> {
    const existing = await this.projects.getById(id);
    if (!existing) {
      throw new Error("Project not found.");
    }

    const merged = normalizeProjectInput({
      name: input.name ?? existing.name,
      key: input.key ?? existing.key,
      repoPath: input.repoPath ?? existing.repoPath,
      defaultBranch: input.defaultBranch ?? existing.defaultBranch,
      verifyCmds: input.verifyCmds ?? existing.verifyCmds,
      allowedPaths: input.allowedPaths ?? existing.allowedPaths,
      enabled: input.enabled ?? existing.enabled
    });

    const validation = await this.validateProjectDraft(merged);
    if (!validation.ok) {
      throw new Error(validation.message);
    }

    return this.projects.update(id, merged);
  }

  async deleteProject(id: string): Promise<DeleteProjectResult> {
    const project = await this.projects.getById(id);
    if (!project) {
      throw new Error("Project not found.");
    }

    const hasActiveRuns = await this.runs.hasActiveRunsForProject(id);
    if (hasActiveRuns) {
      throw new Error("Project has pending or running runs and cannot be deleted.");
    }

    await this.projects.delete(id);
    return { id };
  }

  async validateProjectRepo(id: string): Promise<ValidateProjectResult> {
    const project = await this.projects.getById(id);
    if (!project) {
      return {
        ok: false,
        repoExists: false,
        isGitRepository: false,
        branchExists: false,
        message: "Project not found."
      };
    }

    const result = await this.gitRuntime.validateRepository(project.repoPath, project.defaultBranch);
    return {
      ...result,
      message: result.ok ? "Project repository is valid." : "Project repository validation failed."
    };
  }

  async validateProjectDraft(input: CreateProjectInput): Promise<ValidateProjectResult> {
    const normalized = normalizeProjectInput(input);

    if (!normalized.name) {
      return invalidProjectValidation("Project name is required.");
    }

    if (!normalized.key) {
      return invalidProjectValidation("Project key is required.");
    }

    if (!normalized.repoPath) {
      return invalidProjectValidation("Project repository path is required.");
    }

    if (!normalized.defaultBranch) {
      return invalidProjectValidation("Default branch is required.");
    }

    if (normalized.verifyCmds.length === 0) {
      return invalidProjectValidation("At least one verify command is required.");
    }

    if (normalized.allowedPaths.length === 0) {
      return invalidProjectValidation("At least one allowed path is required.");
    }

    const result = await this.gitRuntime.validateRepository(normalized.repoPath, normalized.defaultBranch);
    return {
      ...result,
      message: result.ok ? "Project repository is valid." : "Project repository validation failed."
    };
  }
}

export class RunService {
  constructor(
    private readonly runs = new RunRepository(),
    private readonly projects = new ProjectRepository(),
    private readonly gitRuntime = new GitRuntime()
  ) {}

  async getRunById(id: string): Promise<RunRecord | null> {
    return this.runs.getById(id);
  }

  async getRunDetail(id: string): Promise<RunDetail | null> {
    return this.runs.getDetailById(id);
  }

  async getRunDiff(id: string): Promise<RunDiffResult> {
    const run = await this.runs.getById(id);
    if (!run) {
      throw new Error("Run not found.");
    }

    const project = await this.projects.getById(run.projectId);
    if (!project) {
      throw new Error("Project not found.");
    }

    if (run.branchName) {
      try {
        const branchDiff = await this.gitRuntime.getBranchDiff(project.repoPath, project.defaultBranch, run.branchName);
        if (branchDiff) {
          return {
            mode: "branch",
            baseRef: project.defaultBranch,
            compareRef: run.branchName,
            note: `当前展示的是 ${project.defaultBranch}...${run.branchName} 的分支 diff。`,
            content: branchDiff
          };
        }
      } catch (error) {
        if (!run.commitHash) {
          throw error;
        }
      }
    }

    if (run.commitHash) {
      const commitDiff = await this.gitRuntime.getCommitDiff(project.repoPath, run.commitHash);
      return {
        mode: "commit",
        baseRef: project.defaultBranch,
        compareRef: run.branchName ?? run.commitHash,
        note: "分支 diff 当前不可用或已经为空，已自动回退到本次修复 commit 的 diff。",
        content: commitDiff
      };
    }

    return {
      mode: "unavailable",
      baseRef: project.defaultBranch,
      compareRef: run.branchName,
      note: "当前 run 还没有可展示的修复 diff。",
      content: ""
    };
  }

  async cleanupRunWorkspace(id: string): Promise<CleanupRunWorkspaceResult> {
    const run = await this.runs.getById(id);
    if (!run) {
      throw new Error("Run not found.");
    }

    if (!run.workspacePath) {
      return {
        runId: id,
        workspacePath: null,
        cleaned: false,
        message: "This run does not have a workspace path."
      };
    }

    const project = await this.projects.getById(run.projectId);
    if (!project) {
      throw new Error("Project not found.");
    }

    await this.gitRuntime.cleanupWorktree(project.repoPath, run.workspacePath);
    return {
      runId: id,
      workspacePath: run.workspacePath,
      cleaned: true,
      message: "Workspace cleanup completed."
    };
  }

  async listRunsByBug(bugId: string): Promise<RunRecord[]> {
    return this.runs.listByBug(bugId);
  }

  async mergeRun(id: string): Promise<MergeRunResult> {
    const run = await this.runs.getById(id);
    if (!run) {
      throw new Error("Run not found.");
    }

    if (run.status !== "succeeded") {
      throw new Error("Only succeeded runs can be merged.");
    }

    if (!run.branchName || !run.commitHash) {
      throw new Error("Run does not have a branch or commit to merge.");
    }

    if (run.mergeStatus === "merged") {
      throw new Error("Run has already been merged.");
    }

    if (run.mergeStatus === "reverted") {
      throw new Error("Run merge has been reverted and cannot be merged again automatically.");
    }

    const project = await this.projects.getById(run.projectId);
    if (!project) {
      throw new Error("Project not found.");
    }

    const hasActiveRuns = await this.runs.hasActiveRunsForProject(project.id);
    if (hasActiveRuns) {
      throw new Error("Project has pending or running runs. Please wait until they finish before merge.");
    }

    const mergeCommitHash = await this.gitRuntime.mergeBranch(
      project.repoPath,
      project.defaultBranch,
      run.branchName,
      `merge(run): ${run.id} from ${run.branchName}`
    );

    const updatedRun = await this.runs.markMerged(run.id, mergeCommitHash);
    return {
      run: updatedRun,
      targetBranch: project.defaultBranch
    };
  }

  async revertRunMerge(id: string): Promise<MergeRunResult> {
    const run = await this.runs.getById(id);
    if (!run) {
      throw new Error("Run not found.");
    }

    if (run.mergeStatus !== "merged" || !run.mergeCommitHash) {
      throw new Error("This run has no merge to revert.");
    }

    const project = await this.projects.getById(run.projectId);
    if (!project) {
      throw new Error("Project not found.");
    }

    const hasActiveRuns = await this.runs.hasActiveRunsForProject(project.id);
    if (hasActiveRuns) {
      throw new Error("Project has pending or running runs. Please wait until they finish before reverting merge.");
    }

    const revertCommitHash = await this.gitRuntime.revertMerge(
      project.repoPath,
      project.defaultBranch,
      run.mergeCommitHash
    );

    const updatedRun = await this.runs.markMergeReverted(run.id, revertCommitHash);
    return {
      run: updatedRun,
      targetBranch: project.defaultBranch
    };
  }

  async listRunLogs(id: string): Promise<RunLogFile[]> {
    const run = await this.runs.getById(id);
    if (!run?.logPath) {
      return [];
    }

    let entries;
    try {
      entries = await fs.readdir(run.logPath, { withFileTypes: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return [];
      }
      throw error;
    }

    return entries
      .filter((entry) => entry.isFile())
      .map((entry) => ({
        name: entry.name,
        path: `${run.logPath}/${entry.name}`
      }))
      .sort((left, right) => left.name.localeCompare(right.name));
  }

  async readRunLog(id: string, fileName: string): Promise<string> {
    const run = await this.runs.getById(id);
    if (!run?.logPath) {
      throw new Error("Run log directory not found.");
    }

    const logRoot = path.resolve(run.logPath);
    const targetPath = path.resolve(logRoot, fileName);
    const relativePath = path.relative(logRoot, targetPath);

    if (!relativePath || relativePath.startsWith("..") || path.isAbsolute(relativePath)) {
      throw new Error("Invalid log file name.");
    }

    return fs.readFile(targetPath, "utf8");
  }
}

export class BugService {
  constructor(
    private readonly bugs = new BugRepository(),
    private readonly projects = new ProjectRepository(),
    private readonly runs = new RunRepository()
  ) {}

  async createBug(input: CreateBugInput): Promise<BugRecord> {
    const project = await this.projects.getById(input.projectId);
    if (!project) {
      throw new Error("Project not found.");
    }

    return this.bugs.create({
      ...input,
      title: input.title.trim(),
      description: input.description.trim(),
      acceptanceCriteria: input.acceptanceCriteria?.trim(),
      promptOverride: input.promptOverride?.trim(),
      verifyCmdsOverride: input.verifyCmdsOverride?.map((value) => value.trim()).filter(Boolean)
    });
  }

  async listBugs(projectId?: string): Promise<BugRecord[]> {
    return this.bugs.list(projectId);
  }

  async getBugById(id: string): Promise<BugRecord | null> {
    return this.bugs.getById(id);
  }

  async updateBug(id: string, input: UpdateBugInput): Promise<BugRecord> {
    const existing = await this.bugs.getById(id);
    if (!existing) {
      throw new Error("Bug not found.");
    }

    return this.bugs.update(id, {
      title: input.title?.trim(),
      description: input.description?.trim(),
      acceptanceCriteria: input.acceptanceCriteria?.trim(),
      promptOverride: input.promptOverride?.trim(),
      verifyCmdsOverride: input.verifyCmdsOverride?.map((value) => value.trim()).filter(Boolean),
      metadata: mergeBugMetadata(existing.metadata, input.metadata, input.promptOverride)
    });
  }

  async deleteBug(id: string): Promise<DeleteBugResult> {
    const bug = await this.bugs.getById(id);
    if (!bug) {
      throw new Error("Bug not found.");
    }

    const hasActiveRuns = await this.runs.hasActiveRunsForBug(id);
    if (hasActiveRuns) {
      throw new Error("Bug has pending or running runs and cannot be deleted.");
    }

    await this.bugs.delete(id);
    return { id };
  }

  async enqueueBug(id: string): Promise<{ bug: BugRecord; run: RunRecord }> {
    const bug = await this.bugs.getById(id);
    if (!bug) {
      throw new Error("Bug not found.");
    }

    if (!["new", "failed"].includes(bug.status)) {
      throw new Error("Only new or failed bugs can be enqueued.");
    }

    const project = await this.projects.getById(bug.projectId);
    if (!project || !project.enabled) {
      throw new Error("Project is missing or disabled.");
    }

    const run = await this.runs.createPendingRun(bug.id, bug.projectId);
    const updatedBug = await this.bugs.updateStatus(bug.id, "queued", run.id);
    return {
      bug: updatedBug,
      run
    };
  }

  async retryBug(id: string): Promise<{ bug: BugRecord; run: RunRecord }> {
    return this.enqueueBug(id);
  }
}

export class InboundService {
  private readonly manualAdapter = new ManualSourceAdapter();
  private readonly localApiAdapter = new LocalApiSourceAdapter();

  constructor(
    private readonly bugs = new BugService(),
    private readonly projects = new ProjectRepository(),
    private readonly inboundRequests = new InboundRequestRepository()
  ) {}

  async createBugFromInbound(payload: Record<string, unknown>): Promise<BugRecord> {
    const sourceType = String(payload.sourceType ?? "local-api");
    const adapter = sourceType === "manual" ? this.manualAdapter : this.localApiAdapter;

    try {
      const normalized = await adapter.normalize(payload) as CreateBugCommand & { projectKey?: string };
      const resolvedProjectId =
        normalized.projectId || (normalized.projectKey ? (await this.projects.getByKey(normalized.projectKey))?.id : null);

      if (!resolvedProjectId) {
        throw new Error("Inbound payload could not resolve projectId or projectKey.");
      }

      const bug = await this.bugs.createBug({
        projectId: resolvedProjectId,
        title: normalized.title,
        description: normalized.description,
        sourceType: normalized.sourceType,
        metadata: normalized.metadata,
        verifyCmdsOverride: normalized.verifyCmdsOverride
      });

      await this.inboundRequests.create({
        sourceType,
        requestPayload: payload,
        normalizedPayload: normalized,
        bugId: bug.id,
        status: "accepted"
      });

      return bug;
    } catch (error) {
      await this.inboundRequests.create({
        sourceType,
        requestPayload: payload,
        status: "rejected",
        errorMessage: error instanceof Error ? error.message : "Unknown inbound error."
      });
      throw error;
    }
  }
}

export class LocalService {
  readonly projects = new ProjectService();
  readonly bugs = new BugService();
  readonly runs = new RunService();
  readonly inbound = new InboundService(this.bugs);
  readonly httpServer = new LocalHttpServer(this);

  async initialize(): Promise<void> {
    await initializeDatabase();
  }

  async startHttpServer(port = 4317): Promise<number> {
    return this.httpServer.start(port);
  }

  async stopHttpServer(): Promise<void> {
    await this.httpServer.stop();
  }
}

function normalizeProjectInput(input: CreateProjectInput): CreateProjectInput {
  return {
    ...input,
    name: input.name.trim(),
    key: input.key.trim(),
    repoPath: input.repoPath.trim(),
    defaultBranch: input.defaultBranch.trim(),
    verifyCmds: input.verifyCmds.map((value) => value.trim()).filter(Boolean),
    allowedPaths: input.allowedPaths.map((value) => value.trim()).filter(Boolean)
  };
}

function invalidProjectValidation(message: string): ValidateProjectResult {
  return {
    ok: false,
    repoExists: false,
    isGitRepository: false,
    branchExists: false,
    message
  };
}

function mergeBugMetadata(
  existingMetadata: Record<string, unknown>,
  nextMetadata: Record<string, unknown> | undefined,
  promptOverride: string | undefined
): Record<string, unknown> {
  const merged = {
    ...existingMetadata,
    ...(nextMetadata ?? {})
  };

  if (typeof promptOverride === "string") {
    const normalizedPromptOverride = promptOverride.trim();
    if (normalizedPromptOverride) {
      merged.promptOverride = normalizedPromptOverride;
    } else {
      delete merged.promptOverride;
    }
  }

  return merged;
}
