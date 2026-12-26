import type { DomainEvent } from "@repo/core/client";

export const PROJECT_CREATED_EVENT = "project.created.v1" as const;
export const PROJECT_METADATA_UPDATED_EVENT = "project.metadata-updated.v1" as const;
export const PROJECT_LIFECYCLE_TRANSITIONED_EVENT = "project.lifecycle-transitioned.v1" as const;

export interface ProjectCreatedPayload {
  readonly projectId: string;
  readonly workspaceId: string;
  readonly actorId: string;
  readonly name: string;
}
export interface ProjectMetadataUpdatedPayload {
  readonly projectId: string;
  readonly workspaceId: string;
  readonly actorId: string;
  readonly changedFields: readonly ("name" | "description")[];
}
export interface ProjectLifecycleTransitionedPayload {
  readonly projectId: string;
  readonly workspaceId: string;
  readonly actorId: string;
  readonly previousStatus: "draft" | "active" | "archived";
  readonly status: "draft" | "active" | "archived";
}
export type ProjectCreatedEvent = DomainEvent<typeof PROJECT_CREATED_EVENT, ProjectCreatedPayload>;
export type ProjectMetadataUpdatedEvent = DomainEvent<typeof PROJECT_METADATA_UPDATED_EVENT, ProjectMetadataUpdatedPayload>;
export type ProjectLifecycleTransitionedEvent = DomainEvent<typeof PROJECT_LIFECYCLE_TRANSITIONED_EVENT, ProjectLifecycleTransitionedPayload>;
