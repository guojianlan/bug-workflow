import type { BugRecord, CleanupRunWorkspaceResult, CreateBugInput, CreateProjectInput, DeleteBugResult, DeleteProjectResult, MergeRunResult, ProjectRecord, RunDetail, RunDiffResult, RunLogFile, RunRecord, UpdateBugInput, UpdateProjectInput, ValidateProjectResult } from "@bugfix/shared-types";
import { contextBridge, ipcRenderer } from "electron";
import { ipcChannels } from "@bugfix/shared-types";

const api = {
  projects: {
    create: (input: CreateProjectInput): Promise<ProjectRecord> => ipcRenderer.invoke(ipcChannels.projectCreate, input),
    list: (): Promise<ProjectRecord[]> => ipcRenderer.invoke(ipcChannels.projectList),
    get: (id: string): Promise<ProjectRecord | null> => ipcRenderer.invoke(ipcChannels.projectGet, id),
    update: (id: string, input: UpdateProjectInput): Promise<ProjectRecord> => ipcRenderer.invoke(ipcChannels.projectUpdate, id, input),
    validate: (id: string): Promise<ValidateProjectResult> => ipcRenderer.invoke(ipcChannels.projectValidate, id),
    validateDraft: (input: CreateProjectInput): Promise<ValidateProjectResult> => ipcRenderer.invoke(ipcChannels.projectValidateDraft, input),
    remove: (id: string): Promise<DeleteProjectResult> => ipcRenderer.invoke(ipcChannels.projectDelete, id)
  },
  bugs: {
    create: (input: CreateBugInput): Promise<BugRecord> => ipcRenderer.invoke(ipcChannels.bugCreate, input),
    list: (projectId?: string): Promise<BugRecord[]> => ipcRenderer.invoke(ipcChannels.bugList, projectId),
    get: (id: string): Promise<BugRecord | null> => ipcRenderer.invoke(ipcChannels.bugGet, id),
    update: (id: string, input: UpdateBugInput): Promise<BugRecord> => ipcRenderer.invoke(ipcChannels.bugUpdate, id, input),
    remove: (id: string): Promise<DeleteBugResult> => ipcRenderer.invoke(ipcChannels.bugDelete, id),
    enqueue: (id: string) => ipcRenderer.invoke(ipcChannels.bugEnqueue, id),
    retry: (id: string) => ipcRenderer.invoke(ipcChannels.bugRetry, id)
  },
  runs: {
    get: (id: string): Promise<RunDetail | null> => ipcRenderer.invoke(ipcChannels.runGet, id),
    getDiff: (id: string): Promise<RunDiffResult> => ipcRenderer.invoke(ipcChannels.runGetDiff, id),
    cleanupWorkspace: (id: string): Promise<CleanupRunWorkspaceResult> => ipcRenderer.invoke(ipcChannels.runCleanupWorkspace, id),
    merge: (id: string): Promise<MergeRunResult> => ipcRenderer.invoke(ipcChannels.runMerge, id),
    revertMerge: (id: string): Promise<MergeRunResult> => ipcRenderer.invoke(ipcChannels.runRevertMerge, id),
    listByBug: (bugId: string): Promise<RunRecord[]> => ipcRenderer.invoke(ipcChannels.runListByBug, bugId),
    listLogs: (runId: string): Promise<RunLogFile[]> => ipcRenderer.invoke(ipcChannels.runListLogs, runId),
    readLog: (runId: string, fileName: string): Promise<string> => ipcRenderer.invoke(ipcChannels.runReadLog, runId, fileName)
  }
};

contextBridge.exposeInMainWorld("bugfix", api);
