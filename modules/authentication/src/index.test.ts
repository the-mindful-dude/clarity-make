import { describe, expect, it, vi } from "vitest";
import { err, ok, PortRegistry, authSessionProviderPort } from "@repo/core";
import type { AuthSessionProvider } from "@repo/core";
import {
  authenticationModule,
  authenticationServicePort,
  createAuthenticationService,
} from "./index.js";

function createProvider(): AuthSessionProvider {
  return {
    getSession: vi.fn(async () =>
      ok({
        accessToken: "token-1",
        expiresAt: 1_800_000_000,
        user: {
          id: "user-1",
          email: "user@example.test",
          userMetadata: {},
        },
      }),
    ),
    signInWithOAuth: vi.fn(async () => ok(undefined)),
    signOut: vi.fn(async () => ok(undefined)),
    subscribe: vi.fn(() => () => undefined),
  };
}

describe("authentication module", () => {
  it("derives the access token from the current session", async () => {
    const service = createAuthenticationService(createProvider());
    await expect(service.getAccessToken()).resolves.toEqual(ok("token-1"));
  });

  it("preserves session provider errors", async () => {
    const provider = createProvider();
    vi.mocked(provider.getSession).mockResolvedValue(
      err({ code: "authentication.session_read_failed", retryable: true }),
    );
    const service = createAuthenticationService(provider);
    await expect(service.getAccessToken()).resolves.toEqual(
      err({ code: "authentication.session_read_failed", retryable: true }),
    );
  });

  it("registers its service using the core session-provider port", () => {
    const registry = new PortRegistry();
    expect(registry.register(authSessionProviderPort, createProvider())).toEqual(ok(undefined));
    expect(authenticationModule.register(registry)).toEqual(ok(undefined));
    expect(registry.resolve(authenticationServicePort).ok).toBe(true);
  });

  it("fails registration when the core session provider is missing", () => {
    const registry = new PortRegistry();
    expect(authenticationModule.register(registry)).toMatchObject({
      ok: false,
      error: { code: "core.port.not_registered" },
    });
  });
});
