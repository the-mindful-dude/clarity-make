import {
  createIdentifier,
  err,
  ok,
  type Identifier,
  type Result,
} from "@repo/core";

export type OrganizationId = Identifier<"OrganizationId">;
export type OrganizationRole = "owner" | "admin" | "member";
export type AssignableOrganizationRole = Exclude<OrganizationRole, "owner">;
export type OrganizationMemberStatus = "active" | "suspended";

export type OrganizationAction =
  | "organization.read"
  | "organization.update"
  | "organization.create_workspace"
  | "organization.invite_members"
  | "organization.manage_members"
  | "organization.delete"
  | "organization.transfer_ownership";

export interface Organization {
  readonly id: OrganizationId;
  readonly name: string;
  readonly createdAt: string;
}

export interface OrganizationMembership {
  readonly organizationId: OrganizationId;
  readonly userId: string;
  readonly role: OrganizationRole;
  readonly status: OrganizationMemberStatus;
  readonly joinedAt: string;
}

export interface OrganizationInvitation {
  readonly id: string;
  readonly organizationId: OrganizationId;
  readonly email: string;
  readonly role: AssignableOrganizationRole;
  readonly invitedBy: string;
  readonly status: "pending" | "accepted" | "revoked";
  readonly createdAt: string;
  readonly expiresAt: string;
}

export type OrganizationError =
  | { readonly code: "organization.invalid_id" }
  | { readonly code: "organization.invalid_name" }
  | { readonly code: "organization.invalid_actor" }
  | { readonly code: "organization.forbidden"; readonly action: OrganizationAction }
  | { readonly code: "organization.member_not_manageable" }
  | { readonly code: "organization.invalid_invitation" }
  | { readonly code: "organization.invitation_expired" }
  | { readonly code: "organization.invitation_email_mismatch" }
  | { readonly code: "organization.owner_transfer_target_invalid" }
  | { readonly code: "organization.invalid_timestamp" };

export interface CreateOrganizationInput {
  readonly id: string;
  readonly name: string;
  readonly ownerUserId: string;
  readonly createdAt: string;
}

export interface CreatedOrganization {
  readonly organization: Organization;
  readonly ownerMembership: OrganizationMembership;
}

const ROLE_ACTIONS: Readonly<Record<OrganizationRole, readonly OrganizationAction[]>> = {
  owner: [
    "organization.read",
    "organization.update",
    "organization.create_workspace",
    "organization.invite_members",
    "organization.manage_members",
    "organization.delete",
    "organization.transfer_ownership",
  ],
  admin: [
    "organization.read",
    "organization.update",
    "organization.create_workspace",
    "organization.invite_members",
    "organization.manage_members",
  ],
  member: ["organization.read"],
};

function isIsoTimestamp(value: string): boolean {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && new Date(parsed).toISOString() === value;
}

function normalizeEmail(value: string): string | null {
  const email = value.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

function isActiveMember(membership: OrganizationMembership): boolean {
  return (
    membership.status === "active" &&
    membership.userId.trim().length > 0 &&
    membership.userId.trim() === membership.userId
  );
}

export const organizationDomain = {
  create(input: CreateOrganizationInput): Result<CreatedOrganization, OrganizationError> {
    if (!input.id || input.id.trim() !== input.id) {
      return err({ code: "organization.invalid_id" });
    }
    const name = input.name.trim();
    if (!name || name.length > 120) {
      return err({ code: "organization.invalid_name" });
    }
    if (
      !input.ownerUserId.trim() ||
      input.ownerUserId.trim() !== input.ownerUserId
    ) {
      return err({ code: "organization.invalid_actor" });
    }
    if (!isIsoTimestamp(input.createdAt)) {
      return err({ code: "organization.invalid_timestamp" });
    }

    const organizationId = createIdentifier<"OrganizationId">(input.id);
    const organization: Organization = {
      id: organizationId,
      name,
      createdAt: input.createdAt,
    };
    const ownerMembership: OrganizationMembership = {
      organizationId,
      userId: input.ownerUserId,
      role: "owner",
      status: "active",
      joinedAt: input.createdAt,
    };
    return ok({ organization, ownerMembership });
  },

  authorize(
    membership: OrganizationMembership | null,
    action: OrganizationAction,
  ): boolean {
    return Boolean(
      membership &&
      isActiveMember(membership) &&
      ROLE_ACTIONS[membership.role].includes(action)
    );
  },

  canManageMember(
    actor: OrganizationMembership,
    target: OrganizationMembership,
  ): boolean {
    if (
      !isActiveMember(actor) ||
      !isActiveMember(target) ||
      actor.organizationId !== target.organizationId ||
      actor.userId === target.userId ||
      !this.authorize(actor, "organization.manage_members")
    ) {
      return false;
    }
    return target.role !== "owner";
  },

  changeMemberRole(input: {
    readonly actor: OrganizationMembership;
    readonly target: OrganizationMembership;
    readonly nextRole: AssignableOrganizationRole;
  }): Result<OrganizationMembership, OrganizationError> {
    if (!this.canManageMember(input.actor, input.target)) {
      return err({ code: "organization.member_not_manageable" });
    }
    return ok({ ...input.target, role: input.nextRole });
  },

  removeMember(input: {
    readonly actor: OrganizationMembership;
    readonly target: OrganizationMembership;
  }): Result<OrganizationMembership, OrganizationError> {
    if (!this.canManageMember(input.actor, input.target)) {
      return err({ code: "organization.member_not_manageable" });
    }
    return ok({ ...input.target, status: "suspended" });
  },

  createInvitation(input: {
    readonly id: string;
    readonly organizationId: OrganizationId;
    readonly email: string;
    readonly role: OrganizationRole;
    readonly actor: OrganizationMembership;
    readonly createdAt: string;
    readonly expiresAt: string;
  }): Result<OrganizationInvitation, OrganizationError> {
    if (
      !isActiveMember(input.actor) ||
      input.actor.organizationId !== input.organizationId ||
      !this.authorize(input.actor, "organization.invite_members")
    ) {
      return err({
        code: "organization.forbidden",
        action: "organization.invite_members",
      });
    }

    const email = normalizeEmail(input.email);
    if (
      !input.id.trim() ||
      input.id.trim() !== input.id ||
      !email ||
      input.role === "owner" ||
      !isIsoTimestamp(input.createdAt) ||
      !isIsoTimestamp(input.expiresAt) ||
      Date.parse(input.expiresAt) <= Date.parse(input.createdAt)
    ) {
      return err({ code: "organization.invalid_invitation" });
    }

    return ok({
      id: input.id,
      organizationId: input.organizationId,
      email,
      role: input.role,
      invitedBy: input.actor.userId,
      status: "pending",
      createdAt: input.createdAt,
      expiresAt: input.expiresAt,
    });
  },

  acceptInvitation(input: {
    readonly invitation: OrganizationInvitation;
    readonly userId: string;
    /** Verified email from the authenticated session, not request-body data. */
    readonly email: string;
    readonly acceptedAt: string;
  }): Result<OrganizationMembership, OrganizationError> {
    const email = normalizeEmail(input.email);
    if (
      input.invitation.status !== "pending" ||
      !input.userId.trim() ||
      !isIsoTimestamp(input.acceptedAt) ||
      !isIsoTimestamp(input.invitation.expiresAt)
    ) {
      return err({ code: "organization.invalid_invitation" });
    }
    if (!email || email !== input.invitation.email) {
      return err({ code: "organization.invitation_email_mismatch" });
    }
    if (Date.parse(input.acceptedAt) >= Date.parse(input.invitation.expiresAt)) {
      return err({ code: "organization.invitation_expired" });
    }

    return ok({
      organizationId: input.invitation.organizationId,
      userId: input.userId,
      role: input.invitation.role,
      status: "active",
      joinedAt: input.acceptedAt,
    });
  },

  revokeInvitation(input: {
    readonly invitation: OrganizationInvitation;
    readonly actor: OrganizationMembership;
    readonly revokedAt: string;
  }): Result<OrganizationInvitation, OrganizationError> {
    if (
      !isActiveMember(input.actor) ||
      input.actor.organizationId !== input.invitation.organizationId ||
      !this.authorize(input.actor, "organization.invite_members")
    ) {
      return err({
        code: "organization.forbidden",
        action: "organization.invite_members",
      });
    }
    if (
      input.invitation.status !== "pending" ||
      !isIsoTimestamp(input.revokedAt)
    ) {
      return err({ code: "organization.invalid_invitation" });
    }
    return ok({ ...input.invitation, status: "revoked" });
  },

  transferOwnership(input: {
    readonly actor: OrganizationMembership;
    readonly target: OrganizationMembership;
    readonly transferredAt: string;
  }): Result<{
    readonly formerOwner: OrganizationMembership;
    readonly newOwner: OrganizationMembership;
  }, OrganizationError> {
    if (
      !isActiveMember(input.actor) ||
      input.actor.role !== "owner" ||
      !this.authorize(input.actor, "organization.transfer_ownership")
    ) {
      return err({
        code: "organization.forbidden",
        action: "organization.transfer_ownership",
      });
    }
    if (
      !isActiveMember(input.target) ||
      input.target.organizationId !== input.actor.organizationId ||
      input.target.userId === input.actor.userId ||
      input.target.role === "owner" ||
      !isIsoTimestamp(input.transferredAt)
    ) {
      return err({ code: "organization.owner_transfer_target_invalid" });
    }

    return ok({
      formerOwner: { ...input.actor, role: "admin" },
      newOwner: { ...input.target, role: "owner" },
    });
  },
};
