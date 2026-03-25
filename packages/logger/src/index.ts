import fs from "node:fs";
import pino from "pino";

export function createLogger(name: string): pino.Logger {
  return pino({
    name,
    level: process.env.LOG_LEVEL ?? "info"
  });
}

export function appendLine(filePath: string, line: string): void {
  fs.appendFileSync(filePath, `${line}\n`, "utf8");
}

export function createRunFileLogger(filePath: string): (line: string) => void {
  return (line: string) => appendLine(filePath, line);
}
