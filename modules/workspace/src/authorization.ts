import type {
  WorkspaceAuthorizationContext,
  WorkspaceAuthorizationPort,
  WorkspaceRole
} from "./contracts.js";

function hasWorkspaceMembership(context: WorkspaceAuthorizationContext): boolean {
  return context.organizationMember && context.role !== null;
}
function isWorkspaceAdministrator(context: WorkspaceAuthorizationContext): boolean {
  return hasWorkspaceMembership(context) && context.role === "admin";
}
function canAdministerWorkspace(context: WorkspaceAuthorizationContext): boolean {
  return context.organizationMember && (
    context.organizationAdministrator || isWorkspaceAdministrator(context)
  );
}
function canEditProject(context: WorkspaceAuthorizationContext): boolean {
  return hasWorkspaceMembership(context) &&
    (context.role === "admin" || context.role === "editor");
}

export function authorizeWorkspaceAction(
  context: WorkspaceAuthorizationContext,
  action: Parameters<WorkspaceAuthorizationPort["authorize"]>[0]["action"]
): boolean {
  switch (action) {
    case "read-workspace-metadata":
      return context.organizationMember;
    case "manage-workspace-settings":
    case "manage-workspace-members":
      return canAdministerWorkspace(context);
    case "read-project":
    case "read-execution":
      return hasWorkspaceMembership(context);
    case "create-project":
    case "edit-project":
    case "validate-assembly":
    case "build-assembly":
    case "execute-assembly":
      return canEditProject(context);
    case "delete-project":
    case "deploy":
    case "manage-workspace-integrations":
      return isWorkspaceAdministrator(context);
    default: {
      const exhaustive: never = action;
      return exhaustive;
    }
  }
}

export function canInviteWorkspaceRole(
  context: WorkspaceAuthorizationContext,
  targetRole: WorkspaceRole
): boolean {
  if (!context.organizationMember) return false;
  if (context.organizationAdministrator) return true;
  return context.role === "admin" && targetRole !== "admin";
}

export function canAssignWorkspaceRole(
  context: WorkspaceAuthorizationContext,
  targetRole: WorkspaceRole
): boolean {
  return canInviteWorkspaceRole(context, targetRole);
}

export const workspaceAuthorizationService: WorkspaceAuthorizationPort = {
  authorize: ({ context, action }) => authorizeWorkspaceAction(context, action),
  canInviteRole: ({ context, role }) => canInviteWorkspaceRole(context, role),
  canAssignRole: ({ context, role }) => canAssignWorkspaceRole(context, role)
};
