import type React from "react";
import { useEffect, useState } from "react";
import {
  Bug,
  FolderKanban,
  Rocket,
  ShieldCheck,
  Sparkles
} from "lucide-react";
import type {
  BugRecord,
  CleanupRunWorkspaceResult,
  CreateBugInput,
  CreateProjectInput,
  DeleteBugResult,
  DeleteProjectResult,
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
import { Button } from "./components/ui/button";
import { Input } from "./components/ui/input";
import { Textarea } from "./components/ui/textarea";

declare global {
  interface Window {
    bugfix: {
      projects: {
        create(input: CreateProjectInput): Promise<ProjectRecord>;
        list(): Promise<ProjectRecord[]>;
        validate(id: string): Promise<ValidateProjectResult>;
        validateDraft(input: CreateProjectInput): Promise<ValidateProjectResult>;
        update(id: string, input: UpdateProjectInput): Promise<ProjectRecord>;
        remove(id: string): Promise<DeleteProjectResult>;
      };
      bugs: {
        create(input: CreateBugInput): Promise<BugRecord>;
        list(projectId?: string): Promise<BugRecord[]>;
        update(id: string, input: UpdateBugInput): Promise<BugRecord>;
        remove(id: string): Promise<DeleteBugResult>;
        enqueue(id: string): Promise<{ bug: BugRecord; run: RunRecord }>;
        retry(id: string): Promise<{ bug: BugRecord; run: RunRecord }>;
      };
      runs: {
        get(id: string): Promise<RunDetail | null>;
        getDiff(id: string): Promise<RunDiffResult>;
        cleanupWorkspace(id: string): Promise<CleanupRunWorkspaceResult>;
        merge(id: string): Promise<MergeRunResult>;
        revertMerge(id: string): Promise<MergeRunResult>;
        listByBug(bugId: string): Promise<RunRecord[]>;
        listLogs(runId: string): Promise<RunLogFile[]>;
        readLog(runId: string, fileName: string): Promise<string>;
      };
    };
  }
}

type BugEditForm = {
  title: string;
  description: string;
  acceptanceCriteria: string;
  promptOverride: string;
  verifyCmdsOverride: string[];
};

type BugContextMenuState = {
  bugId: string;
  x: number;
  y: number;
};

type PromptEditorState = {
  bugId: string;
  value: string;
};

export function App(): React.JSX.Element {
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [bugs, setBugs] = useState<BugRecord[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>("");
  const [selectedBugId, setSelectedBugId] = useState<string>("");
  const [selectedRunId, setSelectedRunId] = useState<string>("");
  const [runs, setRuns] = useState<RunRecord[]>([]);
  const [runDetail, setRunDetail] = useState<RunDetail | null>(null);
  const [runDiff, setRunDiff] = useState<RunDiffResult | null>(null);
  const [logFiles, setLogFiles] = useState<RunLogFile[]>([]);
  const [selectedLogName, setSelectedLogName] = useState<string>("");
  const [logContent, setLogContent] = useState<string>("");
  const [runLogContent, setRunLogContent] = useState<string>("");
  const [codexLogContent, setCodexLogContent] = useState<string>("");
  const [message, setMessage] = useState<string>("准备就绪");
  const [messageTone, setMessageTone] = useState<"info" | "success" | "error">("info");
  const [projectValidation, setProjectValidation] = useState<ValidateProjectResult | null>(null);
  const [draftProjectValidation, setDraftProjectValidation] = useState<ValidateProjectResult | null>(null);
  const [validatedProjectFormSignature, setValidatedProjectFormSignature] = useState<string>("");
  const [projectEditValidation, setProjectEditValidation] = useState<ValidateProjectResult | null>(null);
  const [validatedProjectEditSignature, setValidatedProjectEditSignature] = useState<string>("");
  const [latestRunsByBugId, setLatestRunsByBugId] = useState<Record<string, RunRecord>>({});
  const [bugContextMenu, setBugContextMenu] = useState<BugContextMenuState | null>(null);
  const [promptEditor, setPromptEditor] = useState<PromptEditorState | null>(null);

  const [projectForm, setProjectForm] = useState<CreateProjectInput>(createEmptyProjectForm());
  const [projectEditForm, setProjectEditForm] = useState<CreateProjectInput | null>(null);
  const [bugForm, setBugForm] = useState<CreateBugInput>(createEmptyBugForm());
  const [bugEditForm, setBugEditForm] = useState<BugEditForm>(createEmptyBugEditForm());
  const [projectVerifyCmdsInput, setProjectVerifyCmdsInput] = useState<string>("");
  const [projectAllowedPathsInput, setProjectAllowedPathsInput] = useState<string>("");
  const [projectEditVerifyCmdsInput, setProjectEditVerifyCmdsInput] = useState<string>("");
  const [projectEditAllowedPathsInput, setProjectEditAllowedPathsInput] = useState<string>("");
  const [bugVerifyCmdsOverrideInput, setBugVerifyCmdsOverrideInput] = useState<string>("");
  const [bugEditVerifyCmdsOverrideInput, setBugEditVerifyCmdsOverrideInput] = useState<string>("");

  const selectedProject = projects.find((project) => project.id === selectedProjectId) ?? null;
  const selectedBug = bugs.find((bug) => bug.id === selectedBugId) ?? null;
  const runProject = runDetail ? projects.find((project) => project.id === runDetail.run.projectId) ?? null : null;
  const normalizedProjectForm = materializeProjectForm(projectForm, projectVerifyCmdsInput, projectAllowedPathsInput);
  const normalizedProjectEditForm = projectEditForm
    ? materializeProjectForm(projectEditForm, projectEditVerifyCmdsInput, projectEditAllowedPathsInput)
    : null;
  const normalizedBugForm = materializeBugCreateForm(bugForm, bugVerifyCmdsOverrideInput);
  const normalizedBugEditForm = materializeBugEditForm(bugEditForm, bugEditVerifyCmdsOverrideInput);
  const projectFormSignature = getProjectFormSignature(normalizedProjectForm);
  const projectEditFormSignature = normalizedProjectEditForm ? getProjectFormSignature(normalizedProjectEditForm) : "";
  const canCreateProject = draftProjectValidation?.ok === true && validatedProjectFormSignature === projectFormSignature;
  const canSaveProject =
    Boolean(projectEditForm) &&
    projectEditValidation?.ok === true &&
    validatedProjectEditSignature === projectEditFormSignature;
  const effectiveVerifyCommands = selectedBug?.verifyCmdsOverride.length
    ? selectedBug.verifyCmdsOverride
    : selectedProject?.verifyCmds ?? [];
  const runLogFile = logFiles.find((log) => log.name === "run.log") ?? null;
  const codexLogFile = logFiles.find((log) => log.name === "codex.log") ?? null;
  const codexTranscript = parseCodexTranscript(codexLogContent);
  const runTimeline = buildRunTimeline(runLogContent, codexTranscript);
  const runLiveState = buildRunLiveState(runDetail?.run ?? null, runLogContent);
  const contextMenuBug = bugContextMenu ? bugs.find((bug) => bug.id === bugContextMenu.bugId) ?? null : null;
  const contextMenuRun = contextMenuBug ? latestRunsByBugId[contextMenuBug.id] ?? null : null;
  const promptEditorBug = promptEditor ? bugs.find((bug) => bug.id === promptEditor.bugId) ?? null : null;

  function setStatusMessage(nextMessage: string, tone: "info" | "success" | "error" = "info"): void {
    setMessage(nextMessage);
    setMessageTone(tone);
  }

  function getErrorMessage(error: unknown): string {
    return error instanceof Error ? error.message : "发生未知错误。";
  }

  function resetRunState(): void {
    setRuns([]);
    setSelectedRunId("");
    setRunDetail(null);
    setRunDiff(null);
    setLogFiles([]);
    setSelectedLogName("");
    setLogContent("");
    setRunLogContent("");
    setCodexLogContent("");
  }

  async function runAction<T>(action: () => Promise<T>, successMessage?: string): Promise<T | null> {
    try {
      const result = await action();
      if (successMessage) {
        setStatusMessage(successMessage, "success");
      }
      return result;
    } catch (error) {
      setStatusMessage(getErrorMessage(error), "error");
      return null;
    }
  }

  async function refreshProjects(options: { silent?: boolean } = {}): Promise<void> {
    try {
      const nextProjects = await window.bugfix.projects.list();
      setProjects(nextProjects);

      const nextSelectedProjectId =
        selectedProjectId && nextProjects.some((project) => project.id === selectedProjectId)
          ? selectedProjectId
          : nextProjects[0]?.id ?? "";

      if (selectedProjectId !== nextSelectedProjectId) {
        setSelectedProjectId(nextSelectedProjectId);
      }

      setBugForm((current) => {
        if (current.projectId && nextProjects.some((project) => project.id === current.projectId)) {
          return current;
        }

        return {
          ...current,
          projectId: nextSelectedProjectId
        };
      });
    } catch (error) {
      if (!options.silent) {
        setStatusMessage(getErrorMessage(error), "error");
      }
    }
  }

  async function refreshBugs(projectId?: string, options: { silent?: boolean } = {}): Promise<void> {
    try {
      const nextBugs = await window.bugfix.bugs.list(projectId);
      setBugs(nextBugs);

      const nextSelectedBugId =
        selectedBugId && nextBugs.some((bug) => bug.id === selectedBugId)
          ? selectedBugId
          : nextBugs[0]?.id ?? "";

      if (selectedBugId !== nextSelectedBugId) {
        setSelectedBugId(nextSelectedBugId);
      }
    } catch (error) {
      if (!options.silent) {
        setStatusMessage(getErrorMessage(error), "error");
      }
    }
  }

  async function refreshRuns(bugId: string, options: { silent?: boolean } = {}): Promise<void> {
    try {
      const nextRuns = await window.bugfix.runs.listByBug(bugId);
      setRuns(nextRuns);

      const nextSelectedRunId =
        selectedRunId && nextRuns.some((run) => run.id === selectedRunId)
          ? selectedRunId
          : nextRuns[0]?.id ?? "";

      if (selectedRunId !== nextSelectedRunId) {
        setSelectedRunId(nextSelectedRunId);
      }
    } catch (error) {
      if (!options.silent) {
        setStatusMessage(getErrorMessage(error), "error");
      }
    }
  }

  async function refreshRunDetail(runId: string, options: { silent?: boolean } = {}): Promise<void> {
    try {
      const [detail, logs, diff] = await Promise.all([
        window.bugfix.runs.get(runId),
        window.bugfix.runs.listLogs(runId),
        window.bugfix.runs.getDiff(runId)
      ]);

      setRunDetail(detail);
      setRunDiff(diff);
      setLogFiles(logs);

      const nextSelectedLogName =
        selectedLogName && logs.some((log) => log.name === selectedLogName)
          ? selectedLogName
          : logs[0]?.name ?? "";

      if (selectedLogName !== nextSelectedLogName) {
        setSelectedLogName(nextSelectedLogName);
      }
    } catch (error) {
      if (!options.silent) {
        setStatusMessage(getErrorMessage(error), "error");
      }
    }
  }

  async function refreshLogContent(runId: string, fileName: string, options: { silent?: boolean } = {}): Promise<void> {
    try {
      const content = await window.bugfix.runs.readLog(runId, fileName);
      setLogContent(content);
    } catch (error) {
      if (!options.silent) {
        setStatusMessage(getErrorMessage(error), "error");
      }
    }
  }

  useEffect(() => {
    void refreshProjects();
  }, []);

  useEffect(() => {
    if (validatedProjectFormSignature && validatedProjectFormSignature !== projectFormSignature) {
      setDraftProjectValidation(null);
    }
  }, [projectFormSignature, validatedProjectFormSignature]);

  useEffect(() => {
    if (validatedProjectEditSignature && validatedProjectEditSignature !== projectEditFormSignature) {
      setProjectEditValidation(null);
    }
  }, [projectEditFormSignature, validatedProjectEditSignature]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      void refreshProjects({ silent: true });
    }, 15000);

    return () => window.clearInterval(timer);
  }, [selectedProjectId]);

  useEffect(() => {
    void refreshBugs(selectedProjectId || undefined);
  }, [selectedProjectId]);

  useEffect(() => {
    setProjectValidation(null);
  }, [selectedProjectId]);

  useEffect(() => {
    if (!selectedProject) {
      setProjectEditForm(null);
      setProjectEditValidation(null);
      setValidatedProjectEditSignature("");
      setProjectEditVerifyCmdsInput("");
      setProjectEditAllowedPathsInput("");
      return;
    }

    setProjectEditForm(toProjectForm(selectedProject));
    setProjectEditVerifyCmdsInput(joinCommaInput(selectedProject.verifyCmds));
    setProjectEditAllowedPathsInput(joinCommaInput(selectedProject.allowedPaths));
    setProjectEditValidation(null);
    setValidatedProjectEditSignature("");
  }, [selectedProject?.id, selectedProject?.updatedAt]);

  useEffect(() => {
    if (!selectedBug) {
      setBugEditForm(createEmptyBugEditForm());
      setBugEditVerifyCmdsOverrideInput("");
      return;
    }

    setBugEditForm(toBugEditForm(selectedBug));
    setBugEditVerifyCmdsOverrideInput(joinCommaInput(selectedBug.verifyCmdsOverride));
  }, [selectedBug?.id, selectedBug?.updatedAt]);

  useEffect(() => {
    let cancelled = false;

    async function loadLatestRuns(): Promise<void> {
      const bugEntries = bugs.filter((bug) => bug.latestRunId);
      if (bugEntries.length === 0) {
        if (!cancelled) {
          setLatestRunsByBugId({});
        }
        return;
      }

      const details = await Promise.all(
        bugEntries.map(async (bug) => {
          const detail = bug.latestRunId ? await window.bugfix.runs.get(bug.latestRunId) : null;
          return [bug.id, detail?.run ?? null] as const;
        })
      );

      if (cancelled) {
        return;
      }

      setLatestRunsByBugId(
        Object.fromEntries(details.filter((entry): entry is [string, RunRecord] => Boolean(entry[1])))
      );
    }

    void loadLatestRuns().catch(() => {
      if (!cancelled) {
        setLatestRunsByBugId({});
      }
    });

    return () => {
      cancelled = true;
    };
  }, [bugs]);

  useEffect(() => {
    function closeContextMenu(): void {
      setBugContextMenu(null);
    }

    window.addEventListener("click", closeContextMenu);
    window.addEventListener("blur", closeContextMenu);

    return () => {
      window.removeEventListener("click", closeContextMenu);
      window.removeEventListener("blur", closeContextMenu);
    };
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      void refreshBugs(selectedProjectId || undefined, { silent: true });
    }, 4000);

    return () => window.clearInterval(timer);
  }, [selectedProjectId, selectedBugId]);

  useEffect(() => {
    if (!selectedBugId) {
      resetRunState();
      return;
    }
    void refreshRuns(selectedBugId);
  }, [selectedBugId, bugs.length]);

  useEffect(() => {
    if (!selectedBugId) {
      return;
    }

    const timer = window.setInterval(() => {
      void refreshRuns(selectedBugId, { silent: true });
    }, 4000);

    return () => window.clearInterval(timer);
  }, [selectedBugId, selectedRunId]);

  useEffect(() => {
    if (!selectedRunId) {
      setRunDetail(null);
      setRunDiff(null);
      setLogFiles([]);
      setSelectedLogName("");
      setLogContent("");
      setRunLogContent("");
      setCodexLogContent("");
      return;
    }

    void refreshRunDetail(selectedRunId);
  }, [selectedRunId]);

  useEffect(() => {
    if (!selectedRunId) {
      return;
    }

    const timer = window.setInterval(() => {
      void refreshRunDetail(selectedRunId, { silent: true });
    }, 4000);

    return () => window.clearInterval(timer);
  }, [selectedRunId, selectedLogName]);

  useEffect(() => {
    if (!selectedRunId || !selectedLogName) {
      setLogContent("");
      return;
    }

    void refreshLogContent(selectedRunId, selectedLogName);
  }, [selectedRunId, selectedLogName]);

  useEffect(() => {
    if (!selectedRunId || !selectedLogName) {
      return;
    }

    const timer = window.setInterval(() => {
      void refreshLogContent(selectedRunId, selectedLogName, { silent: true });
    }, 4000);

    return () => window.clearInterval(timer);
  }, [selectedRunId, selectedLogName]);

  useEffect(() => {
    if (!selectedRunId || !runLogFile) {
      setRunLogContent("");
      return;
    }

    void window.bugfix.runs.readLog(selectedRunId, runLogFile.name).then(setRunLogContent).catch(() => setRunLogContent(""));
  }, [selectedRunId, runLogFile?.name]);

  useEffect(() => {
    if (!selectedRunId || !runLogFile) {
      return;
    }

    const timer = window.setInterval(() => {
      void window.bugfix.runs.readLog(selectedRunId, runLogFile.name).then(setRunLogContent).catch(() => setRunLogContent(""));
    }, 2500);

    return () => window.clearInterval(timer);
  }, [selectedRunId, runLogFile?.name]);

  useEffect(() => {
    if (!selectedRunId || !codexLogFile) {
      setCodexLogContent("");
      return;
    }

    void window.bugfix.runs.readLog(selectedRunId, codexLogFile.name).then(setCodexLogContent).catch(() => setCodexLogContent(""));
  }, [selectedRunId, codexLogFile?.name]);

  useEffect(() => {
    if (!selectedRunId || !codexLogFile) {
      return;
    }

    const timer = window.setInterval(() => {
      void window.bugfix.runs.readLog(selectedRunId, codexLogFile.name).then(setCodexLogContent).catch(() => setCodexLogContent(""));
    }, 2500);

    return () => window.clearInterval(timer);
  }, [selectedRunId, codexLogFile?.name]);

  async function handleCreateProject(): Promise<void> {
    if (!canCreateProject) {
      setStatusMessage("请先校验当前项目配置，并确保校验通过后再创建项目。", "error");
      return;
    }

    const project = await runAction(() => window.bugfix.projects.create(normalizedProjectForm), "项目已创建");
    if (!project) {
      return;
    }

    setProjectForm(createEmptyProjectForm());
    setProjectVerifyCmdsInput("");
    setProjectAllowedPathsInput("");
    setDraftProjectValidation(null);
    setValidatedProjectFormSignature("");
    await refreshProjects();
    setSelectedProjectId(project.id);
  }

  async function handleValidateProjectDraft(): Promise<void> {
    const result = await runAction(() => window.bugfix.projects.validateDraft(normalizedProjectForm));
    if (!result) {
      return;
    }

    setDraftProjectValidation(result);
    setValidatedProjectFormSignature(result.ok ? projectFormSignature : "");
    setStatusMessage(result.message, result.ok ? "success" : "error");
  }

  async function handleValidateProject(id: string): Promise<void> {
    const result = await runAction(() => window.bugfix.projects.validate(id));
    if (!result) {
      return;
    }

    setProjectValidation(result);
    setStatusMessage(result.message, result.ok ? "success" : "error");
  }

  async function handleValidateProjectEdit(): Promise<void> {
    if (!projectEditForm) {
      return;
    }

    const result = await runAction(() => window.bugfix.projects.validateDraft(normalizedProjectEditForm!));
    if (!result) {
      return;
    }

    setProjectEditValidation(result);
    setValidatedProjectEditSignature(result.ok ? projectEditFormSignature : "");
    setStatusMessage(result.message, result.ok ? "success" : "error");
  }

  async function handleSaveProject(): Promise<void> {
    if (!selectedProjectId || !projectEditForm) {
      setStatusMessage("请先选择要修改的项目。", "error");
      return;
    }

    if (!canSaveProject) {
      setStatusMessage("项目配置已变更，请先重新校验并确保通过后再保存。", "error");
      return;
    }

    const project = await runAction(
      () => window.bugfix.projects.update(selectedProjectId, normalizedProjectEditForm!),
      "项目配置已更新"
    );
    if (!project) {
      return;
    }

    setProjectValidation(projectEditValidation);
    await refreshProjects();
    setSelectedProjectId(project.id);
  }

  async function handleDeleteProject(id: string): Promise<void> {
    const result = await runAction(() => window.bugfix.projects.remove(id), "项目已删除");
    if (!result) {
      return;
    }

    if (selectedProjectId === id) {
      setProjectValidation(null);
      setProjectEditForm(null);
      setProjectEditValidation(null);
      setValidatedProjectEditSignature("");
    }

    await refreshProjects();
    await refreshBugs(undefined);
    setSelectedBugId("");
    resetRunState();
  }

  async function handleCreateBug(): Promise<void> {
    const bug = await runAction(
      () =>
        window.bugfix.bugs.create({
          ...normalizedBugForm,
          projectId: normalizedBugForm.projectId || selectedProjectId
        }),
      "Bug 已创建"
    );
    if (!bug) {
      return;
    }

    setBugForm({
      ...createEmptyBugForm(),
      projectId: bug.projectId
    });
    setBugVerifyCmdsOverrideInput("");
    await refreshBugs(selectedProjectId || undefined);
    setSelectedBugId(bug.id);
  }

  async function handleUpdateBug(): Promise<void> {
    if (!selectedBugId) {
      setStatusMessage("请先选择要修改的 Bug。", "error");
      return;
    }

    const updatedBug = await runAction(
      () =>
        window.bugfix.bugs.update(selectedBugId, {
          title: normalizedBugEditForm.title,
          description: normalizedBugEditForm.description,
          acceptanceCriteria: normalizedBugEditForm.acceptanceCriteria,
          promptOverride: normalizedBugEditForm.promptOverride,
          verifyCmdsOverride: normalizedBugEditForm.verifyCmdsOverride
        }),
      "Bug 配置已更新"
    );
    if (!updatedBug) {
      return;
    }

    await refreshBugs(selectedProjectId || undefined);
    setSelectedBugId(updatedBug.id);
  }

  async function savePromptOverrideForBug(bugId: string, promptOverride: string): Promise<void> {
    const updatedBug = await runAction(
      () =>
        window.bugfix.bugs.update(bugId, {
          promptOverride
        }),
      "Prompt 已更新"
    );
    if (!updatedBug) {
      return;
    }

    await refreshBugs(selectedProjectId || undefined);
    setSelectedBugId(updatedBug.id);
    setPromptEditor(null);
  }

  async function handleDeleteBug(id: string): Promise<void> {
    const result = await runAction(() => window.bugfix.bugs.remove(id), "Bug 已删除");
    if (!result) {
      return;
    }

    await refreshBugs(selectedProjectId || undefined);
    if (selectedBugId === id) {
      setSelectedBugId("");
      setBugEditForm(createEmptyBugEditForm());
      resetRunState();
    }
  }

  async function handleEnqueueBug(id: string): Promise<void> {
    const result = await runAction(() => window.bugfix.bugs.enqueue(id));
    if (!result) {
      return;
    }

    setStatusMessage(`Bug 已入队，Run: ${result.run.id}`, "success");
    await refreshBugs(selectedProjectId || undefined);
    setSelectedBugId(id);
    setSelectedRunId(result.run.id);
  }

  async function handleRetryBug(id: string): Promise<void> {
    const result = await runAction(() => window.bugfix.bugs.retry(id));
    if (!result) {
      return;
    }

    setStatusMessage(`Bug 已重试入队，Run: ${result.run.id}`, "success");
    await refreshBugs(selectedProjectId || undefined);
    setSelectedBugId(id);
    setSelectedRunId(result.run.id);
  }

  async function handleMergeRun(runId: string): Promise<void> {
    const result = await runAction(() => window.bugfix.runs.merge(runId));
    if (!result) {
      return;
    }

    setBugContextMenu(null);
    setStatusMessage(`已合并到 ${result.targetBranch}，merge commit: ${result.run.mergeCommitHash ?? "unknown"}`, "success");
    await refreshBugs(selectedProjectId || undefined);

    if (selectedBugId) {
      await refreshRuns(selectedBugId, { silent: true });
    }

    if (selectedRunId === runId) {
      await refreshRunDetail(runId, { silent: true });
    }
  }

  async function handleRevertMergedRun(runId: string): Promise<void> {
    const result = await runAction(() => window.bugfix.runs.revertMerge(runId));
    if (!result) {
      return;
    }

    setBugContextMenu(null);
    setStatusMessage(`已撤销合并，revert commit: ${result.run.mergeRevertCommitHash ?? "unknown"}`, "success");
    await refreshBugs(selectedProjectId || undefined);

    if (selectedBugId) {
      await refreshRuns(selectedBugId, { silent: true });
    }

    if (selectedRunId === runId) {
      await refreshRunDetail(runId, { silent: true });
    }
  }

  async function handleCleanupWorkspace(runId: string): Promise<void> {
    const result = await runAction(() => window.bugfix.runs.cleanupWorkspace(runId));
    if (!result) {
      return;
    }

    setStatusMessage(result.message, result.cleaned ? "success" : "info");
    if (selectedRunId === runId) {
      await refreshRunDetail(runId, { silent: true });
    }
  }

  function openPromptEditor(bug: BugRecord): void {
    setSelectedBugId(bug.id);
    setBugContextMenu(null);
    setPromptEditor({
      bugId: bug.id,
      value: bug.promptOverride ?? ""
    });
  }

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="sidebar-badge">
          <Sparkles className="sidebar-badge-icon" />
          <span>Fresh Apple UI</span>
        </div>
        <h1>Bugfix Desktop</h1>
        <p className="muted sidebar-intro">桌面端 + 本地后台服务工作台，围绕项目配置、Bug 调度与 Run 观察做统一体验优化。</p>
        <div className={`message ${messageTone}`}>{message}</div>
        <div className="sidebar-stats">
          <div className="stat-card">
            <FolderKanban className="stat-icon" />
            <div>
              <strong>{projects.length}</strong>
              <span>个项目</span>
            </div>
          </div>
          <div className="stat-card">
            <Bug className="stat-icon" />
            <div>
              <strong>{bugs.length}</strong>
              <span>条 Bug</span>
            </div>
          </div>
          <div className="stat-card">
            <Rocket className="stat-icon" />
            <div>
              <strong>{runs.length}</strong>
              <span>次 Run</span>
            </div>
          </div>
        </div>
        <div className="sidebar-tip">
          <div className="sidebar-tip-title">
            <ShieldCheck className="sidebar-tip-icon" />
            当前建议
          </div>
          <p>先校验项目，再创建 Bug，最后在 Run 详情里集中查看阶段、Diff 与日志。</p>
        </div>
      </aside>
      <main className="content">
        <section className="panel">
          <div className="panel-header">
            <h2>创建项目</h2>
            <div className="panel-tools">
              <Button variant="secondary" onClick={() => void handleValidateProjectDraft()}>
                先校验
              </Button>
              <Button onClick={() => void handleCreateProject()} disabled={!canCreateProject}>
                创建项目
              </Button>
            </div>
          </div>
          <div className="form-grid">
            <Input placeholder="项目名称" value={projectForm.name} onChange={(event) => setProjectForm({ ...projectForm, name: event.target.value })} />
            <Input placeholder="项目 Key" value={projectForm.key} onChange={(event) => setProjectForm({ ...projectForm, key: event.target.value })} />
            <Input placeholder="仓库路径" value={projectForm.repoPath} onChange={(event) => setProjectForm({ ...projectForm, repoPath: event.target.value })} />
            <Input placeholder="默认分支" value={projectForm.defaultBranch} onChange={(event) => setProjectForm({ ...projectForm, defaultBranch: event.target.value })} />
            <Input
              placeholder="验证命令，逗号分隔"
              value={projectVerifyCmdsInput}
              onChange={(event) => setProjectVerifyCmdsInput(event.target.value)}
            />
            <Input
              placeholder="允许修改路径，逗号分隔"
              value={projectAllowedPathsInput}
              onChange={(event) => setProjectAllowedPathsInput(event.target.value)}
            />
          </div>
          <div className={`validation-card ${draftProjectValidation?.ok ? "success" : draftProjectValidation ? "error" : ""}`}>
            <strong>创建前校验</strong>
            <div className="muted">
              {draftProjectValidation?.message ?? "只有校验通过的项目才能创建。校验会检查必填项、仓库路径、Git 仓库状态和默认分支。"}
            </div>
            {draftProjectValidation ? (
              <div className="validation-grid">
                <div>路径存在：{draftProjectValidation.repoExists ? "是" : "否"}</div>
                <div>Git 仓库：{draftProjectValidation.isGitRepository ? "是" : "否"}</div>
                <div>默认分支存在：{draftProjectValidation.branchExists ? "是" : "否"}</div>
              </div>
            ) : null}
            {!canCreateProject ? (
              <div className="validation-hint">表单修改后需要重新校验，校验通过后“创建项目”按钮才会启用。</div>
            ) : null}
          </div>
        </section>

        <section className="panel">
          <div className="panel-header">
            <h2>项目列表</h2>
            <div className="panel-tools">
              <select value={selectedProjectId} onChange={(event) => setSelectedProjectId(event.target.value)}>
                <option value="">全部项目</option>
                {projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
              </select>
              <Button variant="secondary" onClick={() => void refreshProjects()}>
                刷新
              </Button>
              <Button onClick={() => selectedProjectId && void handleValidateProject(selectedProjectId)} disabled={!selectedProjectId}>
                校验仓库
              </Button>
              <Button variant="destructive" onClick={() => selectedProjectId && void handleDeleteProject(selectedProjectId)} disabled={!selectedProjectId}>
                删除项目
              </Button>
            </div>
          </div>
          <ul className="list">
            {projects.map((project) => (
              <li key={project.id} className={selectedProjectId === project.id ? "selected" : ""} onClick={() => setSelectedProjectId(project.id)}>
                <div>
                  <strong>{project.name}</strong>
                  <div className="muted">
                    {project.key} · {project.defaultBranch} · {project.enabled ? "启用" : "停用"}
                  </div>
                  <div className="muted">{project.repoPath}</div>
                  <div className="muted">验证命令：{project.verifyCmds.join(" | ") || "未配置"}</div>
                </div>
              </li>
            ))}
          </ul>
          {selectedProject ? (
            <div className={`validation-card ${projectValidation?.ok ? "success" : projectValidation ? "error" : ""}`}>
              <strong>{selectedProject.name} 仓库校验</strong>
              <div className="muted">{projectValidation?.message ?? "点击“校验仓库”后会检查仓库路径、Git 初始化状态和默认分支。"}</div>
              {projectValidation ? (
                <div className="validation-grid">
                  <div>路径存在：{projectValidation.repoExists ? "是" : "否"}</div>
                  <div>Git 仓库：{projectValidation.isGitRepository ? "是" : "否"}</div>
                  <div>默认分支存在：{projectValidation.branchExists ? "是" : "否"}</div>
                </div>
              ) : null}
            </div>
          ) : null}
        </section>

        <section className="panel">
          <div className="panel-header">
            <h2>编辑项目</h2>
            <div className="panel-tools">
              <Button variant="secondary" onClick={() => selectedProject && setProjectEditForm(toProjectForm(selectedProject))} disabled={!selectedProject}>
                重置
              </Button>
              <Button variant="secondary" onClick={() => void handleValidateProjectEdit()} disabled={!projectEditForm}>
                先校验
              </Button>
              <Button onClick={() => void handleSaveProject()} disabled={!canSaveProject}>
                保存配置
              </Button>
            </div>
          </div>
          {projectEditForm ? (
            <>
              <div className="form-grid">
                <Input placeholder="项目名称" value={projectEditForm.name} onChange={(event) => setProjectEditForm({ ...projectEditForm, name: event.target.value })} />
                <Input placeholder="项目 Key" value={projectEditForm.key} onChange={(event) => setProjectEditForm({ ...projectEditForm, key: event.target.value })} />
                <Input placeholder="仓库路径" value={projectEditForm.repoPath} onChange={(event) => setProjectEditForm({ ...projectEditForm, repoPath: event.target.value })} />
                <Input placeholder="默认分支" value={projectEditForm.defaultBranch} onChange={(event) => setProjectEditForm({ ...projectEditForm, defaultBranch: event.target.value })} />
                <Input
                  placeholder="验证命令，逗号分隔"
                  value={projectEditVerifyCmdsInput}
                  onChange={(event) => setProjectEditVerifyCmdsInput(event.target.value)}
                />
                <Input
                  placeholder="允许修改路径，逗号分隔"
                  value={projectEditAllowedPathsInput}
                  onChange={(event) => setProjectEditAllowedPathsInput(event.target.value)}
                />
                <select
                  value={projectEditForm.enabled ? "enabled" : "disabled"}
                  onChange={(event) =>
                    setProjectEditForm({
                      ...projectEditForm,
                      enabled: event.target.value === "enabled"
                    })
                  }
                >
                  <option value="enabled">启用</option>
                  <option value="disabled">停用</option>
                </select>
              </div>
              <div className={`validation-card ${projectEditValidation?.ok ? "success" : projectEditValidation ? "error" : ""}`}>
                <strong>编辑后校验</strong>
                <div className="muted">
                  {projectEditValidation?.message ?? "项目配置变更后，需要重新校验才能保存，适合修正错误的验收命令、路径和分支。"}
                </div>
                {projectEditValidation ? (
                  <div className="validation-grid">
                    <div>路径存在：{projectEditValidation.repoExists ? "是" : "否"}</div>
                    <div>Git 仓库：{projectEditValidation.isGitRepository ? "是" : "否"}</div>
                    <div>默认分支存在：{projectEditValidation.branchExists ? "是" : "否"}</div>
                  </div>
                ) : null}
                {!canSaveProject ? (
                  <div className="validation-hint">保存前需要重新点击“先校验”，确保当前配置与通过校验的内容一致。</div>
                ) : null}
              </div>
            </>
          ) : (
            <div className="muted">选择一个项目后，可以在这里直接修改验收命令、分支和仓库路径。</div>
          )}
        </section>

        <section className="panel">
          <h2>创建 Bug</h2>
          <div className="form-grid">
            <select value={bugForm.projectId || selectedProjectId} onChange={(event) => setBugForm({ ...bugForm, projectId: event.target.value })}>
              <option value="">选择项目</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
            <Input placeholder="Bug 标题" value={bugForm.title} onChange={(event) => setBugForm({ ...bugForm, title: event.target.value })} />
            <Textarea placeholder="Bug 描述" value={bugForm.description} onChange={(event) => setBugForm({ ...bugForm, description: event.target.value })} />
            <Textarea
              placeholder="验收标准，可选，用于补充修复完成后的预期行为"
              value={bugForm.acceptanceCriteria ?? ""}
              onChange={(event) => setBugForm({ ...bugForm, acceptanceCriteria: event.target.value })}
            />
            <Input
              placeholder="覆盖验证命令，逗号分隔"
              value={bugVerifyCmdsOverrideInput}
              onChange={(event) => setBugVerifyCmdsOverrideInput(event.target.value)}
            />
          </div>
          <div className="helper-text">Bug 级验证命令为空时，会自动回退到项目默认验收命令。</div>
          <Button onClick={() => void handleCreateBug()}>创建 Bug</Button>
        </section>

        <section className="panel">
          <div className="panel-header">
            <h2>Bug 列表</h2>
            <Button variant="secondary" onClick={() => void refreshBugs(selectedProjectId || undefined)}>
              刷新
            </Button>
          </div>
          <ul className="list">
            {bugs.map((bug) => (
              <li
                key={bug.id}
                className={selectedBugId === bug.id ? "selected" : ""}
                onClick={() => setSelectedBugId(bug.id)}
                onContextMenu={(event) => {
                  event.preventDefault();
                  setSelectedBugId(bug.id);
                  setBugContextMenu({
                    bugId: bug.id,
                    x: event.clientX,
                    y: event.clientY
                  });
                }}
              >
                <div>
                  <strong>{bug.title}</strong>
                  <div className="muted">
                    {bug.status} · {bug.verificationStatus}
                  </div>
                  <div className="muted">{describeBugExecutionState(bug, latestRunsByBugId[bug.id] ?? null)}</div>
                  <div className="muted">
                    生效命令：{(bug.verifyCmdsOverride.length > 0 ? bug.verifyCmdsOverride : projects.find((project) => project.id === bug.projectId)?.verifyCmds ?? []).join(" | ") || "未配置"}
                  </div>
                  {bug.promptOverride ? <div className="muted">已配置 Prompt 覆盖</div> : null}
                  {latestRunsByBugId[bug.id] ? (
                    <div className="muted">
                      合并状态：{formatMergeStatus(latestRunsByBugId[bug.id])}
                    </div>
                  ) : null}
                </div>
                <div className="actions">
                  {bug.status === "new" ? (
                    <Button
                      size="sm"
                      onClick={(event) => {
                        event.stopPropagation();
                        void handleEnqueueBug(bug.id);
                      }}
                    >
                      入队
                    </Button>
                  ) : null}
                  {bug.status === "failed" ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={(event) => {
                        event.stopPropagation();
                        void handleRetryBug(bug.id);
                      }}
                    >
                      重试
                    </Button>
                  ) : null}
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={(event) => {
                      event.stopPropagation();
                      void handleDeleteBug(bug.id);
                    }}
                  >
                    删除
                  </Button>
                </div>
              </li>
            ))}
          </ul>
          <div className="helper-text">右键成功 Bug 可直接合并到项目默认分支；已合并的记录支持撤销合并。</div>
        </section>

        <section className="panel">
          <div className="panel-header">
            <h2>编辑 Bug</h2>
            <div className="panel-tools">
              <Button variant="secondary" onClick={() => selectedBug && setBugEditForm(toBugEditForm(selectedBug))} disabled={!selectedBug}>
                重置
              </Button>
              <Button onClick={() => void handleUpdateBug()} disabled={!selectedBug}>
                保存 Bug
              </Button>
              <Button variant="destructive" onClick={() => selectedBugId && void handleDeleteBug(selectedBugId)} disabled={!selectedBug}>
                删除 Bug
              </Button>
            </div>
          </div>
          {selectedBug ? (
            <>
              <div className="form-grid">
                <Input placeholder="Bug 标题" value={bugEditForm.title} onChange={(event) => setBugEditForm({ ...bugEditForm, title: event.target.value })} />
                <Textarea placeholder="Bug 描述" value={bugEditForm.description} onChange={(event) => setBugEditForm({ ...bugEditForm, description: event.target.value })} />
                <Textarea
                  placeholder="验收标准，可选"
                  value={bugEditForm.acceptanceCriteria}
                  onChange={(event) => setBugEditForm({ ...bugEditForm, acceptanceCriteria: event.target.value })}
                />
                <Textarea
                  placeholder="Bug Prompt 覆盖，可填写额外修复说明或限制条件"
                  value={bugEditForm.promptOverride}
                  onChange={(event) => setBugEditForm({ ...bugEditForm, promptOverride: event.target.value })}
                />
                <Input
                  placeholder="覆盖验证命令，逗号分隔"
                  value={bugEditVerifyCmdsOverrideInput}
                  onChange={(event) => setBugEditVerifyCmdsOverrideInput(event.target.value)}
                />
              </div>
              <div className="validation-card">
                <strong>当前执行命令</strong>
                <div className="muted">{effectiveVerifyCommands.length > 0 ? effectiveVerifyCommands.join(" | ") : "当前没有可执行的验收命令，请先修正项目或 Bug 配置。"}</div>
              </div>
              <div className="validation-card">
                <strong>验收标准</strong>
                <div className="muted">{bugEditForm.acceptanceCriteria.trim() || "未填写验收标准。"}</div>
              </div>
              <div className="helper-text">Prompt 覆盖只影响后续入队或重试，不会改写已经开始执行中的 run。</div>
            </>
          ) : (
            <div className="muted">选择一个 Bug 后，可以修改标题、描述和 Bug 级覆盖验证命令。</div>
          )}
        </section>

        <section className="panel">
          <div className="panel-header">
            <h2>Run 记录</h2>
            <Button variant="secondary" onClick={() => selectedBugId && void refreshRuns(selectedBugId)} disabled={!selectedBugId}>
              刷新
            </Button>
          </div>
          <ul className="list">
            {runs.map((run) => (
              <li key={run.id} className={selectedRunId === run.id ? "selected" : ""} onClick={() => setSelectedRunId(run.id)}>
                <div>
                  <strong>{run.id}</strong>
                  <div className="muted">
                    {run.status} · {formatErrorStage(run.errorStage)}
                  </div>
                  <div className="muted">{describeRunStatus(run)}</div>
                  <div className="muted">{run.errorMessage ?? "暂无错误信息"}</div>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="panel">
          <div className="panel-header">
            <h2>Run 详情</h2>
            <Button variant="secondary" onClick={() => selectedRunId && void refreshRunDetail(selectedRunId)} disabled={!selectedRunId}>
              刷新
            </Button>
          </div>
          {runDetail ? (
            <>
              <div className="detail-grid">
                <div><strong>状态：</strong>{runDetail.run.status}</div>
                <div><strong>合并状态：</strong>{formatMergeStatus(runDetail.run)}</div>
                <div><strong>当前阶段：</strong>{runLiveState.stageLabel}</div>
                <div><strong>分支：</strong>{runDetail.run.branchName ?? "暂无"}</div>
                <div><strong>Commit：</strong>{runDetail.run.commitHash ?? "暂无"}</div>
                <div><strong>Merge Commit：</strong>{runDetail.run.mergeCommitHash ?? "暂无"}</div>
                <div><strong>Revert Commit：</strong>{runDetail.run.mergeRevertCommitHash ?? "暂无"}</div>
                <div><strong>错误阶段：</strong>{formatErrorStage(runDetail.run.errorStage)}</div>
                <div><strong>工作区：</strong>{runDetail.run.workspacePath ?? "暂无"}</div>
                <div><strong>仓库：</strong>{runProject?.repoPath ?? "暂无"}</div>
              </div>
              <div className="validation-card">
                <strong>运行摘要</strong>
                <div className="muted">{runLiveState.summary}</div>
                {runLiveState.command ? <div className="muted">当前命令：<code>{runLiveState.command}</code></div> : null}
                {runDetail.run.errorMessage ? <div className="muted">错误信息：{runDetail.run.errorMessage}</div> : null}
                {runLiveState.cleanupWarning ? <div className="muted">清理提示：{runLiveState.cleanupWarning}</div> : null}
                <div className="panel-tools inline-tools">
                  <Button
                    variant="secondary"
                    onClick={() => void handleCleanupWorkspace(runDetail.run.id)}
                    disabled={!runDetail.run.workspacePath}
                  >
                    清理工作区
                  </Button>
                </div>
              </div>
              <div className={`validation-card ${runDetail.run.status === "succeeded" ? "success" : runDetail.run.status === "failed" ? "error" : ""}`}>
                <strong>修复结果</strong>
                {runDetail.run.status === "pending" ? (
                  <div className="muted">当前任务正在排队，等待同项目的前一条任务释放执行锁后会自动开始，不是卡死。</div>
                ) : null}
                {runDetail.run.status === "succeeded" ? (
                  <>
                    <div className="muted">
                      修复已经提交到本地分支 <code>{runDetail.run.branchName ?? "unknown"}</code>。你可以继续手动 merge，
                      也可以在 Bug 列表里右键这条成功记录，直接合并到 <code>{runProject?.defaultBranch ?? "默认分支"}</code>。
                    </div>
                    <div className="panel-tools inline-tools">
                      <Button
                        onClick={() => void handleMergeRun(runDetail.run.id)}
                        disabled={runDetail.run.status !== "succeeded" || runDetail.run.mergeStatus !== "unmerged"}
                      >
                        合并到默认分支
                      </Button>
                      <Button
                        variant="secondary"
                        onClick={() => void handleRevertMergedRun(runDetail.run.id)}
                        disabled={runDetail.run.mergeStatus !== "merged"}
                      >
                        撤销合并
                      </Button>
                    </div>
                    {runProject?.repoPath && runDetail.run.branchName ? (
                      <div className="command-list">
                        <code>git -C "{runProject.repoPath}" checkout {runDetail.run.branchName}</code>
                        {runDetail.run.commitHash ? (
                          <code>git -C "{runProject.repoPath}" show --stat {runDetail.run.commitHash}</code>
                        ) : null}
                        <code>git -C "{runProject.repoPath}" checkout {runProject.defaultBranch}</code>
                        <code>git -C "{runProject.repoPath}" merge {runDetail.run.branchName}</code>
                      </div>
                    ) : null}
                  </>
                ) : (
                  <div className="muted">
                    当前 run 还没有成功提交 commit。若分支已经创建，仍可根据上方分支名去本地仓库查看现场；修正验收命令后可直接重新运行。
                  </div>
                )}
              </div>
              <h3>步骤</h3>
              <ul className="list compact">
                {runDetail.steps.map((step) => (
                  <li key={step.id}>
                    <div>
                      <strong>{step.stepName}</strong>
                      <div className="muted">{step.status}</div>
                      <div className="muted">{step.errorMessage ?? "无错误"}</div>
                    </div>
                  </li>
                ))}
              </ul>
              <h3>验证结果</h3>
              <ul className="list compact">
                {runDetail.verifyResults.map((result, index) => (
                  <li key={`${result.command}-${index}`}>
                    <div>
                      <strong>{result.command}</strong>
                      <div className="muted">
                        {result.status} · exit={result.exitCode ?? "n/a"}
                      </div>
                      <div className="muted">{result.outputSummary ?? "无输出摘要"}</div>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <div className="muted">选择一条 run 后可查看详情。</div>
          )}
        </section>

        <section className="panel panel-wide">
          <div className="panel-header">
            <h2>修复 Diff</h2>
            <div className="panel-tools">
              <span className={`status-pill ${runDetail?.run.status ?? "idle"}`}>
                {formatRunDiffMode(runDiff?.mode)}
              </span>
            </div>
          </div>
          {runDetail ? (
            <>
              <div className="diff-meta">
                <strong>对比范围：</strong>
                {runDiff?.baseRef && runDiff?.compareRef
                  ? <code>{runDiff.baseRef} ... {runDiff.compareRef}</code>
                  : "暂无"}
              </div>
              <div className="muted">{runDiff?.note ?? "当前 run 还没有可展示的 diff。"}</div>
              <pre className="diff-viewer">{runDiff?.content || "暂无 diff 内容"}</pre>
            </>
          ) : (
            <div className="muted">选择一条 run 后，这里会展示修复分支与默认分支之间的 diff。</div>
          )}
        </section>

        <section className="panel panel-wide">
          <div className="panel-header">
            <h2>运行时间线</h2>
            <div className="panel-tools">
              <span className={`status-pill ${runDetail?.run.status ?? "idle"}`}>
                {runLiveState.stageLabel}
              </span>
              <span className="muted">
                {runLiveState.command
                  ? `正在执行：${runLiveState.command}`
                  : runLogFile || codexLogFile
                    ? "实时读取 run.log / codex.log"
                    : "当前 run 还没有生成可用日志"}
              </span>
            </div>
          </div>
          {runDetail ? (
            <>
              <div className="chat-shell">
                {runTimeline.length > 0 ? (
                  runTimeline.map((item, index) => (
                    item.kind === "terminal" ? (
                      <article
                        key={`${item.role}-${index}-${item.title}`}
                        className={`chat-bubble terminal-block ${item.role} ${item.stream ?? "meta"} ${item.terminalState ?? "chunk"}`}
                      >
                        <div className="terminal-topline">
                          <div className="terminal-meta">
                            <strong>{getTerminalBlockTitle(item)}</strong>
                            {item.command ? <code className="terminal-command">{item.command}</code> : null}
                          </div>
                          <span className={`terminal-badge ${item.stream ?? "meta"} ${item.terminalState ?? "chunk"}`}>
                            {getTerminalBadgeLabel(item)}
                          </span>
                        </div>
                        <pre className={`chat-text terminal-text ${item.stream ?? "meta"} ${item.terminalState ?? "chunk"}`}>
                          {item.content}
                        </pre>
                      </article>
                    ) : (
                      <article key={`${item.role}-${index}-${item.title}`} className={`chat-bubble ${item.role}`}>
                        <div className="chat-meta">
                          <strong>{item.title}</strong>
                        </div>
                        <pre className="chat-text">{item.content}</pre>
                      </article>
                    )
                  ))
                ) : (
                  <div className="chat-empty">
                    {runLogFile || codexLogFile
                      ? "日志已经生成，但暂时还没有可展示的运行事件。"
                      : "当前 run 还没有进入执行阶段，稍后会在这里显示实时输出。"}
                  </div>
                )}
              </div>
              {runTimeline.length > 0 ? (
                <div className="chat-caption">
                  这里会把 `run.log` 的系统步骤和 `codex.log` 的输出合并成一条实时时间线，下方仍保留原始日志，便于排查问题。
                </div>
              ) : null}
            </>
          ) : (
            <div className="muted">选择一条 run 后，这里会展示 Codex 的实时输出。</div>
          )}
        </section>

        <section className="panel panel-wide">
          <div className="panel-header">
            <h2>日志查看</h2>
            <div className="panel-tools">
              <select value={selectedLogName} onChange={(event) => setSelectedLogName(event.target.value)}>
                <option value="">选择日志文件</option>
                {logFiles.map((log) => (
                  <option key={log.name} value={log.name}>
                    {log.name}
                  </option>
                ))}
              </select>
              <Button variant="secondary" onClick={() => selectedRunId && selectedLogName && void refreshLogContent(selectedRunId, selectedLogName)} disabled={!selectedRunId || !selectedLogName}>
                刷新
              </Button>
            </div>
          </div>
          <pre className="log-viewer">{logContent || "暂无日志内容"}</pre>
        </section>
      </main>
      {bugContextMenu ? (
        <div
          className="context-menu"
          style={{ left: bugContextMenu.x, top: bugContextMenu.y }}
          onClick={(event) => event.stopPropagation()}
        >
          <div className="context-menu-title">{contextMenuBug?.title ?? "Bug 操作"}</div>
          <Button className="context-menu-button" onClick={() => contextMenuBug && openPromptEditor(contextMenuBug)}>
            编辑 Prompt
          </Button>
          <Button
            className="context-menu-button"
            onClick={() => contextMenuRun && void handleMergeRun(contextMenuRun.id)}
            disabled={!contextMenuRun || contextMenuRun.status !== "succeeded" || contextMenuRun.mergeStatus !== "unmerged"}
          >
            合并到默认分支
          </Button>
          <Button
            className="context-menu-button"
            variant="secondary"
            onClick={() => contextMenuRun && void handleRevertMergedRun(contextMenuRun.id)}
            disabled={!contextMenuRun || contextMenuRun.mergeStatus !== "merged"}
          >
            撤销合并
          </Button>
          <div className="context-menu-hint">
            {contextMenuRun ? formatMergeStatus(contextMenuRun) : "当前 Bug 还没有可操作的成功 run。"}
          </div>
        </div>
      ) : null}
      {promptEditor ? (
        <div className="modal-backdrop" onClick={() => setPromptEditor(null)}>
          <div className="modal-card" onClick={(event) => event.stopPropagation()}>
            <div className="panel-header">
              <h2>编辑 Prompt</h2>
              <Button variant="secondary" onClick={() => setPromptEditor(null)}>
                关闭
              </Button>
            </div>
            <div className="muted">{promptEditorBug?.title ?? "当前 Bug"}</div>
            <Textarea
              className="prompt-editor"
              placeholder="填写这条 Bug 的额外修复说明、约束或特别提示。留空则使用系统默认 Prompt。"
              value={promptEditor.value ?? ""}
              onChange={(event) =>
                setPromptEditor({
                  ...promptEditor,
                  value: event.target.value
                })
              }
            />
            <div className="helper-text">这里只影响后续入队或重试生成的 Prompt，不会影响已经开始执行的 run。</div>
            <div className="panel-tools inline-tools">
              <Button
                onClick={() => promptEditorBug && void savePromptOverrideForBug(promptEditorBug.id, promptEditor.value ?? "")}
                disabled={!promptEditorBug}
              >
                保存 Prompt
              </Button>
              <Button
                variant="secondary"
                onClick={() =>
                  setPromptEditor({
                    ...promptEditor,
                    value: ""
                  })
                }
              >
                清空覆盖
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function createEmptyProjectForm(): CreateProjectInput {
  return {
    name: "",
    key: "",
    repoPath: "",
    defaultBranch: "main",
    verifyCmds: [],
    allowedPaths: [],
    enabled: true
  };
}

function createEmptyBugForm(): CreateBugInput {
  return {
    projectId: "",
    title: "",
    description: "",
    acceptanceCriteria: "",
    verifyCmdsOverride: [],
    metadata: {}
  };
}

function createEmptyBugEditForm(): BugEditForm {
  return {
    title: "",
    description: "",
    acceptanceCriteria: "",
    promptOverride: "",
    verifyCmdsOverride: []
  };
}

function joinCommaInput(values: string[]): string {
  return values.join(", ");
}

function materializeProjectForm(input: CreateProjectInput, verifyCmdsInput: string, allowedPathsInput: string): CreateProjectInput {
  return {
    ...input,
    verifyCmds: splitCommaInput(verifyCmdsInput),
    allowedPaths: splitCommaInput(allowedPathsInput)
  };
}

function materializeBugCreateForm(input: CreateBugInput, verifyCmdsOverrideInput: string): CreateBugInput {
  return {
    ...input,
    acceptanceCriteria: (input.acceptanceCriteria ?? "").trim(),
    verifyCmdsOverride: splitCommaInput(verifyCmdsOverrideInput)
  };
}

function materializeBugEditForm(input: BugEditForm, verifyCmdsOverrideInput: string): BugEditForm {
  return {
    ...input,
    acceptanceCriteria: input.acceptanceCriteria.trim(),
    promptOverride: (input.promptOverride ?? "").trim(),
    verifyCmdsOverride: splitCommaInput(verifyCmdsOverrideInput)
  };
}

function toProjectForm(project: ProjectRecord): CreateProjectInput {
  return {
    name: project.name,
    key: project.key,
    repoPath: project.repoPath,
    defaultBranch: project.defaultBranch,
    verifyCmds: [...project.verifyCmds],
    allowedPaths: [...project.allowedPaths],
    enabled: project.enabled
  };
}

function toBugEditForm(bug: BugRecord): BugEditForm {
  return {
    title: bug.title,
    description: bug.description,
    acceptanceCriteria: bug.acceptanceCriteria,
    promptOverride: bug.promptOverride ?? "",
    verifyCmdsOverride: [...bug.verifyCmdsOverride]
  };
}

function splitCommaInput(input: string): string[] {
  return input
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}

function getProjectFormSignature(input: CreateProjectInput): string {
  return JSON.stringify({
    name: input.name.trim(),
    key: input.key.trim(),
    repoPath: input.repoPath.trim(),
    defaultBranch: input.defaultBranch.trim(),
    verifyCmds: input.verifyCmds.map((value) => value.trim()).filter(Boolean),
    allowedPaths: input.allowedPaths.map((value) => value.trim()).filter(Boolean)
  });
}

function formatMergeStatus(run: RunRecord): string {
  if (run.mergeStatus === "merged") {
    return `已合并${run.mergeCommitHash ? ` · ${run.mergeCommitHash.slice(0, 7)}` : ""}`;
  }

  if (run.mergeStatus === "reverted") {
    return `已撤销${run.mergeRevertCommitHash ? ` · ${run.mergeRevertCommitHash.slice(0, 7)}` : ""}`;
  }

  if (run.status === "succeeded") {
    return "未合并";
  }

  return "不可合并";
}

function formatRunDiffMode(mode: RunDiffResult["mode"] | undefined): string {
  if (mode === "branch") {
    return "分支 Diff";
  }

  if (mode === "commit") {
    return "Commit Diff";
  }

  if (mode === "unavailable") {
    return "暂无 Diff";
  }

  return "待加载";
}

function formatErrorStage(errorStage: string | null | undefined): string {
  switch (errorStage) {
    case "project_validation_failed":
      return "项目校验失败";
    case "worktree_prepare_failed":
      return "工作区准备失败";
    case "codex_failed":
      return "Codex 执行失败";
    case "diff_collection_failed":
      return "Diff 收集失败";
    case "allowed_paths_failed":
      return "修改范围校验失败";
    case "verify_failed":
      return "验证命令失败";
    case "commit_failed":
      return "提交失败";
    case "cleanup_failed":
      return "清理失败";
    case "app_restarted":
      return "应用重启中断";
    case "runner_exception":
      return "运行器异常";
    case null:
    case undefined:
    case "":
      return "无";
    default:
      return errorStage;
  }
}

function describeRunFailure(run: RunRecord): string {
  switch (run.errorStage) {
    case "project_validation_failed":
      return "项目仓库路径、默认分支或 Git 状态校验失败，请先修正项目配置。";
    case "worktree_prepare_failed":
      return "创建或切换 worktree 失败，通常与仓库状态或分支冲突有关。";
    case "codex_failed":
      return "Codex 修复过程失败，请检查 prompt、CLI/SDK 配置或 codex.log。";
    case "diff_collection_failed":
      return "修复后无法收集改动内容，请检查工作区状态。";
    case "allowed_paths_failed":
      return "本次修改超出了允许修改范围，请收窄 allowedPaths 或调整 prompt。";
    case "verify_failed":
      return "验证命令执行失败，请先修正验收命令或查看 verify 日志。";
    case "commit_failed":
      return "代码提交失败，可能没有改动、Git 用户配置缺失，或提交时发生冲突。";
    case "app_restarted":
      return "应用在执行中被关闭或重启，这条 run 已被安全回收。";
    case "runner_exception":
      return "运行器出现未分类异常，请查看 run.log 与 codex.log。";
    default:
      return run.errorMessage || "本次执行失败，请查看时间线和日志定位原因。";
  }
}

function formatCommandSource(source: string): string {
  switch (source) {
    case "codex":
      return "Codex";
    case "verify":
      return "验证命令";
    default:
      return source;
  }
}

function getTerminalBlockTitle(item: TranscriptItem): string {
  if (item.terminalState === "start") {
    return `${formatCommandSource(item.source ?? "command")} 命令开始`;
  }

  if (item.terminalState === "end") {
    return `${formatCommandSource(item.source ?? "command")} 命令结束`;
  }

  return `${formatCommandSource(item.source ?? "command")} 输出`;
}

function getTerminalBadgeLabel(item: TranscriptItem): string {
  if (item.terminalState === "start") {
    return "command";
  }

  if (item.terminalState === "end") {
    return "exit";
  }

  if (item.stream === "stderr") {
    return "stderr";
  }

  return "stdout";
}

function describeRunStatus(run: RunRecord): string {
  if (run.status === "pending") {
    return "排队中，等待同项目任务完成";
  }

  if (run.status === "running") {
    return "执行中，界面会自动刷新日志";
  }

  if (run.status === "succeeded") {
    return "执行完成";
  }

  return describeRunFailure(run);
}

function describeBugExecutionState(bug: BugRecord, run: RunRecord | null): string {
  if (bug.status === "queued" || run?.status === "pending") {
    return "排队中，等待同项目的前一条任务结束";
  }

  if (bug.status === "running" || run?.status === "running") {
    return "正在执行，日志会持续刷新";
  }

  if (bug.status === "fixed" && run?.status === "succeeded") {
    return "最近一次执行成功";
  }

  if (bug.status === "failed" || run?.status === "failed") {
    return "最近一次执行失败，可修正后重试";
  }

  return "尚未开始执行";
}

type TranscriptItem = {
  role: "assistant" | "system" | "status" | "error";
  title: string;
  content: string;
  kind?: "message" | "terminal";
  terminalState?: "start" | "chunk" | "end";
  source?: string;
  stream?: "stdout" | "stderr";
  command?: string | null;
};

type RunEvent =
  | {
      type: "run_status";
      status: string;
      stage?: string;
      message?: string;
      commitHash?: string | null;
    }
  | {
      type: "step";
      stepName: string;
      status: "running" | "succeeded" | "failed";
      message?: string;
    }
  | {
      type: "command_start";
      source: string;
      command: string;
      commandIndex?: number;
      cwd?: string;
    }
  | {
      type: "command_chunk";
      source: string;
      stream: "stdout" | "stderr";
      command?: string | null;
      message: string;
    }
  | {
      type: "command_end";
      source: string;
      command: string;
      commandIndex?: number;
      exitCode?: number | null;
      timedOut?: boolean;
      durationMs?: number;
    }
  | {
      type: "cleanup_warning";
      message: string;
      workspacePath?: string | null;
    };

type RunLiveState = {
  stageLabel: string;
  summary: string;
  command: string | null;
  cleanupWarning: string | null;
};

function parseCodexTranscript(raw: string): TranscriptItem[] {
  const normalized = stripAnsi(raw)
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .trim();

  if (!normalized) {
    return [];
  }

  const lines = normalized
    .split("\n")
    .map((line) => line.trimEnd())
    .filter(Boolean);

  const items: TranscriptItem[] = [];
  let current: TranscriptItem | null = null;

  for (const line of lines) {
    const nextRole = getTranscriptRole(line);
    const nextTitle = getTranscriptTitle(line, nextRole);
    const nextContent = normalizeTranscriptLine(line);

    if (!current || current.role !== nextRole || shouldStartNewTranscriptBubble(line, current.content)) {
      current = {
        role: nextRole,
        title: nextTitle,
        content: nextContent
      };
      items.push(current);
      continue;
    }

    current.content = `${current.content}\n${nextContent}`;
  }

  return items;
}

function stripAnsi(input: string): string {
  return input.replace(/\u001b\[[0-9;]*[A-Za-z]/g, "");
}

function getTranscriptRole(line: string): "assistant" | "system" {
  if (line.startsWith("$ ") || line.startsWith("[sdk") || line.startsWith("error") || line.startsWith("Error")) {
    return "system";
  }

  return "assistant";
}

function getTranscriptTitle(line: string, role: "assistant" | "system"): string {
  if (role === "system") {
    if (line.startsWith("$ ")) {
      return "命令执行";
    }
    if (line.startsWith("[sdk:error]")) {
      return "SDK 错误";
    }
    if (line.startsWith("[sdk]")) {
      return "SDK 运行信息";
    }
    return "运行事件";
  }

  return "Codex";
}

function normalizeTranscriptLine(line: string): string {
  return line
    .replace(/^\[sdk:error\]\s*/, "")
    .replace(/^\[sdk\]\s*/, "")
    .trimEnd();
}

function shouldStartNewTranscriptBubble(line: string, currentContent: string): boolean {
  if (line.startsWith("$ ") || line.startsWith("[sdk")) {
    return true;
  }

  return currentContent.length > 800;
}

function buildRunTimeline(runLogRaw: string, codexItems: TranscriptItem[]): TranscriptItem[] {
  const normalized = stripAnsi(runLogRaw)
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .trim();

  const timeline: TranscriptItem[] = [];
  const lines = normalized
    ? normalized
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
    : [];
  const hasStructuredEvents = lines.some((line) => line.startsWith("[@event] "));

  let codexInserted = false;

  for (const line of lines) {
    const event = parseRunEvent(line);
    if (event) {
      if (!codexInserted && event.type === "command_start" && event.source === "codex" && codexItems.length > 0) {
        timeline.push(...codexItems);
        codexInserted = true;
      }
      timeline.push(parseRunEventToTranscriptItem(event));
      continue;
    }

    if (hasStructuredEvents && isLegacyControlLine(line)) {
      continue;
    }

    timeline.push(parseRunLine(line));

    if (!codexInserted && line.includes("[step:start] invoke_codex") && codexItems.length > 0) {
      timeline.push(...codexItems);
      codexInserted = true;
    }
  }

  if (!codexInserted && codexItems.length > 0) {
    timeline.push(...codexItems);
  }

  return compactTranscriptTimeline(timeline);
}

function compactTranscriptTimeline(items: TranscriptItem[]): TranscriptItem[] {
  const compacted: TranscriptItem[] = [];

  for (const item of items) {
    const previous = compacted[compacted.length - 1];
    if (
      previous &&
      previous.kind === "terminal" &&
      item.kind === "terminal" &&
      previous.terminalState === "chunk" &&
      item.terminalState === "chunk" &&
      previous.source === item.source &&
      previous.stream === item.stream &&
      previous.command === item.command
    ) {
      previous.content = `${previous.content}\n${item.content}`;
      continue;
    }

    compacted.push(item);
  }

  return compacted;
}

function isLegacyControlLine(line: string): boolean {
  return (
    line.startsWith("[run]") ||
    line.startsWith("[step:start]") ||
    line.startsWith("[step:success]") ||
    line.startsWith("[step:failed]") ||
    line.startsWith("[failed]") ||
    line.startsWith("[succeeded]") ||
    line.startsWith("[cleanup:warning]")
  );
}

function buildRunLiveState(run: RunRecord | null, runLogRaw: string): RunLiveState {
  if (!run) {
    return {
      stageLabel: "待开始",
      summary: "请选择一条 run 查看执行进度。",
      command: null,
      cleanupWarning: null
    };
  }

  const normalized = stripAnsi(runLogRaw)
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .trim();
  const lines = normalized
    ? normalized
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
    : [];

  let lastRunningStep: string | null = null;
  let currentCommand: string | null = null;
  let cleanupWarning: string | null = null;

  for (const line of lines) {
    const event = parseRunEvent(line);
    if (!event) {
      continue;
    }

    if (event.type === "step") {
      if (event.status === "running") {
        lastRunningStep = event.stepName;
      } else if (lastRunningStep === event.stepName) {
        lastRunningStep = null;
      }
    }

    if (event.type === "command_start") {
      currentCommand = event.command;
    }

    if (event.type === "command_end" && currentCommand === event.command) {
      currentCommand = null;
    }

    if (event.type === "cleanup_warning") {
      cleanupWarning = event.message;
    }
  }

  if (run.status === "pending") {
    return {
      stageLabel: "排队中",
      summary: "等待同项目的前一条任务完成后自动开始。",
      command: null,
      cleanupWarning
    };
  }

  if (run.status === "running") {
    return {
      stageLabel: lastRunningStep ? prettifyStepName(lastRunningStep) : "执行中",
      summary: currentCommand ? "当前任务正在执行命令，输出会持续追加。" : "当前任务正在执行，日志会自动刷新。",
      command: currentCommand,
      cleanupWarning
    };
  }

  if (run.status === "succeeded") {
    return {
      stageLabel: "执行完成",
      summary: cleanupWarning ? "修复已完成，但 cleanup 存在补偿提示。" : "修复、验证与提交均已完成。",
      command: null,
      cleanupWarning
    };
  }

  return {
    stageLabel: formatErrorStage(run.errorStage),
    summary: describeRunFailure(run),
    command: currentCommand,
    cleanupWarning
  };
}

function parseRunEvent(line: string): RunEvent | null {
  if (!line.startsWith("[@event] ")) {
    return null;
  }

  try {
    return JSON.parse(line.slice(9)) as RunEvent;
  } catch {
    return null;
  }
}

function parseRunEventToTranscriptItem(event: RunEvent): TranscriptItem {
  if (event.type === "run_status") {
    return {
      role: event.status === "failed" ? "error" : "status",
      title: event.status === "failed" ? "任务失败" : event.status === "succeeded" ? "任务完成" : "任务状态",
      content: event.message ?? event.status
    };
  }

  if (event.type === "step") {
    return {
      role: event.status === "failed" ? "error" : "status",
      title: event.status === "running" ? "步骤开始" : event.status === "succeeded" ? "步骤完成" : "步骤失败",
      content: event.status === "failed" && event.message
        ? `${prettifyStepName(event.stepName)}: ${event.message}`
        : prettifyStepName(event.stepName)
    };
  }

  if (event.type === "command_start") {
    return {
      role: "system",
      title: `${formatCommandSource(event.source)} 开始`,
      content: event.command,
      kind: "terminal",
      terminalState: "start",
      source: event.source,
      command: event.command
    };
  }

  if (event.type === "command_chunk") {
    return {
      role: event.stream === "stderr" ? "error" : "assistant",
      title: `${formatCommandSource(event.source)} ${event.stream === "stderr" ? "stderr" : "stdout"}`,
      content: event.message,
      kind: "terminal",
      terminalState: "chunk",
      source: event.source,
      stream: event.stream,
      command: event.command ?? null
    };
  }

  if (event.type === "command_end") {
    return {
      role: event.exitCode === 0 ? "status" : "error",
      title: `${formatCommandSource(event.source)} 结束`,
      content: `${event.command} · exit=${event.exitCode ?? "n/a"}${event.timedOut ? " · timeout" : ""}`,
      kind: "terminal",
      terminalState: "end",
      source: event.source,
      command: event.command
    };
  }

  return {
    role: "error",
    title: "清理告警",
    content: event.message
  };
}

function parseRunLine(line: string): TranscriptItem {
  if (line.startsWith("[run]")) {
    return {
      role: "status",
      title: "任务开始",
      content: line.replace(/^\[run\]\s*/, "")
    };
  }

  if (line.startsWith("[step:start]")) {
    return {
      role: "status",
      title: "步骤开始",
      content: prettifyStepName(line.replace(/^\[step:start\]\s*/, ""))
    };
  }

  if (line.startsWith("[step:success]")) {
    return {
      role: "status",
      title: "步骤完成",
      content: prettifyStepName(line.replace(/^\[step:success\]\s*/, ""))
    };
  }

  if (line.startsWith("[step:failed]")) {
    return {
      role: "error",
      title: "步骤失败",
      content: line.replace(/^\[step:failed\]\s*/, "")
    };
  }

  if (line.startsWith("[failed]")) {
    return {
      role: "error",
      title: "任务失败",
      content: line.replace(/^\[failed\]\s*/, "")
    };
  }

  if (line.startsWith("[succeeded]")) {
    return {
      role: "status",
      title: "任务完成",
      content: line.replace(/^\[succeeded\]\s*/, "")
    };
  }

  if (line.startsWith("[cleanup:warning]")) {
    return {
      role: "error",
      title: "清理告警",
      content: line.replace(/^\[cleanup:warning\]\s*/, "")
    };
  }

  return {
    role: "system",
    title: "运行事件",
    content: line
  };
}

function prettifyStepName(stepName: string): string {
  const mapped: Record<string, string> = {
    validate_project: "校验项目",
    prepare_worktree: "准备工作区",
    invoke_codex: "调用 Codex",
    collect_diff: "收集改动",
    validate_allowed_paths: "校验修改范围",
    run_verify_cmds: "执行验证命令",
    commit_changes: "提交修复",
    cleanup: "清理工作区",
    cleanup_warning: "清理补偿"
  };

  if (mapped[stepName]) {
    return mapped[stepName];
  }

  return stepName
    .split("_")
    .filter(Boolean)
    .map((part) => part[0]?.toUpperCase() + part.slice(1))
    .join(" ");
}
