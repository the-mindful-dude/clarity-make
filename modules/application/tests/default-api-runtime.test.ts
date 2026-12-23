import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  close: vi.fn(),
  persistence: { query: vi.fn(), transaction: vi.fn() },
  createApiApplication: vi.fn(),
  createPostgresPersistenceRuntime: vi.fn(),
  createSupabaseAuthenticationAdapter: vi.fn(() => ({ authenticate: vi.fn() })),
  createPostgresWorkspaceAccessAdapter: vi.fn(() => ({ listAccessibleWorkspaceIds: vi.fn() }))
}));

vi.mock("@repo/core/server", () => ({
  createPostgresPersistenceRuntime: mocks.createPostgresPersistenceRuntime,
  createSupabaseAuthenticationAdapter: mocks.createSupabaseAuthenticationAdapter
}));
vi.mock("@repo/workspace/server", () => ({
  createPostgresWorkspaceAccessAdapter: mocks.createPostgresWorkspaceAccessAdapter
}));
vi.mock("../src/composition/createApiApplication.js", () => ({
  createApiApplication: mocks.createApiApplication
}));

import {
  createDefaultApiApplication,
  createDefaultApiApplicationRuntime
} from "../src/composition/createDefaultApiApplication.js";

describe("default API runtime resource ownership", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.createPostgresPersistenceRuntime.mockReturnValue({
      persistence: mocks.persistence,
      close: mocks.close
    });
  });

  it("awaits asynchronous application composition before exposing the runtime", async () => {
    const application = { listOrganizations: vi.fn() };
    let resolveComposition!: (value: typeof application) => void;
    mocks.createApiApplication.mockReturnValue(new Promise(resolve => { resolveComposition = resolve; }));

    const runtimePromise = createDefaultApiApplicationRuntime();
    await Promise.resolve();
    expect(mocks.close).not.toHaveBeenCalled();

    resolveComposition(application);
    await expect(runtimePromise).resolves.toEqual({ application, close: mocks.close });
    expect(mocks.createPostgresWorkspaceAccessAdapter).toHaveBeenCalledWith(mocks.persistence);
  });

  it("closes the owned database pool when asynchronous composition rejects", async () => {
    const compositionError = new Error("module registration failed");
    mocks.createApiApplication.mockRejectedValue(compositionError);
    mocks.close.mockResolvedValue(undefined);

    await expect(createDefaultApiApplicationRuntime()).rejects.toBe(compositionError);
    expect(mocks.close).toHaveBeenCalledTimes(1);
  });

  it("preserves the application-only compatibility factory while awaiting composition", async () => {
    const application = { listOrganizations: vi.fn() };
    mocks.createApiApplication.mockResolvedValue(application);

    await expect(createDefaultApiApplication()).resolves.toBe(application);
    expect(mocks.close).not.toHaveBeenCalled();
  });
});
