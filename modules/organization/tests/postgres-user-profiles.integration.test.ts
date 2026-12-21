import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabaseClient } from "@neuron/db/server";
import { createPostgresPersistenceAdapter } from "@repo/core/server";
import type { PersistencePort } from "@repo/core/client";

const databaseUrl = process.env.DATABASE_URL;
const describeWithDatabase = databaseUrl ? describe : describe.skip;

describeWithDatabase("PostgreSQL Organization user profile projection", () => {
  const client = databaseUrl ? createDatabaseClient(databaseUrl) : undefined;
  const persistence: PersistencePort | undefined = client
    ? createPostgresPersistenceAdapter(client)
    : undefined;
  const userId = randomUUID();
  const deletionUserId = randomUUID();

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
      'INSERT INTO "auth"."users" ("id", "email", "email_confirmed_at", "raw_user_meta_data") VALUES ($1, $2, NULL, $3::jsonb), ($4, $5, NULL, $6::jsonb)',
      [
        userId, "Member@Example.com", JSON.stringify({
          full_name: "Initial Member",
          avatar_url: "https://cdn.example.com/initial.png"
        }),
        deletionUserId, "delete@example.com", JSON.stringify({ full_name: "Delete Me" })
      ]
    );
  });

  afterAll(async () => {
    try {
      if (persistence) {
        await query('DELETE FROM "auth"."users" WHERE "id" = ANY($1::uuid[])', [[userId, deletionUserId]]);
      }
    } finally {
      if (client) await client.end({ timeout: 5 });
    }
  });

  it("synchronizes profile changes and never marks an unverified email as verified", async () => {
    const metadataType = await query<{ metadata_type: string }>(
      'SELECT pg_typeof("raw_user_meta_data")::text AS "metadata_type" FROM "auth"."users" WHERE "id" = $1',
      [userId]
    );
    expect(metadataType).toEqual([{ metadata_type: "jsonb" }]);

    const persistedIdentity = await query<{ raw_user_meta_data: Record<string, unknown> }>(
      'SELECT "raw_user_meta_data" FROM "auth"."users" WHERE "id" = $1',
      [userId]
    );
    expect(persistedIdentity[0]?.raw_user_meta_data).toEqual({
      full_name: "Initial Member",
      avatar_url: "https://cdn.example.com/initial.png"
    });

    const initial = await query<{
      email: string | null;
      email_verified: boolean;
      display_name: string | null;
      avatar_url: string | null;
    }>(
      'SELECT "email", "email_verified", "display_name", "avatar_url" FROM "organization_user_profiles" WHERE "user_id" = $1',
      [userId]
    );
    expect(initial).toEqual([{
      email: "member@example.com",
      email_verified: false,
      display_name: "Initial Member",
      avatar_url: "https://cdn.example.com/initial.png"
    }]);

    await query(
      'UPDATE "auth"."users" SET "email_confirmed_at" = now(), "raw_user_meta_data" = $2::jsonb WHERE "id" = $1',
      [userId, JSON.stringify({
        full_name: "Updated Member",
        avatar_url: "https://cdn.example.com/updated.png"
      })]
    );

    const updated = await query<{
      email: string | null;
      email_verified: boolean;
      display_name: string | null;
      avatar_url: string | null;
    }>(
      'SELECT "email", "email_verified", "display_name", "avatar_url" FROM "organization_user_profiles" WHERE "user_id" = $1',
      [userId]
    );
    expect(updated).toEqual([{
      email: "member@example.com",
      email_verified: true,
      display_name: "Updated Member",
      avatar_url: "https://cdn.example.com/updated.png"
    }]);
  });

  it("removes the profile projection when the provider identity is deleted", async () => {
    await query('DELETE FROM "auth"."users" WHERE "id" = $1', [deletionUserId]);
    const profiles = await query('SELECT "user_id" FROM "organization_user_profiles" WHERE "user_id" = $1', [deletionUserId]);
    expect(profiles).toEqual([]);
  });

  it("uses supported provider metadata fallbacks and rejects unsafe avatar schemes", async () => {
    const fallbackUserId = randomUUID();
    try {
      await query(
        'INSERT INTO "auth"."users" ("id", "email", "raw_user_meta_data") VALUES ($1, $2, $3::jsonb)',
        [fallbackUserId, "fallback@example.com", JSON.stringify({
          full_name: "",
          name: "Fallback Name",
          avatar_url: "javascript:alert(1)",
          picture: "https://cdn.example.com/provider-picture.png"
        })]
      );
      const profiles = await query<{
        display_name: string | null;
        avatar_url: string | null;
      }>(
        'SELECT "display_name", "avatar_url" FROM "organization_user_profiles" WHERE "user_id" = $1',
        [fallbackUserId]
      );
      expect(profiles).toEqual([{
        display_name: "Fallback Name",
        avatar_url: "https://cdn.example.com/provider-picture.png"
      }]);
    } finally {
      await query('DELETE FROM "auth"."users" WHERE "id" = $1', [fallbackUserId]);
    }
  });
});