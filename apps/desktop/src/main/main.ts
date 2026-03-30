import path from "node:path";
import { app, BrowserWindow, ipcMain } from "electron";
import { LocalService } from "@bugfix/local-service";
import { SchedulerService } from "@bugfix/runner";
import { ipcChannels } from "@bugfix/shared-types";

const localService = new LocalService();
const scheduler = new SchedulerService();

declare const MAIN_WINDOW_VITE_DEV_SERVER_URL: string | undefined;
let localHttpPort = 0;

async function createWindow(): Promise<void> {
  const window = new BrowserWindow({
    width: 1320,
    height: 860,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs")
    }
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL ?? MAIN_WINDOW_VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    await window.loadURL(devServerUrl);
    window.webContents.openDevTools({ mode: "detach" });
  } else {
    await window.loadFile(path.join(process.cwd(), "dist/renderer/index.html"));
  }
}

function registerIpcHandlers(): void {
  ipcMain.handle(ipcChannels.projectCreate, (_event, input) => localService.projects.createProject(input));
  ipcMain.handle(ipcChannels.projectList, () => localService.projects.listProjects());
  ipcMain.handle(ipcChannels.projectGet, (_event, id) => localService.projects.getProjectById(id));
  ipcMain.handle(ipcChannels.projectUpdate, (_event, id, input) => localService.projects.updateProject(id, input));
  ipcMain.handle(ipcChannels.projectValidate, (_event, id) => localService.projects.validateProjectRepo(id));
  ipcMain.handle(ipcChannels.projectValidateDraft, (_event, input) => localService.projects.validateProjectDraft(input));
  ipcMain.handle(ipcChannels.projectDelete, (_event, id) => localService.projects.deleteProject(id));

  ipcMain.handle(ipcChannels.bugCreate, (_event, input) => localService.bugs.createBug(input));
  ipcMain.handle(ipcChannels.bugList, (_event, projectId) => localService.bugs.listBugs(projectId));
  ipcMain.handle(ipcChannels.bugGet, (_event, id) => localService.bugs.getBugById(id));
  ipcMain.handle(ipcChannels.bugUpdate, (_event, id, input) => localService.bugs.updateBug(id, input));
  ipcMain.handle(ipcChannels.bugDelete, (_event, id) => localService.bugs.deleteBug(id));
  ipcMain.handle(ipcChannels.bugEnqueue, (_event, id) => localService.bugs.enqueueBug(id));
  ipcMain.handle(ipcChannels.bugRetry, (_event, id) => localService.bugs.retryBug(id));

  ipcMain.handle(ipcChannels.runGet, (_event, id) => localService.runs.getRunDetail(id));
  ipcMain.handle(ipcChannels.runGetDiff, (_event, id) => localService.runs.getRunDiff(id));
  ipcMain.handle(ipcChannels.runCleanupWorkspace, (_event, id) => localService.runs.cleanupRunWorkspace(id));
  ipcMain.handle(ipcChannels.runMerge, (_event, id) => localService.runs.mergeRun(id));
  ipcMain.handle(ipcChannels.runRevertMerge, (_event, id) => localService.runs.revertRunMerge(id));
  ipcMain.handle(ipcChannels.runListByBug, (_event, bugId) => localService.runs.listRunsByBug(bugId));
  ipcMain.handle(ipcChannels.runListLogs, (_event, runId) => localService.runs.listRunLogs(runId));
  ipcMain.handle(ipcChannels.runReadLog, (_event, runId, fileName) => localService.runs.readRunLog(runId, fileName));
}

app.whenReady().then(async () => {
  await localService.initialize();
  localHttpPort = await localService.startHttpServer();
  registerIpcHandlers();
  await scheduler.start();
  await createWindow();
  console.log(`Local HTTP service started at http://127.0.0.1:${localHttpPort}`);
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    scheduler.stop();
    void localService.stopHttpServer();
    app.quit();
  }
});

app.on("activate", async () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    await createWindow();
  }
});
