import {
  createIdentifier,
  err,
  ok,
  type Identifier,
  type Result,
} from "@repo/core";

export type WorkspaceId = Identifier<"WorkspaceId">;
export type WorkspaceRole = "admin" | "editor" | "viewer";
export type WorkspaceMemberStatus = "active" | "suspended";
export type WorkspaceAction =
  | "workspace.read"
  | "workspace.update"
  | "workspace.delete"
  | "workspace.manage_members"
  | "workspace.invite_members"
  | "project.read"
  | "project.edit"
  | "project.create"
  | "project.delete";

export interface OrganizationMembershipContext {
  /** Organization/user/status are resolved from trusted server-side membership data. */
  readonly organizationId: string;
  readonly userId: string;
  readonly status: "active" | "suspended";
  /** Result of organizationDomain.authorize(membership, "organization.create_workspace"). */
  readonly canCreateWorkspace: boolean;
}

export interface Workspace {
  readonly id: WorkspaceId;
  readonly organizationId: string;
  readonly name: string;
  readonly createdAt: string;
}

export interface WorkspaceMembership {
  readonly workspaceId: WorkspaceId;
  readonly organizationId: string;
  readonly userId: string;
  readonly role: WorkspaceRole;
  readonly status: WorkspaceMemberStatus;
  readonly joinedAt: string;
}

export interface WorkspaceInvitation {
  readonly id: string;
  readonly workspaceId: WorkspaceId;
  readonly organizationId: string;
  readonly email: string;
  readonly role: WorkspaceRole;
  readonly invitedBy: string;
  readonly status: "pending" | "accepted" | "revoked";
  readonly createdAt: string;
  readonly expiresAt: string;
}

export type WorkspaceError =
  | { readonly code: "workspace.invalid_id" }
  | { readonly code: "workspace.invalid_name" }
  | { readonly code: "workspace.invalid_actor" }
  | { readonly code: "workspace.forbidden"; readonly action: WorkspaceAction }
  | { readonly code: "workspace.organization_membership_required" }
  | { readonly code: "workspace.organization_action_forbidden" }
  | { readonly code: "workspace.member_not_manageable" }
  | { readonly code: "workspace.last_admin" }
  | { readonly code: "workspace.invalid_invitation" }
  | { readonly code: "workspace.invitation_expired" }
  | { readonly code: "workspace.invitation_email_mismatch" }
  | { readonly code: "workspace.invalid_timestamp" };

export interface CreateWorkspaceInput {
  readonly id: string;
  readonly organizationId: string;
  readonly name: string;
  readonly actorUserId: string;
  readonly initialAdminUserId: string;
  /** Trusted organization membership and action decision from application composition. */
  readonly organizationMembership: OrganizationMembershipContext;
  readonly createdAt: string;
}

export interface CreatedWorkspace {
  readonly workspace: Workspace;
  readonly initialAdminMembership: WorkspaceMembership;
}

const ROLE_ACTIONS: Readonly<Record<WorkspaceRole, readonly WorkspaceAction[]>> = {
  admin: [
    "workspace.read",
    "workspace.update",
    "workspace.delete",
    "workspace.manage_members",
    "workspace.invite_members",
    "project.read",
    "project.edit",
    "project.create",
    "project.delete",
  ],
  editor: ["workspace.read", "project.read", "project.edit"],
  viewer: ["workspace.read", "project.read"],
};

function isIsoTimestamp(value: string): boolean {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && new Date(parsed).toISOString() === value;
}

function normalizeEmail(value: string): string | null {
  const email = value.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

function hasActiveOrganizationMembership(
  context: OrganizationMembershipContext,
  organizationId: string,
  userId: string,
): boolean {
  return (
    context.status === "active" &&
    context.organizationId === organizationId &&
    context.userId === userId
  );
}

function isActiveMembership(membership: WorkspaceMembership): boolean {
  return (
    membership.status === "active" &&
    membership.userId.trim().length > 0 &&
    membership.userId.trim() === membership.userId
  );
}

export const workspaceDomain = {
  create(input: CreateWorkspaceInput): Result<CreatedWorkspace, WorkspaceError> {
    if (!hasActiveOrganizationMembership(
      input.organizationMembership,
      input.organizationId,
      input.actorUserId,
    )) {
      return err({ code: "workspace.organization_membership_required" });
    }
    if (!input.organizationMembership.canCreateWorkspace) {
      return err({ code: "workspace.organization_action_forbidden" });
    }
    if (
      !input.id.trim() ||
      input.id.trim() !== input.id ||
      !input.organizationId.trim()
    ) {
      return err({ code: "workspace.invalid_id" });
    }
    if (
      !input.actorUserId.trim() ||
      !input.initialAdminUserId.trim() ||
      input.actorUserId !== input.initialAdminUserId
    ) {
      return err({ code: "workspace.invalid_actor" });
    }
    const name = input.name.trim();
    if (!name || name.length > 120) {
      return err({ code: "workspace.invalid_name" });
    }
    if (!isIsoTimestamp(input.createdAt)) {
      return err({ code: "workspace.invalid_timestamp" });
    }

    const workspaceId = createIdentifier<"WorkspaceId">(input.id);
    const workspace: Workspace = {
      id: workspaceId,
      organizationId: input.organizationId,
      name,
      createdAt: input.createdAt,
    };
    const initialAdminMembership: WorkspaceMembership = {
      workspaceId,
      organizationId: input.organizationId,
      userId: input.initialAdminUserId,
      role: "admin",
      status: "active",
      joinedAt: input.createdAt,
    };
    return ok({ workspace, initialAdminMembership });
  },

  authorize(
    membership: WorkspaceMembership | null,
    organizationMembership: OrganizationMembershipContext,
    action: WorkspaceAction,
  ): boolean {
    if (
      !membership ||
      !isActiveMembership(membership) ||
      !hasActiveOrganizationMembership(
        organizationMembership,
        membership.organizationId,
        membership.userId,
      )
    ) {
      return false;
    }
    return ROLE_ACTIONS[membership.role].includes(action);
  },

  resolveProjectAccess(input: {
    readonly workspaceId: WorkspaceId;
    readonly organizationId: string;
    readonly userId: string;
    readonly organizationMembership: OrganizationMembershipContext;
    readonly membership: WorkspaceMembership | null;
    readonly action: Extract<WorkspaceAction, `project.${string}`>;
  }): { readonly allowed: true; readonly role: WorkspaceRole } | {
    readonly allowed: false;
    readonly reasonCode: "organization_membership_required" | "workspace_membership_required" | "project_action_forbidden";
  } {
    if (!hasActiveOrganizationMembership(
      input.organizationMembership,
      input.organizationId,
      input.userId,
    )) {
      return { allowed: false, reasonCode: "organization_membership_required" };
    }
    const membership = input.membership;
    if (
      !membership ||
      !isActiveMembership(membership) ||
      membership.workspaceId !== input.workspaceId ||
      membership.organizationId !== input.organizationId ||
      membership.userId !== input.userId
    ) {
      return { allowed: false, reasonCode: "workspace_membership_required" };
    }
    if (!ROLE_ACTIONS[membership.role].includes(input.action)) {
      return { allowed: false, reasonCode: "project_action_forbidden" };
    }
    return { allowed: true, role: membership.role };
  },

  canManageMember(
    actor: WorkspaceMembership,
    target: WorkspaceMembership,
  ): boolean {
    return (
      isActiveMembership(actor) &&
      isActiveMembership(target) &&
      actor.workspaceId === target.workspaceId &&
      actor.organizationId === target.organizationId &&
      actor.userId !== target.userId &&
      ROLE_ACTIONS[actor.role].includes("workspace.manage_members")
    );
  },

  changeMemberRole(input: {
    readonly actor: WorkspaceMembership;
    readonly target: WorkspaceMembership;
    readonly nextRole: WorkspaceRole;
    readonly activeAdminCount: number;
  }): Result<WorkspaceMembership, WorkspaceError> {
    if (!this.canManageMember(input.actor, input.target)) {
      return err({
        code: "workspace.forbidden",
        action: "workspace.manage_members",
      });
    }
    if (
      input.target.role === "admin" &&
      input.nextRole !== "admin" &&
      (!Number.isSafeInteger(input.activeAdminCount) || input.activeAdminCount <= 1)
    ) {
      return err({ code: "workspace.last_admin" });
    }
    return ok({ ...input.target, role: input.nextRole });
  },

  removeMember(input: {
    readonly actor: WorkspaceMembership;
    readonly target: WorkspaceMembership;
    readonly activeAdminCount: number;
  }): Result<WorkspaceMembership, WorkspaceError> {
    if (!this.canManageMember(input.actor, input.target)) {
      return err({
        code: "workspace.forbidden",
        action: "workspace.manage_members",
      });
    }
    if (
      input.target.role === "admin" &&
      (!Number.isSafeInteger(input.activeAdminCount) || input.activeAdminCount <= 1)
    ) {
      return err({ code: "workspace.last_admin" });
    }
    return ok({ ...input.target, status: "suspended" });
  },

  createInvitation(input: {
    readonly id: string;
    readonly workspaceId: WorkspaceId;
    readonly organizationId: string;
    readonly email: string;
    readonly role: WorkspaceRole;
    readonly actor: WorkspaceMembership;
    readonly organizationMembership: OrganizationMembershipContext;
    readonly createdAt: string;
    readonly expiresAt: string;
  }): Result<WorkspaceInvitation, WorkspaceError> {
    if (!hasActiveOrganizationMembership(
      input.organizationMembership,
      input.organizationId,
      input.actor.userId,
    )) {
      return err({ code: "workspace.organization_membership_required" });
    }
    if (
      !isActiveMembership(input.actor) ||
      input.actor.workspaceId !== input.workspaceId ||
      input.actor.organizationId !== input.organizationId ||
      !ROLE_ACTIONS[input.actor.role].includes("workspace.invite_members")
    ) {
      return err({
        code: "workspace.forbidden",
        action: "workspace.invite_members",
      });
    }
    const email = normalizeEmail(input.email);
    if (
      !input.id.trim() ||
      input.id.trim() !== input.id ||
      !email ||
      !isIsoTimestamp(input.createdAt) ||
      !isIsoTimestamp(input.expiresAt) ||
      Date.parse(input.expiresAt) <= Date.parse(input.createdAt)
    ) {
      return err({ code: "workspace.invalid_invitation" });
    }
    return ok({
      id: input.id,
      workspaceId: input.workspaceId,
      organizationId: input.organizationId,
      email,
      role: input.role,
      invitedBy: input.actor.userId,
      status: "pending",
      createdAt: input.createdAt,
      expiresAt: input.expiresAt,
    });
  },

  revokeInvitation(input: {
    readonly invitation: WorkspaceInvitation;
    readonly actor: WorkspaceMembership;
    readonly organizationMembership: OrganizationMembershipContext;
    readonly revokedAt: string;
  }): Result<WorkspaceInvitation, WorkspaceError> {
    if (!hasActiveOrganizationMembership(
      input.organizationMembership,
      input.invitation.organizationId,
      input.actor.userId,
    )) {
      return err({ code: "workspace.organization_membership_required" });
    }
    if (
      !isActiveMembership(input.actor) ||
      input.actor.workspaceId !== input.invitation.workspaceId ||
      input.actor.organizationId !== input.invitation.organizationId ||
      !ROLE_ACTIONS[input.actor.role].includes("workspace.invite_members")
    ) {
      return err({
        code: "workspace.forbidden",
        action: "workspace.invite_members",
      });
    }
    if (
      input.invitation.status !== "pending" ||
      !isIsoTimestamp(input.revokedAt)
    ) {
      return err({ code: "workspace.invalid_invitation" });
    }
    return ok({ ...input.invitation, status: "revoked" });
  },

  acceptInvitation(input: {
    readonly invitation: WorkspaceInvitation;
    readonly userId: string;
    /** Verified email from the authenticated session, not request-body data. */
    readonly email: string;
    readonly organizationMembership: OrganizationMembershipContext;
    readonly acceptedAt: string;
  }): Result<WorkspaceMembership, WorkspaceError> {
    if (!hasActiveOrganizationMembership(
      input.organizationMembership,
      input.invitation.organizationId,
      input.userId,
    )) {
      return err({ code: "workspace.organization_membership_required" });
    }
    const email = normalizeEmail(input.email);
    if (
      input.invitation.status !== "pending" ||
      !input.userId.trim() ||
      !isIsoTimestamp(input.acceptedAt) ||
      !isIsoTimestamp(input.invitation.expiresAt)
    ) {
      return err({ code: "workspace.invalid_invitation" });
    }
    if (!email || email !== input.invitation.email) {
      return err({ code: "workspace.invitation_email_mismatch" });
    }
    if (Date.parse(input.acceptedAt) >= Date.parse(input.invitation.expiresAt)) {
      return err({ code: "workspace.invitation_expired" });
    }
    return ok({
      workspaceId: input.invitation.workspaceId,
      organizationId: input.invitation.organizationId,
      userId: input.userId,
      role: input.invitation.role,
      status: "active",
      joinedAt: input.acceptedAt,
    });
  },
};
