import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import express from "express";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createDatabaseClient } from "@neuron/db/server";
import { success } from "@repo/core/client";
import type { PersistencePort } from "@repo/core/client";
import { createPostgresPersistenceAdapter } from "@repo/core/server";
import type { AuthenticationPort } from "@repo/authentication/client";
import type { WorkspaceAccessPort } from "@repo/workspace/client";
import { createApiApplication } from "@repo/application/api";
import { createOrganizationRouter } from "../src/routes/organization.route.js";

const databaseUrl = process.env.DATABASE_URL;
const describeWithDatabase = databaseUrl ? describe : describe.skip;

describeWithDatabase("Organization HTTP-to-PostgreSQL tenant boundary", () => {
  const client = databaseUrl ? createDatabaseClient(databaseUrl) : undefined;
  const persistence: PersistencePort | undefined = client
    ? createPostgresPersistenceAdapter(client)
    : undefined;
  const actorId = randomUUID();
  const otherOwnerId = randomUUID();
  const ownOrganizationId = randomUUID();
  const otherOrganizationId = randomUUID();
  let application: Awaited<ReturnType<typeof createApiApplication>> | undefined;

  const authentication: AuthenticationPort = {
    authenticate: vi.fn(async input => success({
      actorId,
      correlationId: input.context.correlationId
    }))
  };
  const workspaceAccess: WorkspaceAccessPort = {
    listAccessibleWorkspaceIds: vi.fn(async () => success([])),
    getWorkspaceAuthorizationContext: vi.fn(async () => success(null)),
    getProjectAuthorizationContext: vi.fn(async () => success(null))
  };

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
      [actorId, `api-owner-${actorId}@example.com`, {}, otherOwnerId, `api-owner-${otherOwnerId}@example.com`, {}]
    );
    const seeded = await persistence!.transaction(async session => {
      await session.query({
        text: 'INSERT INTO "organizations" ("id", "name", "created_by", "is_personal") VALUES ($1, $2, $3, false), ($4, $5, $6, false)',
        values: [ownOrganizationId, "HTTP tenant A", actorId, otherOrganizationId, "HTTP tenant B", otherOwnerId]
      });
      await session.query({
        text: 'INSERT INTO "organization_memberships" ("organization_id", "user_id", "role") VALUES ($1, $2, \'owner\'), ($3, $4, \'owner\')',
        values: [ownOrganizationId, actorId, otherOrganizationId, otherOwnerId]
      });
    });
    if (!seeded.ok) throw new Error(seeded.error.message);
    application = await createApiApplication({ authentication, workspaceAccess, persistence: persistence! });
  });

  afterAll(async () => {
    try {
      if (persistence) {
        await query('DELETE FROM "organizations" WHERE "id" IN ($1, $2)', [ownOrganizationId, otherOrganizationId]);
        await query('DELETE FROM "auth"."users" WHERE "id" IN ($1, $2)', [actorId, otherOwnerId]);
      }
    } finally {
      if (client) await client.end({ timeout: 5 });
    }
  });

  it("enforces tenant isolation across real HTTP routes, application authorization and PostgreSQL state", async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/v1/organizations", createOrganizationRouter(application!));
    const server = app.listen(0);
    await once(server, "listening");

    try {
      const address = server.address() as AddressInfo;
      const baseUrl = `http://127.0.0.1:${address.port}/api/v1/organizations`;
      const headers = { authorization: "Bearer integration-access-token" };

      const ownDirectory = await fetch(`${baseUrl}/${ownOrganizationId}`, { headers });
      expect(ownDirectory.status).toBe(200);
      expect(await ownDirectory.json()).toMatchObject({
        data: {
          organization: { id: ownOrganizationId, role: "owner" },
          members: expect.arrayContaining([expect.objectContaining({ userId: actorId, role: "owner" })])
        }
      });

      const visibleOrganizations = await fetch(baseUrl, { headers });
      expect(visibleOrganizations.status).toBe(200);
      const visiblePayload = await visibleOrganizations.json() as { data: { id: string }[] };
      expect(visiblePayload.data.map(item => item.id)).toContain(ownOrganizationId);
      expect(visiblePayload.data.map(item => item.id)).not.toContain(otherOrganizationId);

      const crossTenantRead = await fetch(`${baseUrl}/${otherOrganizationId}`, { headers });
      expect(crossTenantRead.status).toBe(403);
      expect(await crossTenantRead.json()).toMatchObject({
        error: { code: "ORGANIZATION_ACCESS_DENIED" }
      });

      const crossTenantRename = await fetch(`${baseUrl}/${otherOrganizationId}`, {
        method: "PATCH",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({
          name: "Unauthorized HTTP rename",
          expectedUpdatedAt: "2026-12-20T12:00:00.000Z"
        })
      });
      expect(crossTenantRename.status).toBe(403);

      const crossTenantInvite = await fetch(`${baseUrl}/${otherOrganizationId}/invitations`, {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ email: "attacker@example.com", role: "member" })
      });
      expect(crossTenantInvite.status).toBe(403);

      const crossTenantRoleChange = await fetch(`${baseUrl}/${otherOrganizationId}/members/${otherOwnerId}/role`, {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ currentRole: "owner", nextRole: "admin" })
      });
      expect(crossTenantRoleChange.status).toBe(403);

      const crossTenantRemoval = await fetch(`${baseUrl}/${otherOrganizationId}/members/${otherOwnerId}`, {
        method: "DELETE",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ targetRole: "owner" })
      });
      expect(crossTenantRemoval.status).toBe(403);

      const crossTenantTransfer = await fetch(`${baseUrl}/${otherOrganizationId}/ownership`, {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ nextOwnerId: actorId })
      });
      expect(crossTenantTransfer.status).toBe(403);

      const crossTenantDelete = await fetch(`${baseUrl}/${otherOrganizationId}`, {
        method: "DELETE",
        headers
      });
      expect(crossTenantDelete.status).toBe(403);

      const missingCredentials = await fetch(`${baseUrl}/${ownOrganizationId}`);
      expect(missingCredentials.status).toBe(401);
      expect(await missingCredentials.json()).toMatchObject({
        error: { code: "AUTH_CREDENTIALS_MISSING" }
      });
    } finally {
      server.close();
      await once(server, "close");
    }

    const organizations = await query<{ id: string; name: string }>(
      'SELECT "id", "name" FROM "organizations" WHERE "id" IN ($1, $2) ORDER BY "id"',
      [ownOrganizationId, otherOrganizationId]
    );
    expect(organizations).toEqual([
      { id: ownOrganizationId, name: "HTTP tenant A" },
      { id: otherOrganizationId, name: "HTTP tenant B" }
    ].sort((left, right) => left.id.localeCompare(right.id)));

    const memberships = await query<{ organization_id: string; user_id: string; role: string }>(
      'SELECT "organization_id", "user_id", "role" FROM "organization_memberships" WHERE "organization_id" IN ($1, $2) ORDER BY "organization_id"',
      [ownOrganizationId, otherOrganizationId]
    );
    expect(memberships).toEqual([
      { organization_id: ownOrganizationId, user_id: actorId, role: "owner" },
      { organization_id: otherOrganizationId, user_id: otherOwnerId, role: "owner" }
    ].sort((left, right) => left.organization_id.localeCompare(right.organization_id)));

    const invitations = await query<{ id: string }>(
      'SELECT "id" FROM "organization_invitations" WHERE "organization_id" = $1',
      [otherOrganizationId]
    );
    expect(invitations).toEqual([]);
  });
});
