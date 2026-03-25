import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export type AppDirectories = {
  root: string;
  databaseFile: string;
  runsRoot: string;
  configRoot: string;
  tempRoot: string;
};

export const APP_NAME = "bugfix-desktop";

export function getAppDataRoot(): string {
  return path.join(os.homedir(), `.${APP_NAME}`);
}

export function getAppDirectories(): AppDirectories {
  const root = getAppDataRoot();
  return {
    root,
    databaseFile: path.join(root, "app.db"),
    runsRoot: path.join(root, "runs"),
    configRoot: path.join(root, "config"),
    tempRoot: path.join(root, "tmp")
  };
}

export function ensureAppDirectories(): AppDirectories {
  const directories = getAppDirectories();
  for (const current of [
    directories.root,
    directories.runsRoot,
    directories.configRoot,
    directories.tempRoot
  ]) {
    fs.mkdirSync(current, { recursive: true });
  }

  return directories;
}

export function getRunDirectory(runId: string): string {
  return path.join(getAppDirectories().runsRoot, runId);
}

export function ensureRunDirectories(runId: string): {
  root: string;
  workspace: string;
  logs: string;
  prompt: string;
  artifacts: string;
} {
  const root = getRunDirectory(runId);
  const value = {
    root,
    workspace: path.join(root, "workspace"),
    logs: path.join(root, "logs"),
    prompt: path.join(root, "prompt"),
    artifacts: path.join(root, "artifacts")
  };

  for (const current of Object.values(value)) {
    fs.mkdirSync(current, { recursive: true });
  }

  return value;
}
