import { randomUUID } from "node:crypto";
import { failure, success } from "@repo/core/client";
import type {
  DomainEvent,
  EventOutboxPort,
  PersistencePort,
  PersistenceSession
} from "@repo/core/client";
import type { OrganizationMembershipRepositoryPort } from "./contracts.js";
import {
  ORGANIZATION_MEMBERSHIP_REMOVED_EVENT,
  ORGANIZATION_MEMBERSHIP_ROLE_CHANGED_EVENT,
  ORGANIZATION_OWNERSHIP_TRANSFERRED_EVENT
} from "./events.js";
import type {
  OrganizationMembershipRemovedPayload,
  OrganizationMembershipRoleChangedPayload,
  OrganizationOwnershipTransferredPayload
} from "./events.js";

interface MembershipRow extends Record<string, unknown> {
  user_id: string;
  role: "owner" | "admin" | "member";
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
  if (!result.ok) throw new Error(result.error.code);
}

function roleChangedEvent(
  correlationId: string,
  payload: OrganizationMembershipRoleChangedPayload
): DomainEvent<typeof ORGANIZATION_MEMBERSHIP_ROLE_CHANGED_EVENT, OrganizationMembershipRoleChangedPayload> {
  return {
    id: randomUUID(),
    type: ORGANIZATION_MEMBERSHIP_ROLE_CHANGED_EVENT,
    version: 1,
    occurredAt: new Date().toISOString(),
    correlationId,
    payload
  };
}

function removedEvent(
  correlationId: string,
  payload: OrganizationMembershipRemovedPayload
): DomainEvent<typeof ORGANIZATION_MEMBERSHIP_REMOVED_EVENT, OrganizationMembershipRemovedPayload> {
  return {
    id: randomUUID(),
    type: ORGANIZATION_MEMBERSHIP_REMOVED_EVENT,
    version: 1,
    occurredAt: new Date().toISOString(),
    correlationId,
    payload
  };
}

function ownershipTransferredEvent(
  correlationId: string,
  payload: OrganizationOwnershipTransferredPayload
): DomainEvent<typeof ORGANIZATION_OWNERSHIP_TRANSFERRED_EVENT, OrganizationOwnershipTransferredPayload> {
  return {
    id: randomUUID(),
    type: ORGANIZATION_OWNERSHIP_TRANSFERRED_EVENT,
    version: 1,
    occurredAt: new Date().toISOString(),
    correlationId,
    payload
  };
}

export function createPostgresOrganizationMembershipRepository(
  persistence: PersistencePort,
  outboxForSession: TransactionalOutboxFactory
): OrganizationMembershipRepositoryPort {
  return {
    async changeRole(input) {
      if (input.expectedRole === "owner" || input.nextRole === "owner") {
        return success(false);
      }
      // Keep the narrowed role contract across the transaction callback boundary.
      const previousRole: "admin" | "member" = input.expectedRole;
      const nextRole: "admin" | "member" = input.nextRole;
      const transaction = await persistence.transaction(async (session) => {
        const organizations = await session.query<{ id: string }>({
          text: `SELECT "id" FROM "organizations" WHERE "id" = $1 FOR KEY SHARE`,
          values: [input.organizationId]
        });
        if (organizations.length !== 1) return false;
        const actorMembership = await session.query<{ role: string }>({
          text: `SELECT "role" FROM "organization_memberships"
            WHERE "organization_id" = $1 AND "user_id" = $2
            FOR SHARE`,
          values: [input.organizationId, input.actorId]
        });
        if (actorMembership[0]?.role !== "owner") return false;
        const changed = await session.query<MembershipRow>({
          text: `UPDATE "organization_memberships"
            SET "role" = $4
            WHERE "organization_id" = $1
              AND "user_id" = $2
              AND "role" = $3
              AND "role" <> 'owner'
            RETURNING "user_id", "role"`,
          values: [
            input.organizationId,
            input.userId,
            previousRole,
            nextRole
          ]
        });
        const row = changed[0];
        if (!row) return false;
        await enqueueAuditEvent(session, roleChangedEvent(randomUUID(), {
          organizationId: input.organizationId,
          userId: row.user_id,
          previousRole,
          role: row.role as "admin" | "member",
          actorId: input.actorId
        }), outboxForSession);
        return true;
      });
      return transaction.ok ? success(transaction.value) : failure(transaction.error);
    },

    async remove(input) {
      if (input.expectedRole === "owner") return success(false);
      const transaction = await persistence.transaction(async (session) => {
        // Removing an Organization membership cascades to Workspace
        // memberships. Take the Organization serialization lock before that
        // cascade so invitation acceptance and Workspace membership writes
        // cannot hold child locks while waiting on the membership being deleted.
        const organizations = await session.query<{ id: string }>({
          text: `SELECT "id" FROM "organizations" WHERE "id" = $1 FOR UPDATE`,
          values: [input.organizationId]
        });
        if (organizations.length !== 1) return false;
        const actorMembership = await session.query<{ role: string }>({
          text: `SELECT "role" FROM "organization_memberships"
            WHERE "organization_id" = $1 AND "user_id" = $2
            FOR SHARE`,
          values: [input.organizationId, input.actorId]
        });
        const actorRole = actorMembership[0]?.role;
        if (actorRole !== "owner" && !(actorRole === "admin" && input.expectedRole === "member")) return false;
        // Organization membership deletion cascades to every Workspace membership.
        // Refuse the cascade if it would strand any Workspace without an explicit
        // Admin. The Organization FOR UPDATE lock above conflicts with the
        // Organization FOR KEY SHARE lock used by Workspace membership mutations,
        // so this check cannot race a concurrent promotion or demotion.
        const strandedWorkspaces = await session.query<{ id: string }>({
          text: `SELECT "workspace"."id"
            FROM "workspaces" AS "workspace"
            INNER JOIN "workspace_memberships" AS "target"
              ON "target"."workspace_id" = "workspace"."id"
              AND "target"."organization_id" = "workspace"."organization_id"
            WHERE "workspace"."organization_id" = $1
              AND "target"."user_id" = $2
              AND "target"."role" = 'admin'
              AND NOT EXISTS (
                SELECT 1 FROM "workspace_memberships" AS "other"
                WHERE "other"."workspace_id" = "workspace"."id"
                  AND "other"."organization_id" = "workspace"."organization_id"
                  AND "other"."role" = 'admin'
                  AND "other"."user_id" <> $2
              )
            ORDER BY "workspace"."id" ASC
            FOR UPDATE OF "workspace"`,
          values: [input.organizationId, input.userId]
        });
        if (strandedWorkspaces.length > 0) return "last-workspace-admin" as const;

        const removed = await session.query<MembershipRow>({
          text: `DELETE FROM "organization_memberships"
            WHERE "organization_id" = $1
              AND "user_id" = $2
              AND "role" = $3
              AND "role" <> 'owner'
            RETURNING "user_id", "role"`,
          values: [input.organizationId, input.userId, input.expectedRole]
        });
        const row = removed[0];
        if (!row) return false;
        await enqueueAuditEvent(session, removedEvent(randomUUID(), {
          organizationId: input.organizationId,
          userId: row.user_id,
          previousRole: row.role as "admin" | "member",
          actorId: input.actorId
        }), outboxForSession);
        return true;
      });
      if (!transaction.ok) return failure(transaction.error);
      if (transaction.value === "last-workspace-admin") {
        return failure({
          code: "ORGANIZATION_MEMBER_IS_LAST_WORKSPACE_ADMIN",
          message: "Promote another Workspace Admin before removing this Organization member.",
          retryable: false
        });
      }
      return success(transaction.value);
    },

    async transferOwnership(input) {
      if (input.currentOwnerId === input.nextOwnerId || input.actorId !== input.currentOwnerId) return success(false);
      const transaction = await persistence.transaction(async (session) => {
        const correlationId = randomUUID();
        // The Organization row is the serialization point for ownership changes.
        const organizations = await session.query<{ id: string }>({
          text: `SELECT "id" FROM "organizations" WHERE "id" = $1 FOR UPDATE`,
          values: [input.organizationId]
        });
        if (organizations.length !== 1) return false;
        const members = await session.query<MembershipRow>({
          text: `SELECT "user_id", "role"
            FROM "organization_memberships"
            WHERE "organization_id" = $1
              AND "user_id" IN ($2, $3)
            FOR UPDATE`,
          values: [input.organizationId, input.currentOwnerId, input.nextOwnerId]
        });
        const currentOwner = members.find(member => member.user_id === input.currentOwnerId);
        const nextOwner = members.find(member => member.user_id === input.nextOwnerId);
        if (!currentOwner || currentOwner.role !== "owner" ||
          !nextOwner || nextOwner.role === "owner") return false;

        // Demote first to satisfy the partial unique one-owner index.
        const demoted = await session.query<{ user_id: string }>({
          text: `UPDATE "organization_memberships"
            SET "role" = 'admin'
            WHERE "organization_id" = $1
              AND "user_id" = $2
              AND "role" = 'owner'
            RETURNING "user_id"`,
          values: [input.organizationId, input.currentOwnerId]
        });
        if (demoted.length !== 1) throw new Error("Current Organization Owner changed during ownership transfer");

        const promoted = await session.query<{ user_id: string }>({
          text: `UPDATE "organization_memberships"
            SET "role" = 'owner'
            WHERE "organization_id" = $1
              AND "user_id" = $2
              AND "role" IN ('admin', 'member')
            RETURNING "user_id"`,
          values: [input.organizationId, input.nextOwnerId]
        });
        if (promoted.length !== 1) throw new Error("Target Organization member changed during ownership transfer");

        await enqueueAuditEvent(session, ownershipTransferredEvent(correlationId, {
          organizationId: input.organizationId,
          previousOwnerId: input.currentOwnerId,
          nextOwnerId: input.nextOwnerId,
          actorId: input.actorId
        }), outboxForSession);
        return true;
      });
      return transaction.ok ? success(transaction.value) : failure(transaction.error);
    }
  };
}
