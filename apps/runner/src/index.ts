import {
  BugRepository,
  ProjectRepository,
  ProjectRuntimeLockRepository,
  RunRepository,
  getPrismaClient
} from "@bugfix/db";
import { ExecutionService, ExecutionStageError } from "@bugfix/executor";
import { GitRuntime } from "@bugfix/git-runtime";

export class SchedulerService {
  private intervalHandle: NodeJS.Timeout | null = null;
  private isDraining = false;

  constructor(
    private readonly runs = new RunRepository(),
    private readonly bugs = new BugRepository(),
    private readonly projects = new ProjectRepository(),
    private readonly locks = new ProjectRuntimeLockRepository(),
    private readonly gitRuntime = new GitRuntime(),
    private readonly execution = new ExecutionService()
  ) {}

  async start(intervalMs = 5000): Promise<void> {
    if (this.intervalHandle) {
      return;
    }

    await this.recoverInterruptedRuns();

    this.intervalHandle = setInterval(() => {
      void this.drainOnce();
    }, intervalMs);
  }

  stop(): void {
    if (this.intervalHandle) {
      clearInterval(this.intervalHandle);
      this.intervalHandle = null;
    }
  }

  async drainOnce(): Promise<void> {
    if (this.isDraining) {
      return;
    }

    this.isDraining = true;
    await this.locks.clearExpired();
    try {
      const runs = await this.runs.listPendingRuns();
      for (const run of runs) {
        const existingLock = await this.locks.findByProjectId(run.projectId);
        if (existingLock) {
          continue;
        }

        const acquired = await this.locks.acquire(run.projectId, run.id);
        if (!acquired) {
          continue;
        }

        try {
          await this.executeRun(run.id);
        } finally {
          await this.locks.release(run.projectId);
        }
      }
    } finally {
      this.isDraining = false;
    }
  }

  async recoverInterruptedRuns(): Promise<void> {
    await this.locks.clearAll();
    const runningRuns = await this.runs.listRunningRuns();
    for (const run of runningRuns) {
      const project = await this.projects.getById(run.projectId);
      if (project && run.workspacePath) {
        try {
          await this.gitRuntime.cleanupWorktree(project.repoPath, run.workspacePath);
          this.execution.writeRunLog(run.id, `[recovery] cleaned interrupted workspace ${run.workspacePath}`);
        } catch (error) {
          await this.execution.recordCleanupWarning(
            run.id,
            error instanceof Error ? `Interrupted run cleanup failed: ${error.message}` : "Interrupted run cleanup failed.",
            run.workspacePath
          );
        }
      }

      await this.execution.markRunFailed(
        run.id,
        run.bugId,
        "app_restarted",
        "The application restarted while this run was still marked as running."
      );
    }
  }

  async executeRun(runId: string): Promise<void> {
    const run = await this.runs.getById(runId);
    if (!run) {
      return;
    }

    const bug = await this.bugs.getById(run.bugId);
    const project = await this.projects.getById(run.projectId);
    if (!bug || !project) {
      await this.execution.markRunFailed(run.id, run.bugId, "project_validation_failed", "Run context is incomplete.");
      return;
    }

    await this.execution.markRunRunning(run.id, bug.id);
    const heartbeat = setInterval(() => {
      void this.locks.refresh(run.projectId, run.id);
    }, 60 * 1000);

    let workspacePrepared = false;
    let workspacePath: string | null = null;

    try {
      const validation = await this.execution.executeStep(run.id, "validate_project", async () => {
        return this.gitRuntime.validateRepository(project.repoPath, project.defaultBranch);
      }, "project_validation_failed");
      if (!validation.ok) {
        await this.execution.markRunFailed(run.id, bug.id, "project_validation_failed", "Project repository validation failed.");
        return;
      }

      const prepared = await this.execution.prepareExecutionArtifacts(run.id, project, bug);
      workspacePath = prepared.workspacePath;

      await this.execution.executeStep(run.id, "prepare_worktree", async () => {
        await this.gitRuntime.createWorktree({
          repoPath: project.repoPath,
          branchName: prepared.branchName,
          baseRef: project.defaultBranch,
          workspacePath: prepared.workspacePath
        });
        workspacePrepared = true;
      }, "worktree_prepare_failed");

      await this.execution.executeStep(run.id, "invoke_codex", async () => {
        await this.execution.invokeCodex(run.id, prepared.workspacePath, prepared.promptPath);
      }, "codex_failed");

      const changedFiles = await this.execution.executeStep(run.id, "collect_diff", async () => {
        return this.gitRuntime.listChangedFiles(prepared.workspacePath);
      }, "diff_collection_failed");

      await this.execution.executeStep(run.id, "validate_allowed_paths", async () => {
        await this.execution.validateAllowedPaths(run.id, changedFiles, project.allowedPaths);
      }, "allowed_paths_failed");

      const verifyCommands = this.execution.getEffectiveVerifyCommands(project, bug);
      await this.execution.executeStep(run.id, "run_verify_cmds", async () => {
        await this.execution.runVerifyCommands(run.id, prepared.workspacePath, verifyCommands);
      }, "verify_failed");

      const commitHash = await this.execution.executeStep(run.id, "commit_changes", async () => {
        return this.execution.commitChanges(prepared.workspacePath, `fix(bug): auto-fix ${bug.id} for ${project.key}`);
      }, "commit_failed");

      await this.execution.markRunSucceeded(run.id, bug.id, commitHash);
    } catch (error) {
      await this.execution.markRunFailed(
        run.id,
        bug.id,
        error instanceof ExecutionStageError ? error.stage : "runner_exception",
        error instanceof Error ? error.message : "Unknown runner exception."
      );
    } finally {
      if (workspacePrepared && workspacePath) {
        try {
          await this.execution.executeStep(run.id, "cleanup", async () => {
            await this.gitRuntime.cleanupWorktree(project.repoPath, workspacePath!);
          }, "cleanup_failed");
        } catch (error) {
          await this.execution.recordCleanupWarning(
            run.id,
            error instanceof Error ? error.message : "Cleanup failed.",
            workspacePath
          );
        }
      }
      clearInterval(heartbeat);
      await this.locks.releaseByRun(run.id);
    }
  }
}

export async function shutdownRunner(): Promise<void> {
  await getPrismaClient().$disconnect();
}
