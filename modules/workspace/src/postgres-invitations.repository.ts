import { randomUUID } from "node:crypto";
import { failure, success } from "@repo/core/client";
import type { DomainEvent, EventOutboxPort, PersistencePort, PersistenceSession, InvitationDeliveryIntentRepositoryPort } from "@repo/core/client";
import type {
  WorkspaceInvitationAcceptance,
  WorkspaceInvitationCreateInput,
  WorkspaceInvitationRepositoryPort
} from "./contracts.js";
import {
  WORKSPACE_INVITATION_STATE_CHANGED_EVENT,
  WORKSPACE_MEMBERSHIP_CREATED_EVENT
} from "./events.js";
import type {
  WorkspaceInvitationStateChangedPayload,
  WorkspaceMembershipCreatedPayload
} from "./events.js";

interface IdRow extends Record<string, unknown> {
  id: string;
  role?: "admin" | "editor" | "viewer";
}
interface InvitationRow extends Record<string, unknown> {
  id: string;
  workspace_id: string;
  organization_id: string;
  normalized_email: string;
  role: "admin" | "editor" | "viewer";
  status: string;
  is_unexpired: boolean;
}

type TransactionalOutboxFactory = (
  session: PersistenceSession
) => Pick<EventOutboxPort, "enqueue">;

async function enqueueAuditEvent(
  session: PersistenceSession,
  event: DomainEvent,
  outboxForSession: TransactionalOutboxFactory
): Promise<void> {
  const result = await outboxForSession(session).enqueue(event);
  if (!result.ok) {
    // Audit durability is part of the mutation contract: force the enclosing
    // transaction to roll back when the event cannot be appended.
    throw new Error(result.error.code);
  }
}

function invitationStateEvent(
  correlationId: string,
  payload: WorkspaceInvitationStateChangedPayload
): DomainEvent<typeof WORKSPACE_INVITATION_STATE_CHANGED_EVENT, WorkspaceInvitationStateChangedPayload> {
  return {
    id: randomUUID(),
    type: WORKSPACE_INVITATION_STATE_CHANGED_EVENT,
    version: 1,
    occurredAt: new Date().toISOString(),
    correlationId,
    payload
  };
}

function membershipCreatedEvent(
  correlationId: string,
  payload: WorkspaceMembershipCreatedPayload
): DomainEvent<typeof WORKSPACE_MEMBERSHIP_CREATED_EVENT, WorkspaceMembershipCreatedPayload> {
  return {
    id: randomUUID(),
    type: WORKSPACE_MEMBERSHIP_CREATED_EVENT,
    version: 1,
    occurredAt: new Date().toISOString(),
    correlationId,
    payload
  };
}

async function cancelDeliveryIntent(session: PersistenceSession, resourceId: string, deliveryIntents?: InvitationDeliveryIntentRepositoryPort): Promise<void> {
  if (!deliveryIntents) return;
  const cancelled = await deliveryIntents.cancel(session, { resourceType: "workspace", resourceId });
  if (!cancelled.ok) throw new Error(cancelled.error.code);
}

async function lockWorkspaceScope(
  session: PersistenceSession,
  organizationId: string,
  workspaceId: string
): Promise<boolean> {
  const organization = await session.query<{ id: string }>({
    text: `SELECT "id" FROM "organizations" WHERE "id" = $1 FOR KEY SHARE`,
    values: [organizationId]
  });
  if (organization.length !== 1) return false;
  const workspace = await session.query<{ id: string }>({
    text: `SELECT "id" FROM "workspaces"
      WHERE "id" = $1 AND "organization_id" = $2
      FOR KEY SHARE`,
    values: [workspaceId, organizationId]
  });
  return workspace.length === 1;
}

export function createPostgresWorkspaceInvitationRepository(
  persistence: PersistencePort,
  outboxForSession: TransactionalOutboxFactory,
  deliveryIntents?: InvitationDeliveryIntentRepositoryPort
): WorkspaceInvitationRepositoryPort {
  return {
    async createOrReplacePending(input: WorkspaceInvitationCreateInput) {
      const transaction = await persistence.transaction(async (session) => {
        const correlationId = input.correlationId;
        // Match tenant deletion's parent-first order before taking advisory or
        // invitation locks: Organization -> Workspace -> invitation.
        if (!await lockWorkspaceScope(session, input.organizationId, input.workspaceId)) {
          return null;
        }
        // Authorization is re-evaluated from persisted membership while the
        // Organization and Workspace parent locks are held. The application
        // context may have become stale between access resolution and commit.
        const organizationMembership = await session.query<{ role: string }>({
          text: `SELECT "role" FROM "organization_memberships"
            WHERE "organization_id" = $1 AND "user_id" = $2
            FOR SHARE`,
          values: [input.organizationId, input.invitedBy]
        });
        const organizationRole = organizationMembership[0]?.role;
        if (!organizationRole) return null;
        const organizationAdministrator = organizationRole === "owner" || organizationRole === "admin";
        const workspaceMembership = await session.query<{ role: string }>({
          text: `SELECT "role" FROM "workspace_memberships"
            WHERE "organization_id" = $1
              AND "workspace_id" = $2
              AND "user_id" = $3
            FOR SHARE`,
          values: [input.organizationId, input.workspaceId, input.invitedBy]
        });
        const workspaceAdministrator = workspaceMembership[0]?.role === "admin";
        if ((!organizationAdministrator && !workspaceAdministrator) ||
          (!organizationAdministrator && input.role === "admin")) return null;

        // Serialize replacements for this Workspace/email pair before relying
        // on the partial unique index.
        await session.query({
          text: `SELECT pg_advisory_xact_lock(hashtextextended($1 || ':' || $2, 0))`,
          values: [input.workspaceId, input.normalizedEmail]
        });
        const replaced = await session.query<IdRow>({
          text: `UPDATE "workspace_invitations"
            SET "status" = 'revoked', "revoked_at" = clock_timestamp()
            WHERE "workspace_id" = $1
              AND "normalized_email" = $2
              AND "status" = 'pending'
            RETURNING "id", "role"`,
          values: [input.workspaceId, input.normalizedEmail]
        });
        const inserted = await session.query<IdRow>({
          text: `INSERT INTO "workspace_invitations" (
              "id", "workspace_id", "organization_id", "normalized_email", "role",
              "token_hash", "status", "invited_by", "expires_at", "created_at"
            ) VALUES ($1, $2, $3, $4, $5, $6, 'pending', $7, $8, $9)
            RETURNING "id"`,
          values: [
            input.id,
            input.workspaceId,
            input.organizationId,
            input.normalizedEmail,
            input.role,
            input.tokenHash,
            input.invitedBy,
            input.expiresAt,
            input.createdAt
          ]
        });
        const row = inserted[0];
        if (!row || typeof row.id !== "string") {
          throw new Error("Workspace invitation insert returned no identity");
        }
        if (input.deliveryEnvelope) {
          if (!deliveryIntents) throw new Error("Workspace invitation delivery is not configured");
          const queued = await deliveryIntents.create(session, { tenantId: input.organizationId, resourceType: "workspace", resourceId: row.id, expiresAt: input.expiresAt.toISOString(), envelope: input.deliveryEnvelope });
          if (!queued.ok) throw new Error(queued.error.code);
        }

        for (const previous of replaced) {
          if (typeof previous.id !== "string" || !previous.role) {
            throw new Error("Replaced Workspace invitation returned invalid audit data");
          }
          await cancelDeliveryIntent(session, previous.id, deliveryIntents);
          await enqueueAuditEvent(session, invitationStateEvent(correlationId, {
            workspaceId: input.workspaceId,
            organizationId: input.organizationId,
            invitationId: previous.id,
            previousStatus: "pending",
            status: "revoked",
            role: previous.role,
            actorId: input.invitedBy,
            subjectUserId: null,
            reason: "replaced"
          }), outboxForSession);
        }
        await enqueueAuditEvent(session, invitationStateEvent(correlationId, {
          workspaceId: input.workspaceId,
          organizationId: input.organizationId,
          invitationId: row.id,
          previousStatus: null,
          status: "pending",
          role: input.role,
          actorId: input.invitedBy,
          subjectUserId: null,
          reason: "issued"
        }), outboxForSession);
        return { id: row.id };
      });
      if (!transaction.ok) return failure(transaction.error);
      return transaction.value
        ? success(transaction.value)
        : failure({
            code: "WORKSPACE_INVITATION_FORBIDDEN",
            message: "The persisted Organization or Workspace role cannot issue this invitation.",
            retryable: false
          });
    },

    async expirePending(input) {
      if (!Number.isSafeInteger(input.limit) || input.limit < 1 || input.limit > 500) {
        return failure({
          code: "INVALID_WORKSPACE_INVITATION_EXPIRY_BATCH",
          message: "The invitation expiry batch size must be an integer between 1 and 500.",
          retryable: false
        });
      }
      const transaction = await persistence.transaction(async (session) => {
        const correlationId = randomUUID();
        // Discover a bounded candidate set without child locks, then acquire
        // all tenant parents in deterministic order before claiming invitations.
        const candidates = await session.query<{
          organization_id: string;
          workspace_id: string;
        }>({
          text: `SELECT "organization_id", "workspace_id"
            FROM "workspace_invitations"
            WHERE "status" = 'pending' AND "expires_at" <= clock_timestamp()
            ORDER BY "expires_at" ASC, "id" ASC
            LIMIT $1`,
          values: [input.limit]
        });
        const organizationIds = [...new Set(candidates
          .map(row => row.organization_id)
          .filter((id): id is string => typeof id === "string"))].sort();
        const workspaceIds = [...new Set(candidates
          .map(row => row.workspace_id)
          .filter((id): id is string => typeof id === "string"))].sort();
        if (organizationIds.length === 0 || workspaceIds.length === 0) return 0;

        const organizations = await session.query<{ id: string }>({
          text: `SELECT "id" FROM "organizations"
            WHERE "id" = ANY($1::uuid[])
            ORDER BY "id" ASC
            FOR KEY SHARE`,
          values: [organizationIds]
        });
        const lockedOrganizationIds = organizations.map(row => row.id);
        if (lockedOrganizationIds.length === 0) return 0;

        const workspaces = await session.query<{ id: string; organization_id: string }>({
          text: `SELECT "id", "organization_id" FROM "workspaces"
            WHERE "id" = ANY($1::uuid[])
              AND "organization_id" = ANY($2::uuid[])
            ORDER BY "id" ASC
            FOR KEY SHARE`,
          values: [workspaceIds, lockedOrganizationIds]
        });
        const lockedWorkspaceIds = workspaces.map(row => row.id);
        if (lockedWorkspaceIds.length === 0) return 0;

        const expired = await session.query<{
          id: string;
          workspace_id: string;
          organization_id: string;
          role: "admin" | "editor" | "viewer";
        }>({
          text: `WITH "candidates" AS (
              SELECT "id"
              FROM "workspace_invitations"
              WHERE "status" = 'pending'
                AND "expires_at" <= clock_timestamp()
                AND "organization_id" = ANY($2::uuid[])
                AND "workspace_id" = ANY($3::uuid[])
              ORDER BY "expires_at" ASC, "id" ASC
              LIMIT $1
              FOR UPDATE SKIP LOCKED
            )
            UPDATE "workspace_invitations" AS "invitation"
            SET "status" = 'expired'
            FROM "candidates"
            WHERE "invitation"."id" = "candidates"."id"
              AND "invitation"."status" = 'pending'
              AND "invitation"."expires_at" <= clock_timestamp()
            RETURNING "invitation"."id", "invitation"."workspace_id",
              "invitation"."organization_id", "invitation"."role"`,
          values: [input.limit, lockedOrganizationIds, lockedWorkspaceIds]
        });
        if (deliveryIntents?.cancelMany && expired.length > 0) {
          const cancelled = await deliveryIntents.cancelMany(session, {
            resourceType: "workspace",
            resourceIds: expired.map(invitation => invitation.id)
          });
          if (!cancelled.ok) throw new Error(cancelled.error.code);
        }
        for (const invitation of expired) {
          if (typeof invitation.id !== "string" ||
            typeof invitation.workspace_id !== "string" ||
            typeof invitation.organization_id !== "string" ||
            (invitation.role !== "admin" && invitation.role !== "editor" && invitation.role !== "viewer")) {
            throw new Error("Expired Workspace invitation returned invalid audit data");
          }
          if (!deliveryIntents?.cancelMany) await cancelDeliveryIntent(session, invitation.id, deliveryIntents);
          await enqueueAuditEvent(session, invitationStateEvent(correlationId, {
            workspaceId: invitation.workspace_id,
            organizationId: invitation.organization_id,
            invitationId: invitation.id,
            previousStatus: "pending",
            status: "expired",
            role: invitation.role,
            actorId: null,
            subjectUserId: null,
            reason: "expired"
          }), outboxForSession);
        }
        return expired.length;
      });
      return transaction.ok ? success(transaction.value) : failure(transaction.error);
    },

    async acceptPending(input) {
      const transaction = await persistence.transaction(async (session): Promise<WorkspaceInvitationAcceptance> => {
        const correlationId = input.correlationId;
        // Resolve the tenant without locking the invitation row. Parent locks
        // serialize acceptance against Organization/Workspace deletion.
        const candidate = await session.query<{
          organization_id: string;
          workspace_id: string;
        }>({
          text: `SELECT "organization_id", "workspace_id"
            FROM "workspace_invitations"
            WHERE "token_hash" = $1`,
          values: [input.tokenHash]
        });
        const candidateScope = candidate[0];
        if (!candidateScope ||
          !await lockWorkspaceScope(session, candidateScope.organization_id, candidateScope.workspace_id)) {
          return { kind: "invalid" };
        }
        const rows = await session.query<InvitationRow>({
          text: `SELECT
              "id", "workspace_id", "organization_id", "normalized_email",
              "role", "status", ("expires_at" > clock_timestamp()) AS "is_unexpired"
            FROM "workspace_invitations"
            WHERE "token_hash" = $1
              AND "organization_id" = $2
              AND "workspace_id" = $3
            FOR UPDATE`,
          values: [input.tokenHash, candidateScope.organization_id, candidateScope.workspace_id]
        });
        const invitation = rows[0];
        if (!invitation || invitation.status !== "pending" ||
          invitation.normalized_email !== input.normalizedEmail) return { kind: "invalid" };

        if (!invitation.is_unexpired) {
          await cancelDeliveryIntent(session, invitation.id, deliveryIntents);
          await session.query({
            text: `UPDATE "workspace_invitations"
              SET "status" = 'expired'
              WHERE "id" = $1 AND "status" = 'pending'`,
            values: [invitation.id]
          });
          await enqueueAuditEvent(session, invitationStateEvent(correlationId, {
            workspaceId: invitation.workspace_id,
            organizationId: invitation.organization_id,
            invitationId: invitation.id,
            previousStatus: "pending",
            status: "expired",
            role: invitation.role,
            // Expiration is a system lifecycle transition; the accepting user only discovered it.
            actorId: null,
            subjectUserId: null,
            reason: "expired"
          }), outboxForSession);
          return { kind: "expired" };
        }

        // Workspace membership has a composite FK to Organization membership.
        // Both membership writes and invitation consumption remain atomic.
        await session.query({
          text: `INSERT INTO "organization_memberships" ("organization_id", "user_id", "role")
            VALUES ($1, $2, 'member')
            ON CONFLICT ("organization_id", "user_id") DO NOTHING`,
          values: [invitation.organization_id, input.userId]
        });
        const membership = await session.query<{ user_id: string }>({
          text: `INSERT INTO "workspace_memberships" (
              "workspace_id", "organization_id", "user_id", "role"
            ) VALUES ($1, $2, $3, $4)
            ON CONFLICT ("workspace_id", "user_id") DO NOTHING
            RETURNING "user_id"`,
          values: [
            invitation.workspace_id,
            invitation.organization_id,
            input.userId,
            invitation.role
          ]
        });
        if (membership.length === 0) {
          await session.query({
            text: `UPDATE "workspace_invitations"
              SET "status" = 'revoked', "revoked_at" = clock_timestamp()
              WHERE "id" = $1 AND "status" = 'pending'`,
            values: [invitation.id]
          });
          await cancelDeliveryIntent(session, invitation.id, deliveryIntents);
          await enqueueAuditEvent(session, invitationStateEvent(correlationId, {
            workspaceId: invitation.workspace_id,
            organizationId: invitation.organization_id,
            invitationId: invitation.id,
            previousStatus: "pending",
            status: "revoked",
            role: invitation.role,
            actorId: input.userId,
            subjectUserId: input.userId,
            reason: "already-member"
          }), outboxForSession);
          return { kind: "already-member" };
        }

        const accepted = await session.query<IdRow>({
          text: `UPDATE "workspace_invitations"
            SET "status" = 'accepted', "accepted_by" = $2, "accepted_at" = clock_timestamp()
            WHERE "id" = $1 AND "status" = 'pending'
            RETURNING "id"`,
          values: [invitation.id, input.userId]
        });
        if (accepted.length !== 1) {
          throw new Error("Workspace invitation could not be marked accepted");
        }
        await cancelDeliveryIntent(session, invitation.id, deliveryIntents);

        await enqueueAuditEvent(session, membershipCreatedEvent(correlationId, {
          workspaceId: invitation.workspace_id,
          organizationId: invitation.organization_id,
          userId: input.userId,
          role: invitation.role,
          source: "invitation",
          invitationId: invitation.id
        }), outboxForSession);
        await enqueueAuditEvent(session, invitationStateEvent(correlationId, {
          workspaceId: invitation.workspace_id,
          organizationId: invitation.organization_id,
          invitationId: invitation.id,
          previousStatus: "pending",
          status: "accepted",
          role: invitation.role,
          actorId: input.userId,
          subjectUserId: input.userId,
          reason: "accepted"
        }), outboxForSession);
        return {
          kind: "accepted",
          workspaceId: invitation.workspace_id,
          organizationId: invitation.organization_id,
          role: invitation.role
        };
      });
      return transaction.ok ? success(transaction.value) : failure(transaction.error);
    },

    async revokePending(input) {
      const transaction = await persistence.transaction(async (session) => {
        const scope = await session.query<{ organization_id: string }>({
          text: `SELECT "organization_id" FROM "workspaces" WHERE "id" = $1`,
          values: [input.workspaceId]
        });
        const organizationId = scope[0]?.organization_id;
        if (typeof organizationId !== "string" ||
          !await lockWorkspaceScope(session, organizationId, input.workspaceId)) return false;
        // Revalidate the actor under the same tenant locks as issuance. The
        // access context and allowed-role list may have become stale before
        // this mutation reaches the repository.
        const organizationMembership = await session.query<{ role: string }>({
          text: `SELECT "role" FROM "organization_memberships"
            WHERE "organization_id" = $1 AND "user_id" = $2
            FOR SHARE`,
          values: [organizationId, input.revokedBy]
        });
        const organizationRole = organizationMembership[0]?.role;
        if (!organizationRole) return null;
        const organizationAdministrator = organizationRole === "owner" || organizationRole === "admin";
        const workspaceMembership = await session.query<{ role: string }>({
          text: `SELECT "role" FROM "workspace_memberships"
            WHERE "organization_id" = $1
              AND "workspace_id" = $2
              AND "user_id" = $3
            FOR SHARE`,
          values: [organizationId, input.workspaceId, input.revokedBy]
        });
        const workspaceAdministrator = workspaceMembership[0]?.role === "admin";
        if (!organizationAdministrator && !workspaceAdministrator) return null;
        const allowedRoles = input.allowedRoles.filter(role =>
          organizationAdministrator || (workspaceAdministrator && role !== "admin")
        );
        if (allowedRoles.length === 0) return null;
        const revoked = await session.query<IdRow>({
          text: `UPDATE "workspace_invitations"
            SET "status" = 'revoked', "revoked_at" = clock_timestamp()
            WHERE "id" = $1
              AND "workspace_id" = $2
              AND "organization_id" = $4
              AND "status" = 'pending'
              AND "role" = ANY($3::text[])
            RETURNING "id", "role", "organization_id"`,
          values: [input.invitationId, input.workspaceId, allowedRoles, organizationId]
        });
        const invitation = revoked[0];
        if (!invitation) return false;
        if (!invitation.role || typeof invitation.organization_id !== "string") {
          throw new Error("Revoked Workspace invitation returned invalid audit data");
        }
        await cancelDeliveryIntent(session, invitation.id, deliveryIntents);
        await enqueueAuditEvent(session, invitationStateEvent(input.correlationId, {
          workspaceId: input.workspaceId,
          organizationId: invitation.organization_id,
          invitationId: invitation.id,
          previousStatus: "pending",
          status: "revoked",
          role: invitation.role,
          actorId: input.revokedBy,
          subjectUserId: null,
          reason: "revoked"
        }), outboxForSession);
        return true;
      });
      if (!transaction.ok) return failure(transaction.error);
      return transaction.value === null
        ? failure({
            code: "WORKSPACE_INVITATION_FORBIDDEN",
            message: "The persisted Organization or Workspace role cannot revoke this invitation.",
            retryable: false
          })
        : success(transaction.value);
    }
  };
}
