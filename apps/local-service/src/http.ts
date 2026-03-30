import http from "node:http";
import { URL } from "node:url";
import type { AddressInfo } from "node:net";
import type { CreateBugCommand, CreateProjectInput, UpdateProjectInput } from "@bugfix/shared-types";
import type { LocalService } from "./index";

export class LocalHttpServer {
  private server: http.Server | null = null;

  constructor(private readonly localService: LocalService) {}

  async start(port = 4317): Promise<number> {
    if (this.server) {
      const address = this.server.address();
      if (address && typeof address !== "string") {
        return address.port;
      }
      return port;
    }

    this.server = http.createServer(async (request, response) => {
      try {
        await this.handleRequest(request, response);
      } catch (error) {
        writeJson(response, 500, {
          ok: false,
          error: error instanceof Error ? error.message : "Unknown HTTP server error."
        });
      }
    });

    await new Promise<void>((resolve) => {
      this.server!.listen(port, "127.0.0.1", () => resolve());
    });

    const address = this.server.address() as AddressInfo | null;
    return address?.port ?? port;
  }

  async stop(): Promise<void> {
    if (!this.server) {
      return;
    }

    await new Promise<void>((resolve, reject) => {
      this.server!.close((error) => {
        if (error) {
          reject(error);
          return;
        }
        resolve();
      });
    });
    this.server = null;
  }

  private async handleRequest(request: http.IncomingMessage, response: http.ServerResponse): Promise<void> {
    const method = request.method ?? "GET";
    const url = new URL(request.url ?? "/", "http://127.0.0.1");

    if (method === "GET" && url.pathname === "/health") {
      writeJson(response, 200, { ok: true, service: "bugfix-local-service" });
      return;
    }

    if (method === "GET" && url.pathname === "/local/projects") {
      const projects = await this.localService.projects.listProjects();
      writeJson(response, 200, { ok: true, data: projects });
      return;
    }

    if (method === "POST" && url.pathname === "/local/projects") {
      const payload = (await readJsonBody(request)) as CreateProjectInput;
      const project = await this.localService.projects.createProject(payload);
      writeJson(response, 201, { ok: true, data: project });
      return;
    }

    if (method === "POST" && url.pathname === "/local/projects/validate") {
      const payload = (await readJsonBody(request)) as CreateProjectInput;
      const result = await this.localService.projects.validateProjectDraft(payload);
      writeJson(response, 200, { ok: true, data: result });
      return;
    }

    const deleteProjectMatch = matchPath(url.pathname, /^\/local\/projects\/([^/]+)$/);
    if (method === "PATCH" && deleteProjectMatch) {
      const [, projectId] = deleteProjectMatch;
      const payload = (await readJsonBody(request)) as UpdateProjectInput;
      const project = await this.localService.projects.updateProject(projectId, payload);
      writeJson(response, 200, { ok: true, data: project });
      return;
    }

    if (method === "DELETE" && deleteProjectMatch) {
      const [, projectId] = deleteProjectMatch;
      const result = await this.localService.projects.deleteProject(projectId);
      writeJson(response, 200, { ok: true, data: result });
      return;
    }

    if (method === "GET" && url.pathname === "/local/bugs") {
      const projectId = url.searchParams.get("projectId") ?? undefined;
      const bugs = await this.localService.bugs.listBugs(projectId);
      writeJson(response, 200, { ok: true, data: bugs });
      return;
    }

    if (method === "POST" && url.pathname === "/local/bugs") {
      const payload = (await readJsonBody(request)) as CreateBugCommand;
      const bug = await this.localService.bugs.createBug(payload);
      writeJson(response, 201, { ok: true, data: bug });
      return;
    }

    const bugMatch = matchPath(url.pathname, /^\/local\/bugs\/([^/]+)$/);
    if (method === "PATCH" && bugMatch) {
      const [, bugId] = bugMatch;
      const payload = (await readJsonBody(request)) as Record<string, unknown>;
      const bug = await this.localService.bugs.updateBug(bugId, payload);
      writeJson(response, 200, { ok: true, data: bug });
      return;
    }

    if (method === "DELETE" && bugMatch) {
      const [, bugId] = bugMatch;
      const result = await this.localService.bugs.deleteBug(bugId);
      writeJson(response, 200, { ok: true, data: result });
      return;
    }

    const enqueueMatch = matchPath(url.pathname, /^\/local\/bugs\/([^/]+)\/enqueue$/);
    if (method === "POST" && enqueueMatch) {
      const [, bugId] = enqueueMatch;
      const result = await this.localService.bugs.enqueueBug(bugId);
      writeJson(response, 201, { ok: true, data: result });
      return;
    }

    const retryMatch = matchPath(url.pathname, /^\/local\/bugs\/([^/]+)\/retry$/);
    if (method === "POST" && retryMatch) {
      const [, bugId] = retryMatch;
      const result = await this.localService.bugs.retryBug(bugId);
      writeJson(response, 201, { ok: true, data: result });
      return;
    }

    const runMatch = matchPath(url.pathname, /^\/local\/runs\/([^/]+)$/);
    if (method === "GET" && runMatch) {
      const [, runId] = runMatch;
      const detail = await this.localService.runs.getRunDetail(runId);
      if (!detail) {
        writeJson(response, 404, { ok: false, error: "Run not found." });
        return;
      }
      writeJson(response, 200, { ok: true, data: detail });
      return;
    }

    const runDiffMatch = matchPath(url.pathname, /^\/local\/runs\/([^/]+)\/diff$/);
    if (method === "GET" && runDiffMatch) {
      const [, runId] = runDiffMatch;
      const diff = await this.localService.runs.getRunDiff(runId);
      writeJson(response, 200, { ok: true, data: diff });
      return;
    }

    const cleanupWorkspaceMatch = matchPath(url.pathname, /^\/local\/runs\/([^/]+)\/cleanup-workspace$/);
    if (method === "POST" && cleanupWorkspaceMatch) {
      const [, runId] = cleanupWorkspaceMatch;
      const result = await this.localService.runs.cleanupRunWorkspace(runId);
      writeJson(response, 200, { ok: true, data: result });
      return;
    }

    const mergeMatch = matchPath(url.pathname, /^\/local\/runs\/([^/]+)\/merge$/);
    if (method === "POST" && mergeMatch) {
      const [, runId] = mergeMatch;
      const result = await this.localService.runs.mergeRun(runId);
      writeJson(response, 200, { ok: true, data: result });
      return;
    }

    const revertMergeMatch = matchPath(url.pathname, /^\/local\/runs\/([^/]+)\/revert-merge$/);
    if (method === "POST" && revertMergeMatch) {
      const [, runId] = revertMergeMatch;
      const result = await this.localService.runs.revertRunMerge(runId);
      writeJson(response, 200, { ok: true, data: result });
      return;
    }

    if (method === "POST" && url.pathname === "/local/inbound/bugs") {
      const payload = (await readJsonBody(request)) as Record<string, unknown>;
      const result = await this.localService.inbound.createBugFromInbound(payload);
      writeJson(response, 201, { ok: true, data: result });
      return;
    }

    writeJson(response, 404, {
      ok: false,
      error: "Route not found."
    });
  }
}

function readJsonBody(request: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    request.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve(raw ? JSON.parse(raw) : {});
      } catch (error) {
        reject(error);
      }
    });
    request.on("error", reject);
  });
}

function writeJson(response: http.ServerResponse, statusCode: number, payload: unknown): void {
  response.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8"
  });
  response.end(JSON.stringify(payload));
}

function matchPath(pathname: string, pattern: RegExp): RegExpMatchArray | null {
  return pathname.match(pattern);
}
