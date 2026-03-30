import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

type CommandName = "list" | "export" | "article";

type CliOptions = {
  id?: string;
  title?: string;
  out?: string;
  limit?: number;
  repo?: string;
  files: string[];
  codexHome: string;
  includeTools: boolean;
  withDiff: boolean;
  diffContext: number;
  query?: string;
};

type ThreadRow = {
  id: string;
  title: string;
  cwd: string;
  rollout_path: string;
  updated_at: number;
  created_at: number;
  first_user_message: string;
};

type TranscriptEntry = {
  timestamp: string;
  role: "user" | "assistant" | "tool";
  phase?: string;
  text: string;
};

type GitContext = {
  repoRoot: string;
  scopedFiles: string[];
  status: string;
  diffStat: string;
  diff?: string;
  recentCommits: string;
};

function printUsage(): void {
  console.log(`Usage:
  pnpm codex:tasks -- [--limit 20] [--query keyword]
  pnpm codex:task:export -- --id <task-id> [--out out/task.md] [--include-tools]
  pnpm codex:task:export -- --title <keyword> [--out out/task.md] [--include-tools]
  pnpm codex:task:article -- --id <task-id> [--repo <path>] [--file path] [--out out/article.md] [--with-diff]

Options:
  --id <task-id>          Exact Codex thread id from task history
  --title <keyword>       Match task title when you do not know the id
  --query <keyword>       Filter list output by title/cwd/first user message
  --limit <n>             Number of rows for list command, default 20
  --out <path>            Output markdown path
  --repo <path>           Repo path used for article code context, defaults to task cwd
  --file <path>           Limit article code context to a specific file, repeatable
  --codex-home <path>     Override Codex home, default ~/.codex
  --include-tools         Include tool call records in exported transcript
  --with-diff             Include git diff in article output
  --diff-context <n>      Diff context lines, default 3
`);
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function parseArgs(argv: string[]): { command: CommandName; options: CliOptions } {
  const normalizedArgv = argv.filter((token) => token !== "--");
  const [commandRaw, ...rest] = normalizedArgv;
  if (commandRaw !== "list" && commandRaw !== "export" && commandRaw !== "article") {
    printUsage();
    fail(`Unknown command: ${commandRaw ?? "(missing)"}`);
  }

  const options: CliOptions = {
    files: [],
    codexHome: join(homedir(), ".codex"),
    includeTools: false,
    withDiff: false,
    diffContext: 3,
  };

  for (let index = 0; index < rest.length; index += 1) {
    const token = rest[index];
    const next = rest[index + 1];

    switch (token) {
      case "--id":
        options.id = next;
        index += 1;
        break;
      case "--title":
        options.title = next;
        index += 1;
        break;
      case "--out":
        options.out = next;
        index += 1;
        break;
      case "--limit":
        options.limit = Number.parseInt(next ?? "", 10);
        index += 1;
        break;
      case "--repo":
        options.repo = next;
        index += 1;
        break;
      case "--file":
        if (!next) {
          fail("Missing value for --file");
        }
        options.files.push(next);
        index += 1;
        break;
      case "--codex-home":
        options.codexHome = resolve(next ?? "");
        index += 1;
        break;
      case "--query":
        options.query = next;
        index += 1;
        break;
      case "--include-tools":
        options.includeTools = true;
        break;
      case "--with-diff":
        options.withDiff = true;
        break;
      case "--diff-context":
        options.diffContext = Number.parseInt(next ?? "", 10);
        index += 1;
        break;
      case "--help":
      case "-h":
        printUsage();
        process.exit(0);
      default:
        fail(`Unknown option: ${token}`);
    }
  }

  return {
    command: commandRaw,
    options,
  };
}

function runCommand(command: string, args: string[], cwd?: string): string {
  return execFileSync(command, args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function sqlString(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

function queryJson<T>(databasePath: string, sql: string): T[] {
  const output = runCommand("sqlite3", ["-json", databasePath, sql]);
  if (!output) {
    return [];
  }

  return JSON.parse(output) as T[];
}

function getStateDbPath(codexHome: string): string {
  const directPath = join(codexHome, "state_5.sqlite");
  if (existsSync(directPath)) {
    return directPath;
  }

  fail(`Could not find Codex state database under ${codexHome}`);
}

function fetchThreads(codexHome: string, query?: string, limit = 20): ThreadRow[] {
  const databasePath = getStateDbPath(codexHome);
  const safeLimit = Number.isFinite(limit) && limit > 0 ? limit : 20;
  const clauses: string[] = [];

  if (query && query.trim()) {
    const keyword = `%${query.trim()}%`;
    clauses.push(
      `(title like ${sqlString(keyword)} or cwd like ${sqlString(keyword)} or first_user_message like ${sqlString(keyword)})`,
    );
  }

  const whereClause = clauses.length > 0 ? `where ${clauses.join(" and ")}` : "";
  const sql = `
    select
      id,
      title,
      cwd,
      rollout_path,
      updated_at,
      created_at,
      first_user_message
    from threads
    ${whereClause}
    order by updated_at desc
    limit ${safeLimit};
  `;

  return queryJson<ThreadRow>(databasePath, sql);
}

function resolveThread(codexHome: string, options: CliOptions): ThreadRow {
  const databasePath = getStateDbPath(codexHome);

  if (options.id) {
    const rows = queryJson<ThreadRow>(
      databasePath,
      `
        select
          id,
          title,
          cwd,
          rollout_path,
          updated_at,
          created_at,
          first_user_message
        from threads
        where id = ${sqlString(options.id)}
        limit 1;
      `,
    );

    if (rows.length === 0) {
      fail(`Task id not found: ${options.id}`);
    }

    return rows[0];
  }

  if (!options.title) {
    fail("You must pass either --id or --title.");
  }

  const rows = queryJson<ThreadRow>(
    databasePath,
    `
      select
        id,
        title,
        cwd,
        rollout_path,
        updated_at,
        created_at,
        first_user_message
      from threads
      where title like ${sqlString(`%${options.title}%`)}
      order by updated_at desc
      limit 10;
    `,
  );

  if (rows.length === 0) {
    fail(`No task title matched: ${options.title}`);
  }

  if (rows.length > 1) {
    const matches = rows
      .map((row) => `- ${row.id} | ${row.title}`)
      .join("\n");
    fail(`Multiple tasks matched "${options.title}". Please retry with --id.\n${matches}`);
  }

  return rows[0];
}

function extractContentText(content: unknown): string {
  if (!Array.isArray(content)) {
    return "";
  }

  const parts = content
    .map((item) => {
      if (typeof item !== "object" || item === null) {
        return "";
      }

      const candidate = item as { text?: string; type?: string };
      if (candidate.type === "input_text" || candidate.type === "output_text") {
        return candidate.text ?? "";
      }

      return "";
    })
    .filter(Boolean);

  return parts.join("\n\n").trim();
}

function truncateText(text: string, maxLength = 300): string {
  if (text.length <= maxLength) {
    return text;
  }

  return `${text.slice(0, maxLength - 1)}...`;
}

function normalizeWhitespace(text: string): string {
  return text.replace(/\r\n/g, "\n").trim();
}

function extractPrimaryRequest(text: string): string {
  if (text.startsWith("# AGENTS.md instructions")) {
    return "";
  }

  const requestMarker = "## My request for Codex:";
  const markerIndex = text.indexOf(requestMarker);
  if (markerIndex >= 0) {
    return normalizeWhitespace(text.slice(markerIndex + requestMarker.length));
  }

  if (text.includes("<environment_context>")) {
    return "";
  }

  return normalizeWhitespace(text);
}

function loadTranscript(rolloutPath: string, includeTools: boolean): TranscriptEntry[] {
  const raw = readFileSync(rolloutPath, "utf8");
  const lines = raw.split("\n").filter(Boolean);
  const entries: TranscriptEntry[] = [];

  for (const line of lines) {
    let parsed: unknown;

    try {
      parsed = JSON.parse(line);
    } catch {
      continue;
    }

    if (typeof parsed !== "object" || parsed === null) {
      continue;
    }

    const envelope = parsed as {
      timestamp?: string;
      type?: string;
      payload?: {
        type?: string;
        role?: string;
        phase?: string;
        name?: string;
        arguments?: string;
        output?: string;
        content?: unknown;
      };
    };

    if (envelope.type !== "response_item" || !envelope.payload) {
      continue;
    }

    const timestamp = envelope.timestamp ?? "";
    const payload = envelope.payload;

    if (payload.type === "message" && (payload.role === "user" || payload.role === "assistant")) {
      const text = normalizeWhitespace(extractContentText(payload.content));
      if (!text) {
        continue;
      }

      entries.push({
        timestamp,
        role: payload.role,
        phase: payload.phase,
        text,
      });
      continue;
    }

    if (!includeTools) {
      continue;
    }

    if (payload.type === "function_call") {
      const toolText = [`Tool: ${payload.name ?? "(unknown)"}`, payload.arguments ?? ""]
        .filter(Boolean)
        .join("\n");

      entries.push({
        timestamp,
        role: "tool",
        text: normalizeWhitespace(toolText),
      });
      continue;
    }

    if (payload.type === "function_call_output") {
      entries.push({
        timestamp,
        role: "tool",
        text: normalizeWhitespace(payload.output ?? ""),
      });
    }
  }

  return entries;
}

function formatTimestamp(timestamp: string): string {
  if (!timestamp) {
    return "";
  }

  const value = new Date(timestamp);
  if (Number.isNaN(value.getTime())) {
    return timestamp;
  }

  return value.toISOString();
}

function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

function ensureOutputPath(outputPath: string): string {
  const absolutePath = resolve(outputPath);
  mkdirSync(dirname(absolutePath), { recursive: true });
  return absolutePath;
}

function defaultOutputPath(kind: "transcript" | "article", thread: ThreadRow): string {
  const slug = slugify(thread.title) || thread.id;
  return resolve("out", `${kind}-${slug}-${thread.id}.md`);
}

function renderTranscriptMarkdown(thread: ThreadRow, entries: TranscriptEntry[]): string {
  const header = [
    `# Task Transcript`,
    ``,
    `- Task ID: \`${thread.id}\``,
    `- Title: ${thread.title}`,
    `- Repo CWD: \`${thread.cwd}\``,
    `- Rollout File: \`${thread.rollout_path}\``,
    `- Message Count: ${entries.length}`,
    ``,
    `## Full Transcript`,
    ``,
  ];

  const body = entries.map((entry, index) => {
    const phaseSuffix = entry.phase ? ` (${entry.phase})` : "";
    return [
      `### ${index + 1}. ${entry.role.toUpperCase()}${phaseSuffix}`,
      ``,
      `- Timestamp: ${formatTimestamp(entry.timestamp) || "unknown"}`,
      ``,
      "```text",
      entry.text,
      "```",
      "",
    ].join("\n");
  });

  return [...header, ...body].join("\n");
}

function tryRunGit(repoPath: string, args: string[]): string {
  try {
    return runCommand("git", ["-C", repoPath, ...args]);
  } catch {
    return "";
  }
}

function getGitContext(
  repoPath: string,
  withDiff: boolean,
  diffContext: number,
  files: string[],
): GitContext | null {
  const repoRoot = tryRunGit(repoPath, ["rev-parse", "--show-toplevel"]);
  if (!repoRoot) {
    return null;
  }

  const fileArgs = files.length > 0 ? ["--", ...files] : [];
  const status = tryRunGit(repoRoot, ["status", "--short", ...fileArgs]);
  const diffStat = tryRunGit(repoRoot, ["diff", "--stat", "HEAD", ...fileArgs]);
  const recentCommits = tryRunGit(repoRoot, ["log", "--oneline", "-5"]);
  const diff = withDiff
    ? tryRunGit(repoRoot, ["diff", `--unified=${diffContext}`, "HEAD", ...fileArgs])
    : undefined;

  return {
    repoRoot,
    scopedFiles: files,
    status,
    diffStat,
    diff,
    recentCommits,
  };
}

function renderTimeline(entries: TranscriptEntry[]): string[] {
  const visibleEntries = entries
    .filter((entry) => entry.role === "user" || entry.role === "assistant")
    .slice(0, 20);

  if (visibleEntries.length === 0) {
    return ["- No transcript messages were extracted."];
  }

  return visibleEntries.map((entry) => {
    const role = entry.role === "user" ? "User" : "Assistant";
    const phaseSuffix = entry.phase ? `/${entry.phase}` : "";
    return `- [${formatTimestamp(entry.timestamp) || "unknown"}] ${role}${phaseSuffix}: ${truncateText(
      entry.text.replace(/\n+/g, " "),
      220,
    )}`;
  });
}

function renderArticleMarkdown(
  thread: ThreadRow,
  entries: TranscriptEntry[],
  gitContext: GitContext | null,
): string {
  const firstUserMessage =
    entries
      .filter((entry) => entry.role === "user")
      .map((entry) => extractPrimaryRequest(entry.text))
      .find(Boolean) || extractPrimaryRequest(thread.first_user_message.trim());
  const changedFiles = gitContext?.status
    ? gitContext.status
        .split("\n")
        .filter(Boolean)
        .map((line) => `- \`${line}\``)
    : ["- No git status available for this task cwd."];

  const lines: string[] = [
    `# ${thread.title}`,
    ``,
    `## Source`,
    ``,
    `- Task ID: \`${thread.id}\``,
    `- Task Title: ${thread.title}`,
    `- Task CWD: \`${thread.cwd}\``,
    `- Rollout File: \`${thread.rollout_path}\``,
    `- Transcript Messages: ${entries.length}`,
    ``,
    `## Writing Angle`,
    ``,
    `这份材料适合继续加工成一篇“任务复盘 / 开发过程记录 / Bug 修复文章”。如果你要让我继续写成正式文章，可以直接把这个文件再喂给我。`,
    ``,
    `## Problem Statement`,
    ``,
    firstUserMessage || "No user prompt was extracted from the transcript.",
    ``,
    `## Conversation Timeline`,
    ``,
    ...renderTimeline(entries),
    ``,
    `## Code Context`,
    ``,
  ];

  if (gitContext) {
    lines.push(`- Repo Root: \`${gitContext.repoRoot}\``);
    if (gitContext.scopedFiles.length > 0) {
      lines.push(`- Scoped Files: ${gitContext.scopedFiles.map((file) => `\`${file}\``).join(", ")}`);
    } else {
      lines.push(`- Scoped Files: current working tree snapshot`);
    }
    lines.push("");
    lines.push(`### Changed Files`);
    lines.push("");
    lines.push(...changedFiles);
    lines.push("");
    lines.push(`### Diff Stat`);
    lines.push("");
    lines.push("```text");
    lines.push(gitContext.diffStat || "No diff stat available.");
    lines.push("```");
    lines.push("");
    lines.push(`### Recent Commits`);
    lines.push("");
    lines.push("```text");
    lines.push(gitContext.recentCommits || "No commits available.");
    lines.push("```");
    lines.push("");

    if (gitContext.diff) {
      lines.push(`### Diff`);
      lines.push("");
      lines.push("```diff");
      lines.push(gitContext.diff || "No diff available.");
      lines.push("```");
      lines.push("");
    }
  } else {
    lines.push(`- No git repository could be resolved from task cwd or --repo.`);
    lines.push("");
  }

  lines.push(`## Full Transcript`);
  lines.push("");

  for (const [index, entry] of entries.entries()) {
    const phaseSuffix = entry.phase ? ` (${entry.phase})` : "";
    lines.push(`### ${index + 1}. ${entry.role.toUpperCase()}${phaseSuffix}`);
    lines.push("");
    lines.push(`- Timestamp: ${formatTimestamp(entry.timestamp) || "unknown"}`);
    lines.push("");
    lines.push("```text");
    lines.push(entry.text);
    lines.push("```");
    lines.push("");
  }

  return lines.join("\n");
}

function printThreadTable(threads: ThreadRow[]): void {
  if (threads.length === 0) {
    console.log("No matching Codex tasks found.");
    return;
  }

  for (const thread of threads) {
    const updatedAt = new Date(thread.updated_at * 1000).toISOString();
    console.log(`${thread.id} | ${updatedAt} | ${thread.title}`);
    console.log(`  cwd: ${thread.cwd}`);
    if (thread.first_user_message) {
      console.log(`  first: ${truncateText(thread.first_user_message.replace(/\n+/g, " "), 160)}`);
    }
  }
}

function writeOutput(markdown: string, outputPath: string): void {
  const absolutePath = ensureOutputPath(outputPath);
  writeFileSync(absolutePath, markdown, "utf8");
  console.log(`Wrote ${absolutePath}`);
}

function main(): void {
  const { command, options } = parseArgs(process.argv.slice(2));

  if (command === "list") {
    const threads = fetchThreads(options.codexHome, options.query, options.limit);
    printThreadTable(threads);
    return;
  }

  const thread = resolveThread(options.codexHome, options);
  if (!existsSync(thread.rollout_path)) {
    fail(`Rollout file not found: ${thread.rollout_path}`);
  }

  const entries = loadTranscript(thread.rollout_path, options.includeTools);

  if (command === "export") {
    const markdown = renderTranscriptMarkdown(thread, entries);
    const outputPath = options.out ?? defaultOutputPath("transcript", thread);
    writeOutput(markdown, outputPath);
    return;
  }

  const repoPath = options.repo ? resolve(options.repo) : thread.cwd;
  const gitContext = getGitContext(repoPath, options.withDiff, options.diffContext, options.files);
  const markdown = renderArticleMarkdown(thread, entries, gitContext);
  const outputPath = options.out ?? defaultOutputPath("article", thread);
  writeOutput(markdown, outputPath);
}

main();
