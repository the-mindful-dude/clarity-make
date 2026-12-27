import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createEnvironmentSecretEncryptionKeyProvider: vi.fn(),
  createHttpInvitationDeliveryTransport: vi.fn(),
  createNodeSecretEncryptionAdapter: vi.fn(),
  createPostgresPersistenceRuntime: vi.fn(),
  createPostgresInvitationDeliveryMaintenanceRuntime: vi.fn()
}));

vi.mock("@repo/core/server", () => mocks);
vi.mock("../src/maintenance/invitation-delivery-runtime.js", () => ({
  createPostgresInvitationDeliveryMaintenanceRuntime: mocks.createPostgresInvitationDeliveryMaintenanceRuntime
}));

import { createDefaultPostgresInvitationDeliveryMaintenanceRuntime } from "../src/composition/createDefaultInvitationDeliveryMaintenance.js";

describe("default invitation-delivery maintenance composition", () => {
  afterEach(() => vi.clearAllMocks());

  it("wires PostgreSQL, the active keyring, AES-GCM and the HTTP gateway into both workers", async () => {
    const persistence = { query: vi.fn(), transaction: vi.fn() };
    const closeDatabase = vi.fn(async () => undefined);
    const closeKeyProvider = vi.fn();
    const keyProvider = { activeKeyId: "key-current", close: closeKeyProvider };
    const encryption = { encrypt: vi.fn(), decrypt: vi.fn(), rewrap: vi.fn() };
    const transport = { send: vi.fn() };
    const runtime = { start: vi.fn(), stop: vi.fn(), getSnapshot: vi.fn() };

    mocks.createPostgresPersistenceRuntime.mockReturnValue({ persistence, close: closeDatabase });
    mocks.createEnvironmentSecretEncryptionKeyProvider.mockReturnValue(keyProvider);
    mocks.createNodeSecretEncryptionAdapter.mockReturnValue(encryption);
    mocks.createHttpInvitationDeliveryTransport.mockReturnValue(transport);
    mocks.createPostgresInvitationDeliveryMaintenanceRuntime.mockReturnValue(runtime);

    const composed = await createDefaultPostgresInvitationDeliveryMaintenanceRuntime({
      keyringJson: '{"activeKeyId":"key-current","keys":{}}',
      gatewayEndpoint: "https://mailer.example.test/send",
      gatewayToken: "a".repeat(32)
    });

    expect(composed).toBe(runtime);
    expect(mocks.createPostgresPersistenceRuntime).toHaveBeenCalledOnce();
    expect(mocks.createEnvironmentSecretEncryptionKeyProvider).toHaveBeenCalledWith(
      '{"activeKeyId":"key-current","keys":{}}'
    );
    expect(mocks.createNodeSecretEncryptionAdapter).toHaveBeenCalledWith(keyProvider);
    expect(mocks.createHttpInvitationDeliveryTransport).toHaveBeenCalledWith({
      endpoint: "https://mailer.example.test/send",
      bearerToken: "a".repeat(32)
    });
    const options = mocks.createPostgresInvitationDeliveryMaintenanceRuntime.mock.calls[0]?.[0];
    expect(options).toMatchObject({ persistence, encryption, transport });
    await options.close();
    expect(closeDatabase).toHaveBeenCalledOnce();
    expect(closeKeyProvider).toHaveBeenCalledOnce();
  });

  it("zeroizes the keyring even when PostgreSQL disposal fails", async () => {
    const closeKeyProvider = vi.fn();
    const disposalError = new Error("database close failed");
    mocks.createPostgresPersistenceRuntime.mockReturnValue({
      persistence: {},
      close: vi.fn(async () => { throw disposalError; })
    });
    mocks.createEnvironmentSecretEncryptionKeyProvider.mockReturnValue({
      activeKeyId: "key-current",
      close: closeKeyProvider
    });
    mocks.createNodeSecretEncryptionAdapter.mockReturnValue({});
    mocks.createHttpInvitationDeliveryTransport.mockReturnValue({});
    mocks.createPostgresInvitationDeliveryMaintenanceRuntime.mockReturnValue({});

    const runtime = await createDefaultPostgresInvitationDeliveryMaintenanceRuntime({
      keyringJson: "secret-json",
      gatewayEndpoint: "https://mailer.example.test/send",
      gatewayToken: "a".repeat(32)
    });
    const options = mocks.createPostgresInvitationDeliveryMaintenanceRuntime.mock.calls[0]?.[0];
    await expect(options.close()).rejects.toBe(disposalError);
    expect(closeKeyProvider).toHaveBeenCalledOnce();
    expect(runtime).toBeDefined();
  });

  it("closes already-created resources when gateway configuration is invalid", async () => {
    const closeDatabase = vi.fn(async () => undefined);
    const closeKeyProvider = vi.fn();
    mocks.createPostgresPersistenceRuntime.mockReturnValue({ persistence: {}, close: closeDatabase });
    mocks.createEnvironmentSecretEncryptionKeyProvider.mockReturnValue({
      activeKeyId: "key-current",
      close: closeKeyProvider
    });
    mocks.createNodeSecretEncryptionAdapter.mockReturnValue({});
    mocks.createHttpInvitationDeliveryTransport.mockImplementation(() => { throw new TypeError("Invitation delivery HTTP transport configuration is invalid."); });

    await expect(createDefaultPostgresInvitationDeliveryMaintenanceRuntime({
      keyringJson: "secret-json",
      gatewayEndpoint: "http://untrusted.example.test/send",
      gatewayToken: "a".repeat(32)
    })).rejects.toThrow(/configuration is invalid/);
    expect(closeDatabase).toHaveBeenCalledOnce();
    expect(closeKeyProvider).toHaveBeenCalledOnce();
    expect(mocks.createPostgresInvitationDeliveryMaintenanceRuntime).not.toHaveBeenCalled();
  });

  it("fails closed when the API health key ID differs from the active keyring", async () => {
    const closeDatabase = vi.fn(async () => undefined);
    const closeKeyProvider = vi.fn();
    mocks.createPostgresPersistenceRuntime.mockReturnValue({ persistence: {}, close: closeDatabase });
    mocks.createEnvironmentSecretEncryptionKeyProvider.mockReturnValue({
      activeKeyId: "key-current",
      close: closeKeyProvider
    });

    await expect(createDefaultPostgresInvitationDeliveryMaintenanceRuntime({
      keyringJson: "secret-json",
      gatewayEndpoint: "https://mailer.example.test/send",
      gatewayToken: "a".repeat(32),
      expectedActiveKeyId: "key-stale"
    })).rejects.toThrow(/does not match the encryption keyring/);
    expect(closeDatabase).toHaveBeenCalledOnce();
    expect(closeKeyProvider).toHaveBeenCalledOnce();
    expect(mocks.createNodeSecretEncryptionAdapter).not.toHaveBeenCalled();
    expect(mocks.createPostgresInvitationDeliveryMaintenanceRuntime).not.toHaveBeenCalled();
  });

  it("aggregates composition and resource-disposal failures without losing the cause", async () => {
    const compositionError = new Error("transport configuration failed");
    const disposalError = new Error("pool close failed");
    const closeDatabase = vi.fn(async () => { throw disposalError; });
    const closeKeyProvider = vi.fn();
    mocks.createPostgresPersistenceRuntime.mockReturnValue({ persistence: {}, close: closeDatabase });
    mocks.createEnvironmentSecretEncryptionKeyProvider.mockReturnValue({
      activeKeyId: "key-current",
      close: closeKeyProvider
    });
    mocks.createNodeSecretEncryptionAdapter.mockReturnValue({});
    mocks.createHttpInvitationDeliveryTransport.mockImplementation(() => { throw compositionError; });

    await expect(createDefaultPostgresInvitationDeliveryMaintenanceRuntime({
      keyringJson: "secret-json",
      gatewayEndpoint: "https://mailer.example.test/send",
      gatewayToken: "a".repeat(32)
    })).rejects.toMatchObject({
      name: "AggregateError",
      errors: [compositionError, disposalError],
      cause: compositionError
    });
    expect(closeKeyProvider).toHaveBeenCalledOnce();
  });
});
