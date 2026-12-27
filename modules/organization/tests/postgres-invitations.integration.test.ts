import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabaseClient } from "@neuron/db/server";
import { createInvitationDeliveryDispatcher, createNodeSecretEncryptionAdapter, createPostgresEventOutboxTransactionAdapter, createPostgresPersistenceAdapter, createPostgresInvitationDeliveryIntentRepository } from "@repo/core/server";
import { success } from "@repo/core/client";
import type { PersistencePort, PersistenceSession, SqlStatement, InvitationDeliveryTransportPort } from "@repo/core/client";
import type { OrganizationAuthorizationPort } from "../src/contracts.js";
import { createOrganizationInvitationService, invitationTokenDigest } from "../src/invitations.js";
import { createPostgresOrganizationInvitationRepository } from "../src/postgres-invitations.repository.js";

const databaseUrl = process.env.DATABASE_URL;
const describeWithDatabase = databaseUrl ? describe : describe.skip;

describeWithDatabase("PostgreSQL Organization invitation lifecycle", () => {
  const client = databaseUrl ? createDatabaseClient(databaseUrl) : undefined;
  const persistence: PersistencePort | undefined = client
    ? createPostgresPersistenceAdapter(client)
    : undefined;
  const prefix = randomUUID();
  const correlationId = `invitation-integration-${prefix}`;
  const ownerA = randomUUID();
  const ownerB = randomUUID();
  const inviteeA = randomUUID();
  const inviteeB = randomUUID();
  const inviteeC = randomUUID();
  const existingMember = randomUUID();
  const ownerC = randomUUID();
  const inviteeD = randomUUID();
  const organizationA = randomUUID();
  const organizationB = randomUUID();
  const organizationC = randomUUID();

  function tokenHash(): string {
    return randomUUID().replaceAll("-", "").padEnd(64, "0");
  }

  async function query<T extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    values: readonly unknown[] = []
  ): Promise<readonly T[]> {
    const result = await persistence!.query<T>({ text, values });
    if (!result.ok) throw new Error(result.error.message);
    return result.value;
  }

  async function createInvitation(input: {
    readonly organizationId?: string;
    readonly email: string;
    readonly role?: "admin" | "member";
    readonly hash?: string;
    readonly expiresAt?: Date;
    readonly createdAt?: Date;
  }) {
    const hash = input.hash ?? tokenHash();
    const created = await createPostgresOrganizationInvitationRepository(persistence!, createPostgresEventOutboxTransactionAdapter).createOrReplacePending({
      id: randomUUID(),
      correlationId,
      organizationId: input.organizationId ?? organizationA,
      normalizedEmail: input.email,
      role: input.role ?? "member",
      tokenHash: hash,
      invitedBy: input.organizationId === organizationB ? ownerB : input.organizationId === organizationC ? ownerC : ownerA,
      createdAt: input.createdAt ?? new Date(),
      expiresAt: input.expiresAt ?? new Date(Date.now() + 60_000)
    });
    if (!created.ok) throw new Error(created.error.message);
    return { id: created.value.id, hash };
  }

  beforeAll(async () => {
    await query('INSERT INTO "auth"."users" ("id") VALUES ($1), ($2), ($3), ($4), ($5), ($6), ($7), ($8)', [
      ownerA, ownerB, inviteeA, inviteeB, inviteeC, existingMember, ownerC, inviteeD
    ]);
    const setup = await persistence!.transaction(async session => {
      await session.query({
        text: 'INSERT INTO "organizations" ("id", "name", "created_by") VALUES ($1, $2, $3), ($4, $5, $6), ($7, $8, $9)',
        values: [organizationA, prefix + "-organization-a", ownerA, organizationB, prefix + "-organization-b", ownerB, organizationC, prefix + "-organization-c", ownerC]
      });
      await session.query({
        text: 'INSERT INTO "organization_memberships" ("organization_id", "user_id", "role") VALUES ($1, $2, $3), ($1, $4, $5), ($6, $7, $8), ($9, $10, $11)',
        values: [organizationA, ownerA, "owner", existingMember, "member", organizationB, ownerB, "owner", organizationC, ownerC, "owner"]
      });
      return true;
    });
    if (!setup.ok) throw new Error(setup.error.message);
  });

  afterAll(async () => {
    try {
      if (persistence) {
        await persistence.query({ text: 'DELETE FROM "invitation_delivery_intents" WHERE "tenant_id" = ANY($1::uuid[])', values: [[organizationA, organizationB, organizationC]] });
        await persistence.query({
          text: 'DELETE FROM "event_outbox" WHERE "id" IN (SELECT "event_id" FROM "event_log" WHERE "payload"->>$2 = ANY($1::text[]))',
          values: [[organizationA, organizationB, organizationC], "organizationId"]
        });
        await persistence.query({
          text: 'DELETE FROM "event_log" WHERE "payload"->>$2 = ANY($1::text[])',
          values: [[organizationA, organizationB, organizationC], "organizationId"]
        });
        await persistence.query({
          text: 'DELETE FROM "organization_invitations" WHERE "organization_id" = ANY($1::uuid[])',
          values: [[organizationA, organizationB, organizationC]]
        });
        await persistence.query({
          text: 'DELETE FROM "organizations" WHERE "id" = ANY($1::uuid[])',
          values: [[organizationA, organizationB, organizationC]]
        });
        await persistence.query({
          text: 'DELETE FROM "auth"."users" WHERE "id" = ANY($1::uuid[])',
          values: [[ownerA, ownerB, inviteeA, inviteeB, inviteeC, existingMember, ownerC, inviteeD]]
        });
      }
    } finally {
      if (client) await client.end({ timeout: 5 });
    }
  });

  it("creates encrypted delivery intents atomically and cancels replaced invitations", async () => {
    const delivery = createPostgresInvitationDeliveryIntentRepository(persistence!);
    const repository = createPostgresOrganizationInvitationRepository(persistence!, createPostgresEventOutboxTransactionAdapter, delivery);
    const email = prefix + "-delivery@example.com";
    const envelope = { formatVersion: 1 as const, algorithm: "AES-256-GCM", keyId: "integration-key", nonce: "AAAAAAAAAAAAAAAA", authenticationTag: "AAAAAAAAAAAAAAAAAAAAAA", ciphertext: "encrypted-recipient-and-token" };
    const firstId = randomUUID();
    const secondId = randomUUID();
    const input = { correlationId, organizationId: organizationA, normalizedEmail: email, role: "member" as const, tokenHash: tokenHash(), invitedBy: ownerA, createdAt: new Date(), expiresAt: new Date(Date.now() + 60_000), deliveryEnvelope: envelope };
    const first = await repository.createOrReplacePending({ ...input, id: firstId });
    expect(first).toEqual({ ok: true, value: { id: firstId } });
    const second = await repository.createOrReplacePending({ ...input, id: secondId, tokenHash: tokenHash() });
    expect(second).toEqual({ ok: true, value: { id: secondId } });
    const intents = await query<{ resource_id: string; status: string; encrypted_payload: unknown }>(
      'SELECT "resource_id", "status", "encrypted_payload" FROM "invitation_delivery_intents" WHERE "tenant_id" = $1 AND "resource_id" = ANY($2::uuid[])',
      [organizationA, [firstId, secondId]]
    );
    expect(intents).toHaveLength(2);
    expect(intents.find(row => row.resource_id === firstId)?.status).toBe("cancelled");
    expect(intents.find(row => row.resource_id === secondId)?.status).toBe("pending");
    expect(JSON.stringify(intents.map(row => row.encrypted_payload))).not.toContain(email);
    await expect(delivery.cancelForResource({ resourceType: "organization", resourceId: secondId }))
      .resolves.toEqual({ ok: true, value: 1 });
  });
  it("issues a real encrypted invitation through the domain service into the transactional delivery queue", async () => {
    const delivery = createPostgresInvitationDeliveryIntentRepository(persistence!);
    const repository = createPostgresOrganizationInvitationRepository(
      persistence!, createPostgresEventOutboxTransactionAdapter, delivery
    );
    const key = Buffer.alloc(32, 19);
    const encryption = createNodeSecretEncryptionAdapter({
      getActiveKey: async () => ({ keyId: "organization-invitation-integration", material: new Uint8Array(key) }),
      getKey: async keyId => keyId === "organization-invitation-integration" ? new Uint8Array(key) : null
    });
    const authorization: OrganizationAuthorizationPort = {
      authorize: ({ context }) => context.role === "owner",
      canInviteRole: ({ context }) => context.role === "owner",
      canChangeMemberRole: () => false,
      canRemoveMember: () => false,
      canTransferOwnership: () => false
    };
    const service = createOrganizationInvitationService({ authorization, repository, deliveryEncryption: encryption });
    const email = prefix + "-service-delivery@example.com";
    const issued = await service.create({
      correlationId,
      context: { organizationId: organizationA, actorId: ownerA, role: "owner" },
      email: "  " + email.toUpperCase() + "  ",
      role: "member"
    });
    expect(issued.ok).toBe(true);
    if (!issued.ok) throw new Error("Encrypted Organization invitation issuance failed");
    expect(issued.value).toMatchObject({
      normalizedEmail: email,
      role: "member",
      deliveryQueued: true
    });
    expect(issued.value.token).toBeUndefined();

    const rows = await query<{ token_hash: string; expires_at: Date | string }>(
      'SELECT "token_hash", "expires_at" FROM "organization_invitations" WHERE "id" = $1 AND "organization_id" = $2',
      [issued.value.invitationId, organizationA]
    );
    expect(rows).toHaveLength(1);
    const intentRows = await query<{ id: string; resource_type: string; resource_id: string; expires_at: Date | string; encrypted_payload: unknown; status: string }>(
      'SELECT "id", "resource_type", "resource_id", "expires_at", "encrypted_payload", "status" FROM "invitation_delivery_intents" WHERE "tenant_id" = $1 AND "resource_id" = $2',
      [organizationA, issued.value.invitationId]
    );
    expect(intentRows).toHaveLength(1);
    const intent = intentRows[0]!;
    expect(intent).toMatchObject({ resource_type: "organization", resource_id: issued.value.invitationId, status: "pending" });
    const envelope = typeof intent.encrypted_payload === "string"
      ? JSON.parse(intent.encrypted_payload) as import("@repo/core/client").SecretCiphertextEnvelope
      : intent.encrypted_payload as import("@repo/core/client").SecretCiphertextEnvelope;
    const expiresAt = rows[0]!.expires_at instanceof Date
      ? rows[0]!.expires_at.toISOString()
      : new Date(rows[0]!.expires_at).toISOString();
    expect(intent.expires_at instanceof Date ? intent.expires_at.toISOString() : new Date(intent.expires_at).toISOString())
      .toBe(expiresAt);
    const decrypted = await encryption.decrypt({
      envelope,
      context: {
        purpose: "invitation-delivery",
        tenantId: organizationA,
        resourceType: "organization-invitation",
        resourceId: issued.value.invitationId,
        expiresAt
      }
    });
    expect(decrypted.ok).toBe(true);
    if (!decrypted.ok) throw new Error("Persisted invitation payload could not be authenticated");
    const payload = JSON.parse(decrypted.value) as { recipientEmail: string; invitationToken: string };
    expect(payload.recipientEmail).toBe(email);
    expect(payload.invitationToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(rows[0]!.token_hash).toBe(invitationTokenDigest(payload.invitationToken));
    expect(JSON.stringify(intent.encrypted_payload)).not.toContain(email);
    expect(JSON.stringify(intent.encrypted_payload)).not.toContain(payload.invitationToken);
    expect(JSON.stringify(await query('SELECT "payload" FROM "event_log" WHERE "payload"->>$2 = $1', [issued.value.invitationId, "invitationId"])))
      .not.toContain(payload.invitationToken);

    const sent: Parameters<InvitationDeliveryTransportPort["send"]>[0][] = [];
    const transport: InvitationDeliveryTransportPort = {
      async send(input) {
        sent.push(input);
        return success(undefined);
      }
    };
    const dispatcher = createInvitationDeliveryDispatcher({
      repository: delivery,
      encryption,
      transport,
      concurrency: 1,
      retryJitterRatio: 0
    });
    await expect(dispatcher.run({ limit: 1 })).resolves.toEqual(success({
      claimed: 1, delivered: 1, retried: 0, failed: 0, skipped: 0
    }));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      idempotencyKey: intent.id,
      recipientEmail: email,
      invitationToken: payload.invitationToken,
      resourceType: "organization",
      resourceId: issued.value.invitationId,
      expiresAt
    });
    const delivered = await query<{ status: string; encrypted_payload: unknown }>(
      'SELECT "status", "encrypted_payload" FROM "invitation_delivery_intents" WHERE "id" = $1',
      [intent.id]
    );
    expect(delivered).toEqual([{ status: "delivered", encrypted_payload: {} }]);
    key.fill(0);
  });

  it("replaces a pending invitation for the same normalized email atomically", async () => {
    const email = prefix + "-replace@example.com";
    const first = await createInvitation({ email });
    const second = await createInvitation({ email, role: "admin" });

    const rows = await query<{ id: string; token_hash: string; status: string; role: string }>(
      'SELECT "id", "token_hash", "status", "role" FROM "organization_invitations" WHERE "organization_id" = $1 AND "normalized_email" = $2 ORDER BY "created_at", "id"',
      [organizationA, email]
    );
    expect(rows).toHaveLength(2);
    expect(rows.find(row => row.id === first.id)).toMatchObject({
      token_hash: first.hash,
      status: "revoked",
      role: "member"
    });
    expect(rows.find(row => row.id === second.id)).toMatchObject({
      token_hash: second.hash,
      status: "pending",
      role: "admin"
    });

    const auditEvents = await query<{ event_type: string; payload: Record<string, unknown> }>(
      'SELECT "event_type", "payload" FROM "event_log" WHERE "payload"->>$2 = ANY($1::text[])',
      [[first.id, second.id], "invitationId"]
    );
    expect(auditEvents).toHaveLength(3);
    expect(auditEvents).toEqual(expect.arrayContaining([
      expect.objectContaining({
        event_type: "organization.invitation-state-changed.v1",
        payload: expect.objectContaining({ invitationId: first.id, reason: "issued", status: "pending" })
      }),
      expect.objectContaining({
        event_type: "organization.invitation-state-changed.v1",
        payload: expect.objectContaining({
          invitationId: first.id,
          previousStatus: "pending",
          status: "revoked",
          reason: "replaced"
        })
      }),
      expect.objectContaining({
        event_type: "organization.invitation-state-changed.v1",
        payload: expect.objectContaining({ invitationId: second.id, reason: "issued", status: "pending" })
      })
    ]));
  });

  it("serializes invitation acceptance behind Organization deletion without a child-parent lock cycle", async () => {
    const email = prefix + "-delete-race@example.com";
    const invitation = await createInvitation({ organizationId: organizationC, email });
    let signalLockAttempt!: () => void;
    const lockAttempted = new Promise<void>(resolve => { signalLockAttempt = resolve; });
    const guardedPersistence: PersistencePort = {
      query: <T extends Record<string, unknown>>(statement: SqlStatement) => persistence!.query<T>(statement),
      transaction: <T>(work: (session: PersistenceSession) => Promise<T>) =>
        persistence!.transaction(session => work({
          query: <Row extends Record<string, unknown>>(statement: SqlStatement) => {
            if (statement.text.includes('FROM "organizations"') && statement.text.includes("FOR KEY SHARE")) {
              signalLockAttempt();
            }
            return session.query<Row>(statement);
          }
        }))
    };
    const repository = createPostgresOrganizationInvitationRepository(
      guardedPersistence,
      createPostgresEventOutboxTransactionAdapter
    );
    let acceptance: ReturnType<typeof repository.acceptPending> | undefined;
    const deletion = await persistence!.transaction(async session => {
      await session.query({
        text: 'SELECT "id" FROM "organizations" WHERE "id" = $1 FOR UPDATE',
        values: [organizationC]
      });
      acceptance = repository.acceptPending({ correlationId,

        tokenHash: invitation.hash,
        normalizedEmail: email,
        userId: inviteeD
      });
      await lockAttempted;
      await session.query({
        text: 'DELETE FROM "organization_invitations" WHERE "organization_id" = $1',
        values: [organizationC]
      });
      await session.query({
        text: 'DELETE FROM "organization_memberships" WHERE "organization_id" = $1',
        values: [organizationC]
      });
      await session.query({
        text: 'DELETE FROM "organizations" WHERE "id" = $1',
        values: [organizationC]
      });
      return true;
    });
    expect(deletion).toMatchObject({ ok: true, value: true });
    await expect(acceptance).resolves.toMatchObject({ ok: true, value: { kind: "invalid" } });
    expect(await query('SELECT "id" FROM "organizations" WHERE "id" = $1', [organizationC])).toEqual([]);
  });

  it("serializes invitation expiry behind Organization deletion using the parent-first lock order", async () => {
    const organizationSetup = await persistence!.transaction(async session => {
      await session.query({
        text: 'INSERT INTO "organizations" ("id", "name", "created_by") VALUES ($1, $2, $3)',
        values: [organizationC, prefix + "-expiry-delete-race", ownerC]
      });
      await session.query({
        text: 'INSERT INTO "organization_memberships" ("organization_id", "user_id", "role") VALUES ($1, $2, $3)',
        values: [organizationC, ownerC, "owner"]
      });
      return true;
    });
    if (!organizationSetup.ok) throw new Error(organizationSetup.error.message);
    const email = prefix + "-expiry-delete-race@example.com";
    const invitation = await createInvitation({
      organizationId: organizationC,
      email,
      expiresAt: new Date(Date.now() - 60_000),
      createdAt: new Date(Date.now() - 120_000)
    });
    let signalLockAttempt!: () => void;
    const lockAttempted = new Promise<void>(resolve => { signalLockAttempt = resolve; });
    const guardedPersistence: PersistencePort = {
      query: <T extends Record<string, unknown>>(statement: SqlStatement) => persistence!.query<T>(statement),
      transaction: <T>(work: (session: PersistenceSession) => Promise<T>) =>
        persistence!.transaction(session => work({
          query: <Row extends Record<string, unknown>>(statement: SqlStatement) => {
            if (statement.text.includes('FROM "organizations"') && statement.text.includes("FOR KEY SHARE")) {
              signalLockAttempt();
            }
            return session.query<Row>(statement);
          }
        }))
    };
    const repository = createPostgresOrganizationInvitationRepository(
      guardedPersistence,
      createPostgresEventOutboxTransactionAdapter
    );
    let expiry: ReturnType<typeof repository.expirePending> | undefined;
    const deletion = await persistence!.transaction(async session => {
      await session.query({
        text: 'SELECT "id" FROM "organizations" WHERE "id" = $1 FOR UPDATE',
        values: [organizationC]
      });
      expiry = repository.expirePending({ limit: 10 });
      await lockAttempted;
      await session.query({
        text: 'DELETE FROM "organization_invitations" WHERE "organization_id" = $1',
        values: [organizationC]
      });
      await session.query({
        text: 'DELETE FROM "organization_memberships" WHERE "organization_id" = $1',
        values: [organizationC]
      });
      await session.query({
        text: 'DELETE FROM "organizations" WHERE "id" = $1',
        values: [organizationC]
      });
      return true;
    });
    expect(deletion).toMatchObject({ ok: true, value: true });
    await expect(expiry).resolves.toMatchObject({ ok: true, value: 0 });
    expect(await query('SELECT "id" FROM "organization_invitations" WHERE "id" = $1', [invitation.id])).toEqual([]);
  });

  it("accepts a matching, unexpired invitation and creates the invited Organization role atomically", async () => {
    const email = prefix + "-accept@example.com";
    const invitation = await createInvitation({ email, role: "admin" });
    const repository = createPostgresOrganizationInvitationRepository(persistence!, createPostgresEventOutboxTransactionAdapter);

    await expect(repository.acceptPending({ correlationId,

      tokenHash: invitation.hash,
      normalizedEmail: email,
      userId: inviteeA
    })).resolves.toMatchObject({
      ok: true,
      value: { kind: "accepted", organizationId: organizationA, role: "admin" }
    });

    const membership = await query<{ role: string }>(
      'SELECT "role" FROM "organization_memberships" WHERE "organization_id" = $1 AND "user_id" = $2',
      [organizationA, inviteeA]
    );
    expect(membership).toEqual([{ role: "admin" }]);

    const accepted = await query<{ status: string; accepted_by: string }>(
      'SELECT "status", "accepted_by" FROM "organization_invitations" WHERE "id" = $1',
      [invitation.id]
    );
    expect(accepted).toEqual([{ status: "accepted", accepted_by: inviteeA }]);

    const auditEvents = await query<{ event_id: string; event_type: string; payload: Record<string, unknown> }>(
      'SELECT "event_id", "event_type", "payload" FROM "event_log" WHERE "payload" @> $1::jsonb',
      [{ organizationId: organizationA, invitationId: invitation.id }]
    );
    expect(auditEvents).toEqual(expect.arrayContaining([
      expect.objectContaining({
        event_type: "organization.membership-created.v1",
        payload: expect.objectContaining({
          organizationId: organizationA,
          userId: inviteeA,
          role: "admin",
          invitationId: invitation.id
        })
      }),
      expect.objectContaining({
        event_type: "organization.invitation-state-changed.v1",
        payload: expect.objectContaining({
          organizationId: organizationA,
          invitationId: invitation.id,
          previousStatus: "pending",
          status: "accepted",
          actorId: inviteeA,
          subjectUserId: inviteeA,
          reason: "accepted"
        })
      }),
      expect.objectContaining({
        event_type: "organization.invitation-state-changed.v1",
        payload: expect.objectContaining({
          organizationId: organizationA,
          invitationId: invitation.id,
          previousStatus: null,
          status: "pending",
          actorId: ownerA,
          reason: "issued"
        })
      })
    ]));
    const outboxRows = await query<{ id: string }>(
      'SELECT "id" FROM "event_outbox" WHERE "id" = ANY($1::text[])',
      [auditEvents.map(event => event.event_id)]
    );
    expect(outboxRows).toHaveLength(3);

    const serializedAuditEvents = JSON.stringify(auditEvents);
    expect(serializedAuditEvents).not.toContain(email);
    expect(serializedAuditEvents).not.toContain(invitation.hash);
  });

  it("does not consume an invitation when the verified email does not match", async () => {
    const email = prefix + "-email-match@example.com";
    const invitation = await createInvitation({ email });
    const repository = createPostgresOrganizationInvitationRepository(persistence!, createPostgresEventOutboxTransactionAdapter);

    await expect(repository.acceptPending({ correlationId,

      tokenHash: invitation.hash,
      normalizedEmail: prefix + "-different@example.com",
      userId: inviteeB
    })).resolves.toMatchObject({ ok: true, value: { kind: "invalid" } });

    const rows = await query<{ status: string }>(
      'SELECT "status" FROM "organization_invitations" WHERE "id" = $1',
      [invitation.id]
    );
    expect(rows).toEqual([{ status: "pending" }]);
    const membership = await query<{ user_id: string }>(
      'SELECT "user_id" FROM "organization_memberships" WHERE "organization_id" = $1 AND "user_id" = $2',
      [organizationA, inviteeB]
    );
    expect(membership).toEqual([]);
  });

  it("marks an expired invitation as expired without creating membership", async () => {
    const email = prefix + "-expired@example.com";
    const now = Date.now();
    const invitation = await createInvitation({
      email,
      createdAt: new Date(now - 120_000),
      expiresAt: new Date(now - 60_000)
    });
    const repository = createPostgresOrganizationInvitationRepository(persistence!, createPostgresEventOutboxTransactionAdapter);

    await expect(repository.acceptPending({ correlationId,

      tokenHash: invitation.hash,
      normalizedEmail: email,
      userId: inviteeC
    })).resolves.toMatchObject({ ok: true, value: { kind: "expired" } });

    const expiryAudit = await query<{ payload: Record<string, unknown> }>(
      `SELECT "payload" FROM "event_log" WHERE "payload" @> $1::jsonb AND "payload"->>$2 = $3`,
      [{ organizationId: organizationA, invitationId: invitation.id }, "reason", "expired"]
    );
    expect(expiryAudit).toHaveLength(1);
    expect(expiryAudit[0]?.payload).toMatchObject({ actorId: null, subjectUserId: null });

    const rows = await query<{ status: string }>(
      'SELECT "status" FROM "organization_invitations" WHERE "id" = $1',
      [invitation.id]
    );
    expect(rows).toEqual([{ status: "expired" }]);
  });

  it("does not overwrite an existing membership and revokes the redundant invitation", async () => {
    const email = prefix + "-existing@example.com";
    const invitation = await createInvitation({ email });
    const repository = createPostgresOrganizationInvitationRepository(persistence!, createPostgresEventOutboxTransactionAdapter);

    await expect(repository.acceptPending({ correlationId,

      tokenHash: invitation.hash,
      normalizedEmail: email,
      userId: existingMember
    })).resolves.toMatchObject({ ok: true, value: { kind: "already-member" } });

    const membership = await query<{ role: string }>(
      'SELECT "role" FROM "organization_memberships" WHERE "organization_id" = $1 AND "user_id" = $2',
      [organizationA, existingMember]
    );
    expect(membership).toEqual([{ role: "member" }]);
    const rows = await query<{ status: string }>(
      'SELECT "status" FROM "organization_invitations" WHERE "id" = $1',
      [invitation.id]
    );
    expect(rows).toEqual([{ status: "revoked" }]);
    const audit = await query<{ correlation_id: string }>(
      `SELECT "correlation_id" FROM "event_log" WHERE "payload" @> $1::jsonb AND "event_type" = $2`,
      [{ organizationId: organizationA, invitationId: invitation.id }, "organization.invitation-state-changed.v1"]
    );
    expect(audit).toHaveLength(2);
    expect(audit.every(row => row.correlation_id === correlationId)).toBe(true);
  });

  it("scopes revocation to the requested Organization and pending state", async () => {
    const email = prefix + "-scope@example.com";
    const invitation = await createInvitation({ organizationId: organizationB, email });
    const repository = createPostgresOrganizationInvitationRepository(persistence!, createPostgresEventOutboxTransactionAdapter);

    await expect(repository.revokePending({ correlationId,

      organizationId: organizationA,
      invitationId: invitation.id,
      revokedBy: ownerA,
      allowedRoles: ["member", "admin"]
    })).resolves.toMatchObject({ ok: true, value: false });

    await expect(repository.revokePending({ correlationId,

      organizationId: organizationB,
      invitationId: invitation.id,
      revokedBy: ownerB,
      allowedRoles: ["member", "admin"]
    })).resolves.toMatchObject({ ok: true, value: true });

    const rows = await query<{ status: string }>(
      'SELECT "status" FROM "organization_invitations" WHERE "id" = $1',
      [invitation.id]
    );
    expect(rows).toEqual([{ status: "revoked" }]);
  });
  it("allows exactly one concurrent acceptance of a single invitation", async () => {
    const email = prefix + "-concurrent-accept@example.com";
    const invitation = await createInvitation({ email, role: "member" });
    const repository = createPostgresOrganizationInvitationRepository(persistence!, createPostgresEventOutboxTransactionAdapter);

    const results = await Promise.all([
      repository.acceptPending({ correlationId,
 tokenHash: invitation.hash, normalizedEmail: email, userId: inviteeB }),
      repository.acceptPending({ correlationId,
 tokenHash: invitation.hash, normalizedEmail: email, userId: inviteeC })
    ]);

    expect(results.filter(result => result.ok && result.value.kind === "accepted")).toHaveLength(1);
    expect(results.filter(result => result.ok && result.value.kind === "invalid")).toHaveLength(1);

    const memberships = await query<{ user_id: string; role: string }>(
      `SELECT "user_id", "role" FROM "organization_memberships" WHERE "organization_id" = $1 AND "user_id" = ANY($2::uuid[])`,
      [organizationA, [inviteeB, inviteeC]]
    );
    expect(memberships).toHaveLength(1);
    expect(memberships[0]?.role).toBe("member");

    const invitationState = await query<{ status: string; accepted_by: string }>(
      `SELECT "status", "accepted_by" FROM "organization_invitations" WHERE "id" = $1`,
      [invitation.id]
    );
    expect(invitationState).toHaveLength(1);
    expect(invitationState[0]?.status).toBe("accepted");
    expect([inviteeB, inviteeC]).toContain(invitationState[0]?.accepted_by);

    const acceptanceEvents = await query<{ event_type: string; correlation_id: string; payload: Record<string, unknown> }>(
      `SELECT "event_type", "correlation_id", "payload" FROM "event_log" WHERE "payload" @> $1::jsonb`,
      [{ organizationId: organizationA, invitationId: invitation.id }]
    );
    expect(acceptanceEvents.filter(event => event.event_type === "organization.membership-created.v1")).toHaveLength(1);
    expect(acceptanceEvents.every(event => event.correlation_id === correlationId)).toBe(true);
    expect(acceptanceEvents.filter(event => event.event_type === "organization.invitation-state-changed.v1" && event.payload.status === "accepted")).toHaveLength(1);
  });

  it("serializes concurrent invitation acceptance and revocation into exactly one terminal transition", async () => {
    const email = prefix + "-accept-revoke-race@example.com";
    const invitation = await createInvitation({ email, role: "member" });
    const repository = createPostgresOrganizationInvitationRepository(
      persistence!, createPostgresEventOutboxTransactionAdapter
    );

    const [acceptance, revocation] = await Promise.all([
      repository.acceptPending({ correlationId,

        tokenHash: invitation.hash,
        normalizedEmail: email,
        userId: inviteeD
      }),
      repository.revokePending({ correlationId,

        organizationId: organizationA,
        invitationId: invitation.id,
        revokedBy: ownerA,
        allowedRoles: ["admin", "member"]
      })
    ]);

    expect(acceptance.ok).toBe(true);
    expect(revocation.ok).toBe(true);
    if (!acceptance.ok || !revocation.ok) throw new Error("Concurrent invitation transition failed");
    const accepted = acceptance.value.kind === "accepted";
    expect(accepted).not.toBe(revocation.value);

    const invitationRows = await query<{ status: string; accepted_by: string | null }>(
      'SELECT "status", "accepted_by" FROM "organization_invitations" WHERE "id" = $1',
      [invitation.id]
    );
    expect(invitationRows).toHaveLength(1);
    expect(invitationRows[0]?.status).toBe(accepted ? "accepted" : "revoked");
    expect(invitationRows[0]?.accepted_by).toBe(accepted ? inviteeD : null);

    const memberships = await query<{ user_id: string; role: string }>(
      'SELECT "user_id", "role" FROM "organization_memberships" WHERE "organization_id" = $1 AND "user_id" = $2',
      [organizationA, inviteeD]
    );
    expect(memberships).toEqual(accepted ? [{ user_id: inviteeD, role: "member" }] : []);

    const terminalEvents = await query<{ event_type: string; payload: Record<string, unknown> }>(
      'SELECT "event_type", "payload" FROM "event_log" WHERE "payload" @> $1::jsonb',
      [{ organizationId: organizationA, invitationId: invitation.id }]
    );
    const stateEvents = terminalEvents.filter(event =>
      event.event_type === "organization.invitation-state-changed.v1" &&
      event.payload.previousStatus === "pending"
    );
    expect(stateEvents).toHaveLength(1);
    expect(stateEvents[0]?.payload.status).toBe(accepted ? "accepted" : "revoked");
    expect(stateEvents[0]?.payload.reason).toBe(accepted ? "accepted" : "revoked");
    expect(terminalEvents.filter(event => event.event_type === "organization.membership-created.v1"))
      .toHaveLength(accepted ? 1 : 0);
  });

  it("uses a partial expiry-order index for pending Organization invitations", async () => {
    const indexes = await query<{ indexname: string; indexdef: string }>(
      'SELECT "indexname", "indexdef" FROM "pg_indexes" WHERE "schemaname" = $1 AND "indexname" = $2',
      ["public", "organization_invitations_pending_expiry_idx"]
    );
    expect(indexes).toHaveLength(1);
    expect(indexes[0]?.indexdef).toContain("(expires_at, id)");
    expect(indexes[0]?.indexdef).toContain("status = 'pending'");
  });

  it("expires invitations in bounded expiry order and records system-attributed audit events", async () => {
    const oldest = await createInvitation({
      email: prefix + "-expiry-oldest@example.com",
      createdAt: new Date(Date.now() - 240_000),
      expiresAt: new Date(Date.now() - 120_000)
    });
    const next = await createInvitation({
      email: prefix + "-expiry-next@example.com",
      createdAt: new Date(Date.now() - 180_000),
      expiresAt: new Date(Date.now() - 60_000)
    });
    const future = await createInvitation({
      email: prefix + "-expiry-future@example.com",
      createdAt: new Date(Date.now() - 60_000),
      expiresAt: new Date(Date.now() + 60_000)
    });
    const repository = createPostgresOrganizationInvitationRepository(
      persistence!,
      createPostgresEventOutboxTransactionAdapter
    );

    await expect(repository.expirePending({ limit: 1 })).resolves.toEqual({ ok: true, value: 1 });
    let statuses = await query<{ id: string; status: string }>(
      'SELECT "id", "status" FROM "organization_invitations" WHERE "id" = ANY($1::uuid[]) ORDER BY "expires_at"',
      [[oldest.id, next.id, future.id]]
    );
    expect(statuses).toEqual([
      { id: oldest.id, status: "expired" },
      { id: next.id, status: "pending" },
      { id: future.id, status: "pending" }
    ]);

    await expect(repository.expirePending({ limit: 1 })).resolves.toEqual({ ok: true, value: 1 });
    statuses = await query<{ id: string; status: string }>(
      'SELECT "id", "status" FROM "organization_invitations" WHERE "id" = ANY($1::uuid[]) ORDER BY "expires_at"',
      [[oldest.id, next.id, future.id]]
    );
    expect(statuses).toEqual([
      { id: oldest.id, status: "expired" },
      { id: next.id, status: "expired" },
      { id: future.id, status: "pending" }
    ]);

    const audit = await query<{ payload: Record<string, unknown> }>(
      'SELECT "payload" FROM "event_log" WHERE "payload"->>$2 = ANY($1::text[]) AND "payload"->>$3 = $4',
      [[oldest.id, next.id], "invitationId", "reason", "expired"]
    );
    expect(audit).toHaveLength(2);
    expect(audit.map(row => row.payload)).toEqual(expect.arrayContaining([
      expect.objectContaining({ invitationId: oldest.id, status: "expired", actorId: null, reason: "expired" }),
      expect.objectContaining({ invitationId: next.id, status: "expired", actorId: null, reason: "expired" })
    ]));
    expect(JSON.stringify(audit)).not.toContain(prefix + "-expiry-oldest@example.com");
  });

});