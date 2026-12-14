import type {
  OrganizationAuthorizationContext,
  OrganizationAuthorizationPort,
  OrganizationInvitationRole,
  OrganizationRole
} from "./contracts.js";

function isOrganizationAdministrator(role: OrganizationRole | null): boolean {
  return role === "owner" || role === "admin";
}

export function authorizeOrganizationAction(
  context: OrganizationAuthorizationContext,
  action: Parameters<OrganizationAuthorizationPort["authorize"]>[0]["action"]
): boolean {
  switch (action) {
    case "read":
      return context.role !== null;
    case "manage-settings":
    case "manage-members":
    case "manage-connections":
    case "create-workspace":
    case "administer-workspace":
      return isOrganizationAdministrator(context.role);
    case "transfer-ownership":
    case "delete-organization":
      return context.role === "owner";
    default: {
      const exhaustive: never = action;
      return exhaustive;
    }
  }
}

export function canInviteOrganizationRole(
  context: OrganizationAuthorizationContext,
  targetRole: OrganizationInvitationRole
): boolean {
  if (targetRole === "admin") return context.role === "owner";
  return isOrganizationAdministrator(context.role);
}

export function canChangeOrganizationMemberRole(
  context: OrganizationAuthorizationContext,
  currentRole: OrganizationRole,
  nextRole: OrganizationRole
): boolean {
  if (currentRole === "owner" || nextRole === "owner" || currentRole === nextRole) {
    return false;
  }
  if (context.role === "owner") return true;
  return context.role === "admin" && currentRole === "member" && nextRole === "member";
}

export function canRemoveOrganizationMember(
  context: OrganizationAuthorizationContext,
  targetRole: OrganizationRole
): boolean {
  if (targetRole === "owner") return false;
  if (context.role === "owner") return true;
  return context.role === "admin" && targetRole === "member";
}

export function canTransferOrganizationOwnership(
  context: OrganizationAuthorizationContext
): boolean {
  return context.role === "owner";
}

export const organizationAuthorizationService: OrganizationAuthorizationPort = {
  authorize: ({ context, action }) => authorizeOrganizationAction(context, action),
  canInviteRole: ({ context, role }) => canInviteOrganizationRole(context, role),
  canChangeMemberRole: ({ context, currentRole, nextRole }) =>
    canChangeOrganizationMemberRole(context, currentRole, nextRole),
  canRemoveMember: ({ context, targetRole }) => canRemoveOrganizationMember(context, targetRole),
  canTransferOwnership: canTransferOrganizationOwnership
};
