import { createPortToken } from "@repo/core/client";
import type { Result, SecretCiphertextEnvelope } from "@repo/core/client";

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


export type WorkspaceInvitationAcceptance =
  | { readonly kind: "accepted"; readonly workspaceId: string; readonly organizationId: string; readonly role: WorkspaceRole }
  | { readonly kind: "expired" }
  | { readonly kind: "invalid" }
  | { readonly kind: "already-member" };

export interface WorkspaceInvitationCreateInput {
  readonly correlationId: string;
  readonly id: string;
  readonly deliveryEnvelope?: SecretCiphertextEnvelope;
  readonly workspaceId: string;
  readonly organizationId: string;
  readonly normalizedEmail: string;
  readonly role: WorkspaceRole;
  readonly tokenHash: string;
  readonly invitedBy: string;
  readonly createdAt: Date;
  readonly expiresAt: Date;
}

export interface WorkspaceInvitationRepositoryPort {
  createOrReplacePending(input: WorkspaceInvitationCreateInput): Promise<Result<{ readonly id: string }>>;
  /** Expires a bounded batch using the database clock and appends audit events atomically. */
  expirePending(input: { readonly limit: number }): Promise<Result<number>>;
  acceptPending(input: {
    readonly correlationId: string;
    readonly tokenHash: string;
    readonly normalizedEmail: string;
    readonly userId: string;
  }): Promise<Result<WorkspaceInvitationAcceptance>>;
  revokePending(input: {
    readonly correlationId: string;
    readonly workspaceId: string;
    readonly invitationId: string;
    readonly revokedBy: string;
    readonly allowedRoles: readonly WorkspaceRole[];
  }): Promise<Result<boolean>>;
}

export interface WorkspaceInvitationReceipt {
  readonly invitationId: string;
  readonly workspaceId: string;
  readonly normalizedEmail: string;
  readonly role: WorkspaceRole;
  readonly expiresAt: string;
  /** Present only when no encrypted delivery channel is configured. */
  readonly token?: string;
  readonly deliveryQueued: boolean;
}

export interface WorkspaceInvitationPort {
  create(input: {
    readonly correlationId: string;
    readonly workspaceId: string;
    readonly organizationId: string;
    readonly context: WorkspaceAuthorizationContext;
    readonly actorId: string;
    readonly email: string;
    readonly role: WorkspaceRole;
  }): Promise<Result<WorkspaceInvitationReceipt>>;
  accept(input: {
    readonly correlationId: string;
    readonly token: string;
    readonly userId: string;
    readonly verifiedEmail: string;
    readonly emailVerified: boolean;
  }): Promise<Result<{ readonly workspaceId: string; readonly organizationId: string; readonly role: WorkspaceRole }>>;
  revoke(input: {
    readonly correlationId: string;
    readonly workspaceId: string;
    readonly context: WorkspaceAuthorizationContext;
    readonly actorId: string;
    readonly invitationId: string;
  }): Promise<Result<void>>;
}

export const workspaceInvitationRepositoryPort =
  createPortToken<WorkspaceInvitationRepositoryPort>("workspace.invitation-repository");
export const workspaceInvitationPort =
  createPortToken<WorkspaceInvitationPort>("workspace.invitations");


export type WorkspaceMembershipMutationOutcome = "changed" | "last-admin" | "forbidden" | "not-found-or-changed";

export interface WorkspaceMembershipRepositoryPort {
  changeRole(input: {
    readonly correlationId: string;
    readonly workspaceId: string;
    readonly organizationId: string;
    readonly userId: string;
    readonly actorId: string;
    readonly expectedRole: WorkspaceRole;
    readonly nextRole: WorkspaceRole;
    readonly allowedRoles: readonly WorkspaceRole[];
  }): Promise<Result<WorkspaceMembershipMutationOutcome>>;
  remove(input: {
    readonly correlationId: string;
    readonly workspaceId: string;
    readonly organizationId: string;
    readonly userId: string;
    readonly actorId: string;
    readonly expectedRole: WorkspaceRole;
    readonly allowedRoles: readonly WorkspaceRole[];
  }): Promise<Result<WorkspaceMembershipMutationOutcome>>;
}

export interface WorkspaceMembershipPort {
  changeRole(input: {
    readonly correlationId: string;
    readonly workspaceId: string;
    readonly organizationId: string;
    readonly context: WorkspaceAuthorizationContext;
    readonly actorId: string;
    readonly userId: string;
    readonly currentRole: WorkspaceRole;
    readonly nextRole: WorkspaceRole;
  }): Promise<Result<void>>;
  remove(input: {
    readonly correlationId: string;
    readonly workspaceId: string;
    readonly organizationId: string;
    readonly context: WorkspaceAuthorizationContext;
    readonly actorId: string;
    readonly userId: string;
    readonly targetRole: WorkspaceRole;
  }): Promise<Result<void>>;
}

export const workspaceMembershipRepositoryPort =
  createPortToken<WorkspaceMembershipRepositoryPort>("workspace.membership-repository");
export const workspaceMembershipPort =
  createPortToken<WorkspaceMembershipPort>("workspace.memberships");
