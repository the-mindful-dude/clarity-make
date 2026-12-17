import type { DomainEvent } from "@repo/core/client";

export const ORGANIZATION_INVITATION_STATE_CHANGED_EVENT =
  "organization.invitation-state-changed.v1" as const;
export const ORGANIZATION_MEMBERSHIP_CREATED_EVENT =
  "organization.membership-created.v1" as const;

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

export type OrganizationInvitationStateChangedEvent = DomainEvent<
  typeof ORGANIZATION_INVITATION_STATE_CHANGED_EVENT,
  OrganizationInvitationStateChangedPayload
>;
export type OrganizationMembershipCreatedEvent = DomainEvent<
  typeof ORGANIZATION_MEMBERSHIP_CREATED_EVENT,
  OrganizationMembershipCreatedPayload
>;
