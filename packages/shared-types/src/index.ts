export const bugStatuses = ["new", "queued", "running", "failed", "fixed"] as const;
export type BugStatus = (typeof bugStatuses)[number];

export const verificationStatuses = [
  "unverified",
  "verified_basic",
  "verified_strict"
] as const;
export type VerificationStatus = (typeof verificationStatuses)[number];

export const runStatuses = ["pending", "running", "failed", "succeeded"] as const;
export type RunStatus = (typeof runStatuses)[number];

export const mergeStatuses = ["unmerged", "merged", "reverted"] as const;
export type MergeStatus = (typeof mergeStatuses)[number];

export const runStepStatuses = [
  "pending",
  "running",
  "succeeded",
  "failed",
  "skipped"
] as const;
export type RunStepStatus = (typeof runStepStatuses)[number];

export const sourceTypes = ["manual", "local-api"] as const;
export type SourceType = (typeof sourceTypes)[number] | string;

export type ProjectRecord = {
  id: string;
  name: string;
  key: string;
  repoPath: string;
  defaultBranch: string;
  verifyCmds: string[];
  allowedPaths: string[];
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
};

export type BugRecord = {
  id: string;
  projectId: string;
  title: string;
  description: string;
  acceptanceCriteria: string;
  promptOverride: string;
  status: BugStatus;
  verificationStatus: VerificationStatus;
  sourceType: SourceType;
  verifyCmdsOverride: string[];
  metadata: Record<string, unknown>;
  latestRunId: string | null;
  createdAt: string;
  updatedAt: string;
};

export type RunRecord = {
  id: string;
  bugId: string;
  projectId: string;
  status: RunStatus;
  mergeStatus: MergeStatus;
  branchName: string | null;
  workspacePath: string | null;
  logPath: string | null;
  promptPath: string | null;
  commitHash: string | null;
  mergeCommitHash: string | null;
  mergeRevertCommitHash: string | null;
  errorStage: string | null;
  errorMessage: string | null;
  startedAt: string | null;
  endedAt: string | null;
  mergedAt: string | null;
  mergeRevertedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type RunStepRecord = {
  id: string;
  runId: string;
  stepName: string;
  status: RunStepStatus;
  startedAt: string | null;
  endedAt: string | null;
  logFile: string | null;
  errorMessage: string | null;
  metadata: Record<string, unknown>;
};

export type RunLogFile = {
  name: string;
  path: string;
};

export type RunDetail = {
  run: RunRecord;
  steps: RunStepRecord[];
  verifyResults: VerifyCommandResult[];
};

export type RunDiffResult = {
  mode: "branch" | "commit" | "unavailable";
  baseRef: string | null;
  compareRef: string | null;
  note: string;
  content: string;
};

export type CreateProjectInput = {
  name: string;
  key: string;
  repoPath: string;
  defaultBranch: string;
  verifyCmds: string[];
  allowedPaths: string[];
  enabled?: boolean;
};

export type UpdateProjectInput = Partial<CreateProjectInput>;

export type DeleteProjectResult = {
  id: string;
};

export type CreateBugInput = {
  projectId: string;
  title: string;
  description: string;
  acceptanceCriteria?: string;
  promptOverride?: string;
  verifyCmdsOverride?: string[];
  metadata?: Record<string, unknown>;
  sourceType?: SourceType;
};

export type UpdateBugInput = Partial<Pick<CreateBugInput, "title" | "description" | "acceptanceCriteria" | "promptOverride" | "verifyCmdsOverride" | "metadata">>;

export type DeleteBugResult = {
  id: string;
};

export type MergeRunResult = {
  run: RunRecord;
  targetBranch: string;
};

export type CleanupRunWorkspaceResult = {
  runId: string;
  workspacePath: string | null;
  cleaned: boolean;
  message: string;
};

export type CreateBugCommand = {
  projectId: string;
  title: string;
  description: string;
  sourceType: SourceType;
  metadata?: Record<string, unknown>;
  verifyCmdsOverride?: string[];
};

export type ValidateProjectResult = {
  ok: boolean;
  repoExists: boolean;
  isGitRepository: boolean;
  branchExists: boolean;
  message: string;
};

export type VerifyCommandResult = {
  command: string;
  status: "succeeded" | "failed" | "timeout";
  exitCode: number | null;
  logFile: string | null;
  outputSummary: string | null;
  startedAt: string | null;
  endedAt: string | null;
};

export const ipcChannels = {
  projectCreate: "project:create",
  projectList: "project:list",
  projectGet: "project:get",
  projectUpdate: "project:update",
  projectValidate: "project:validate",
  projectValidateDraft: "project:validateDraft",
  projectDelete: "project:delete",
  bugCreate: "bug:create",
  bugList: "bug:list",
  bugGet: "bug:get",
  bugUpdate: "bug:update",
  bugDelete: "bug:delete",
  bugEnqueue: "bug:enqueue",
  bugRetry: "bug:retry",
  runGet: "run:get",
  runGetDiff: "run:getDiff",
  runCleanupWorkspace: "run:cleanupWorkspace",
  runMerge: "run:merge",
  runRevertMerge: "run:revertMerge",
  runListByBug: "run:listByBug",
  runListLogs: "run:listLogs",
  runReadLog: "run:readLog"
} as const;

export type IpcChannels = typeof ipcChannels;
