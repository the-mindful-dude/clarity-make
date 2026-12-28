import { describe, expect, it, vi } from "vitest";
import { failure, success } from "@repo/core/client";
import type { PersistencePort } from "@repo/core/client";
import { assessPostgresInvitationDeliveryKeyRetirement } from "../src/maintenance/invitation-key-retirement.js";

describe("invitation delivery key-retirement assessment", () => {
  const base = {
    targetKeyId: "retiring-key-v1",
    allDeliveryConsumersDrained: true,
    consumersDrainedAt: "2026-12-27T10:00:00.000Z",
    gracePeriodMs: 60 * 60_000,
    now: new Date("2026-12-27T12:00:00.000Z")
  } as const;

  it("allows retirement only after a target-key-wide zero-reference check and completed drain grace", async () => {
    const query = vi.fn(async (statement: { text: string; values: readonly unknown[] }) => {
      expect(statement.text).toContain('COUNT(*) FILTER (WHERE "key_id" = $1)');
      expect(statement.text).toContain('"status" = \'leased\'');
      expect(statement.text).toContain('"status" = \'pending\'');
      expect(statement.text).toContain('"envelope" -> \'authenticationTag\'');
      expect(statement.text).toContain('"envelope" -> \'formatVersion\'');
      expect(statement.text).toContain("'AES-256-GCM'");
      expect(statement.text).toContain("char_length(\"envelope\" ->> 'nonce') <> 16");
      expect(statement.text).toContain("char_length(\"envelope\" ->> 'authenticationTag') <> 22");
      expect(statement.values).toEqual(["retiring-key-v1"]);
      return success([{
        target_key_reference_count: "0",
        unknown_live_envelope_count: "0"
      }]);
    });
    const result = await assessPostgresInvitationDeliveryKeyRetirement({
      ...base,
      persistence: { query } as unknown as PersistencePort
    });
    expect(result).toEqual(success({
      eligible: true,
      targetKeyReferenceCount: 0,
      unknownLiveEnvelopeCount: 0,
      gracePeriodMs: 3_600_000,
      graceRemainingMs: 0,
      blockers: []
    }));
    expect(JSON.stringify(result)).not.toContain("retiring-key-v1");
  });

  it("blocks on retained ciphertext references, unknown live envelopes, and incomplete drain attestation", async () => {
    const persistence = {
      query: vi.fn(async () => success([{
        target_key_reference_count: "4",
        unknown_live_envelope_count: "2"
      }]))
    } as unknown as PersistencePort;
    await expect(assessPostgresInvitationDeliveryKeyRetirement({
      ...base,
      allDeliveryConsumersDrained: false,
      persistence
    })).resolves.toEqual(success({
      eligible: false,
      targetKeyReferenceCount: 4,
      unknownLiveEnvelopeCount: 2,
      gracePeriodMs: 3_600_000,
      graceRemainingMs: 0,
      blockers: [
        "delivery_consumers_not_drained",
        "historical_key_still_referenced",
        "unknown_live_envelope"
      ]
    }));
  });

  it("keeps retirement blocked until the full post-drain grace interval elapses", async () => {
    const persistence = {
      query: vi.fn(async () => success([{
        target_key_reference_count: "0",
        unknown_live_envelope_count: "0"
      }]))
    } as unknown as PersistencePort;
    await expect(assessPostgresInvitationDeliveryKeyRetirement({
      ...base,
      consumersDrainedAt: "2026-12-27T11:30:00.000Z",
      persistence
    })).resolves.toMatchObject({
      ok: true,
      value: {
        eligible: false,
        graceRemainingMs: 30 * 60_000,
        blockers: ["drain_grace_period_not_elapsed"]
      }
    });
  });

  it("fails closed for invalid attestations, malformed counts, and persistence failures", async () => {
    const persistence = {
      query: vi.fn(async () => success([{
        target_key_reference_count: "-1",
        unknown_live_envelope_count: "0"
      }]))
    } as unknown as PersistencePort;
    await expect(assessPostgresInvitationDeliveryKeyRetirement({
      ...base, consumersDrainedAt: "not-a-date", persistence
    })).resolves.toMatchObject({ ok: false });
    expect(persistence.query).not.toHaveBeenCalled();
    await expect(assessPostgresInvitationDeliveryKeyRetirement({
      ...base, persistence
    })).resolves.toMatchObject({ ok: false });
    const failed = { query: vi.fn(async () => failure({
      code: "DB_PRIVATE", message: "private database error", retryable: true
    })) } as unknown as PersistencePort;
    const result = await assessPostgresInvitationDeliveryKeyRetirement({
      ...base, persistence: failed
    });
    expect(result).toMatchObject({
      ok: false,
      error: { code: "INVITATION_DELIVERY_KEY_RETIREMENT_ASSESSMENT_UNAVAILABLE" }
    });
    expect(JSON.stringify(result)).not.toContain("private database error");
  });
});
