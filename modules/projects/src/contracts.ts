import { createPortToken } from "@repo/core/client";
import type { ActorContext, Result } from "@repo/core/client";
export interface ProjectSummary { readonly id: string; readonly name: string; readonly workspaceId: string; readonly updatedAt: string; }
export interface ProjectDetail extends ProjectSummary { readonly description: string | null; readonly status: ProjectLifecycleStatus; readonly createdAt: string; }
export type ProjectLifecycleStatus = "draft" | "active" | "archived";
export interface ProjectMutationResult extends ProjectSummary { readonly description: string | null; readonly status: ProjectLifecycleStatus; }
export interface ProjectPageRequest { readonly cursor?: string; readonly limit?: number; }
export interface ProjectPage { readonly items: readonly ProjectSummary[]; readonly nextCursor: string | null; }
export interface ProjectAccessPort {
  listAccessibleProjects(actor: ActorContext, workspaceIds: readonly string[], page?: ProjectPageRequest): Promise<Result<ProjectPage>>;
  getAccessibleProject(actor: ActorContext, projectId: string): Promise<Result<ProjectDetail>>;
}
export interface ProjectCommandPort {
  create(actor: ActorContext, input: { readonly workspaceId: string; readonly name: string; readonly description?: string | null }): Promise<Result<ProjectMutationResult>>;
  update(actor: ActorContext, input: { readonly projectId: string; readonly expectedUpdatedAt: string; readonly name?: string; readonly description?: string | null }): Promise<Result<ProjectMutationResult>>;
  transition(actor: ActorContext, input: { readonly projectId: string; readonly status: ProjectLifecycleStatus; readonly expectedUpdatedAt: string }): Promise<Result<ProjectMutationResult>>;
}
export const projectAccessPort = createPortToken<ProjectAccessPort>("projects.access");
export const projectCommandPort = createPortToken<ProjectCommandPort>("projects.commands");
