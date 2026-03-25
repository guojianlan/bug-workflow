import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const appRoot = path.join(os.homedir(), ".bugfix-desktop");

fs.mkdirSync(appRoot, { recursive: true });

const databaseUrl = pathToFileURL(path.join(appRoot, "app.db")).href;
const args = process.argv.slice(2);

const child = spawn(
  process.platform === "win32" ? "pnpm.cmd" : "pnpm",
  ["--filter", "@bugfix/db", "exec", "prisma", ...args],
  {
    cwd: process.cwd(),
    env: {
      ...process.env,
      DATABASE_URL: databaseUrl
    },
    stdio: "inherit"
  }
);

child.on("exit", (code) => {
  process.exit(code ?? 1);
});
