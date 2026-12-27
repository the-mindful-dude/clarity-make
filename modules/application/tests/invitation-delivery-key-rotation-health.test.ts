import { describe, expect, it, vi } from "vitest";
import { failure, success } from "@repo/core/client";
import type { PersistencePort } from "@repo/core/client";
import { createPostgresInvitationDeliveryKeyRotationHealthReader } from "../src/maintenance.js";

describe("invitation delivery key-rotation health", () => {
  it("returns aggregate old-key backlog without exposing key or tenant identifiers", async () => {
    const query = vi.fn(async (statement: { text: string; values: readonly unknown[] }) => {
      expect(statement.text).toContain('"encrypted_payload" ->> \'keyId\' IS DISTINCT FROM $1');
      expect(statement.text).toContain('"expires_at" > clock_timestamp()');
      expect(statement.values).toEqual(["active-key"]);
      return success([{
        pending_rotation_count: "12",
        leased_historical_count: "3",
        historical_key_count: "2",
        oldest_pending_rotation_age_ms: "90000",
        unknown_envelope_count: "0"
      }]);
    });
    const reader = createPostgresInvitationDeliveryKeyRotationHealthReader({
      persistence: { query } as unknown as PersistencePort,
      activeKeyId: "active-key"
    });
    await expect(reader.read()).resolves.toEqual(success({
      pendingRotationCount: 12,
      leasedHistoricalCount: 3,
      historicalKeyCount: 2,
      oldestPendingRotationAgeMs: 90_000,
      unknownEnvelopeCount: 0
    }));
    expect(JSON.stringify(await reader.read())).not.toContain("active-key");
  });

  it("fails closed for invalid active key configuration and malformed aggregate results", async () => {
    const query = vi.fn(async () => success([{
      pending_rotation_count: "-1",
      leased_historical_count: "0",
      historical_key_count: "0",
      oldest_pending_rotation_age_ms: "0",
      unknown_envelope_count: "0"
    }]));
    const persistence = { query } as unknown as PersistencePort;
    await expect(createPostgresInvitationDeliveryKeyRotationHealthReader({
      persistence, activeKeyId: ""
    }).read()).resolves.toMatchObject({ ok: false, error: { code: "INVITATION_DELIVERY_ROTATION_HEALTH_UNAVAILABLE" } });
    expect(query).not.toHaveBeenCalled();
    await expect(createPostgresInvitationDeliveryKeyRotationHealthReader({
      persistence, activeKeyId: "active-key"
    }).read()).resolves.toMatchObject({ ok: false, error: { code: "INVITATION_DELIVERY_ROTATION_HEALTH_UNAVAILABLE" } });
  });

  it("normalizes persistence failures instead of returning adapter details", async () => {
    const persistence = {
      query: vi.fn(async () => failure({
        code: "DB_SECRET",
        message: "private database detail",
        retryable: true
      }))
    } as unknown as PersistencePort;
    await expect(createPostgresInvitationDeliveryKeyRotationHealthReader({
      persistence, activeKeyId: "active-key"
    }).read()).resolves.toMatchObject({
      ok: false,
      error: { code: "INVITATION_DELIVERY_ROTATION_HEALTH_UNAVAILABLE" }
    });
  });
});
