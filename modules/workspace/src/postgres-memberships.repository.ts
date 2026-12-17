import { randomUUID } from "node:crypto";
import { failure, success } from "@repo/core/client";
import type { DomainEvent, EventOutboxPort, PersistencePort, PersistenceSession } from "@repo/core/client";
import type { WorkspaceMembershipRepositoryPort } from "./contracts.js";
import {
  WORKSPACE_MEMBERSHIP_REMOVED_EVENT,
  WORKSPACE_MEMBERSHIP_ROLE_CHANGED_EVENT
} from "./events.js";
import type {
  WorkspaceMembershipRemovedPayload,
  WorkspaceMembershipRoleChangedPayload
} from "./events.js";

interface MembershipRow extends Record<string, unknown> {
  user_id: string;
  role: "admin" | "editor" | "viewer";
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
  payload: WorkspaceMembershipRoleChangedPayload
): DomainEvent<typeof WORKSPACE_MEMBERSHIP_ROLE_CHANGED_EVENT, WorkspaceMembershipRoleChangedPayload> {
  return {
    id: randomUUID(),
    type: WORKSPACE_MEMBERSHIP_ROLE_CHANGED_EVENT,
    version: 1,
    occurredAt: new Date().toISOString(),
    correlationId,
    payload
  };
}

function removedEvent(
  correlationId: string,
  payload: WorkspaceMembershipRemovedPayload
): DomainEvent<typeof WORKSPACE_MEMBERSHIP_REMOVED_EVENT, WorkspaceMembershipRemovedPayload> {
  return {
    id: randomUUID(),
    type: WORKSPACE_MEMBERSHIP_REMOVED_EVENT,
    version: 1,
    occurredAt: new Date().toISOString(),
    correlationId,
    payload
  };
}

export function createPostgresWorkspaceMembershipRepository(
  persistence: PersistencePort,
  outboxForSession: TransactionalOutboxFactory
): WorkspaceMembershipRepositoryPort {
  return {
    async changeRole(input) {
      if (!input.allowedRoles.includes(input.expectedRole) ||
        !input.allowedRoles.includes(input.nextRole) ||
        input.expectedRole === input.nextRole) return success(false);
      const transaction = await persistence.transaction(async (session) => {
        const changed = await session.query<MembershipRow>({
          text: `UPDATE "workspace_memberships"
            SET "role" = $5
            WHERE "workspace_id" = $1
              AND "organization_id" = $2
              AND "user_id" = $3
              AND "role" = $4
              AND "role" = ANY($6::text[])
              AND $5 = ANY($6::text[])
            RETURNING "user_id", "role"`,
          values: [
            input.workspaceId,
            input.organizationId,
            input.userId,
            input.expectedRole,
            input.nextRole,
            input.allowedRoles
          ]
        });
        const row = changed[0];
        if (!row) return false;
        const correlationId = randomUUID();
        await enqueueAuditEvent(session, roleChangedEvent(correlationId, {
          workspaceId: input.workspaceId,
          organizationId: input.organizationId,
          userId: row.user_id,
          previousRole: input.expectedRole,
          role: row.role,
          actorId: input.actorId
        }), outboxForSession);
        return true;
      });
      return transaction.ok ? success(transaction.value) : failure(transaction.error);
    },

    async remove(input) {
      if (!input.allowedRoles.includes(input.expectedRole)) return success(false);
      const transaction = await persistence.transaction(async (session) => {
        const removed = await session.query<MembershipRow>({
          text: `DELETE FROM "workspace_memberships"
            WHERE "workspace_id" = $1
              AND "organization_id" = $2
              AND "user_id" = $3
              AND "role" = $4
              AND "role" = ANY($5::text[])
            RETURNING "user_id", "role"`,
          values: [
            input.workspaceId,
            input.organizationId,
            input.userId,
            input.expectedRole,
            input.allowedRoles
          ]
        });
        const row = removed[0];
        if (!row) return false;
        await enqueueAuditEvent(session, removedEvent(randomUUID(), {
          workspaceId: input.workspaceId,
          organizationId: input.organizationId,
          userId: row.user_id,
          previousRole: row.role,
          actorId: input.actorId
        }), outboxForSession);
        return true;
      });
      return transaction.ok ? success(transaction.value) : failure(transaction.error);
    }
  };
}
