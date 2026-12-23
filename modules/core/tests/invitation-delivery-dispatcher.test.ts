import { describe, expect, it, vi } from "vitest";
import { failure, success } from "../src/contracts/result.js";
import type { InvitationDeliveryIntent, InvitationDeliveryTransportPort } from "../src/ports/invitation-delivery.js";
import type { SecretCiphertextEnvelope, SecretEncryptionPort } from "../src/ports/secret-encryption.js";
import { createInvitationDeliveryDispatcher } from "../src/events/invitation-delivery-dispatcher.js";

const envelope: SecretCiphertextEnvelope = {
  formatVersion: 1,
  algorithm: "AES-256-GCM",
  keyId: "test-key",
  nonce: "AAAAAAAAAAAAAAAA",
  authenticationTag: "AAAAAAAAAAAAAAAAAAAAAA",
  ciphertext: "encrypted"
};

function createIntent(overrides: Partial<InvitationDeliveryIntent> = {}): InvitationDeliveryIntent {
  return {
    id: "intent-1",
    tenantId: "tenant-1",
    resourceType: "organization",
    resourceId: "invitation-1",
    expiresAt: "2027-01-01T00:00:00.000Z",
    envelope,
    leaseToken: "lease-1",
    attempts: 1,
    ...overrides
  };
}

function createHarness(options: {
  readonly decrypt?: SecretEncryptionPort["decrypt"];
  readonly send?: InvitationDeliveryTransportPort["send"];
  readonly attempts?: number;
  readonly leaseActive?: boolean;
  readonly intents?: readonly InvitationDeliveryIntent[];
} = {}) {
  const intent = createIntent(options.attempts ? { attempts: options.attempts } : {});
  const repository = {
    claim: vi.fn(async () => success(options.intents ?? [intent])),
    isLeaseActive: vi.fn(async () => success(options.leaseActive ?? true)),
    renewLease: vi.fn(async () => success(undefined)),
    markDelivered: vi.fn(async () => success(undefined)),
    reschedule: vi.fn(async () => success(undefined)),
    markFailed: vi.fn(async () => success(undefined)),
    releaseLease: vi.fn(async () => success(undefined))
  };
  const encryption = {
    decrypt: options.decrypt ?? vi.fn(async () => success(JSON.stringify({
      recipientEmail: "person@example.com",
      invitationToken: "A".repeat(43)
    })))
  };
  const transport = {
    send: options.send ?? vi.fn(async () => success(undefined))
  };
  const dispatcher = createInvitationDeliveryDispatcher({
    repository: repository as never,
    encryption: encryption as never,
    transport: transport as never
  });
  return { dispatcher, repository, encryption, transport, intent };
}

describe("invitation delivery dispatcher", () => {
  it("decrypts with the persisted tenant/resource/expiry context and delivers idempotently", async () => {
    const harness = createHarness();
    await expect(harness.dispatcher.run({ limit: 4 })).resolves.toEqual(success({
      claimed: 1, delivered: 1, retried: 0, failed: 0, skipped: 0
    }));
    expect(harness.encryption.decrypt).toHaveBeenCalledWith({
      envelope,
      context: {
        purpose: "invitation-delivery",
        tenantId: "tenant-1",
        resourceType: "organization-invitation",
        resourceId: "invitation-1",
        expiresAt: "2027-01-01T00:00:00.000Z"
      }
    });
    expect(harness.transport.send).toHaveBeenCalledWith(expect.objectContaining({
      idempotencyKey: "intent-1",
      recipientEmail: "person@example.com",
      invitationToken: "A".repeat(43)
    }));
    expect(harness.repository.claim).toHaveBeenCalledWith({ limit: 4, leaseDurationMs: 60_000, maxAttempts: 8 });
    expect(harness.repository.renewLease).toHaveBeenCalledWith("intent-1", "lease-1", 60_000);
    expect(harness.repository.markDelivered).toHaveBeenCalledWith("intent-1", "lease-1");
  });

  it("renews the invitation lease throughout a slow provider request", async () => {
    vi.useFakeTimers();
    try {
      let finishSend!: (value: ReturnType<typeof success<void>>) => void;
      let started!: () => void;
      const sendStarted = new Promise<void>(resolve => { started = resolve; });
      const harness = createHarness({
        send: vi.fn(() => {
          started();
          return new Promise<ReturnType<typeof success<void>>>(resolve => { finishSend = resolve; });
        })
      });
      const run = harness.dispatcher.run();
      await sendStarted;
      await vi.advanceTimersByTimeAsync(120_000);
      expect(harness.repository.renewLease).toHaveBeenCalledTimes(7);
      finishSend(success(undefined));
      await expect(run).resolves.toEqual(success({ claimed: 1, delivered: 1, retried: 0, failed: 0, skipped: 0 }));
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not acknowledge or reschedule when a heartbeat loses the invitation lease during send", async () => {
    vi.useFakeTimers();
    try {
      let finishSend!: (value: ReturnType<typeof success<void>>) => void;
      let started!: () => void;
      const sendStarted = new Promise<void>(resolve => { started = resolve; });
      const harness = createHarness({
        send: vi.fn(() => {
          started();
          return new Promise<ReturnType<typeof success<void>>>(resolve => { finishSend = resolve; });
        })
      });
      harness.repository.renewLease
        .mockResolvedValueOnce(success(undefined))
        .mockResolvedValueOnce(failure({ code: "INVITATION_DELIVERY_LEASE_LOST", message: "Lease lost", retryable: false }));
      const run = harness.dispatcher.run();
      await sendStarted;
      await vi.advanceTimersByTimeAsync(20_000);
      finishSend(success(undefined));
      await expect(run).resolves.toMatchObject({ ok: false, error: { code: "INVITATION_DELIVERY_LEASE_LOST" } });
      expect(harness.repository.markDelivered).not.toHaveBeenCalled();
      expect(harness.repository.reschedule).not.toHaveBeenCalled();
      expect(harness.repository.markFailed).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("reschedules retryable transport failures with bounded exponential backoff", async () => {
    const harness = createHarness({
      send: vi.fn(async () => failure({
        code: "MAIL_PROVIDER_BUSY",
        message: "Unavailable",
        retryable: true
      }))
    });
    await expect(harness.dispatcher.run()).resolves.toEqual(success({
      claimed: 1, delivered: 0, retried: 1, failed: 0, skipped: 0
    }));
    expect(harness.repository.reschedule).toHaveBeenCalledWith(
      "intent-1", "lease-1", 4_235, "MAIL_PROVIDER_BUSY"
    );
  });

  it("dead-letters after the configured attempt ceiling", async () => {
    const harness = createHarness({
      attempts: 8,
      send: vi.fn(async () => failure({
        code: "MAIL_PROVIDER_BUSY",
        message: "Unavailable",
        retryable: true
      }))
    });
    await expect(harness.dispatcher.run()).resolves.toEqual(success({
      claimed: 1, delivered: 0, retried: 0, failed: 1, skipped: 0
    }));
    expect(harness.repository.markFailed).toHaveBeenCalledWith(
      "intent-1", "lease-1", "MAIL_PROVIDER_BUSY"
    );
    expect(harness.repository.reschedule).not.toHaveBeenCalled();
  });

  it("does not send malformed decrypted payloads and permanently fails them", async () => {
    const harness = createHarness({
      decrypt: vi.fn(async () => success(JSON.stringify({
        recipientEmail: "not-an-email",
        invitationToken: "short"
      })))
    });
    await expect(harness.dispatcher.run()).resolves.toEqual(success({
      claimed: 1, delivered: 0, retried: 0, failed: 1, skipped: 0
    }));
    expect(harness.transport.send).not.toHaveBeenCalled();
    expect(harness.repository.markFailed).toHaveBeenCalledWith(
      "intent-1", "lease-1", "INVITATION_DELIVERY_PAYLOAD_INVALID"
    );
  });

  it("rejects whitespace, header-injection and oversized recipient addresses before transport", async () => {
    const invalidEmails = [
      "person @example.com",
      "person@example .com",
      "person@example.com\r\nBcc: attacker@example.com",
      "a".repeat(310) + "@example.com"
    ];
    for (const recipientEmail of invalidEmails) {
      const harness = createHarness({
        decrypt: vi.fn(async () => success(JSON.stringify({ recipientEmail, invitationToken: "A".repeat(43) })))
      });
      await expect(harness.dispatcher.run()).resolves.toMatchObject({ ok: true, value: { delivered: 0, failed: 1 } });
      expect(harness.transport.send).not.toHaveBeenCalled();
      expect(harness.repository.markFailed).toHaveBeenCalledWith("intent-1", "lease-1", "INVITATION_DELIVERY_PAYLOAD_INVALID");
    }
  });

  it("accepts valid multi-label recipient domains and rejects non-base64url tokens", async () => {
    const valid = createHarness({
      decrypt: vi.fn(async () => success(JSON.stringify({ recipientEmail: "person+alerts@mail.eu.example.com", invitationToken: "Z".repeat(43) })))
    });
    await expect(valid.dispatcher.run()).resolves.toMatchObject({ ok: true, value: { delivered: 1, failed: 0 } });
    expect(valid.transport.send).toHaveBeenCalledTimes(1);

    const invalid = createHarness({
      decrypt: vi.fn(async () => success(JSON.stringify({ recipientEmail: "person@example.com", invitationToken: "A".repeat(42) + "+" })))
    });
    await expect(invalid.dispatcher.run()).resolves.toMatchObject({ ok: true, value: { delivered: 0, failed: 1 } });
    expect(invalid.transport.send).not.toHaveBeenCalled();
  });

  it("does not retry non-retryable encryption failures", async () => {
    const harness = createHarness({
      decrypt: vi.fn(async () => failure({
        code: "SECRET_DECRYPTION_FAILED",
        message: "Invalid ciphertext",
        retryable: false
      }))
    });
    await expect(harness.dispatcher.run()).resolves.toMatchObject({
      ok: true,
      value: { delivered: 0, retried: 0, failed: 1, skipped: 0 }
    });
    expect(harness.transport.send).not.toHaveBeenCalled();
  });

  it("skips a cancelled or reclaimed lease before decrypting or sending", async () => {
    const harness = createHarness({ leaseActive: false });
    await expect(harness.dispatcher.run()).resolves.toEqual(success({
      claimed: 1, delivered: 0, retried: 0, failed: 0, skipped: 1
    }));
    expect(harness.encryption.decrypt).not.toHaveBeenCalled();
    expect(harness.transport.send).not.toHaveBeenCalled();
    expect(harness.repository.markDelivered).not.toHaveBeenCalled();
    expect(harness.repository.reschedule).not.toHaveBeenCalled();
    expect(harness.repository.markFailed).not.toHaveBeenCalled();
  });
  it("revalidates the lease after decryption and skips a cancellation before transport", async () => {
    const harness = createHarness();
    harness.repository.isLeaseActive.mockResolvedValueOnce(success(true)).mockResolvedValueOnce(success(false));
    await expect(harness.dispatcher.run()).resolves.toEqual(success({ claimed:1,delivered:0,retried:0,failed:0,skipped:1 }));
    expect(harness.repository.isLeaseActive).toHaveBeenCalledTimes(2);
    expect(harness.encryption.decrypt).toHaveBeenCalledTimes(1);
    expect(harness.transport.send).not.toHaveBeenCalled();
    expect(harness.repository.markDelivered).not.toHaveBeenCalled();
    expect(harness.repository.reschedule).not.toHaveBeenCalled();
    expect(harness.repository.markFailed).not.toHaveBeenCalled();
  });

  it("does not contact the provider when the pre-send lease renewal loses its fence", async () => {
    const harness = createHarness();
    harness.repository.renewLease.mockResolvedValueOnce(failure({ code: "INVITATION_DELIVERY_LEASE_LOST", message: "Lease lost", retryable: false }));
    await expect(harness.dispatcher.run()).resolves.toEqual(success({ claimed: 1, delivered: 0, retried: 0, failed: 0, skipped: 1 }));
    expect(harness.repository.renewLease).toHaveBeenCalledTimes(1);
    expect(harness.transport.send).not.toHaveBeenCalled();
    expect(harness.repository.markDelivered).not.toHaveBeenCalled();
    expect(harness.repository.reschedule).not.toHaveBeenCalled();
    expect(harness.repository.markFailed).not.toHaveBeenCalled();
  });
  it("processes claimed invitations concurrently without exceeding the configured worker limit", async () => {
    let active = 0;
    let maximumActive = 0;
    const intents = Array.from({ length: 7 }, (_, index) =>
      createIntent({ id: `intent-${index + 1}` })
    );
    const harness = createHarness({
      intents,
      send: vi.fn(async () => {
        active += 1;
        maximumActive = Math.max(maximumActive, active);
        await new Promise(resolve => setTimeout(resolve, 10));
        active -= 1;
        return success(undefined);
      })
    });
    const worker = createInvitationDeliveryDispatcher({
      repository: harness.repository as never,
      encryption: harness.encryption as never,
      transport: harness.transport as never,
      concurrency: 3
    });

    await expect(worker.run({ limit: 7 })).resolves.toEqual(success({
      claimed: 7, delivered: 7, retried: 0, failed: 0, skipped: 0
    }));
    expect(maximumActive).toBe(3);
    expect(harness.transport.send).toHaveBeenCalledTimes(7);
    expect(harness.repository.markDelivered).toHaveBeenCalledTimes(7);
  });

  it("releases claimed but unstarted intents after a fatal worker error", async () => {
    const intents = [
      createIntent({ id: "intent-fails" }),
      createIntent({ id: "intent-unstarted", leaseToken: "lease-unstarted" })
    ];
    const harness = createHarness({ intents });
    harness.repository.isLeaseActive.mockResolvedValueOnce(failure({
      code: "INVITATION_DELIVERY_STORAGE_FAILED",
      message: "Storage unavailable",
      retryable: true
    }));
    const worker = createInvitationDeliveryDispatcher({
      repository: harness.repository as never,
      encryption: harness.encryption as never,
      transport: harness.transport as never,
      concurrency: 1
    });

    await expect(worker.run({ limit: 2 })).resolves.toMatchObject({
      ok: false,
      error: { code: "INVITATION_DELIVERY_STORAGE_FAILED" }
    });
    expect(harness.repository.releaseLease).toHaveBeenCalledTimes(1);
    expect(harness.repository.releaseLease).toHaveBeenCalledWith("intent-unstarted", "lease-unstarted");
    expect(harness.encryption.decrypt).not.toHaveBeenCalled();
    expect(harness.transport.send).not.toHaveBeenCalled();
  });

  it("surfaces a failed release instead of silently stranding unstarted claims", async () => {
    const intents = [
      createIntent({ id: "intent-fails" }),
      createIntent({ id: "intent-unstarted", leaseToken: "lease-unstarted" })
    ];
    const harness = createHarness({ intents });
    harness.repository.isLeaseActive.mockResolvedValueOnce(failure({
      code: "INVITATION_DELIVERY_STORAGE_FAILED",
      message: "Storage unavailable",
      retryable: true
    }));
    harness.repository.releaseLease.mockResolvedValueOnce(failure({
      code: "INVITATION_DELIVERY_STORAGE_FAILED",
      message: "Release unavailable",
      retryable: true
    }));
    const worker = createInvitationDeliveryDispatcher({
      repository: harness.repository as never,
      encryption: harness.encryption as never,
      transport: harness.transport as never,
      concurrency: 1
    });

    await expect(worker.run({ limit: 2 })).resolves.toMatchObject({
      ok: false,
      error: { code: "INVITATION_DELIVERY_STORAGE_FAILED", message: "Release unavailable" }
    });
  });

  it("rejects retry delays that exceed the PostgreSQL repository limit", async () => {
    const harness = createHarness();
    const worker = createInvitationDeliveryDispatcher({
      repository: harness.repository as never,
      encryption: harness.encryption as never,
      transport: harness.transport as never,
      baseRetryDelayMs: 5_000,
      maxRetryDelayMs: 86_400_001
    });
    await expect(worker.run()).resolves.toMatchObject({
      ok: false,
      error: { code: "INVALID_INVITATION_DELIVERY_CONFIGURATION" }
    });
    expect(harness.repository.claim).not.toHaveBeenCalled();
  });

  it("rejects concurrency outside the supported worker bound before claiming work", async () => {
    const harness = createHarness();
    const worker = createInvitationDeliveryDispatcher({
      repository: harness.repository as never,
      encryption: harness.encryption as never,
      transport: harness.transport as never,
      concurrency: 21
    });
    await expect(worker.run()).resolves.toMatchObject({
      ok: false,
      error: { code: "INVALID_INVITATION_DELIVERY_CONFIGURATION" }
    });
    expect(harness.repository.claim).not.toHaveBeenCalled();
  });

  it("rejects unsafe worker configuration before claiming work", async () => {
    const harness = createHarness();
    const worker = createInvitationDeliveryDispatcher({
      repository: harness.repository as never,
      encryption: harness.encryption as never,
      transport: harness.transport as never,
      maxAttempts: 0
    });
    await expect(worker.run()).resolves.toMatchObject({
      ok: false,
      error: { code: "INVALID_INVITATION_DELIVERY_CONFIGURATION" }
    });
    expect(harness.repository.claim).not.toHaveBeenCalled();
  });
  it("spreads retries deterministically by intent while respecting the configured ceiling", async () => {
    const intents = ["intent-1", "intent-2", "intent-3"].map(id => createIntent({ id }));
    const harness = createHarness({
      intents,
      send: vi.fn(async () => failure({
        code: "MAIL_PROVIDER_BUSY",
        message: "Unavailable",
        retryable: true
      }))
    });
    const worker = createInvitationDeliveryDispatcher({
      repository: harness.repository as never,
      encryption: harness.encryption as never,
      transport: harness.transport as never,
      baseRetryDelayMs: 5_000,
      maxRetryDelayMs: 5_500,
      retryJitterRatio: 0.2
    });

    await expect(worker.run({ limit: 3 })).resolves.toEqual(success({
      claimed: 3, delivered: 0, retried: 3, failed: 0, skipped: 0
    }));
    expect(harness.repository.reschedule.mock.calls.map(call => call[2]).sort((a, b) => a - b))
      .toEqual([4_235, 5_500, 5_500]);
    expect(new Set(harness.repository.reschedule.mock.calls.map(call => call[2])).size).toBeGreaterThan(1);
  });

  it("rejects retry jitter outside the supported range before claiming work", async () => {
    const harness = createHarness();
    const worker = createInvitationDeliveryDispatcher({
      repository: harness.repository as never,
      encryption: harness.encryption as never,
      transport: harness.transport as never,
      retryJitterRatio: 0.51
    });
    await expect(worker.run()).resolves.toMatchObject({
      ok: false,
      error: { code: "INVALID_INVITATION_DELIVERY_CONFIGURATION" }
    });
    expect(harness.repository.claim).not.toHaveBeenCalled();
  });

});
