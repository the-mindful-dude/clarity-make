import type { DomainEvent } from "@repo/core/client";

export const ORGANIZATION_INVITATION_STATE_CHANGED_EVENT =
  "organization.invitation-state-changed.v1" as const;
export const ORGANIZATION_MEMBERSHIP_CREATED_EVENT =
  "organization.membership-created.v1" as const;
export const ORGANIZATION_MEMBERSHIP_ROLE_CHANGED_EVENT =
  "organization.membership-role-changed.v1" as const;
export const ORGANIZATION_MEMBERSHIP_REMOVED_EVENT =
  "organization.membership-removed.v1" as const;
export const ORGANIZATION_OWNERSHIP_TRANSFERRED_EVENT =
  "organization.ownership-transferred.v1" as const;

export interface OrganizationInvitationStateChangedPayload {
  readonly organizationId: string;
  readonly invitationId: string;
  readonly previousStatus: "pending" | null;
  readonly status: "pending" | "accepted" | "expired" | "revoked";
  readonly role: "admin" | "member";
  readonly actorId: string | null;
  readonly subjectUserId: string | null;
  readonly reason: "issued" | "replaced" | "accepted" | "expired" | "already-member" | "revoked";
}

export interface OrganizationMembershipCreatedPayload {
  readonly organizationId: string;
  readonly userId: string;
  readonly role: "owner" | "admin" | "member";
  readonly source: "invitation";
  readonly invitationId: string;
}

export interface OrganizationMembershipRoleChangedPayload {
  readonly organizationId: string;
  readonly userId: string;
  readonly previousRole: "admin" | "member";
  readonly role: "admin" | "member";
  readonly actorId: string;
}

export interface OrganizationMembershipRemovedPayload {
  readonly organizationId: string;
  readonly userId: string;
  readonly previousRole: "admin" | "member";
  readonly actorId: string;
}

export interface OrganizationOwnershipTransferredPayload {
  readonly organizationId: string;
  readonly previousOwnerId: string;
  readonly nextOwnerId: string;
  readonly actorId: string;
}

export type OrganizationInvitationStateChangedEvent = DomainEvent<
  typeof ORGANIZATION_INVITATION_STATE_CHANGED_EVENT,
  OrganizationInvitationStateChangedPayload
>;
export type OrganizationMembershipCreatedEvent = DomainEvent<
  typeof ORGANIZATION_MEMBERSHIP_CREATED_EVENT,
  OrganizationMembershipCreatedPayload
>;
export type OrganizationMembershipRoleChangedEvent = DomainEvent<
  typeof ORGANIZATION_MEMBERSHIP_ROLE_CHANGED_EVENT,
  OrganizationMembershipRoleChangedPayload
>;
export type OrganizationMembershipRemovedEvent = DomainEvent<
  typeof ORGANIZATION_MEMBERSHIP_REMOVED_EVENT,
  OrganizationMembershipRemovedPayload
>;
export type OrganizationOwnershipTransferredEvent = DomainEvent<
  typeof ORGANIZATION_OWNERSHIP_TRANSFERRED_EVENT,
  OrganizationOwnershipTransferredPayload
>;

export const ORGANIZATION_METADATA_UPDATED_EVENT =
  "organization.metadata-updated.v1" as const;

export interface OrganizationMetadataUpdatedPayload {
  readonly organizationId: string;
  readonly previousName: string;
  readonly name: string;
  readonly actorId: string;
}


export const ORGANIZATION_CREATED_EVENT = "organization.created.v1" as const;
export const ORGANIZATION_DELETED_EVENT = "organization.deleted.v1" as const;
export interface OrganizationCreatedPayload { readonly organizationId: string; readonly name: string; readonly createdBy: string; }
export interface OrganizationDeletedPayload { readonly organizationId: string; readonly name: string; readonly deletedBy: string; }
export type OrganizationCreatedEvent = DomainEvent<typeof ORGANIZATION_CREATED_EVENT, OrganizationCreatedPayload>;
export type OrganizationDeletedEvent = DomainEvent<typeof ORGANIZATION_DELETED_EVENT, OrganizationDeletedPayload>;
