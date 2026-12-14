import { createPortToken } from "@repo/core/client";
import type { Result } from "@repo/core/client";

export const WORKSPACE_ROLES = ["admin", "editor", "viewer"] as const;
export type WorkspaceRole = (typeof WORKSPACE_ROLES)[number];

export const WORKSPACE_ACTIONS = [
  "read-workspace-metadata",
  "read-project",
  "create-project",
  "edit-project",
  "delete-project",
  "validate-assembly",
  "build-assembly",
  "execute-assembly",
  "read-execution",
  "deploy",
  "manage-workspace-settings",
  "manage-workspace-members",
  "manage-workspace-integrations"
] as const;
export type WorkspaceAction = (typeof WORKSPACE_ACTIONS)[number];

export interface WorkspaceAuthorizationContext {
  /** Derived from a persisted organization membership, never from client input. */
  readonly organizationMember: boolean;
  /** True only for a persisted Organization Owner/Admin membership. */
  readonly organizationAdministrator: boolean;
  /** Null means the actor is not a Workspace member. */
  readonly role: WorkspaceRole | null;
}

export interface WorkspaceAuthorizationPort {
  authorize(input: {
    readonly context: WorkspaceAuthorizationContext;
    readonly action: WorkspaceAction;
  }): boolean;
  canInviteRole(input: {
    readonly context: WorkspaceAuthorizationContext;
    readonly role: WorkspaceRole;
  }): boolean;
  canAssignRole(input: {
    readonly context: WorkspaceAuthorizationContext;
    readonly role: WorkspaceRole;
  }): boolean;
}

export interface WorkspaceAccessPort {
  /** Workspace IDs with explicit membership; Organization administration alone is insufficient. */
  listAccessibleWorkspaceIds(actorId: string): Promise<Result<readonly string[]>>;
  getWorkspaceAuthorizationContext(input: {
    readonly workspaceId: string;
    readonly actorId: string;
  }): Promise<Result<WorkspaceAuthorizationContext | null>>;
  getProjectAuthorizationContext(input: {
    readonly projectId: string;
    readonly actorId: string;
  }): Promise<Result<WorkspaceAuthorizationContext | null>>;
}

export const workspaceAuthorizationPort =
  createPortToken<WorkspaceAuthorizationPort>("workspace.authorization");
export const workspaceAccessPort =
  createPortToken<WorkspaceAccessPort>("workspace.access");
