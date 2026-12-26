import { createPortToken } from "@repo/core/client";
import type { Result, SecretCiphertextEnvelope } from "@repo/core/client";

export const ORGANIZATION_ROLES = ["owner", "admin", "member"] as const;
export type OrganizationRole = (typeof ORGANIZATION_ROLES)[number];

export const ORGANIZATION_ACTIONS = [
  "read",
  "manage-settings",
  "manage-members",
  "manage-connections",
  "create-workspace",
  "administer-workspace",
  "transfer-ownership",
  "delete-organization"
] as const;
export type OrganizationAction = (typeof ORGANIZATION_ACTIONS)[number];

export type OrganizationInvitationRole = Exclude<OrganizationRole, "owner">;

export interface OrganizationAuthorizationContext {
  readonly organizationId: string;
  readonly actorId: string;
  readonly role: OrganizationRole | null;
}

export interface OrganizationAuthorizationPort {
  authorize(input: {
    readonly context: OrganizationAuthorizationContext;
    readonly action: OrganizationAction;
  }): boolean;
  canInviteRole(input: {
    readonly context: OrganizationAuthorizationContext;
    readonly role: OrganizationInvitationRole;
  }): boolean;
  canChangeMemberRole(input: {
    readonly context: OrganizationAuthorizationContext;
    readonly currentRole: OrganizationRole;
    readonly nextRole: OrganizationRole;
  }): boolean;
  canRemoveMember(input: {
    readonly context: OrganizationAuthorizationContext;
    readonly targetRole: OrganizationRole;
  }): boolean;
  canTransferOwnership(context: OrganizationAuthorizationContext): boolean;
}

export interface OrganizationAccessPort {
  /** Resolves the actor's current role from persisted membership, never request data. */
  getAuthorizationContext(input: {
    readonly organizationId: string;
    readonly actorId: string;
  }): Promise<Result<OrganizationAuthorizationContext | null>>;
}

export const organizationAuthorizationPort =
  createPortToken<OrganizationAuthorizationPort>("organization.authorization");
export const organizationAccessPort =
  createPortToken<OrganizationAccessPort>("organization.access");

export interface OrganizationInvitationCreateInput {
  readonly correlationId: string;
  readonly id: string;
  readonly deliveryEnvelope?: SecretCiphertextEnvelope;
  readonly organizationId: string;
  readonly normalizedEmail: string;
  readonly role: OrganizationInvitationRole;
  readonly tokenHash: string;
  readonly invitedBy: string;
  readonly createdAt: Date;
  readonly expiresAt: Date;
}

export type OrganizationInvitationAcceptance =
  | { readonly kind: "accepted"; readonly organizationId: string; readonly role: OrganizationInvitationRole }
  | { readonly kind: "expired" }
  | { readonly kind: "invalid" }
  | { readonly kind: "already-member" };

export interface OrganizationInvitationRepositoryPort {
  createOrReplacePending(input: OrganizationInvitationCreateInput): Promise<Result<{ readonly id: string }>>;
  /** Expires a bounded batch using the database clock and appends audit events atomically. */
  expirePending(input: { readonly limit: number }): Promise<Result<number>>;
  acceptPending(input: {
    readonly correlationId: string;
    readonly tokenHash: string;
    readonly normalizedEmail: string;
    readonly userId: string;
  }): Promise<Result<OrganizationInvitationAcceptance>>;
  revokePending(input: {
    readonly correlationId: string;
    readonly organizationId: string;
    readonly invitationId: string;
    readonly revokedBy: string;
    readonly allowedRoles: readonly OrganizationInvitationRole[];
  }): Promise<Result<boolean>>;
}

export interface OrganizationInvitationReceipt {
  readonly invitationId: string;
  readonly normalizedEmail: string;
  readonly role: OrganizationInvitationRole;
  readonly expiresAt: string;
  /** Present only when no encrypted delivery channel is configured. */
  readonly token?: string;
  readonly deliveryQueued: boolean;
}

export interface OrganizationInvitationPort {
  create(input: {
    readonly context: OrganizationAuthorizationContext;
    readonly correlationId: string;
    readonly email: string;
    readonly role: OrganizationInvitationRole;
  }): Promise<Result<OrganizationInvitationReceipt>>;
  accept(input: {
    readonly correlationId: string;
    readonly token: string;
    readonly userId: string;
    readonly verifiedEmail: string;
    readonly emailVerified: boolean;
  }): Promise<Result<{ readonly organizationId: string; readonly role: OrganizationInvitationRole }>>;
  revoke(input: {
    readonly context: OrganizationAuthorizationContext;
    readonly correlationId: string;
    readonly invitationId: string;
  }): Promise<Result<void>>;
}

export const organizationInvitationRepositoryPort =
  createPortToken<OrganizationInvitationRepositoryPort>("organization.invitation-repository");
export const organizationInvitationPort =
  createPortToken<OrganizationInvitationPort>("organization.invitations");

export interface OrganizationMembershipRepositoryPort {
  changeRole(input: {
    readonly organizationId: string;
    readonly userId: string;
    readonly actorId: string;
    readonly correlationId: string;
    readonly expectedRole: OrganizationRole;
    readonly nextRole: OrganizationRole;
  }): Promise<Result<boolean>>;
  remove(input: {
    readonly organizationId: string;
    readonly userId: string;
    readonly actorId: string;
    readonly correlationId: string;
    readonly expectedRole: OrganizationRole;
  }): Promise<Result<boolean>>;
  transferOwnership(input: {
    readonly organizationId: string;
    readonly currentOwnerId: string;
    readonly nextOwnerId: string;
    readonly actorId: string;
    readonly correlationId: string;
  }): Promise<Result<boolean>>;
}

export interface OrganizationMembershipPort {
  changeRole(input: {
    readonly context: OrganizationAuthorizationContext;
    readonly correlationId: string;
    readonly userId: string;
    readonly currentRole: OrganizationRole;
    readonly nextRole: OrganizationRole;
  }): Promise<Result<void>>;
  remove(input: {
    readonly context: OrganizationAuthorizationContext;
    readonly correlationId: string;
    readonly userId: string;
    readonly targetRole: OrganizationRole;
  }): Promise<Result<void>>;
  transferOwnership(input: {
    readonly context: OrganizationAuthorizationContext;
    readonly correlationId: string;
    readonly nextOwnerId: string;
  }): Promise<Result<void>>;
}

export const organizationMembershipRepositoryPort =
  createPortToken<OrganizationMembershipRepositoryPort>("organization.membership-repository");
export const organizationMembershipPort =
  createPortToken<OrganizationMembershipPort>("organization.memberships");
