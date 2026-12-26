import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabaseClient } from "@neuron/db/server";
import { createPostgresEventOutboxTransactionAdapter, createPostgresPersistenceAdapter, createPostgresInvitationDeliveryIntentRepository } from "@repo/core/server";
import type { PersistencePort, PersistenceSession, SqlStatement } from "@repo/core/client";
import { createPostgresWorkspaceInvitationRepository } from "../src/postgres-invitations.repository.js";
import { createPostgresWorkspaceMembershipRepository } from "../src/postgres-memberships.repository.js";
import { createPostgresWorkspaceAccessAdapter } from "../src/postgres-access.adapter.js";

const databaseUrl = process.env.DATABASE_URL;
const describeWithDatabase = databaseUrl ? describe : describe.skip;

describeWithDatabase("PostgreSQL Workspace tenant isolation", () => {
  const client = databaseUrl ? createDatabaseClient(databaseUrl) : undefined;
  const persistence: PersistencePort | undefined = client
    ? createPostgresPersistenceAdapter(client)
    : undefined;
  const prefix = randomUUID();
  const userA = randomUUID();
  const ownerA = randomUUID();
  const userB = randomUUID();
  const inviteeC = randomUUID();
  const ownerB = randomUUID();
  const organizationA = randomUUID();
  const organizationB = randomUUID();
  const workspaceA = randomUUID();
  const workspaceB = randomUUID();
  const projectA = randomUUID();

  async function query<T extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    values: readonly unknown[] = []
  ): Promise<readonly T[]> {
    const result = await persistence!.query<T>({ text, values });
    if (!result.ok) throw new Error(result.error.message);
    return result.value;
  }

  beforeAll(async () => {
    await query('INSERT INTO "auth"."users" ("id") VALUES ($1), ($2), ($3), ($4), ($5)', [
      userA, ownerA, userB, ownerB, inviteeC
    ]);
    const organizationSetup = await persistence!.transaction(async session => {
      await session.query({
        text: 'INSERT INTO "organizations" ("id", "name", "created_by") VALUES ($1, $2, $3), ($4, $5, $6)',
        values: [organizationA, prefix + "-organization-a", ownerA, organizationB, prefix + "-organization-b", ownerB]
      });
      await session.query({
        text: 'INSERT INTO "organization_memberships" ("organization_id", "user_id", "role") VALUES ($1, $2, $3), ($1, $4, $5), ($6, $7, $8), ($6, $9, $10)',
        values: [organizationA, ownerA, "owner", userA, "member", organizationB, ownerB, "owner", userB, "member"]
      });
      return true;
    });
    if (!organizationSetup.ok) throw new Error(organizationSetup.error.message);
    await query(
      'INSERT INTO "workspaces" ("id", "organization_id", "name", "user_id") VALUES ($1, $2, $3, $4), ($5, $6, $7, $8)',
      [workspaceA, organizationA, prefix + "-workspace-a", ownerA, workspaceB, organizationB, prefix + "-workspace-b", ownerB]
    );
    await query(
      'INSERT INTO "workspace_memberships" ("workspace_id", "organization_id", "user_id", "role") VALUES ($1, $2, $3, $4)',
      [workspaceA, organizationA, userA, "editor"]
    );
    await query(
      'INSERT INTO "workflows" ("id", "user_id", "workspace_id", "name") VALUES ($1, $2, $3, $4)',
      [projectA, userA, workspaceA, prefix + "-project-a"]
    );
  });

  afterAll(async () => {
    try {
      if (persistence) {
        await persistence.query({ text: 'DELETE FROM "invitation_delivery_intents" WHERE "tenant_id" = ANY($1::uuid[])', values: [[organizationA, organizationB]] });
        await persistence.query({
          text: 'DELETE FROM "event_outbox" WHERE "id" IN (SELECT "event_id" FROM "event_log" WHERE "payload"->>$2 = ANY($1::text[]))',
          values: [[workspaceA, workspaceB], "workspaceId"]
        });
        await persistence.query({
          text: 'DELETE FROM "event_log" WHERE "payload"->>$2 = ANY($1::text[])',
          values: [[workspaceA, workspaceB], "workspaceId"]
        });
        await persistence.query({
          text: 'DELETE FROM "workspace_invitations" WHERE "workspace_id" = ANY($1::uuid[])',
          values: [[workspaceA, workspaceB]]
        });
        await persistence.query({
          text: 'DELETE FROM "workflows" WHERE "id" = $1',
          values: [projectA]
        });
        await persistence.query({
          text: 'DELETE FROM "workspaces" WHERE "id" = ANY($1::uuid[])',
          values: [[workspaceA, workspaceB]]
        });
        await persistence.query({
          text: 'DELETE FROM "organizations" WHERE "id" = ANY($1::uuid[])',
          values: [[organizationA, organizationB]]
        });
        await persistence.query({
          text: 'DELETE FROM "auth"."users" WHERE "id" = ANY($1::uuid[])',
          values: [[userA, ownerA, userB, ownerB, inviteeC]]
        });
      }
    } finally {
      if (client) await client.end({ timeout: 5 });
    }
  });

  it("creates encrypted Workspace delivery intents and cancels replaced invitations transactionally", async () => {
    const delivery = createPostgresInvitationDeliveryIntentRepository(persistence!);
    const repository = createPostgresWorkspaceInvitationRepository(persistence!, createPostgresEventOutboxTransactionAdapter, delivery);
    const email = prefix + "-workspace-delivery@example.com";
    const envelope = { formatVersion: 1 as const, algorithm: "AES-256-GCM", keyId: "integration-key", nonce: "AAAAAAAAAAAAAAAA", authenticationTag: "AAAAAAAAAAAAAAAAAAAAAA", ciphertext: "encrypted-recipient-and-token" };
    const firstId = randomUUID();
    const secondId = randomUUID();
    const input = { correlationId: "workspace-invitation-integration-request", workspaceId: workspaceA, organizationId: organizationA, normalizedEmail: email, role: "editor" as const, tokenHash: randomUUID().replaceAll("-", "").padEnd(64, "0"), invitedBy: ownerA, createdAt: new Date(), expiresAt: new Date(Date.now() + 60_000), deliveryEnvelope: envelope };
    const first = await repository.createOrReplacePending({ ...input, id: firstId });
    expect(first).toEqual({ ok: true, value: { id: firstId } });
    const second = await repository.createOrReplacePending({ ...input, id: secondId, tokenHash: randomUUID().replaceAll("-", "").padEnd(64, "0") });
    expect(second).toEqual({ ok: true, value: { id: secondId } });
    const intents = await query<{ resource_id: string; status: string; encrypted_payload: unknown }>(
      'SELECT "resource_id", "status", "encrypted_payload" FROM "invitation_delivery_intents" WHERE "tenant_id" = $1 AND "resource_id" = ANY($2::uuid[])',
      [organizationA, [firstId, secondId]]
    );
    expect(intents).toHaveLength(2);
    expect(intents.find(row => row.resource_id === firstId)?.status).toBe("cancelled");
    expect(intents.find(row => row.resource_id === secondId)?.status).toBe("pending");
    expect(JSON.stringify(intents.map(row => row.encrypted_payload))).not.toContain(email);
    const audit = await query<{ correlation_id: string; payload: Record<string, unknown> }>(
      'SELECT "correlation_id", "payload" FROM "event_log" WHERE "payload"->>$2 = ANY($1::text[]) ORDER BY "recorded_sequence"',
      [[firstId, secondId], "invitationId"]
    );
    expect(audit).toHaveLength(3);
    expect(audit.every(event => event.correlation_id === input.correlationId)).toBe(true);
    expect(audit.map(event => event.payload.reason)).toEqual(["issued", "replaced", "issued"]);
  });
  it("resolves Project authorization only through the owning Workspace and Organization", async () => {
    const access = createPostgresWorkspaceAccessAdapter(persistence!);

    await expect(access.getProjectAuthorizationContext({
      projectId: projectA,
      actorId: userA
    })).resolves.toMatchObject({
      ok: true,
      value: {
        organizationMember: true,
        organizationAdministrator: false,
        role: "editor"
      }
    });

    await expect(access.getProjectAuthorizationContext({
      projectId: projectA,
      actorId: ownerA
    })).resolves.toMatchObject({
      ok: true,
      value: {
        organizationMember: true,
        organizationAdministrator: true,
        role: null
      }
    });

    await expect(access.getProjectAuthorizationContext({
      projectId: projectA,
      actorId: userB
    })).resolves.toMatchObject({
      ok: true,
      value: {
        organizationMember: false,
        organizationAdministrator: false,
        role: null
      }
    });
  });

  it("rejects a Workspace membership when the user belongs only to another Organization", async () => {
    const result = await persistence!.query({
      text: 'INSERT INTO "workspace_memberships" ("workspace_id", "organization_id", "user_id", "role") VALUES ($1, $2, $3, $4)',
      values: [workspaceA, organizationA, userB, "viewer"]
    });
    expect(result.ok).toBe(false);
  });

  it("rejects a Workspace and Organization pair that does not match the persisted Workspace", async () => {
    const result = await persistence!.query({
      text: 'INSERT INTO "workspace_memberships" ("workspace_id", "organization_id", "user_id", "role") VALUES ($1, $2, $3, $4)',
      values: [workspaceA, organizationB, userB, "viewer"]
    });
    expect(result.ok).toBe(false);
  });

  it("does not change a membership when the supplied Organization scope is wrong", async () => {
    const memberships = createPostgresWorkspaceMembershipRepository(persistence!, createPostgresEventOutboxTransactionAdapter);
    await expect(memberships.changeRole({
      correlationId: "workspace-membership-request",
      workspaceId: workspaceA,
      organizationId: organizationB,
      userId: userA,
      actorId: ownerA,
      expectedRole: "editor",
      nextRole: "viewer",
      allowedRoles: ["admin", "editor", "viewer"]
    })).resolves.toMatchObject({ ok: true, value: "not-found-or-changed" });

    const rows = await query<{ role: string }>(
      'SELECT "role" FROM "workspace_memberships" WHERE "workspace_id" = $1 AND "user_id" = $2',
      [workspaceA, userA]
    );
    expect(rows).toEqual([{ role: "editor" }]);
  });

  it("writes role-change and membership-removal audit events in the same PostgreSQL transactions", async () => {
    const memberships = createPostgresWorkspaceMembershipRepository(persistence!, createPostgresEventOutboxTransactionAdapter);
    await expect(memberships.changeRole({
      correlationId: "workspace-membership-request",
      workspaceId: workspaceA,
      organizationId: organizationA,
      userId: userA,
      actorId: ownerA,
      expectedRole: "editor",
      nextRole: "viewer",
      allowedRoles: ["admin", "editor", "viewer"]
    })).resolves.toMatchObject({ ok: true, value: "changed" });
    await expect(memberships.remove({
      correlationId: "workspace-membership-request",
      workspaceId: workspaceA,
      organizationId: organizationA,
      userId: userA,
      actorId: ownerA,
      expectedRole: "viewer",
      allowedRoles: ["admin", "editor", "viewer"]
    })).resolves.toMatchObject({ ok: true, value: "changed" });

    const events = await query<{ event_type: string; correlation_id: string; payload: Record<string, unknown> }>(
      'SELECT "event_type", "correlation_id", "payload" FROM "event_log" WHERE "payload" @> $1::jsonb ORDER BY "recorded_sequence"',
      [{ workspaceId: workspaceA, userId: userA }]
    );
    expect(events.map(event => event.event_type)).toEqual([
      "workspace.membership-role-changed.v1",
      "workspace.membership-removed.v1"
    ]);
    expect(events.map(event => event.correlation_id)).toEqual([
      "workspace-membership-request",
      "workspace-membership-request"
    ]);
    expect(events[0]?.payload).toMatchObject({
      previousRole: "editor",
      role: "viewer",
      actorId: ownerA
    });
    expect(events[1]?.payload).toMatchObject({
      previousRole: "viewer",
      actorId: ownerA
    });
  });

  it("rejects a Workspace invitation whose Organization does not own that Workspace", async () => {
    const invitations = createPostgresWorkspaceInvitationRepository(persistence!, createPostgresEventOutboxTransactionAdapter);
    const result = await invitations.createOrReplacePending({
      correlationId: "workspace-invitation-integration-request",
            id: randomUUID(),
workspaceId: workspaceA,
      organizationId: organizationB,
      normalizedEmail: prefix + "@example.com",
      role: "viewer",
      tokenHash: "a".repeat(64),
      invitedBy: ownerB,
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000)
    });
    expect(result.ok).toBe(false);
  });

  it("cannot revoke an invitation through a different Workspace scope", async () => {
    const invitations = createPostgresWorkspaceInvitationRepository(persistence!, createPostgresEventOutboxTransactionAdapter);
    const created = await invitations.createOrReplacePending({
      correlationId: "workspace-invitation-integration-request",
            id: randomUUID(),
workspaceId: workspaceB,
      organizationId: organizationB,
      normalizedEmail: prefix + "-invitee@example.com",
      role: "viewer",
      tokenHash: "b".repeat(64),
      invitedBy: ownerB,
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000)
    });
    expect(created).toMatchObject({ ok: true });
    if (!created.ok) throw new Error("Workspace invitation fixture could not be created");

    await expect(invitations.revokePending({
      correlationId: "workspace-invitation-integration-request",
      workspaceId: workspaceA,
      invitationId: created.value.id,
      revokedBy: ownerA,
      allowedRoles: ["viewer"]
    })).resolves.toMatchObject({ ok: true, value: false });

    const rows = await query<{ status: string }>(
      'SELECT "status" FROM "workspace_invitations" WHERE "id" = $1',
      [created.value.id]
    );
    expect(rows).toEqual([{ status: "pending" }]);
    await expect(invitations.revokePending({
      correlationId: "workspace-invitation-integration-request",
      workspaceId: workspaceB,
      invitationId: created.value.id,
      revokedBy: ownerB,
      allowedRoles: ["admin", "editor", "viewer"]
    })).resolves.toMatchObject({ ok: true, value: true });
    const audit = await query<{ correlation_id: string; payload: Record<string, unknown> }>(
      'SELECT "correlation_id", "payload" FROM "event_log" WHERE "payload" @> $1::jsonb ORDER BY "recorded_sequence"',
      [{ workspaceId: workspaceB, invitationId: created.value.id }]
    );
    expect(audit).toHaveLength(2);
    expect(audit.every(event => event.correlation_id === "workspace-invitation-integration-request")).toBe(true);
    expect(audit.map(event => event.payload.reason)).toEqual(["issued", "revoked"]);
  });

  it("accepts a valid Workspace invitation with atomic Organization and Workspace membership creation", async () => {
    const invitations = createPostgresWorkspaceInvitationRepository(persistence!, createPostgresEventOutboxTransactionAdapter);
    const created = await invitations.createOrReplacePending({
      correlationId: "workspace-invitation-integration-request",
            id: randomUUID(),
workspaceId: workspaceA,
      organizationId: organizationA,
      normalizedEmail: prefix + "-accept@example.com",
      role: "editor",
      tokenHash: "c".repeat(64),
      invitedBy: ownerA,
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000)
    });
    expect(created).toMatchObject({ ok: true });
    if (!created.ok) throw new Error("Workspace invitation fixture could not be created");

    await expect(invitations.acceptPending({
      correlationId: "workspace-invitation-integration-request",
      tokenHash: "c".repeat(64),
      normalizedEmail: prefix + "-accept@example.com",
      userId: inviteeC
    })).resolves.toMatchObject({
      ok: true,
      value: {
        kind: "accepted",
        workspaceId: workspaceA,
        organizationId: organizationA,
        role: "editor"
      }
    });

    const memberships = await query<{ organization_role: string; workspace_role: string }>(
      `SELECT
          "organization_memberships"."role" AS "organization_role",
          "workspace_memberships"."role" AS "workspace_role"
        FROM "organization_memberships"
        INNER JOIN "workspace_memberships"
          ON "workspace_memberships"."organization_id" = "organization_memberships"."organization_id"
          AND "workspace_memberships"."user_id" = "organization_memberships"."user_id"
        WHERE "workspace_memberships"."workspace_id" = $1
          AND "workspace_memberships"."user_id" = $2`,
      [workspaceA, inviteeC]
    );
    expect(memberships).toEqual([{ organization_role: "member", workspace_role: "editor" }]);

    const invitation = await query<{ status: string; accepted_by: string }>(
      'SELECT "status", "accepted_by" FROM "workspace_invitations" WHERE "id" = $1',
      [created.value.id]
    );
    expect(invitation).toEqual([{ status: "accepted", accepted_by: inviteeC }]);

    const auditEvents = await query<{ event_type: string; correlation_id: string; payload: Record<string, unknown> }>(
      'SELECT "event_type", "correlation_id", "payload" FROM "event_log" WHERE "payload" @> $1::jsonb',
      [{ workspaceId: workspaceA, invitationId: created.value.id }]
    );
    expect(auditEvents.map(event => event.event_type)).toEqual(expect.arrayContaining([
      "workspace.invitation-state-changed.v1",
      "workspace.membership-created.v1"
    ]));
    expect(auditEvents).toHaveLength(3);
    expect(auditEvents.every(event => event.correlation_id === "workspace-invitation-integration-request")).toBe(true);
    expect(auditEvents.filter(event => event.event_type === "workspace.invitation-state-changed.v1")).toHaveLength(2);
    expect(auditEvents.filter(event => event.event_type === "workspace.membership-created.v1")).toHaveLength(1);

    const serializedAuditEvents = JSON.stringify(auditEvents);
    expect(serializedAuditEvents).not.toContain(prefix + "-accept@example.com");
    expect(serializedAuditEvents).not.toContain("c".repeat(64));
  });

  it("serializes invitation expiry behind Organization deletion without locking child rows first", async () => {
    const organizationId = randomUUID();
    const workspaceId = randomUUID();
    const invitationId = randomUUID();
    const invitations = createPostgresWorkspaceInvitationRepository(
      persistence!,
      createPostgresEventOutboxTransactionAdapter
    );
    const scopeSetup = await persistence!.transaction(async session => {
      await session.query({
        text: 'INSERT INTO "organizations" ("id", "name", "created_by") VALUES ($1, $2, $3)',
        values: [organizationId, prefix + "-expiry-race", ownerA]
      });
      await session.query({
        text: 'INSERT INTO "organization_memberships" ("organization_id", "user_id", "role") VALUES ($1, $2, \'owner\')',
        values: [organizationId, ownerA]
      });
      return true;
    });
    if (!scopeSetup.ok) throw new Error(scopeSetup.error.message);
    await query(
      'INSERT INTO "workspaces" ("id", "organization_id", "name", "user_id") VALUES ($1, $2, $3, $4)',
      [workspaceId, organizationId, prefix + "-expiry-race", ownerA]
    );
    const created = await invitations.createOrReplacePending({
      correlationId: "workspace-invitation-integration-request",
      id: invitationId,
      workspaceId,
      organizationId,
      normalizedEmail: prefix + "-expiry-race@example.com",
      role: "viewer",
      tokenHash: randomUUID().replaceAll("-", "").padEnd(64, "0"),
      invitedBy: ownerA,
      createdAt: new Date(Date.now() - 120_000),
      expiresAt: new Date(Date.now() - 60_000)
    });
    expect(created).toMatchObject({ ok: true, value: { id: invitationId } });

    let notifyLockAttempt!: () => void;
    let notified = false;
    const lockAttempted = new Promise<void>(resolve => { notifyLockAttempt = resolve; });
    const gatedPersistence: PersistencePort = {
      query: <T extends Record<string, unknown>>(statement: SqlStatement) =>
        persistence!.query<T>(statement),
      transaction: <T>(work: (session: PersistenceSession) => Promise<T>) =>
        persistence!.transaction(session => work({
          query: async <R extends Record<string, unknown>>(statement: SqlStatement) => {
            if (!notified &&
              statement.text.includes('FROM "organizations"') &&
              statement.text.includes("FOR KEY SHARE")) {
              notified = true;
              notifyLockAttempt();
            }
            return session.query<R>(statement);
          }
        }))
    };
    const expiryRepository = createPostgresWorkspaceInvitationRepository(
      gatedPersistence,
      createPostgresEventOutboxTransactionAdapter
    );
    let expiryResult: ReturnType<typeof expiryRepository.expirePending> | undefined;
    const deletion = await persistence!.transaction(async session => {
      await session.query({
        text: 'SELECT "id" FROM "organizations" WHERE "id" = $1 FOR UPDATE',
        values: [organizationId]
      });
      expiryResult = expiryRepository.expirePending({ limit: 10 });
      await lockAttempted;
      await session.query({
        text: 'DELETE FROM "workspace_invitations" WHERE "id" = $1',
        values: [invitationId]
      });
      await session.query({
        text: 'DELETE FROM "workspaces" WHERE "id" = $1',
        values: [workspaceId]
      });
      await session.query({
        text: 'DELETE FROM "organization_memberships" WHERE "organization_id" = $1',
        values: [organizationId]
      });
      await session.query({
        text: 'DELETE FROM "organizations" WHERE "id" = $1',
        values: [organizationId]
      });
      return true;
    });
    expect(deletion).toMatchObject({ ok: true, value: true });
    await expect(expiryResult).resolves.toEqual({ ok: true, value: 0 });

    await query(
      'DELETE FROM "event_outbox" WHERE "id" IN (SELECT "event_id" FROM "event_log" WHERE "payload"->>$2 = $1)',
      [workspaceId, "workspaceId"]
    );
    await query(
      'DELETE FROM "event_log" WHERE "payload"->>$2 = $1',
      [workspaceId, "workspaceId"]
    );
  });

  it("retains Workspace invitation attribution after the inviter leaves the Organization", async () => {
    const invitationId = randomUUID();
    await query(
      'INSERT INTO "workspace_invitations" ("id", "workspace_id", "organization_id", "normalized_email", "role", "token_hash", "invited_by", "expires_at") VALUES ($1, $2, $3, $4, \'viewer\', $5, $6, $7)',
      [invitationId, workspaceA, organizationA, prefix + "-former-inviter@example.com", randomUUID().replaceAll("-", "").padEnd(64, "0"), userA, new Date(Date.now() + 60_000)]
    );
    await query(
      'DELETE FROM "organization_memberships" WHERE "organization_id" = $1 AND "user_id" = $2',
      [organizationA, userA]
    );
    const retained = await query<{ invited_by: string; status: string }>(
      'SELECT "invited_by", "status" FROM "workspace_invitations" WHERE "id" = $1',
      [invitationId]
    );
    expect(retained).toEqual([{ invited_by: userA, status: "pending" }]);
    const cascaded = await query<{ count: number }>(
      'SELECT count(*)::int AS "count" FROM "workspace_memberships" WHERE "workspace_id" = $1 AND "user_id" = $2',
      [workspaceA, userA]
    );
    expect(cascaded).toEqual([{ count: 0 }]);

    const invitations = createPostgresWorkspaceInvitationRepository(
      persistence!,
      createPostgresEventOutboxTransactionAdapter
    );
    await expect(invitations.createOrReplacePending({
      correlationId: "workspace-invitation-integration-request",
      id: randomUUID(),
      workspaceId: workspaceA,
      organizationId: organizationA,
      normalizedEmail: prefix + "-unauthorized-after-removal@example.com",
      role: "viewer",
      tokenHash: randomUUID().replaceAll("-", "").padEnd(64, "0"),
      invitedBy: userA,
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000)
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "WORKSPACE_INVITATION_FORBIDDEN", retryable: false }
    });
    await expect(invitations.revokePending({
      correlationId: "workspace-invitation-integration-request",
      workspaceId: workspaceA,
      invitationId,
      revokedBy: userA,
      allowedRoles: ["admin", "editor", "viewer"]
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "WORKSPACE_INVITATION_FORBIDDEN", retryable: false }
    });
  });

  it("uses a partial expiry-order index for pending Workspace invitations", async () => {
    const indexes = await query<{ indexname: string; indexdef: string }>(
      'SELECT "indexname", "indexdef" FROM "pg_indexes" WHERE "schemaname" = $1 AND "indexname" = $2',
      ["public", "workspace_invitations_pending_expiry_idx"]
    );
    expect(indexes).toHaveLength(1);
    expect(indexes[0]?.indexdef).toContain("(expires_at, id)");
    expect(indexes[0]?.indexdef).toContain("status = 'pending'");
  });

  it("expires Workspace invitations in bounded expiry order with atomic system audit records", async () => {
    const invitations = createPostgresWorkspaceInvitationRepository(
      persistence!,
      createPostgresEventOutboxTransactionAdapter
    );
    const createExpired = async (suffix: string, expiresAt: Date) => {
      const result = await invitations.createOrReplacePending({
      correlationId: "workspace-invitation-integration-request",
              id: randomUUID(),
workspaceId: workspaceA,
        organizationId: organizationA,
        normalizedEmail: prefix + "-expiry-" + suffix + "@example.com",
        role: "viewer",
        tokenHash: randomUUID().replaceAll("-", "").padEnd(64, "0"),
        invitedBy: ownerA,
        createdAt: new Date(expiresAt.getTime() - 60_000),
        expiresAt
      });
      if (!result.ok) throw new Error(result.error.message);
      return result.value.id;
    };
    const oldestId = await createExpired("oldest", new Date(Date.now() - 120_000));
    const nextId = await createExpired("next", new Date(Date.now() - 60_000));
    const futureId = await createExpired("future", new Date(Date.now() + 60_000));

    await expect(invitations.expirePending({ limit: 1 })).resolves.toEqual({ ok: true, value: 1 });
    let statuses = await query<{ id: string; status: string }>(
      'SELECT "id", "status" FROM "workspace_invitations" WHERE "id" = ANY($1::uuid[]) ORDER BY "expires_at"',
      [[oldestId, nextId, futureId]]
    );
    expect(statuses).toEqual([
      { id: oldestId, status: "expired" },
      { id: nextId, status: "pending" },
      { id: futureId, status: "pending" }
    ]);

    await expect(invitations.expirePending({ limit: 1 })).resolves.toEqual({ ok: true, value: 1 });
    statuses = await query<{ id: string; status: string }>(
      'SELECT "id", "status" FROM "workspace_invitations" WHERE "id" = ANY($1::uuid[]) ORDER BY "expires_at"',
      [[oldestId, nextId, futureId]]
    );
    expect(statuses).toEqual([
      { id: oldestId, status: "expired" },
      { id: nextId, status: "expired" },
      { id: futureId, status: "pending" }
    ]);

    const audit = await query<{ payload: Record<string, unknown> }>(
      'SELECT "payload" FROM "event_log" WHERE "payload"->>$2 = ANY($1::text[]) AND "payload"->>$3 = $4',
      [[oldestId, nextId], "invitationId", "reason", "expired"]
    );
    expect(audit).toHaveLength(2);
    expect(audit.map(row => row.payload)).toEqual(expect.arrayContaining([
      expect.objectContaining({ invitationId: oldestId, status: "expired", actorId: null, reason: "expired" }),
      expect.objectContaining({ invitationId: nextId, status: "expired", actorId: null, reason: "expired" })
    ]));
    expect(JSON.stringify(audit)).not.toContain(prefix + "-expiry-oldest@example.com");
  });

  it("serializes concurrent administrator demotions so only one Workspace Admin can be removed", async () => {
    const actorId = randomUUID();
    const firstAdminId = randomUUID();
    const secondAdminId = randomUUID();
    const organizationId = randomUUID();
    const workspaceId = randomUUID();
    try {
      await query('INSERT INTO "auth"."users" ("id") VALUES ($1), ($2), ($3)', [
        actorId, firstAdminId, secondAdminId
      ]);
      const membershipScope = await persistence!.transaction(async session => {
        await session.query({
          text: 'INSERT INTO "organizations" ("id", "name", "created_by") VALUES ($1, $2, $3)',
          values: [organizationId, prefix + "-membership-race-" + organizationId, actorId]
        });
        await session.query({
          text: 'INSERT INTO "organization_memberships" ("organization_id", "user_id", "role") VALUES ($1, $2, \'owner\'), ($1, $3, \'member\'), ($1, $4, \'member\')',
          values: [organizationId, actorId, firstAdminId, secondAdminId]
        });
        return true;
      });
      if (!membershipScope.ok) throw new Error(membershipScope.error.message);
      await query(
        'INSERT INTO "workspaces" ("id", "organization_id", "name", "user_id") VALUES ($1, $2, $3, $4)',
        [workspaceId, organizationId, prefix + "-membership-race", actorId]
      );
      await query(
        'INSERT INTO "workspace_memberships" ("workspace_id", "organization_id", "user_id", "role") VALUES ($1, $2, $3, \'admin\'), ($1, $2, $4, \'admin\')',
        [workspaceId, organizationId, firstAdminId, secondAdminId]
      );

      const memberships = createPostgresWorkspaceMembershipRepository(
        persistence!,
        createPostgresEventOutboxTransactionAdapter
      );
      const outcomes = await Promise.all([
        memberships.changeRole({
      correlationId: "workspace-membership-request",
          workspaceId, organizationId, userId: firstAdminId, actorId,
          expectedRole: "admin", nextRole: "editor",
          allowedRoles: ["admin", "editor", "viewer"]
        }),
        memberships.changeRole({
      correlationId: "workspace-membership-request",
          workspaceId, organizationId, userId: secondAdminId, actorId,
          expectedRole: "admin", nextRole: "editor",
          allowedRoles: ["admin", "editor", "viewer"]
        })
      ]);
      expect(outcomes.map(result => result.ok ? result.value : null).sort()).toEqual([
        "changed", "last-admin"
      ]);

      const remaining = await query<{ user_id: string; role: string }>(
        'SELECT "user_id", "role" FROM "workspace_memberships" WHERE "workspace_id" = $1 ORDER BY "user_id"',
        [workspaceId]
      );
      expect(remaining.filter(row => row.role === "admin")).toHaveLength(1);
      expect(remaining.filter(row => row.role === "editor")).toHaveLength(1);
      const auditEvents = await query<{ payload: Record<string, unknown> }>(
        'SELECT "payload" FROM "event_log" WHERE "payload"->>$2 = $1',
        [workspaceId, "workspaceId"]
      );
      expect(auditEvents).toHaveLength(1);
    } finally {
      await query(
        'DELETE FROM "event_outbox" WHERE "id" IN (SELECT "event_id" FROM "event_log" WHERE "payload"->>$2 = $1)',
        [workspaceId, "workspaceId"]
      );
      await query(
        'DELETE FROM "event_log" WHERE "payload"->>$2 = $1',
        [workspaceId, "workspaceId"]
      );
      await query('DELETE FROM "workspaces" WHERE "id" = $1', [workspaceId]);
      await query('DELETE FROM "organizations" WHERE "id" = $1', [organizationId]);
      await query('DELETE FROM "auth"."users" WHERE "id" = ANY($1::uuid[])', [
        [actorId, firstAdminId, secondAdminId]
      ]);
    }
  });


});