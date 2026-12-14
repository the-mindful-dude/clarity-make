import { createPortToken } from "@repo/core/client";
import type { ActorContext, Result } from "@repo/core/client";

export interface ProjectSummary {
  readonly id: string;
  readonly name: string;
  readonly workspaceId: string;
}

export interface ProjectAccessPort {
  listAccessibleProjects(actor: ActorContext, workspaceIds: readonly string[]): Promise<Result<readonly ProjectSummary[]>>;
}

export const projectAccessPort = createPortToken<ProjectAccessPort>("projects.access");
