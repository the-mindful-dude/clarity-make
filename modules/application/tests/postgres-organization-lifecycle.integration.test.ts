import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import express from "express";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createDatabaseClient } from "@neuron/db/server";
import { success } from "@repo/core/client";
import type { PersistencePort } from "@repo/core/client";
import { createPostgresPersistenceAdapter } from "@repo/core/server";
import type { AuthenticationPort } from "@repo/authentication/client";
import type { WorkspaceAccessPort } from "@repo/workspace/client";
import { createApiApplication } from "../src/api.js";
import { createOrganizationRouter } from "../../../apps/api/src/routes/organization.route.js";

const databaseUrl = process.env.DATABASE_URL;
const describeWithDatabase = databaseUrl ? describe : describe.skip;

describeWithDatabase("PostgreSQL Organization lifecycle", () => {
  const client = databaseUrl ? createDatabaseClient(databaseUrl) : undefined;
  const persistence: PersistencePort | undefined = client
    ? createPostgresPersistenceAdapter(client)
    : undefined;
  const userId = randomUUID();
  const otherOwnerId = randomUUID();
  const otherOrganizationId = randomUUID();
  const directoryUserIds = [randomUUID(), randomUUID(), randomUUID()] as const;
  let authenticatedActorId = userId;
  const correlationId = `organization-lifecycle-${randomUUID()}`;
  const authenticationInput = {
    credentials: { accessToken: "integration-access-token" },
    context: { correlationId }
  };
  const authentication: AuthenticationPort = {
    authenticate: vi.fn(async () => success({ actorId: authenticatedActorId, correlationId }))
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
      'INSERT INTO "auth"."users" ("id", "email", "email_confirmed_at", "raw_user_meta_data") VALUES ($1, $2, now(), $3), ($4, $5, now(), $6)',
      [userId, `owner-${userId}@example.com`, {}, otherOwnerId, `owner-${otherOwnerId}@example.com`, {}]
    );
    application = await createApiApplication({ authentication, workspaceAccess, persistence: persistence! });
  });

  afterAll(async () => {
    try {
      if (persistence) {
        await query('DELETE FROM "invitation_delivery_intents" WHERE "tenant_id" = $1', [otherOrganizationId]);
        await query('DELETE FROM "organizations" WHERE "id" = $1', [otherOrganizationId]);
        if (organizationId) {
          await query('DELETE FROM "invitation_delivery_intents" WHERE "tenant_id" = $1', [organizationId]);
          await query('DELETE FROM "organization_invitations" WHERE "organization_id" = $1', [organizationId]);
          await query('DELETE FROM "workspace_invitations" WHERE "organization_id" = $1', [organizationId]);
          await query('DELETE FROM "workspaces" WHERE "organization_id" = $1', [organizationId]);
          await query('DELETE FROM "organizations" WHERE "id" = $1', [organizationId]);
        }
        await query('DELETE FROM "event_log" WHERE "correlation_id" = $1', [correlationId]);
        await query('DELETE FROM "event_outbox" WHERE "correlation_id" = $1', [correlationId]);
        for (const cleanupUserId of [userId, otherOwnerId, ...directoryUserIds]) {
          await query('DELETE FROM "auth"."users" WHERE "id" = $1', [cleanupUserId]);
        }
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
  it("executes secure member and invitation filters with real PostgreSQL keyset pagination", async () => {
    const created = await application!.createOrganization({
      authentication: authenticationInput,
      name: `Directory ${userId.slice(0, 8)}`
    });
    expect(created.ok).toBe(true);
    if (!created.ok) throw new Error(created.error.message);
    organizationId = created.value.id;

    const directoryProfiles = [
      { id: directoryUserIds[0], email: "verified-alice@example.com", confirmedAt: new Date("2026-12-01T00:00:00.000Z"), metadata: { full_name: "Alice Example" } },
      { id: directoryUserIds[1], email: "verified-bob@example.com", confirmedAt: new Date("2026-12-01T00:00:00.000Z"), metadata: { full_name: "Bob Example" } },
      { id: directoryUserIds[2], email: "unverified-charlie@example.com", confirmedAt: null, metadata: { full_name: "Charlie Example" } }
    ];
    for (const profile of directoryProfiles) {
      await query(
        'INSERT INTO "auth"."users" ("id", "email", "email_confirmed_at", "raw_user_meta_data") VALUES ($1, $2, $3, $4)',
        [profile.id, profile.email, profile.confirmedAt, profile.metadata]
      );
    }
    await query(
      'INSERT INTO "organization_memberships" ("organization_id", "user_id", "role", "created_at") VALUES ($1, $2, \'member\', $3), ($1, $4, \'member\', $5), ($1, $6, \'member\', $7)',
      [
        organizationId,
        directoryUserIds[0], new Date("2026-12-02T00:00:00.000Z"),
        directoryUserIds[1], new Date("2026-12-03T00:00:00.000Z"),
        directoryUserIds[2], new Date("2026-12-04T00:00:00.000Z")
      ]
    );
    await query(
      'INSERT INTO "organization_invitations" ("id", "organization_id", "normalized_email", "role", "token_hash", "status", "invited_by", "expires_at", "created_at") VALUES ($1, $2, $3, \'member\', $4, \'pending\', $5, $6, $7), ($8, $2, $9, \'admin\', $10, \'pending\', $5, $6, $7)',
      [
        randomUUID(), organizationId, "pending-member@example.com", randomBytes(32).toString("hex"), userId,
        new Date("2027-01-01T00:00:00.000Z"), new Date("2026-12-05T00:00:00.000Z"),
        randomUUID(), "pending-admin@example.com", randomBytes(32).toString("hex")
      ]
    );

    const ownerDirectory = await application!.getOrganizationDirectory({
      authentication: authenticationInput, organizationId,
      memberSearch: "verified-alice@example.com", memberRole: "member",
      invitationSearch: "pending-member@example.com", invitationRole: "member"
    });
    expect(ownerDirectory).toMatchObject({
      ok: true,
      value: {
        members: [{ userId: directoryUserIds[0], role: "member", displayName: "Alice Example", email: "verified-alice@example.com" }],
        pendingInvitations: [{ email: "pending-member@example.com", role: "member" }]
      }
    });

    const unverifiedEmailSearch = await application!.getOrganizationDirectory({
      authentication: authenticationInput, organizationId,
      memberSearch: "unverified-charlie@example.com", memberRole: "member"
    });
    expect(unverifiedEmailSearch).toMatchObject({ ok: true, value: { members: [] } });
    const unverifiedNameSearch = await application!.getOrganizationDirectory({
      authentication: authenticationInput, organizationId,
      memberSearch: "Charlie", memberRole: "member"
    });
    expect(unverifiedNameSearch).toMatchObject({
      ok: true, value: { members: [{ userId: directoryUserIds[2], displayName: "Charlie Example" }] }
    });

    const firstPage = await application!.getOrganizationDirectory({
      authentication: authenticationInput, organizationId,
      memberSearch: "Example", memberRole: "member", limit: 1
    });
    expect(firstPage).toMatchObject({ ok: true, value: { members: [{ userId: directoryUserIds[0] }] } });
    if (!firstPage.ok || !firstPage.value.membersNextCursor) throw new Error("Expected a next member cursor");
    await expect(application!.getOrganizationDirectory({
      authentication: authenticationInput, organizationId,
      memberSearch: "Alice", memberRole: "member", limit: 1,
      memberCursor: firstPage.value.membersNextCursor
    })).resolves.toMatchObject({ ok: false, error: { code: "INVALID_ORGANIZATION_DIRECTORY_PAGE" } });
    const secondPage = await application!.getOrganizationDirectory({
      authentication: authenticationInput, organizationId,
      memberSearch: "Example", memberRole: "member", limit: 1,
      memberCursor: firstPage.value.membersNextCursor
    });
    expect(secondPage).toMatchObject({ ok: true, value: { members: [{ userId: directoryUserIds[1] }] } });
    if (!secondPage.ok || !secondPage.value.membersNextCursor) throw new Error("Expected a second next member cursor");
    const thirdPage = await application!.getOrganizationDirectory({
      authentication: authenticationInput, organizationId,
      memberSearch: "Example", memberRole: "member", limit: 1,
      memberCursor: secondPage.value.membersNextCursor
    });
    expect(thirdPage).toMatchObject({ ok: true, value: { members: [{ userId: directoryUserIds[2] }], membersNextCursor: null } });
    const firstInvitationPage = await application!.getOrganizationDirectory({
      authentication: authenticationInput, organizationId,
      invitationSearch: "pending-", limit: 1
    });
    expect(firstInvitationPage).toMatchObject({
      ok: true, value: { pendingInvitations: [{ email: expect.stringContaining("pending-") }], invitationsNextCursor: expect.any(String) }
    });
    if (!firstInvitationPage.ok || !firstInvitationPage.value.invitationsNextCursor) {
      throw new Error("Expected a next invitation cursor");
    }
    await expect(application!.getOrganizationDirectory({
      authentication: authenticationInput, organizationId,
      invitationSearch: "pending-member", limit: 1,
      invitationCursor: firstInvitationPage.value.invitationsNextCursor
    })).resolves.toMatchObject({ ok: false, error: { code: "INVALID_ORGANIZATION_DIRECTORY_PAGE" } });
    const secondInvitationPage = await application!.getOrganizationDirectory({
      authentication: authenticationInput, organizationId,
      invitationSearch: "pending-", limit: 1,
      invitationCursor: firstInvitationPage.value.invitationsNextCursor
    });
    expect(secondInvitationPage).toMatchObject({
      ok: true, value: { pendingInvitations: [{ email: expect.stringContaining("pending-") }], invitationsNextCursor: null }
    });


    authenticatedActorId = directoryUserIds[0];
    const memberDirectory = await application!.getOrganizationDirectory({
      authentication: authenticationInput, organizationId,
      memberSearch: "verified-bob@example.com", memberRole: "member",
      invitationSearch: "pending-member@example.com", invitationRole: "member"
    });
    expect(memberDirectory).toMatchObject({ ok: true, value: { members: [], pendingInvitations: [], invitationsNextCursor: null } });
    const memberNameDirectory = await application!.getOrganizationDirectory({
      authentication: authenticationInput, organizationId, memberSearch: "Bob", memberRole: "member"
    });
    expect(memberNameDirectory).toMatchObject({
      ok: true, value: { members: [{ userId: directoryUserIds[1], displayName: "Bob Example" }] }
    });
    if (!memberNameDirectory.ok) throw new Error("Expected member directory result");
    expect(memberNameDirectory.value.members.every(member => !("email" in member))).toBe(true);
    authenticatedActorId = userId;
  });

  it("isolates Organization administration across tenants through the PostgreSQL application boundary", async () => {
    if (!organizationId) throw new Error("Expected the primary Organization from the directory integration case");
    const setup = await persistence!.transaction(async session => {
      await session.query({
        text: 'INSERT INTO "organizations" ("id", "name", "created_by") VALUES ($1, $2, $3)',
        values: [otherOrganizationId, `Isolated ${otherOrganizationId.slice(0, 8)}`, otherOwnerId]
      });
      await session.query({
        text: 'INSERT INTO "organization_memberships" ("organization_id", "user_id", "role") VALUES ($1, $2, \'owner\')',
        values: [otherOrganizationId, otherOwnerId]
      });
    });
    expect(setup.ok).toBe(true);

    const listed = await application!.listOrganizations(authenticationInput);
    expect(listed).toMatchObject({ ok: true, value: expect.arrayContaining([expect.objectContaining({ id: organizationId })]) });
    if (listed.ok) expect(listed.value.some(item => item.id === otherOrganizationId)).toBe(false);

    await expect(application!.getOrganizationDirectory({
      authentication: authenticationInput, organizationId: otherOrganizationId
    })).resolves.toMatchObject({ ok: false, error: { code: "ORGANIZATION_ACCESS_DENIED" } });
    await expect(application!.updateOrganizationMetadata({
      authentication: authenticationInput, organizationId: otherOrganizationId,
      name: "Unauthorized rename", expectedUpdatedAt: "2026-12-20T12:00:00.000Z"
    })).resolves.toMatchObject({ ok: false, error: { code: "ORGANIZATION_ACCESS_DENIED" } });
    await expect(application!.createOrganizationInvitation({
      authentication: authenticationInput, organizationId: otherOrganizationId,
      email: "attacker@example.com", role: "member"
    })).resolves.toMatchObject({ ok: false, error: { code: "ORGANIZATION_ACCESS_DENIED" } });
    await expect(application!.changeOrganizationMemberRole({
      authentication: authenticationInput, organizationId: otherOrganizationId,
      userId: otherOwnerId, currentRole: "owner", nextRole: "admin"
    })).resolves.toMatchObject({ ok: false, error: { code: "ORGANIZATION_ACCESS_DENIED" } });
    await expect(application!.removeOrganizationMember({
      authentication: authenticationInput, organizationId: otherOrganizationId,
      userId: otherOwnerId, targetRole: "owner"
    })).resolves.toMatchObject({ ok: false, error: { code: "ORGANIZATION_ACCESS_DENIED" } });
    await expect(application!.transferOrganizationOwnership({
      authentication: authenticationInput, organizationId: otherOrganizationId,
      nextOwnerId: userId
    })).resolves.toMatchObject({ ok: false, error: { code: "ORGANIZATION_ACCESS_DENIED" } });
    await expect(application!.deleteOrganization({
      authentication: authenticationInput, organizationId: otherOrganizationId
    })).resolves.toMatchObject({ ok: false, error: { code: "ORGANIZATION_ACCESS_DENIED" } });

    const persistedOrganization = await query<{ name: string }>(
      'SELECT "name" FROM "organizations" WHERE "id" = $1', [otherOrganizationId]
    );
    const persistedOwner = await query<{ user_id: string; role: string }>(
      'SELECT "user_id", "role" FROM "organization_memberships" WHERE "organization_id" = $1',
      [otherOrganizationId]
    );
    const invitations = await query<{ id: string }>(
      'SELECT "id" FROM "organization_invitations" WHERE "organization_id" = $1',
      [otherOrganizationId]
    );
    expect(persistedOrganization).toEqual([{ name: `Isolated ${otherOrganizationId.slice(0, 8)}` }]);
    expect(persistedOwner).toEqual([{ user_id: otherOwnerId, role: "owner" }]);
    expect(invitations).toEqual([]);

    // Exercise the real Express transport over the same PostgreSQL-backed application.
    // This catches route/auth/HTTP mapping regressions that direct facade tests cannot.
    const httpApp = express();
    httpApp.use(express.json());
    httpApp.use("/api/v1/organizations", createOrganizationRouter(application!));
    const server = httpApp.listen(0);
    await once(server, "listening");
    try {
      const address = server.address() as AddressInfo;
      const baseUrl = `http://127.0.0.1:${address.port}/api/v1/organizations`;
      const ownerHeaders = { authorization: "Bearer integration-access-token" };

      const ownDirectory = await fetch(`${baseUrl}/${organizationId}`, { headers: ownerHeaders });
      expect(ownDirectory.status).toBe(200);
      expect(await ownDirectory.json()).toMatchObject({
        data: { members: expect.arrayContaining([expect.objectContaining({ userId, role: "owner" })]) }
      });

      const crossTenantDirectory = await fetch(`${baseUrl}/${otherOrganizationId}`, { headers: ownerHeaders });
      expect(crossTenantDirectory.status).toBe(403);
      expect(await crossTenantDirectory.json()).toMatchObject({
        error: { code: "ORGANIZATION_ACCESS_DENIED" }
      });

      const crossTenantRename = await fetch(`${baseUrl}/${otherOrganizationId}`, {
        method: "PATCH",
        headers: { ...ownerHeaders, "content-type": "application/json" },
        body: JSON.stringify({
          name: "HTTP unauthorized rename",
          expectedUpdatedAt: "2026-12-20T12:00:00.000Z"
        })
      });
      expect(crossTenantRename.status).toBe(403);
      expect(await crossTenantRename.json()).toMatchObject({
        error: { code: "ORGANIZATION_ACCESS_DENIED" }
      });

      const missingCredentials = await fetch(`${baseUrl}/${organizationId}`);
      expect(missingCredentials.status).toBe(401);
      expect(await missingCredentials.json()).toMatchObject({
        error: { code: "AUTH_CREDENTIALS_MISSING" }
      });
    } finally {
      server.close();
      await once(server, "close");
    }

    const organizationAfterHttpAttempts = await query<{ name: string }>(
      'SELECT "name" FROM "organizations" WHERE "id" = $1',
      [otherOrganizationId]
    );
    expect(organizationAfterHttpAttempts).toEqual([{ name: `Isolated ${otherOrganizationId.slice(0, 8)}` }]);
  });

});
