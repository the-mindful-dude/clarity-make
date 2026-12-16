import { failure, success } from "@repo/core/client";
import type { PersistencePort } from "@repo/core/client";
import type {
  WorkspaceInvitationAcceptance,
  WorkspaceInvitationCreateInput,
  WorkspaceInvitationRepositoryPort
} from "./contracts.js";

interface IdRow extends Record<string, unknown> { id: string; }
interface InvitationRow extends Record<string, unknown> {
  id: string;
  workspace_id: string;
  organization_id: string;
  normalized_email: string;
  role: "admin" | "editor" | "viewer";
  status: string;
  is_unexpired: boolean;
}

export function createPostgresWorkspaceInvitationRepository(
  persistence: PersistencePort
): WorkspaceInvitationRepositoryPort {
  return {
    async createOrReplacePending(input: WorkspaceInvitationCreateInput) {
      const transaction = await persistence.transaction(async (session) => {
        // Serialize replacements for this Workspace/email pair before relying on
        // the partial unique index. Concurrent issuers cannot race into a 23505.
        await session.query({
          text: `SELECT pg_advisory_xact_lock(hashtextextended($1 || ':' || $2, 0))`,
          values: [input.workspaceId, input.normalizedEmail]
        });
        await session.query({
          text: `UPDATE "workspace_invitations"
            SET "status" = 'revoked', "revoked_at" = clock_timestamp()
            WHERE "workspace_id" = $1
              AND "normalized_email" = $2
              AND "status" = 'pending'`,
          values: [input.workspaceId, input.normalizedEmail]
        });
        const inserted = await session.query<IdRow>({
          text: `INSERT INTO "workspace_invitations" (
              "workspace_id", "organization_id", "normalized_email", "role",
              "token_hash", "status", "invited_by", "expires_at", "created_at"
            ) VALUES ($1, $2, $3, $4, $5, 'pending', $6, $7, $8)
            RETURNING "id"`,
          values: [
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
        if (!row || typeof row.id !== "string") throw new Error("Workspace invitation insert returned no identity");
        return { id: row.id };
      });
      return transaction.ok ? success(transaction.value) : failure(transaction.error);
    },

    async acceptPending(input) {
      const transaction = await persistence.transaction(async (session): Promise<WorkspaceInvitationAcceptance> => {
        const rows = await session.query<InvitationRow>({
          text: `SELECT
              "id", "workspace_id", "organization_id", "normalized_email",
              "role", "status", ("expires_at" > clock_timestamp()) AS "is_unexpired"
            FROM "workspace_invitations"
            WHERE "token_hash" = $1
            FOR UPDATE`,
          values: [input.tokenHash]
        });
        const invitation = rows[0];
        if (!invitation || invitation.status !== "pending" ||
          invitation.normalized_email !== input.normalizedEmail) return { kind: "invalid" };

        if (!invitation.is_unexpired) {
          await session.query({
            text: `UPDATE "workspace_invitations"
              SET "status" = 'expired'
              WHERE "id" = $1 AND "status" = 'pending'`,
            values: [invitation.id]
          });
          return { kind: "expired" };
        }

        // Workspace membership is constrained to an Organization membership.
        // A verified Workspace invite therefore creates the minimum Organization
        // Member record in this same transaction when one does not yet exist.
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
          return { kind: "already-member" };
        }

        const accepted = await session.query<IdRow>({
          text: `UPDATE "workspace_invitations"
            SET "status" = 'accepted', "accepted_by" = $2, "accepted_at" = clock_timestamp()
            WHERE "id" = $1 AND "status" = 'pending'
            RETURNING "id"`,
          values: [invitation.id, input.userId]
        });
        if (accepted.length !== 1) throw new Error("Workspace invitation could not be marked accepted");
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
      const result = await persistence.query<IdRow>({
        text: `UPDATE "workspace_invitations"
          SET "status" = 'revoked', "revoked_at" = clock_timestamp()
          WHERE "id" = $1
            AND "workspace_id" = $2
            AND "status" = 'pending'
            AND "role" = ANY($3::text[])
          RETURNING "id"`,
        values: [input.invitationId, input.workspaceId, input.allowedRoles]
      });
      if (!result.ok) return failure(result.error);
      return success(result.value.length === 1);
    }
  };
}
