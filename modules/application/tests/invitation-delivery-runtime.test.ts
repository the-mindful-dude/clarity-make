import { afterEach, describe, expect, it, vi } from "vitest";
import { success } from "@repo/core/client";

const mocks = vi.hoisted(() => ({
  createPostgresInvitationDeliveryWorker: vi.fn(),
  createInvitationDeliveryWorkerSupervisor: vi.fn(),
  createInvitationDeliveryKeyRotationWorkerSupervisor: vi.fn(),
  createPostgresInvitationExpiryMaintenance: vi.fn(),
  createInvitationExpiryWorkerSupervisor: vi.fn()
}));

vi.mock("../src/maintenance/invitation-delivery.js", () => mocks);
vi.mock("../src/maintenance/invitation-expiry.js", () => mocks);

import { createPostgresInvitationDeliveryMaintenanceRuntime } from "../src/maintenance/invitation-delivery-runtime.js";
import type { WorkerSupervisor, WorkerSupervisorSnapshot } from "../src/maintenance/worker-supervisor.js";

function deferredSupervisor(): WorkerSupervisor {
  let snapshot: WorkerSupervisorSnapshot = {
    status: "idle", consecutiveFailures: 0, lastRunAt: null, lastSuccessAt: null, lastErrorCode: null
  };
  let resolve!: (value: WorkerSupervisorSnapshot) => void;
  const lifecycle = new Promise<WorkerSupervisorSnapshot>(done => { resolve = done; });
  return {
    start: vi.fn(() => {
      snapshot = { ...snapshot, status: "running" };
      return lifecycle;
    }),
    stop: vi.fn(async () => {
      snapshot = { ...snapshot, status: "stopped" };
      resolve(snapshot);
    }),
    getSnapshot: () => snapshot
  };
}

describe("PostgreSQL invitation delivery maintenance runtime", () => {
  afterEach(() => vi.clearAllMocks());

  it("composes delivery, invitation expiry and key rotation under one lifecycle and closes shared resources last", async () => {
    const persistence = { query: vi.fn(), transaction: vi.fn() };
    const encryption = { encrypt: vi.fn(), decrypt: vi.fn(), rewrap: vi.fn() };
    const transport = { send: vi.fn() };
    const dispatcher = { run: vi.fn(async () => success({ sent: 0, failed: 0 })) };
    const deliveryWorker = deferredSupervisor();
    const rotationWorker = deferredSupervisor();
    const expiryMaintenance = { run: vi.fn(async () => success({ organizationExpired: 0, workspaceExpired: 0, totalExpired: 0 })) };
    const expiryWorker = deferredSupervisor();
    const close = vi.fn(async () => undefined);
    const deliveryOptions = { pollIntervalMs: 1_500 };
    const rotationOptions = { pollIntervalMs: 30_000 };
    const expiryOptions = { pollIntervalMs: 45_000 };

    mocks.createPostgresInvitationDeliveryWorker.mockReturnValue(dispatcher);
    mocks.createInvitationDeliveryWorkerSupervisor.mockReturnValue(deliveryWorker);
    mocks.createInvitationDeliveryKeyRotationWorkerSupervisor.mockReturnValue(rotationWorker);
    mocks.createPostgresInvitationExpiryMaintenance.mockReturnValue(expiryMaintenance);
    mocks.createInvitationExpiryWorkerSupervisor.mockReturnValue(expiryWorker);

    const runtime = createPostgresInvitationDeliveryMaintenanceRuntime({
      persistence: persistence as never,
      encryption: encryption as never,
      transport: transport as never,
      delivery: { batch: { limit: 12 }, dispatcher: { leaseDurationMs: 45_000 } as never, supervisor: deliveryOptions },
      keyRotation: { limit: 23, supervisor: rotationOptions },
      invitationExpiry: { limit: 17, supervisor: expiryOptions },
      close
    });

    runtime.start();
    expect(mocks.createPostgresInvitationDeliveryWorker).toHaveBeenCalledWith({
      persistence, encryption, transport, options: { leaseDurationMs: 45_000 }
    });
    expect(mocks.createInvitationDeliveryWorkerSupervisor).toHaveBeenCalledWith(
      dispatcher, { limit: 12 }, deliveryOptions
    );
    expect(mocks.createPostgresInvitationExpiryMaintenance).toHaveBeenCalledWith(persistence);
    expect(mocks.createInvitationExpiryWorkerSupervisor).toHaveBeenCalledWith(
      expiryMaintenance, { limit: 17 }, expiryOptions
    );
    expect(mocks.createInvitationExpiryWorkerSupervisor).toHaveBeenCalledWith(
      expect.anything(), undefined, { pollIntervalMs: 60_000 }
    );
    expect(mocks.createInvitationDeliveryKeyRotationWorkerSupervisor).toHaveBeenCalledWith(
      { persistence, encryption, limit: 23 }, rotationOptions
    );
    expect(deliveryWorker.start).toHaveBeenCalledOnce();
    expect(rotationWorker.start).toHaveBeenCalledOnce();
    expect(expiryWorker.start).toHaveBeenCalledOnce();

    await runtime.stop();
    expect(deliveryWorker.stop).toHaveBeenCalledOnce();
    expect(rotationWorker.stop).toHaveBeenCalledOnce();
    expect(expiryWorker.stop).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
    expect(runtime.getSnapshot()).toMatchObject({
      status: "stopped",
      resourcesClosed: true,
      workers: {
        invitationDelivery: { status: "stopped" },
        invitationDeliveryKeyRotation: { status: "stopped" },
        invitationExpiry: { status: "stopped" }
      }
    });
  });

  it("uses safe bounded polling defaults when worker policies are omitted", () => {
    mocks.createPostgresInvitationDeliveryWorker.mockReturnValue({ run: vi.fn() });
    mocks.createInvitationDeliveryWorkerSupervisor.mockReturnValue(deferredSupervisor());
    mocks.createInvitationDeliveryKeyRotationWorkerSupervisor.mockReturnValue(deferredSupervisor());
    mocks.createPostgresInvitationExpiryMaintenance.mockReturnValue({ run: vi.fn() });
    mocks.createInvitationExpiryWorkerSupervisor.mockReturnValue(deferredSupervisor());

    createPostgresInvitationDeliveryMaintenanceRuntime({
      persistence: {} as never,
      encryption: {} as never,
      transport: {} as never,
      close: vi.fn(async () => undefined)
    });

    expect(mocks.createInvitationDeliveryWorkerSupervisor).toHaveBeenCalledWith(
      expect.anything(), undefined, { pollIntervalMs: 1_000 }
    );
    expect(mocks.createInvitationDeliveryKeyRotationWorkerSupervisor).toHaveBeenCalledWith(
      expect.objectContaining({ persistence: {}, encryption: {} }), { pollIntervalMs: 60_000 }
    );
  });

  it("rejects a missing resource disposer before constructing workers", () => {
    expect(() => createPostgresInvitationDeliveryMaintenanceRuntime({
      persistence: {} as never,
      encryption: {} as never,
      transport: {} as never,
      close: undefined as never
    })).toThrow(/resource disposer/);
    expect(mocks.createPostgresInvitationDeliveryWorker).not.toHaveBeenCalled();
  });
});
