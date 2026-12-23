import { failure, success } from "../contracts/result.js";
import type { ApplicationError, Result } from "../contracts/result.js";
import type { InvitationDeliveryIntent, InvitationDeliveryIntentRepositoryPort, InvitationDeliveryPayload, InvitationDeliveryTransportPort } from "../ports/invitation-delivery.js";
import type { SecretEncryptionPort } from "../ports/secret-encryption.js";
import { runWithLeaseHeartbeat } from "./lease-heartbeat.js";

const INVALID_PAYLOAD: ApplicationError = {
  code: "INVITATION_DELIVERY_PAYLOAD_INVALID",
  message: "The encrypted invitation delivery payload is invalid.",
  retryable: false
};

interface DeliveryCounts {
  readonly delivered: number;
  readonly retried: number;
  readonly failed: number;
  readonly skipped: number;
}

const EMPTY_COUNTS: DeliveryCounts = { delivered: 0, retried: 0, failed: 0, skipped: 0 };

export interface InvitationDeliveryDispatcher {
  run(input?: { readonly limit?: number }): Promise<Result<{
    readonly claimed: number;
    readonly delivered: number;
    readonly retried: number;
    readonly failed: number;
    readonly skipped: number;
  }>>;
}

export interface InvitationDeliveryDispatcherOptions {
  readonly repository: InvitationDeliveryIntentRepositoryPort;
  readonly encryption: SecretEncryptionPort;
  readonly transport: InvitationDeliveryTransportPort;
  readonly leaseDurationMs?: number;
  readonly maxAttempts?: number;
  readonly baseRetryDelayMs?: number;
  readonly maxRetryDelayMs?: number;
  /** Maximum number of claimed intents processed concurrently. Defaults to 5. */
  readonly concurrency?: number;
  /** Stable per-intent retry spread. Defaults to 20%; set to 0 to disable. */
  readonly retryJitterRatio?: number;
}

function decodePayload(value: string): Result<InvitationDeliveryPayload> {
  try {
    const payload: unknown = JSON.parse(value);
    if (!payload || typeof payload !== "object") return failure(INVALID_PAYLOAD);
    const candidate = payload as Record<string, unknown>;
    if (
      typeof candidate.recipientEmail !== "string" ||
      (candidate.recipientEmail.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(candidate.recipientEmail)) ||
      typeof candidate.invitationToken !== "string" ||
      !/^[A-Za-z0-9_-]{43}$/.test(candidate.invitationToken)
    ) return failure(INVALID_PAYLOAD);
    return success({
      recipientEmail: candidate.recipientEmail,
      invitationToken: candidate.invitationToken
    });
  } catch {
    return failure(INVALID_PAYLOAD);
  }
}

function retryDelay(attempt: number, base: number, maximum: number, intentId: string, jitterRatio: number): number {
  const exponential = Math.min(maximum, base * 2 ** Math.min(20, Math.max(0, attempt - 1)));
  if (jitterRatio === 0) return exponential;

  // FNV-1a gives a stable spread across intent IDs without runtime randomness.
  // A retry after process restart therefore receives the same delay.
  let hash = 0x811c9dc5;
  for (const character of `${intentId}:${attempt}`) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  const unit = hash / 0xffffffff;
  const factor = 1 - jitterRatio + unit * jitterRatio * 2;
  return Math.min(maximum, Math.max(1, Math.round(exponential * factor)));
}

function addCounts(left: DeliveryCounts, right: DeliveryCounts): DeliveryCounts {
  return {
    delivered: left.delivered + right.delivered,
    retried: left.retried + right.retried,
    failed: left.failed + right.failed,
    skipped: left.skipped + right.skipped
  };
}

export function createInvitationDeliveryDispatcher(
  options: InvitationDeliveryDispatcherOptions
): InvitationDeliveryDispatcher {
  const lease = options.leaseDurationMs ?? 60_000;
  const maxAttempts = options.maxAttempts ?? 8;
  const base = options.baseRetryDelayMs ?? 5_000;
  const maxDelay = options.maxRetryDelayMs ?? 3_600_000;
  const concurrency = options.concurrency ?? 5;
  const retryJitterRatio = options.retryJitterRatio ?? 0.2;

  async function processIntent(intent: InvitationDeliveryIntent): Promise<Result<DeliveryCounts>> {
    try {
      // Cancellation/reclaim may happen after the batch was claimed. Never
      // decrypt or contact the provider unless this fencing token is current.
      const active = await options.repository.isLeaseActive(intent.id, intent.leaseToken);
      if (!active.ok) return failure(active.error);
      if (!active.value) return success({ ...EMPTY_COUNTS, skipped: 1 });

      const context = {
        purpose: "invitation-delivery",
        tenantId: intent.tenantId,
        resourceType: intent.resourceType + "-invitation",
        resourceId: intent.resourceId,
        expiresAt: intent.expiresAt
      };

      let payload: Result<InvitationDeliveryPayload>;
      try {
        const decrypted = await options.encryption.decrypt({ envelope: intent.envelope, context });
        payload = decrypted.ok ? decodePayload(decrypted.value) : failure(decrypted.error);
      } catch {
        payload = failure({
          code: "SECRET_DECRYPTION_FAILED",
          message: "The invitation payload could not be decrypted.",
          retryable: false
        });
      }

      let error: ApplicationError = INVALID_PAYLOAD;
      if (payload.ok) {
        // Decryption can take long enough for an invitation to be accepted or
        // revoked. Revalidate again at the external-side-effect boundary.
        const beforeSend = await options.repository.isLeaseActive(intent.id, intent.leaseToken);
        if (!beforeSend.ok) return failure(beforeSend.error);
        if (!beforeSend.value) return success({ ...EMPTY_COUNTS, skipped: 1 });
        // Decryption may consume most of the original lease. Renew before the provider side effect.
        const renewed = await options.repository.renewLease(intent.id, intent.leaseToken, lease);
        if (!renewed.ok) {
          if (renewed.error.code === "INVITATION_DELIVERY_LEASE_LOST") {
            return success({ ...EMPTY_COUNTS, skipped: 1 });
          }
          return failure(renewed.error);
        }
        const delivery = await runWithLeaseHeartbeat({
          leaseDurationMs: lease,
          renewLease: () => options.repository.renewLease(intent.id, intent.leaseToken, lease),
          action: async (): Promise<Result<void>> => {
            try {
              return await options.transport.send({
                idempotencyKey: intent.id,
                recipientEmail: payload.value.recipientEmail,
                invitationToken: payload.value.invitationToken,
                resourceType: intent.resourceType,
                resourceId: intent.resourceId,
                expiresAt: intent.expiresAt
              });
            } catch {
              return failure({
                code: "INVITATION_DELIVERY_TRANSPORT_FAILED",
                message: "The invitation delivery transport failed.",
                retryable: true
              });
            }
          }
        });
        if (delivery.leaseLost) {
          return failure({
            code: "INVITATION_DELIVERY_LEASE_LOST",
            message: "The invitation delivery lease was lost during provider delivery.",
            retryable: true
          });
        }
        if (delivery.value.ok) {
          const acknowledged = await options.repository.markDelivered(intent.id, intent.leaseToken);
          return acknowledged.ok
            ? success({ ...EMPTY_COUNTS, delivered: 1 })
            : failure(acknowledged.error);
        }
        error = delivery.value.error;
      } else {
        error = payload.error;
      }

      const code = /^[A-Z0-9_]{1,96}$/.test(error.code)
        ? error.code
        : "INVITATION_DELIVERY_FAILED";
      if (!error.retryable || intent.attempts >= maxAttempts) {
        const terminal = await options.repository.markFailed(intent.id, intent.leaseToken, code);
        return terminal.ok
          ? success({ ...EMPTY_COUNTS, failed: 1 })
          : failure(terminal.error);
      }

      const scheduled = await options.repository.reschedule(
        intent.id,
        intent.leaseToken,
        retryDelay(intent.attempts, base, maxDelay, intent.id, retryJitterRatio),
        code
      );
      return scheduled.ok
        ? success({ ...EMPTY_COUNTS, retried: 1 })
        : failure(scheduled.error);
    } catch {
      return failure({
        code: "INVITATION_DELIVERY_PROCESSING_FAILED",
        message: "The invitation delivery batch could not be processed.",
        retryable: true
      });
    }
  }

  return {
    async run(input = {}) {
      const limit = input.limit ?? 25;
      if (
        !Number.isSafeInteger(limit) || limit < 1 || limit > 100 ||
        !Number.isSafeInteger(lease) || lease < 1_000 || lease > 900_000 ||
        !Number.isSafeInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 20 ||
        !Number.isSafeInteger(base) || base < 1 || base > 86_400_000 ||
        !Number.isSafeInteger(maxDelay) || maxDelay < base || maxDelay > 86_400_000 ||
        !Number.isSafeInteger(concurrency) || concurrency < 1 || concurrency > 20 ||
        !Number.isFinite(retryJitterRatio) || retryJitterRatio < 0 || retryJitterRatio > 0.5
      ) {
        return failure({
          code: "INVALID_INVITATION_DELIVERY_CONFIGURATION",
          message: "The invitation delivery worker configuration is invalid.",
          retryable: false
        });
      }

      const claimed = await options.repository.claim({ limit, leaseDurationMs: lease, maxAttempts });
      if (!claimed.ok) return claimed;

      let nextIndex = 0;
      let fatalError: ApplicationError | undefined;
      let counts: DeliveryCounts = EMPTY_COUNTS;
      const worker = async (): Promise<void> => {
        while (!fatalError) {
          const index = nextIndex++;
          if (index >= claimed.value.length) return;
          const processed = await processIntent(claimed.value[index]!);
          if (!processed.ok) {
            fatalError ??= processed.error;
            return;
          }
          counts = addCounts(counts, processed.value);
        }
      };

      const workerCount = Math.min(concurrency, claimed.value.length);
      await Promise.all(Array.from({ length: workerCount }, () => worker()));
      if (fatalError) {
        // A fatal repository/worker error must not strand the rest of this
        // already-claimed batch until lease expiry. Only indexes never handed
        // to a worker are released; in-flight work has settled above.
        for (let index = nextIndex; index < claimed.value.length; index += 1) {
          const unstarted = claimed.value[index]!;
          const released = await options.repository.releaseLease(unstarted.id, unstarted.leaseToken);
          if (!released.ok) return failure(released.error);
        }
        return failure(fatalError);
      }

      return success({
        claimed: claimed.value.length,
        delivered: counts.delivered,
        retried: counts.retried,
        failed: counts.failed,
        skipped: counts.skipped
      });
    }
  };
}
