import { createPortToken } from "@repo/core/client";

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

export const organizationAuthorizationPort =
  createPortToken<OrganizationAuthorizationPort>("organization.authorization");
