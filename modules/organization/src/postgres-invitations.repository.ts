import { randomUUID } from "node:crypto";
import { failure, success } from "@repo/core/client";
import type { DomainEvent, EventOutboxPort, PersistencePort, PersistenceSession, InvitationDeliveryIntentRepositoryPort } from "@repo/core/client";
import type {
  OrganizationInvitationAcceptance,
  OrganizationInvitationRepositoryPort,
  OrganizationInvitationCreateInput
} from "./contracts.js";
import {
  ORGANIZATION_INVITATION_STATE_CHANGED_EVENT,
  ORGANIZATION_MEMBERSHIP_CREATED_EVENT
} from "./events.js";
import type {
  OrganizationInvitationStateChangedPayload,
  OrganizationMembershipCreatedPayload
} from "./events.js";

interface InvitationIdRow extends Record<string, unknown> {
  id: string;
  role?: "admin" | "member";
}
interface LockedInvitationRow extends Record<string, unknown> {
  id: string;
  organization_id: string;
  normalized_email: string;
  role: "admin" | "member";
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
    // Throwing is intentional: the surrounding persistence transaction must
    // roll back the domain mutation when its durable audit event cannot append.
    throw new Error(result.error.code);
  }
}

function invitationStateEvent(
  correlationId: string,
  payload: OrganizationInvitationStateChangedPayload
): DomainEvent<typeof ORGANIZATION_INVITATION_STATE_CHANGED_EVENT, OrganizationInvitationStateChangedPayload> {
  return {
    id: randomUUID(),
    type: ORGANIZATION_INVITATION_STATE_CHANGED_EVENT,
    version: 1,
    occurredAt: new Date().toISOString(),
    correlationId,
    payload
  };
}

function membershipCreatedEvent(
  correlationId: string,
  payload: OrganizationMembershipCreatedPayload
): DomainEvent<typeof ORGANIZATION_MEMBERSHIP_CREATED_EVENT, OrganizationMembershipCreatedPayload> {
  return {
    id: randomUUID(),
    type: ORGANIZATION_MEMBERSHIP_CREATED_EVENT,
    version: 1,
    occurredAt: new Date().toISOString(),
    correlationId,
    payload
  };
}

async function cancelDeliveryIntent(session: PersistenceSession, resourceId: string, deliveryIntents?: InvitationDeliveryIntentRepositoryPort): Promise<void> {
  if (!deliveryIntents) return;
  const cancelled = await deliveryIntents.cancel(session, { resourceType: "organization", resourceId });
  if (!cancelled.ok) throw new Error(cancelled.error.code);
}

export function createPostgresOrganizationInvitationRepository(
  persistence: PersistencePort,
  outboxForSession: TransactionalOutboxFactory,
  deliveryIntents?: InvitationDeliveryIntentRepositoryPort
): OrganizationInvitationRepositoryPort {
  return {
    async createOrReplacePending(input: OrganizationInvitationCreateInput) {
      const transaction = await persistence.transaction(async (session) => {
        const correlationId = input.correlationId;
        const organizations = await session.query<{ id: string }>({
          text: `SELECT "id" FROM "organizations" WHERE "id" = $1 FOR KEY SHARE`,
          values: [input.organizationId]
        });
        if (organizations.length !== 1) return null;
        const actorMembership = await session.query<{ role: string }>({
          text: `SELECT "role" FROM "organization_memberships"
            WHERE "organization_id" = $1 AND "user_id" = $2
            FOR SHARE`,
          values: [input.organizationId, input.invitedBy]
        });
        const actorRole = actorMembership[0]?.role;
        if (actorRole !== "owner" && !(actorRole === "admin" && input.role === "member")) return null;
        // Serialize replacements for this Organization/email pair before
        // relying on the partial unique index.
        await session.query({
          text: `SELECT pg_advisory_xact_lock(hashtextextended($1 || ':' || $2, 0))`,
          values: [input.organizationId, input.normalizedEmail]
        });
        const replaced = await session.query<InvitationIdRow>({
          text: `UPDATE "organization_invitations"
            SET "status" = 'revoked', "revoked_at" = clock_timestamp()
            WHERE "organization_id" = $1
              AND "normalized_email" = $2
              AND "status" = 'pending'
            RETURNING "id", "role"`,
          values: [input.organizationId, input.normalizedEmail]
        });
        const inserted = await session.query<InvitationIdRow>({
          text: `INSERT INTO "organization_invitations" (
              "id", "organization_id", "normalized_email", "role", "token_hash",
              "status", "invited_by", "expires_at", "created_at"
            ) VALUES ($1, $2, $3, $4, $5, 'pending', $6, $7, $8)
            RETURNING "id"`,
          values: [
            input.id,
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
        if (!row || typeof row.id !== "string") throw new Error("Organization invitation insert returned no identity");
        if (input.deliveryEnvelope) {
          if (!deliveryIntents) throw new Error("Organization invitation delivery is not configured");
          const queued = await deliveryIntents.create(session, { tenantId: input.organizationId, resourceType: "organization", resourceId: row.id, expiresAt: input.expiresAt.toISOString(), envelope: input.deliveryEnvelope });
          if (!queued.ok) throw new Error(queued.error.code);
        }

        for (const previous of replaced) {
          if (typeof previous.id !== "string" || !previous.role) {
            throw new Error("Replaced Organization invitation returned invalid audit data");
          }
          await cancelDeliveryIntent(session, previous.id, deliveryIntents);
          await enqueueAuditEvent(session, invitationStateEvent(correlationId, {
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
            code: "ORGANIZATION_INVITATION_FORBIDDEN",
            message: "The persisted Organization role cannot issue this invitation.",
            retryable: false
          });
    },

    async expirePending(input) {
      if (!Number.isSafeInteger(input.limit) || input.limit < 1 || input.limit > 500) {
        return failure({
          code: "INVALID_ORGANIZATION_INVITATION_EXPIRY_BATCH",
          message: "The invitation expiry batch size must be an integer between 1 and 500.",
          retryable: false
        });
      }
      const transaction = await persistence.transaction(async (session) => {
        const correlationId = input.correlationId;
        // Discover a bounded set of affected Organizations without locking
        // child rows, then lock parents in deterministic order before claiming
        // invitations. This preserves the parent-first lock order used by
        // acceptance, user mutations, and Organization deletion.
        const candidates = await session.query<{ organization_id: string }>({
          text: `SELECT DISTINCT "organization_id"
            FROM (
              SELECT "organization_id"
              FROM "organization_invitations"
              WHERE "status" = 'pending' AND "expires_at" <= clock_timestamp()
              ORDER BY "expires_at" ASC, "id" ASC
              LIMIT $1
            ) AS "candidates"
            ORDER BY "organization_id" ASC`,
          values: [input.limit]
        });
        const candidateOrganizationIds = candidates
          .map(row => row.organization_id)
          .filter((id): id is string => typeof id === "string");
        if (candidateOrganizationIds.length === 0) return 0;

        const lockedOrganizations = await session.query<{ id: string }>({
          text: `SELECT "id" FROM "organizations"
            WHERE "id" = ANY($1::uuid[])
            ORDER BY "id" ASC
            FOR KEY SHARE`,
          values: [candidateOrganizationIds]
        });
        const lockedOrganizationIds = lockedOrganizations
          .map(row => row.id)
          .filter((id): id is string => typeof id === "string");
        if (lockedOrganizationIds.length === 0) return 0;

        const expired = await session.query<{
          id: string;
          organization_id: string;
          role: "admin" | "member";
        }>({
          text: `WITH "candidates" AS (
              SELECT "id"
              FROM "organization_invitations"
              WHERE "organization_id" = ANY($2::uuid[])
                AND "status" = 'pending'
                AND "expires_at" <= clock_timestamp()
              ORDER BY "expires_at" ASC, "id" ASC
              LIMIT $1
              FOR UPDATE SKIP LOCKED
            )
            UPDATE "organization_invitations" AS "invitation"
            SET "status" = 'expired'
            FROM "candidates"
            WHERE "invitation"."id" = "candidates"."id"
              AND "invitation"."status" = 'pending'
              AND "invitation"."expires_at" <= clock_timestamp()
            RETURNING "invitation"."id", "invitation"."organization_id", "invitation"."role"`,
          values: [input.limit, lockedOrganizationIds]
        });
        if (deliveryIntents?.cancelMany && expired.length > 0) {
          const cancelled = await deliveryIntents.cancelMany(session, {
            resourceType: "organization",
            resourceIds: expired.map(invitation => invitation.id)
          });
          if (!cancelled.ok) throw new Error(cancelled.error.code);
        }
        for (const invitation of expired) {
          if (typeof invitation.id !== "string" ||
            typeof invitation.organization_id !== "string" ||
            (invitation.role !== "admin" && invitation.role !== "member")) {
            throw new Error("Expired Organization invitation returned invalid audit data");
          }
          if (!deliveryIntents?.cancelMany) await cancelDeliveryIntent(session, invitation.id, deliveryIntents);
          await enqueueAuditEvent(session, invitationStateEvent(correlationId, {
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
      const transaction = await persistence.transaction(async (session): Promise<OrganizationInvitationAcceptance> => {
        const correlationId = input.correlationId;
        // Discover the tenant without taking a child-row lock. Acquiring the
        // parent lock first gives acceptance the same lock order as Organization
        // deletion (Organization -> invitation -> membership), preventing a
        // parent/child lock cycle when deletion races with invitation acceptance.
        const candidate = await session.query<{ organization_id: string }>({
          text: `SELECT "organization_id"
            FROM "organization_invitations"
            WHERE "token_hash" = $1`,
          values: [input.tokenHash]
        });
        const organizationId = candidate[0]?.organization_id;
        if (typeof organizationId !== "string") return { kind: "invalid" };

        const organization = await session.query<{ id: string }>({
          text: `SELECT "id" FROM "organizations" WHERE "id" = $1 FOR KEY SHARE`,
          values: [organizationId]
        });
        if (organization.length !== 1) return { kind: "invalid" };

        const locked = await session.query<LockedInvitationRow>({
          text: `SELECT
              "id", "organization_id", "normalized_email", "role", "status",
              ("expires_at" > clock_timestamp()) AS "is_unexpired"
            FROM "organization_invitations"
            WHERE "token_hash" = $1 AND "organization_id" = $2
            FOR UPDATE`,
          values: [input.tokenHash, organizationId]
        });
        const invitation = locked[0];
        if (!invitation || invitation.status !== "pending" || invitation.normalized_email !== input.normalizedEmail) {
          return { kind: "invalid" };
        }
        if (!invitation.is_unexpired) {
          await cancelDeliveryIntent(session, invitation.id, deliveryIntents);
          await session.query({
            text: `UPDATE "organization_invitations"
              SET "status" = 'expired'
              WHERE "id" = $1 AND "status" = 'pending'`,
            values: [invitation.id]
          });
          await enqueueAuditEvent(session, invitationStateEvent(correlationId, {
            organizationId: invitation.organization_id,
            invitationId: invitation.id,
            previousStatus: "pending",
            status: "expired",
            role: invitation.role,
            // Expiry is a system lifecycle transition. The caller only discovered it while attempting acceptance.
            actorId: null,
            subjectUserId: null,
            reason: "expired"
          }), outboxForSession);
          return { kind: "expired" };
        }

        const insertedMembership = await session.query<{ user_id: string }>({
          text: `INSERT INTO "organization_memberships" ("organization_id", "user_id", "role")
            VALUES ($1, $2, $3)
            ON CONFLICT ("organization_id", "user_id") DO NOTHING
            RETURNING "user_id"`,
          values: [invitation.organization_id, input.userId, invitation.role]
        });
        if (insertedMembership.length === 0) {
          await session.query({
            text: `UPDATE "organization_invitations"
              SET "status" = 'revoked', "revoked_at" = clock_timestamp()
              WHERE "id" = $1 AND "status" = 'pending'`,
            values: [invitation.id]
          });
          await cancelDeliveryIntent(session, invitation.id, deliveryIntents);
          await enqueueAuditEvent(session, invitationStateEvent(correlationId, {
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

        const accepted = await session.query<{ id: string }>({
          text: `UPDATE "organization_invitations"
            SET "status" = 'accepted', "accepted_by" = $2, "accepted_at" = clock_timestamp()
            WHERE "id" = $1 AND "status" = 'pending'
            RETURNING "id"`,
          values: [invitation.id, input.userId]
        });
        if (accepted.length !== 1) throw new Error("Organization invitation could not be marked accepted");
        await cancelDeliveryIntent(session, invitation.id, deliveryIntents);

        await enqueueAuditEvent(session, membershipCreatedEvent(correlationId, {
          organizationId: invitation.organization_id,
          userId: input.userId,
          role: invitation.role,
          source: "invitation",
          invitationId: invitation.id
        }), outboxForSession);
        await enqueueAuditEvent(session, invitationStateEvent(correlationId, {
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
          organizationId: invitation.organization_id,
          role: invitation.role
        };
      });
      return transaction.ok ? success(transaction.value) : failure(transaction.error);
    },

    async revokePending(input) {
      const transaction = await persistence.transaction(async (session) => {
        const correlationId = randomUUID();
        const organizations = await session.query<{ id: string }>({
          text: `SELECT "id" FROM "organizations" WHERE "id" = $1 FOR KEY SHARE`,
          values: [input.organizationId]
        });
        if (organizations.length !== 1) return null;
        const actorMembership = await session.query<{ role: string }>({
          text: `SELECT "role" FROM "organization_memberships"
            WHERE "organization_id" = $1 AND "user_id" = $2
            FOR SHARE`,
          values: [input.organizationId, input.revokedBy]
        });
        const actorRole = actorMembership[0]?.role;
        const roleCeiling = actorRole === "owner"
          ? ["admin", "member"] as const
          : actorRole === "admin" ? ["member"] as const : [];
        const allowedRoles = roleCeiling.filter(role => input.allowedRoles.includes(role));
        if (allowedRoles.length === 0) return null;
        const revoked = await session.query<InvitationIdRow>({
          text: `UPDATE "organization_invitations"
            SET "status" = 'revoked', "revoked_at" = clock_timestamp()
            WHERE "id" = $1
              AND "organization_id" = $2
              AND "status" = 'pending'
              AND "role" = ANY($3::text[])
            RETURNING "id", "role"`,
          values: [input.invitationId, input.organizationId, allowedRoles]
        });
        const invitation = revoked[0];
        if (!invitation) return false;
        if (!invitation.role) throw new Error("Revoked Organization invitation returned invalid audit data");
        await cancelDeliveryIntent(session, invitation.id, deliveryIntents);
        await enqueueAuditEvent(session, invitationStateEvent(correlationId, {
          organizationId: input.organizationId,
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
            code: "ORGANIZATION_INVITATION_REVOKE_FORBIDDEN",
            message: "The persisted Organization role cannot revoke this invitation.",
            retryable: false
          })
        : success(transaction.value);
    }
  };
}
