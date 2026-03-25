import fs from "node:fs/promises";
import path from "node:path";
import type { BugRecord, ProjectRecord } from "@bugfix/shared-types";

export function buildPrompt(input: {
  project: ProjectRecord;
  bug: BugRecord;
  branchName: string;
}): string {
  const effectiveVerifyCommands = input.bug.verifyCmdsOverride.length > 0
    ? input.bug.verifyCmdsOverride
    : input.project.verifyCmds;

  return [
    "你正在修复一个项目中的单个 Bug。",
    "",
    "【项目】",
    `- 项目名: ${input.project.name}`,
    `- 仓库路径: ${input.project.repoPath}`,
    `- 当前任务分支: ${input.branchName}`,
    "",
    "【Bug】",
    `- 标题: ${input.bug.title}`,
    `- 描述: ${input.bug.description}`,
    `- 验收标准: ${input.bug.acceptanceCriteria || "未填写"}`,
    "",
    "【允许修改范围】",
    input.project.allowedPaths.join("\n"),
    "",
    "【验证命令】",
    effectiveVerifyCommands.join("\n"),
    "",
    "【Bug 自定义 Prompt】",
    input.bug.promptOverride || "未填写",
    "",
    "【要求】",
    "1. 只修复当前 Bug，不做无关重构。",
    "2. 仅修改允许范围内的文件。",
    "3. 修改后需要保证验证命令可通过。",
    "4. 如果填写了 Bug 自定义 Prompt，优先结合该说明执行。",
    "5. 如果无法完成，请保留可诊断信息。"
  ].join("\n");
}

export async function savePrompt(promptDir: string, contents: string): Promise<string> {
  const filePath = path.join(promptDir, "prompt.md");
  await fs.writeFile(filePath, contents, "utf8");
  return filePath;
}
