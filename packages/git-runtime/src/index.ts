import fs from "node:fs";
import path from "node:path";
import { CommandRunner } from "@bugfix/executor";

export type GitValidationResult = {
  repoExists: boolean;
  isGitRepository: boolean;
  branchExists: boolean;
  ok: boolean;
};

export class GitRuntime {
  constructor(private readonly commandRunner = new CommandRunner()) {}

  async validateRepository(repoPath: string, defaultBranch: string): Promise<GitValidationResult> {
    const repoExists = fs.existsSync(repoPath);
    if (!repoExists) {
      return {
        repoExists: false,
        isGitRepository: false,
        branchExists: false,
        ok: false
      };
    }

    const gitCheck = await this.commandRunner.run({
      command: "git",
      args: ["-C", repoPath, "rev-parse", "--is-inside-work-tree"],
      cwd: repoPath
    });
    const isGitRepository = gitCheck.exitCode === 0;

    if (!isGitRepository) {
      return {
        repoExists,
        isGitRepository,
        branchExists: false,
        ok: false
      };
    }

    const branchCheck = await this.commandRunner.run({
      command: "git",
      args: ["-C", repoPath, "rev-parse", "--verify", defaultBranch],
      cwd: repoPath
    });
    const branchExists = branchCheck.exitCode === 0;

    return {
      repoExists,
      isGitRepository,
      branchExists,
      ok: repoExists && isGitRepository && branchExists
    };
  }

  async createWorktree(input: {
    repoPath: string;
    branchName: string;
    baseRef: string;
    workspacePath: string;
  }): Promise<void> {
    fs.mkdirSync(path.dirname(input.workspacePath), { recursive: true });
    await this.commandRunner.runOrThrow({
      command: "git",
      args: [
        "-C",
        input.repoPath,
        "worktree",
        "add",
        "-b",
        input.branchName,
        input.workspacePath,
        input.baseRef
      ],
      cwd: input.repoPath
    });
  }

  async removeWorktree(repoPath: string, workspacePath: string): Promise<void> {
    await this.commandRunner.runOrThrow({
      command: "git",
      args: ["-C", repoPath, "worktree", "remove", "--force", workspacePath],
      cwd: repoPath
    });
  }

  async cleanupWorktree(repoPath: string, workspacePath: string): Promise<void> {
    const removeResult = await this.commandRunner.run({
      command: "git",
      args: ["-C", repoPath, "worktree", "remove", "--force", workspacePath],
      cwd: repoPath
    });

    if (removeResult.exitCode !== 0 && fs.existsSync(workspacePath)) {
      fs.rmSync(workspacePath, { recursive: true, force: true });
    }

    const pruneResult = await this.commandRunner.run({
      command: "git",
      args: ["-C", repoPath, "worktree", "prune"],
      cwd: repoPath
    });

    if (removeResult.exitCode !== 0 && fs.existsSync(workspacePath)) {
      throw new Error(removeResult.stderr || removeResult.stdout || "Failed to cleanup worktree.");
    }

    if (pruneResult.exitCode !== 0) {
      throw new Error(pruneResult.stderr || pruneResult.stdout || "Failed to prune git worktree metadata.");
    }
  }

  async listChangedFiles(workspacePath: string): Promise<string[]> {
    const result = await this.commandRunner.runOrThrow({
      command: "git",
      args: ["diff", "--name-only"],
      cwd: workspacePath
    });
    return result.stdout
      .split("\n")
      .map((value) => value.trim())
      .filter(Boolean);
  }

  async getBranchDiff(repoPath: string, baseRef: string, compareRef: string): Promise<string> {
    const result = await this.commandRunner.runOrThrow({
      command: "git",
      args: ["-C", repoPath, "diff", "--stat", "--patch", "--no-color", "--find-renames", `${baseRef}...${compareRef}`],
      cwd: repoPath
    });
    return result.stdout.trim();
  }

  async getCommitDiff(repoPath: string, commitHash: string): Promise<string> {
    const result = await this.commandRunner.runOrThrow({
      command: "git",
      args: ["-C", repoPath, "show", "--stat", "--patch", "--no-color", "--find-renames", "--format=medium", commitHash],
      cwd: repoPath
    });
    return result.stdout.trim();
  }

  async commitAll(workspacePath: string, message: string): Promise<string> {
    await this.commandRunner.runOrThrow({
      command: "git",
      args: ["add", "."],
      cwd: workspacePath
    });
    await this.commandRunner.runOrThrow({
      command: "git",
      args: ["commit", "-m", message],
      cwd: workspacePath
    });
    const hash = await this.commandRunner.runOrThrow({
      command: "git",
      args: ["rev-parse", "HEAD"],
      cwd: workspacePath
    });
    return hash.stdout.trim();
  }

  async ensureRepositoryClean(repoPath: string): Promise<void> {
    const status = await this.commandRunner.runOrThrow({
      command: "git",
      args: ["-C", repoPath, "status", "--porcelain"],
      cwd: repoPath
    });

    if (status.stdout.trim()) {
      throw new Error("Repository has uncommitted changes. Please clean or commit them before merge/revert.");
    }
  }

  async checkoutBranch(repoPath: string, branchName: string): Promise<void> {
    await this.commandRunner.runOrThrow({
      command: "git",
      args: ["-C", repoPath, "checkout", branchName],
      cwd: repoPath
    });
  }

  async mergeBranch(repoPath: string, targetBranch: string, sourceBranch: string, message: string): Promise<string> {
    await this.ensureRepositoryClean(repoPath);
    await this.checkoutBranch(repoPath, targetBranch);

    try {
      await this.commandRunner.runOrThrow({
        command: "git",
        args: ["-C", repoPath, "merge", "--no-ff", sourceBranch, "-m", message],
        cwd: repoPath
      });
    } catch (error) {
      await this.commandRunner.run({
        command: "git",
        args: ["-C", repoPath, "merge", "--abort"],
        cwd: repoPath
      });
      throw error;
    }

    const hash = await this.commandRunner.runOrThrow({
      command: "git",
      args: ["-C", repoPath, "rev-parse", "HEAD"],
      cwd: repoPath
    });

    return hash.stdout.trim();
  }

  async revertMerge(repoPath: string, targetBranch: string, mergeCommitHash: string): Promise<string> {
    await this.ensureRepositoryClean(repoPath);
    await this.checkoutBranch(repoPath, targetBranch);

    try {
      await this.commandRunner.runOrThrow({
        command: "git",
        args: ["-C", repoPath, "revert", "--no-edit", "-m", "1", mergeCommitHash],
        cwd: repoPath
      });
    } catch (error) {
      await this.commandRunner.run({
        command: "git",
        args: ["-C", repoPath, "revert", "--abort"],
        cwd: repoPath
      });
      throw error;
    }

    const hash = await this.commandRunner.runOrThrow({
      command: "git",
      args: ["-C", repoPath, "rev-parse", "HEAD"],
      cwd: repoPath
    });

    return hash.stdout.trim();
  }
}
