import type { CreateBugCommand } from "@bugfix/shared-types";

export interface SourceAdapter {
  sourceType: string;
  normalize(payload: unknown): Promise<CreateBugCommand>;
}

export class ManualSourceAdapter implements SourceAdapter {
  sourceType = "manual";

  async normalize(payload: unknown): Promise<CreateBugCommand> {
    return payload as CreateBugCommand;
  }
}

export class LocalApiSourceAdapter implements SourceAdapter {
  sourceType = "local-api";

  async normalize(payload: unknown): Promise<CreateBugCommand> {
    return payload as CreateBugCommand;
  }
}
