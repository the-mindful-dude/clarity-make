import { randomUUID } from "node:crypto";
import { failure, success } from "@repo/core/client";
import type { DomainEvent, EventOutboxPort, PersistencePort, PersistenceSession } from "@repo/core/client";
import type { WorkspaceMembershipRepositoryPort, WorkspaceRole } from "./contracts.js";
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

interface WorkspaceRow extends Record<string, unknown> { id: string; }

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

async function lockWorkspaceScope(
  session: PersistenceSession,
  workspaceId: string,
  organizationId: string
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

async function resolvePersistedActorRoles(
  session: PersistenceSession,
  workspaceId: string,
  organizationId: string,
  actorId: string,
  requestedRoles: readonly WorkspaceRole[]
): Promise<readonly WorkspaceRole[]> {
  const organizationMembership = await session.query<{ role: string }>({
    text: `SELECT "role" FROM "organization_memberships"
      WHERE "organization_id" = $1 AND "user_id" = $2
      FOR SHARE`,
    values: [organizationId, actorId]
  });
  const organizationRole = organizationMembership[0]?.role;
  if (!organizationRole) return [];
  const organizationAdministrator = organizationRole === "owner" || organizationRole === "admin";
  const workspaceMembership = await session.query<{ role: string }>({
    text: `SELECT "role" FROM "workspace_memberships"
      WHERE "organization_id" = $1 AND "workspace_id" = $2 AND "user_id" = $3
      FOR SHARE`,
    values: [organizationId, workspaceId, actorId]
  });
  const workspaceAdministrator = workspaceMembership[0]?.role === "admin";
  return requestedRoles.filter(role =>
    organizationAdministrator || (workspaceAdministrator && role !== "admin")
  );
}

export function createPostgresWorkspaceMembershipRepository(
  persistence: PersistencePort,
  outboxForSession: TransactionalOutboxFactory
): WorkspaceMembershipRepositoryPort {
  return {
    async changeRole(input) {
      if (!input.allowedRoles.includes(input.expectedRole) ||
        !input.allowedRoles.includes(input.nextRole) ||
        input.expectedRole === input.nextRole) return success("not-found-or-changed");
      const transaction = await persistence.transaction(async (session) => {
        // Keep Organization -> Workspace -> membership lock ordering consistent
        // with tenant deletion and invitation lifecycle operations.
        if (!await lockWorkspaceScope(session, input.workspaceId, input.organizationId)) {
          return "not-found-or-changed" as const;
        }
        const allowedRoles = await resolvePersistedActorRoles(
          session, input.workspaceId, input.organizationId, input.actorId, input.allowedRoles
        );
        if (!allowedRoles.length ||
          !allowedRoles.includes(input.expectedRole) ||
          !allowedRoles.includes(input.nextRole)) return "forbidden" as const;
        if (input.expectedRole === "admin") {
          const outcome = await protectLastAdmin(session, input.workspaceId, input.organizationId, input.userId);
          if (outcome !== "continue") return outcome;
        }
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
            allowedRoles
          ]
        });
        const row = changed[0];
        if (!row) return "not-found-or-changed";
        const correlationId = randomUUID();
        await enqueueAuditEvent(session, roleChangedEvent(correlationId, {
          workspaceId: input.workspaceId,
          organizationId: input.organizationId,
          userId: row.user_id,
          previousRole: input.expectedRole,
          role: row.role,
          actorId: input.actorId
        }), outboxForSession);
        return "changed" as const;
      });
      return transaction.ok ? success(transaction.value) : failure(transaction.error);
    },

    async remove(input) {
      if (!input.allowedRoles.includes(input.expectedRole)) return success("not-found-or-changed");
      const transaction = await persistence.transaction(async (session) => {
        // Keep Organization -> Workspace -> membership lock ordering consistent
        // with tenant deletion and invitation lifecycle operations.
        if (!await lockWorkspaceScope(session, input.workspaceId, input.organizationId)) {
          return "not-found-or-changed" as const;
        }
        const allowedRoles = await resolvePersistedActorRoles(
          session, input.workspaceId, input.organizationId, input.actorId, input.allowedRoles
        );
        if (!allowedRoles.length || !allowedRoles.includes(input.expectedRole)) return "forbidden" as const;
        if (input.expectedRole === "admin") {
          const outcome = await protectLastAdmin(session, input.workspaceId, input.organizationId, input.userId);
          if (outcome !== "continue") return outcome;
        }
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
            allowedRoles
          ]
        });
        const row = removed[0];
        if (!row) return "not-found-or-changed";
        await enqueueAuditEvent(session, removedEvent(randomUUID(), {
          workspaceId: input.workspaceId,
          organizationId: input.organizationId,
          userId: row.user_id,
          previousRole: row.role,
          actorId: input.actorId
        }), outboxForSession);
        return "changed" as const;
      });
      return transaction.ok ? success(transaction.value) : failure(transaction.error);
    }
  };
}

async function protectLastAdmin(
  session: PersistenceSession,
  workspaceId: string,
  organizationId: string,
  userId: string
): Promise<"continue" | "last-admin" | "not-found-or-changed"> {
  const workspace = await session.query<WorkspaceRow>({
    text: `SELECT "id" FROM "workspaces"
      WHERE "id" = $1 AND "organization_id" = $2
      FOR UPDATE`,
    values: [workspaceId, organizationId]
  });
  if (workspace.length !== 1) return "not-found-or-changed";
  const target = await session.query<MembershipRow>({
    text: `SELECT "user_id", "role" FROM "workspace_memberships"
      WHERE "workspace_id" = $1 AND "organization_id" = $2 AND "user_id" = $3
      LIMIT 1`,
    values: [workspaceId, organizationId, userId]
  });
  if (target[0]?.role !== "admin") return "not-found-or-changed";
  const otherAdmins = await session.query<MembershipRow>({
    text: `SELECT "user_id", "role" FROM "workspace_memberships"
      WHERE "workspace_id" = $1 AND "organization_id" = $2
        AND "role" = 'admin' AND "user_id" <> $3
      LIMIT 1`,
    values: [workspaceId, organizationId, userId]
  });
  return otherAdmins.length === 0 ? "last-admin" : "continue";
}
