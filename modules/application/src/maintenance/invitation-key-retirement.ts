import { failure, success } from "@repo/core/client";
import type { PersistencePort, Result } from "@repo/core/client";

interface RetirementCountRow extends Record<string, unknown> {
  target_key_reference_count: unknown;
  unknown_live_envelope_count: unknown;
}

export interface InvitationDeliveryKeyRetirementAssessment {
  readonly eligible: boolean;
  readonly targetKeyReferenceCount: number;
  readonly unknownLiveEnvelopeCount: number;
  readonly gracePeriodMs: number;
  readonly graceRemainingMs: number;
  readonly blockers: readonly (
    | "delivery_consumers_not_drained"
    | "historical_key_still_referenced"
    | "unknown_live_envelope"
    | "drain_grace_period_not_elapsed"
  )[];
}

const RETIREMENT_ASSESSMENT_UNAVAILABLE = {
  code: "INVITATION_DELIVERY_KEY_RETIREMENT_ASSESSMENT_UNAVAILABLE",
  message: "Invitation delivery key-retirement eligibility could not be assessed.",
  retryable: true
} as const;

function count(value: unknown): number | undefined {
  const parsed = typeof value === "number" || typeof value === "string" ? Number(value) : Number.NaN;
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : undefined;
}

/**
 * Performs a deliberately conservative, key-targeted retirement assessment.
 *
 * The database check counts ciphertext references in every retained delivery
 * intent state, not only live queue entries. Unknown envelopes in live work
 * also block retirement. The caller must attest that every delivery consumer
 * (API replicas, maintenance processes and any external dispatcher) is drained;
 * the grace clock starts at that confirmed drain timestamp. This assessment
 * covers invitation-delivery storage only, not other ciphertext domains or
 * backups, and is not a substitute for the deployment's global key inventory.
 */
export async function assessPostgresInvitationDeliveryKeyRetirement(input: {
  readonly persistence: PersistencePort;
  readonly targetKeyId: string;
  readonly allDeliveryConsumersDrained: boolean;
  readonly consumersDrainedAt: Date | string;
  readonly gracePeriodMs: number;
  readonly now?: Date;
}): Promise<Result<InvitationDeliveryKeyRetirementAssessment>> {
  if (
    !input.targetKeyId || input.targetKeyId.length > 128 ||
    !Number.isSafeInteger(input.gracePeriodMs) || input.gracePeriodMs < 0
  ) return failure(RETIREMENT_ASSESSMENT_UNAVAILABLE);

  const drainedAt = input.consumersDrainedAt instanceof Date
    ? input.consumersDrainedAt
    : new Date(input.consumersDrainedAt);
  const now = input.now ?? new Date();
  if (!Number.isFinite(drainedAt.getTime()) || !Number.isFinite(now.getTime()) || drainedAt.getTime() > now.getTime()) {
    return failure(RETIREMENT_ASSESSMENT_UNAVAILABLE);
  }

  try {
    const result = await input.persistence.query<RetirementCountRow>({
      text: `WITH "decoded_intents" AS (
        SELECT "status", "expires_at",
          CASE
            WHEN jsonb_typeof("encrypted_payload") = 'object'
              THEN "encrypted_payload"
            WHEN jsonb_typeof("encrypted_payload") = 'string'
              AND pg_input_is_valid("encrypted_payload" #>> '{}', 'jsonb')
              THEN ("encrypted_payload" #>> '{}')::jsonb
            ELSE NULL
          END AS "envelope"
        FROM "invitation_delivery_intents"
      ), "intents" AS (
        SELECT "status", "expires_at", "envelope",
          CASE
            WHEN jsonb_typeof("envelope" -> 'keyId') = 'string'
              THEN "envelope" ->> 'keyId'
            ELSE NULL
          END AS "key_id"
        FROM "decoded_intents"
      )
      SELECT
        CAST(COUNT(*) FILTER (WHERE "key_id" = $1) AS text) AS "target_key_reference_count",
        CAST(COUNT(*) FILTER (
          WHERE ("status" = 'leased' OR ("status" = 'pending' AND "expires_at" > clock_timestamp()))
            AND (
              jsonb_typeof("envelope") <> 'object'
              OR "envelope" IS NULL
              OR COALESCE(jsonb_typeof("envelope" -> 'formatVersion') <> 'number', TRUE)
              OR "envelope" ->> 'formatVersion' <> '1'
              OR jsonb_typeof("envelope" -> 'keyId') <> 'string'
              OR BTRIM(COALESCE("envelope" ->> 'keyId', '')) = ''
              OR jsonb_typeof("envelope" -> 'algorithm') <> 'string'
              OR BTRIM(COALESCE("envelope" ->> 'algorithm', '')) = ''
              OR "envelope" ->> 'algorithm' <> 'AES-256-GCM'
              OR jsonb_typeof("envelope" -> 'nonce') <> 'string'
              OR BTRIM(COALESCE("envelope" ->> 'nonce', '')) = ''
              OR COALESCE("envelope" ->> 'nonce' !~ '^[A-Za-z0-9_-]{16}
              OR jsonb_typeof("envelope" -> 'authenticationTag') <> 'string'
              OR BTRIM(COALESCE("envelope" ->> 'authenticationTag', '')) = ''
              OR COALESCE("envelope" ->> 'authenticationTag' !~ '^[A-Za-z0-9_-]{22}
              OR jsonb_typeof("envelope" -> 'ciphertext') <> 'string'
              OR BTRIM(COALESCE("envelope" ->> 'ciphertext', '')) = ''
              OR COALESCE("envelope" ->> 'ciphertext' !~ '^[A-Za-z0-9_-]*
            )
        ) AS text) AS "unknown_live_envelope_count"
      FROM "intents"`,
      values: [input.targetKeyId]
    });
    if (!result.ok || !result.value[0]) return failure(RETIREMENT_ASSESSMENT_UNAVAILABLE);
    const targetKeyReferenceCount = count(result.value[0].target_key_reference_count);
    const unknownLiveEnvelopeCount = count(result.value[0].unknown_live_envelope_count);
    if (targetKeyReferenceCount === undefined || unknownLiveEnvelopeCount === undefined) {
      return failure(RETIREMENT_ASSESSMENT_UNAVAILABLE);
    }

    const graceRemainingMs = Math.max(0, input.gracePeriodMs - (now.getTime() - drainedAt.getTime()));
    const blockers: InvitationDeliveryKeyRetirementAssessment["blockers"][number][] = [];
    if (!input.allDeliveryConsumersDrained) blockers.push("delivery_consumers_not_drained");
    if (targetKeyReferenceCount > 0) blockers.push("historical_key_still_referenced");
    if (unknownLiveEnvelopeCount > 0) blockers.push("unknown_live_envelope");
    if (graceRemainingMs > 0) blockers.push("drain_grace_period_not_elapsed");

    return success({
      eligible: blockers.length === 0,
      targetKeyReferenceCount,
      unknownLiveEnvelopeCount,
      gracePeriodMs: input.gracePeriodMs,
      graceRemainingMs,
      blockers
    });
  } catch {
    return failure(RETIREMENT_ASSESSMENT_UNAVAILABLE);
  }
}
, TRUE)
              OR jsonb_typeof("envelope" -> 'authenticationTag') <> 'string'
              OR BTRIM(COALESCE("envelope" ->> 'authenticationTag', '')) = ''
              OR jsonb_typeof("envelope" -> 'ciphertext') <> 'string'
              OR BTRIM(COALESCE("envelope" ->> 'ciphertext', '')) = ''
            )
        ) AS text) AS "unknown_live_envelope_count"
      FROM "intents"`,
      values: [input.targetKeyId]
    });
    if (!result.ok || !result.value[0]) return failure(RETIREMENT_ASSESSMENT_UNAVAILABLE);
    const targetKeyReferenceCount = count(result.value[0].target_key_reference_count);
    const unknownLiveEnvelopeCount = count(result.value[0].unknown_live_envelope_count);
    if (targetKeyReferenceCount === undefined || unknownLiveEnvelopeCount === undefined) {
      return failure(RETIREMENT_ASSESSMENT_UNAVAILABLE);
    }

    const graceRemainingMs = Math.max(0, input.gracePeriodMs - (now.getTime() - drainedAt.getTime()));
    const blockers: InvitationDeliveryKeyRetirementAssessment["blockers"][number][] = [];
    if (!input.allDeliveryConsumersDrained) blockers.push("delivery_consumers_not_drained");
    if (targetKeyReferenceCount > 0) blockers.push("historical_key_still_referenced");
    if (unknownLiveEnvelopeCount > 0) blockers.push("unknown_live_envelope");
    if (graceRemainingMs > 0) blockers.push("drain_grace_period_not_elapsed");

    return success({
      eligible: blockers.length === 0,
      targetKeyReferenceCount,
      unknownLiveEnvelopeCount,
      gracePeriodMs: input.gracePeriodMs,
      graceRemainingMs,
      blockers
    });
  } catch {
    return failure(RETIREMENT_ASSESSMENT_UNAVAILABLE);
  }
}
, TRUE)
              OR jsonb_typeof("envelope" -> 'ciphertext') <> 'string'
              OR BTRIM(COALESCE("envelope" ->> 'ciphertext', '')) = ''
            )
        ) AS text) AS "unknown_live_envelope_count"
      FROM "intents"`,
      values: [input.targetKeyId]
    });
    if (!result.ok || !result.value[0]) return failure(RETIREMENT_ASSESSMENT_UNAVAILABLE);
    const targetKeyReferenceCount = count(result.value[0].target_key_reference_count);
    const unknownLiveEnvelopeCount = count(result.value[0].unknown_live_envelope_count);
    if (targetKeyReferenceCount === undefined || unknownLiveEnvelopeCount === undefined) {
      return failure(RETIREMENT_ASSESSMENT_UNAVAILABLE);
    }

    const graceRemainingMs = Math.max(0, input.gracePeriodMs - (now.getTime() - drainedAt.getTime()));
    const blockers: InvitationDeliveryKeyRetirementAssessment["blockers"][number][] = [];
    if (!input.allDeliveryConsumersDrained) blockers.push("delivery_consumers_not_drained");
    if (targetKeyReferenceCount > 0) blockers.push("historical_key_still_referenced");
    if (unknownLiveEnvelopeCount > 0) blockers.push("unknown_live_envelope");
    if (graceRemainingMs > 0) blockers.push("drain_grace_period_not_elapsed");

    return success({
      eligible: blockers.length === 0,
      targetKeyReferenceCount,
      unknownLiveEnvelopeCount,
      gracePeriodMs: input.gracePeriodMs,
      graceRemainingMs,
      blockers
    });
  } catch {
    return failure(RETIREMENT_ASSESSMENT_UNAVAILABLE);
  }
}
, TRUE)
              OR jsonb_typeof("envelope" -> 'authenticationTag') <> 'string'
              OR BTRIM(COALESCE("envelope" ->> 'authenticationTag', '')) = ''
              OR jsonb_typeof("envelope" -> 'ciphertext') <> 'string'
              OR BTRIM(COALESCE("envelope" ->> 'ciphertext', '')) = ''
            )
        ) AS text) AS "unknown_live_envelope_count"
      FROM "intents"`,
      values: [input.targetKeyId]
    });
    if (!result.ok || !result.value[0]) return failure(RETIREMENT_ASSESSMENT_UNAVAILABLE);
    const targetKeyReferenceCount = count(result.value[0].target_key_reference_count);
    const unknownLiveEnvelopeCount = count(result.value[0].unknown_live_envelope_count);
    if (targetKeyReferenceCount === undefined || unknownLiveEnvelopeCount === undefined) {
      return failure(RETIREMENT_ASSESSMENT_UNAVAILABLE);
    }

    const graceRemainingMs = Math.max(0, input.gracePeriodMs - (now.getTime() - drainedAt.getTime()));
    const blockers: InvitationDeliveryKeyRetirementAssessment["blockers"][number][] = [];
    if (!input.allDeliveryConsumersDrained) blockers.push("delivery_consumers_not_drained");
    if (targetKeyReferenceCount > 0) blockers.push("historical_key_still_referenced");
    if (unknownLiveEnvelopeCount > 0) blockers.push("unknown_live_envelope");
    if (graceRemainingMs > 0) blockers.push("drain_grace_period_not_elapsed");

    return success({
      eligible: blockers.length === 0,
      targetKeyReferenceCount,
      unknownLiveEnvelopeCount,
      gracePeriodMs: input.gracePeriodMs,
      graceRemainingMs,
      blockers
    });
  } catch {
    return failure(RETIREMENT_ASSESSMENT_UNAVAILABLE);
  }
}
, TRUE)
            )
        ) AS text) AS "unknown_live_envelope_count"
      FROM "intents"`,
      values: [input.targetKeyId]
    });
    if (!result.ok || !result.value[0]) return failure(RETIREMENT_ASSESSMENT_UNAVAILABLE);
    const targetKeyReferenceCount = count(result.value[0].target_key_reference_count);
    const unknownLiveEnvelopeCount = count(result.value[0].unknown_live_envelope_count);
    if (targetKeyReferenceCount === undefined || unknownLiveEnvelopeCount === undefined) {
      return failure(RETIREMENT_ASSESSMENT_UNAVAILABLE);
    }

    const graceRemainingMs = Math.max(0, input.gracePeriodMs - (now.getTime() - drainedAt.getTime()));
    const blockers: InvitationDeliveryKeyRetirementAssessment["blockers"][number][] = [];
    if (!input.allDeliveryConsumersDrained) blockers.push("delivery_consumers_not_drained");
    if (targetKeyReferenceCount > 0) blockers.push("historical_key_still_referenced");
    if (unknownLiveEnvelopeCount > 0) blockers.push("unknown_live_envelope");
    if (graceRemainingMs > 0) blockers.push("drain_grace_period_not_elapsed");

    return success({
      eligible: blockers.length === 0,
      targetKeyReferenceCount,
      unknownLiveEnvelopeCount,
      gracePeriodMs: input.gracePeriodMs,
      graceRemainingMs,
      blockers
    });
  } catch {
    return failure(RETIREMENT_ASSESSMENT_UNAVAILABLE);
  }
}
, TRUE)
              OR jsonb_typeof("envelope" -> 'authenticationTag') <> 'string'
              OR BTRIM(COALESCE("envelope" ->> 'authenticationTag', '')) = ''
              OR jsonb_typeof("envelope" -> 'ciphertext') <> 'string'
              OR BTRIM(COALESCE("envelope" ->> 'ciphertext', '')) = ''
            )
        ) AS text) AS "unknown_live_envelope_count"
      FROM "intents"`,
      values: [input.targetKeyId]
    });
    if (!result.ok || !result.value[0]) return failure(RETIREMENT_ASSESSMENT_UNAVAILABLE);
    const targetKeyReferenceCount = count(result.value[0].target_key_reference_count);
    const unknownLiveEnvelopeCount = count(result.value[0].unknown_live_envelope_count);
    if (targetKeyReferenceCount === undefined || unknownLiveEnvelopeCount === undefined) {
      return failure(RETIREMENT_ASSESSMENT_UNAVAILABLE);
    }

    const graceRemainingMs = Math.max(0, input.gracePeriodMs - (now.getTime() - drainedAt.getTime()));
    const blockers: InvitationDeliveryKeyRetirementAssessment["blockers"][number][] = [];
    if (!input.allDeliveryConsumersDrained) blockers.push("delivery_consumers_not_drained");
    if (targetKeyReferenceCount > 0) blockers.push("historical_key_still_referenced");
    if (unknownLiveEnvelopeCount > 0) blockers.push("unknown_live_envelope");
    if (graceRemainingMs > 0) blockers.push("drain_grace_period_not_elapsed");

    return success({
      eligible: blockers.length === 0,
      targetKeyReferenceCount,
      unknownLiveEnvelopeCount,
      gracePeriodMs: input.gracePeriodMs,
      graceRemainingMs,
      blockers
    });
  } catch {
    return failure(RETIREMENT_ASSESSMENT_UNAVAILABLE);
  }
}
, TRUE)
              OR jsonb_typeof("envelope" -> 'ciphertext') <> 'string'
              OR BTRIM(COALESCE("envelope" ->> 'ciphertext', '')) = ''
            )
        ) AS text) AS "unknown_live_envelope_count"
      FROM "intents"`,
      values: [input.targetKeyId]
    });
    if (!result.ok || !result.value[0]) return failure(RETIREMENT_ASSESSMENT_UNAVAILABLE);
    const targetKeyReferenceCount = count(result.value[0].target_key_reference_count);
    const unknownLiveEnvelopeCount = count(result.value[0].unknown_live_envelope_count);
    if (targetKeyReferenceCount === undefined || unknownLiveEnvelopeCount === undefined) {
      return failure(RETIREMENT_ASSESSMENT_UNAVAILABLE);
    }

    const graceRemainingMs = Math.max(0, input.gracePeriodMs - (now.getTime() - drainedAt.getTime()));
    const blockers: InvitationDeliveryKeyRetirementAssessment["blockers"][number][] = [];
    if (!input.allDeliveryConsumersDrained) blockers.push("delivery_consumers_not_drained");
    if (targetKeyReferenceCount > 0) blockers.push("historical_key_still_referenced");
    if (unknownLiveEnvelopeCount > 0) blockers.push("unknown_live_envelope");
    if (graceRemainingMs > 0) blockers.push("drain_grace_period_not_elapsed");

    return success({
      eligible: blockers.length === 0,
      targetKeyReferenceCount,
      unknownLiveEnvelopeCount,
      gracePeriodMs: input.gracePeriodMs,
      graceRemainingMs,
      blockers
    });
  } catch {
    return failure(RETIREMENT_ASSESSMENT_UNAVAILABLE);
  }
}
, TRUE)
              OR jsonb_typeof("envelope" -> 'authenticationTag') <> 'string'
              OR BTRIM(COALESCE("envelope" ->> 'authenticationTag', '')) = ''
              OR jsonb_typeof("envelope" -> 'ciphertext') <> 'string'
              OR BTRIM(COALESCE("envelope" ->> 'ciphertext', '')) = ''
            )
        ) AS text) AS "unknown_live_envelope_count"
      FROM "intents"`,
      values: [input.targetKeyId]
    });
    if (!result.ok || !result.value[0]) return failure(RETIREMENT_ASSESSMENT_UNAVAILABLE);
    const targetKeyReferenceCount = count(result.value[0].target_key_reference_count);
    const unknownLiveEnvelopeCount = count(result.value[0].unknown_live_envelope_count);
    if (targetKeyReferenceCount === undefined || unknownLiveEnvelopeCount === undefined) {
      return failure(RETIREMENT_ASSESSMENT_UNAVAILABLE);
    }

    const graceRemainingMs = Math.max(0, input.gracePeriodMs - (now.getTime() - drainedAt.getTime()));
    const blockers: InvitationDeliveryKeyRetirementAssessment["blockers"][number][] = [];
    if (!input.allDeliveryConsumersDrained) blockers.push("delivery_consumers_not_drained");
    if (targetKeyReferenceCount > 0) blockers.push("historical_key_still_referenced");
    if (unknownLiveEnvelopeCount > 0) blockers.push("unknown_live_envelope");
    if (graceRemainingMs > 0) blockers.push("drain_grace_period_not_elapsed");

    return success({
      eligible: blockers.length === 0,
      targetKeyReferenceCount,
      unknownLiveEnvelopeCount,
      gracePeriodMs: input.gracePeriodMs,
      graceRemainingMs,
      blockers
    });
  } catch {
    return failure(RETIREMENT_ASSESSMENT_UNAVAILABLE);
  }
}
