import type { Result } from "@repo/core/client";
import type { ProjectSummary } from "@repo/projects/client";

export interface WebApplicationFacade {
  listProjects(): Promise<Result<readonly ProjectSummary[]>>;
}
