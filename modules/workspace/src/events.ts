import type { DomainEvent } from "@repo/core/client";

export const WORKSPACE_INVITATION_STATE_CHANGED_EVENT =
  "workspace.invitation-state-changed.v1" as const;
export const WORKSPACE_MEMBERSHIP_CREATED_EVENT =
  "workspace.membership-created.v1" as const;
export const WORKSPACE_MEMBERSHIP_ROLE_CHANGED_EVENT =
  "workspace.membership-role-changed.v1" as const;
export const WORKSPACE_MEMBERSHIP_REMOVED_EVENT =
  "workspace.membership-removed.v1" as const;

export interface WorkspaceInvitationStateChangedPayload {
  readonly workspaceId: string;
  readonly organizationId: string;
  readonly invitationId: string;
  readonly previousStatus: "pending" | null;
  readonly status: "pending" | "accepted" | "expired" | "revoked";
  readonly role: "admin" | "editor" | "viewer";
  readonly actorId: string | null;
  readonly subjectUserId: string | null;
  readonly reason: "issued" | "replaced" | "accepted" | "expired" | "already-member" | "revoked";
}

export interface WorkspaceMembershipCreatedPayload {
  readonly workspaceId: string;
  readonly organizationId: string;
  readonly userId: string;
  readonly role: "admin" | "editor" | "viewer";
  readonly source: "invitation";
  readonly invitationId: string;
}

export interface WorkspaceMembershipRoleChangedPayload {
  readonly workspaceId: string;
  readonly organizationId: string;
  readonly userId: string;
  readonly previousRole: "admin" | "editor" | "viewer";
  readonly role: "admin" | "editor" | "viewer";
  readonly actorId: string;
}

export interface WorkspaceMembershipRemovedPayload {
  readonly workspaceId: string;
  readonly organizationId: string;
  readonly userId: string;
  readonly previousRole: "admin" | "editor" | "viewer";
  readonly actorId: string;
}

export type WorkspaceInvitationStateChangedEvent = DomainEvent<
  typeof WORKSPACE_INVITATION_STATE_CHANGED_EVENT,
  WorkspaceInvitationStateChangedPayload
>;
export type WorkspaceMembershipCreatedEvent = DomainEvent<
  typeof WORKSPACE_MEMBERSHIP_CREATED_EVENT,
  WorkspaceMembershipCreatedPayload
>;
export type WorkspaceMembershipRoleChangedEvent = DomainEvent<
  typeof WORKSPACE_MEMBERSHIP_ROLE_CHANGED_EVENT,
  WorkspaceMembershipRoleChangedPayload
>;
export type WorkspaceMembershipRemovedEvent = DomainEvent<
  typeof WORKSPACE_MEMBERSHIP_REMOVED_EVENT,
  WorkspaceMembershipRemovedPayload
>;
