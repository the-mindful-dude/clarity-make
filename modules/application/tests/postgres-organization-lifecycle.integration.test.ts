import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createDatabaseClient } from "@neuron/db/server";
import { success } from "@repo/core/client";
import type { PersistencePort } from "@repo/core/client";
import { createPostgresPersistenceAdapter } from "@repo/core/server";
import type { AuthenticationPort } from "@repo/authentication/client";
import type { WorkspaceAccessPort } from "@repo/workspace/client";
import { createApiApplication } from "../src/api.js";

const databaseUrl = process.env.DATABASE_URL;
const describeWithDatabase = databaseUrl ? describe : describe.skip;

describeWithDatabase("PostgreSQL Organization lifecycle", () => {
  const client = databaseUrl ? createDatabaseClient(databaseUrl) : undefined;
  const persistence: PersistencePort | undefined = client
    ? createPostgresPersistenceAdapter(client)
    : undefined;
  const userId = randomUUID();
  const correlationId = `organization-lifecycle-${randomUUID()}`;
  const authenticationInput = {
    credentials: { accessToken: "integration-access-token" },
    context: { correlationId }
  };
  const authentication: AuthenticationPort = {
    authenticate: vi.fn(async () => success({ actorId: userId, correlationId }))
  };
  const workspaceAccess: WorkspaceAccessPort = {
    listAccessibleWorkspaceIds: vi.fn(async () => success([])),
    getWorkspaceAuthorizationContext: vi.fn(async () => success(null)),
    getProjectAuthorizationContext: vi.fn(async () => success(null))
  };
  let application: Awaited<ReturnType<typeof createApiApplication>> | undefined;
  let organizationId: string | undefined;

  async function query<T extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    values: readonly unknown[] = []
  ): Promise<readonly T[]> {
    const result = await persistence!.query<T>({ text, values });
    if (!result.ok) throw new Error(result.error.message);
    return result.value;
  }

  beforeAll(async () => {
    await query(
      'INSERT INTO "auth"."users" ("id", "email", "email_confirmed_at", "raw_user_meta_data") VALUES ($1, $2, now(), $3)',
      [userId, `owner-${userId}@example.com`, {}]
    );
    application = await createApiApplication({ authentication, workspaceAccess, persistence: persistence! });
  });

  afterAll(async () => {
    try {
      if (persistence) {
        if (organizationId) {
          await query('DELETE FROM "invitation_delivery_intents" WHERE "tenant_id" = $1', [organizationId]);
          await query('DELETE FROM "organization_invitations" WHERE "organization_id" = $1', [organizationId]);
          await query('DELETE FROM "workspace_invitations" WHERE "organization_id" = $1', [organizationId]);
          await query('DELETE FROM "workspaces" WHERE "organization_id" = $1', [organizationId]);
          await query('DELETE FROM "organization_memberships" WHERE "organization_id" = $1', [organizationId]);
          await query('DELETE FROM "organizations" WHERE "id" = $1', [organizationId]);
        }
        await query('DELETE FROM "event_log" WHERE "correlation_id" = $1', [correlationId]);
        await query('DELETE FROM "event_outbox" WHERE "correlation_id" = $1', [correlationId]);
        await query('DELETE FROM "auth"."users" WHERE "id" = $1', [userId]);
      }
    } finally {
      if (client) await client.end({ timeout: 5 });
    }
  });

  it("creates an Owner atomically, blocks Workspace-dependent deletion, and removes invitation dependencies before deletion", async () => {
    const created = await application!.createOrganization({
      authentication: authenticationInput,
      name: `Lifecycle ${userId.slice(0, 8)}`
    });
    expect(created.ok).toBe(true);
    if (!created.ok) throw new Error(created.error.message);
    organizationId = created.value.id;

    const memberships = await query<{ user_id: string; role: string }>(
      'SELECT "user_id", "role" FROM "organization_memberships" WHERE "organization_id" = $1',
      [organizationId]
    );
    expect(memberships).toEqual([{ user_id: userId, role: "owner" }]);

    const invitationId = randomUUID();
    await query(
      'INSERT INTO "organization_invitations" ("id", "organization_id", "normalized_email", "role", "token_hash", "status", "invited_by", "expires_at") VALUES ($1, $2, $3, \'member\', $4, \'pending\', $5, now() + interval \'1 day\')',
      [invitationId, organizationId, `invite-${userId}@example.com`, randomBytes(32).toString("hex"), userId]
    );
    await query(
      'INSERT INTO "invitation_delivery_intents" ("tenant_id", "resource_type", "resource_id", "expires_at", "encrypted_payload") VALUES ($1, \'organization\', $2, now() + interval \'1 day\', $3::jsonb)',
      [organizationId, invitationId, JSON.stringify({
        formatVersion: 1, algorithm: "AES-256-GCM", keyId: "integration-key",
        nonce: "AAAAAAAAAAAAAAAA", authenticationTag: "AAAAAAAAAAAAAAAAAAAAAA", ciphertext: "encrypted-invitation-secret"
      })]
    );
    const workspaceId = randomUUID();
    await query(
      'INSERT INTO "workspaces" ("id", "organization_id", "name", "user_id") VALUES ($1, $2, $3, $4)',
      [workspaceId, organizationId, "Lifecycle dependency", userId]
    );

    await expect(application!.deleteOrganization({
      authentication: authenticationInput,
      organizationId
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "ORGANIZATION_HAS_WORKSPACES" }
    });
    expect(await query('SELECT "id" FROM "organizations" WHERE "id" = $1', [organizationId])).toHaveLength(1);

    await query('DELETE FROM "workspaces" WHERE "id" = $1', [workspaceId]);
    await expect(application!.deleteOrganization({
      authentication: authenticationInput,
      organizationId
    })).resolves.toMatchObject({ ok: true, value: undefined });

    expect(await query('SELECT "id" FROM "organizations" WHERE "id" = $1', [organizationId])).toEqual([]);
    expect(await query('SELECT "id" FROM "organization_memberships" WHERE "organization_id" = $1', [organizationId])).toEqual([]);
    expect(await query('SELECT "id" FROM "organization_invitations" WHERE "organization_id" = $1', [organizationId])).toEqual([]);
    const delivery = await query<{ status: string; encrypted_payload: unknown }>(
      'SELECT "status", "encrypted_payload" FROM "invitation_delivery_intents" WHERE "tenant_id" = $1 AND "resource_id" = $2',
      [organizationId, invitationId]
    );
    expect(delivery).toEqual([{ status: "cancelled", encrypted_payload: {} }]);
    const events = await query<{ event_type: string }>(
      'SELECT "event_type" FROM "event_outbox" WHERE "correlation_id" = $1 ORDER BY "event_type"',
      [correlationId]
    );
    expect(events.map(event => event.event_type)).toEqual([
      "organization.created.v1",
      "organization.deleted.v1"
    ]);
  });
});
