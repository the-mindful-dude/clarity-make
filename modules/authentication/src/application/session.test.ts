import { describe, expect, it, vi } from "vitest";
import { err, ok } from "@repo/core";
import type {
  AuthSession,
  AuthSessionEvent,
  AuthSessionProvider,
  AuthSessionProviderError,
  Result,
} from "@repo/core";
import {
  createAuthenticationService,
  createAuthenticationSessionController,
} from "../index.js";

const session: AuthSession = {
  accessToken: "session-token",
  expiresAt: 1_800_000_000,
  user: { id: "user-1", email: "user@example.test", userMetadata: {} },
};

function createProvider(overrides: Partial<AuthSessionProvider> = {}) {
  let handler: ((event: AuthSessionEvent, session: AuthSession | null) => void) | undefined;
  const unsubscribe = vi.fn(() => { handler = undefined; });
  const provider: AuthSessionProvider = {
    getSession: overrides.getSession ?? vi.fn(async () => ok(session)),
    signInWithOAuth: overrides.signInWithOAuth ?? vi.fn(async () => ok(undefined)),
    signOut: overrides.signOut ?? vi.fn(async () => ok(undefined)),
    subscribe(next) {
      handler = next;
      return unsubscribe;
    },
  };

  return {
    provider,
    emit(event: AuthSessionEvent, value: AuthSession | null) {
      handler?.(event, value);
    },
    unsubscribe,
  };
}

describe("authentication session controller", () => {
  it("loads the current session and publishes immutable snapshots", async () => {
    const { provider } = createProvider();
    const controller = createAuthenticationSessionController(createAuthenticationService(provider));
    const listener = vi.fn();
    controller.subscribe(listener);

    controller.start();
    await Promise.resolve();
    await Promise.resolve();

    expect(controller.getSnapshot()).toEqual({
      session,
      user: session.user,
      loading: false,
      error: null,
    });
    expect(listener).toHaveBeenCalled();
    expect(Object.isFrozen(controller.getSnapshot())).toBe(true);
  });

  it("prefers a live auth event over a stale initial session read", async () => {
    let resolveSession!: (value: Result<AuthSession | null, AuthSessionProviderError>) => void;
    const { provider, emit } = createProvider({
      getSession: () => new Promise((resolve) => { resolveSession = resolve; }),
    });
    const controller = createAuthenticationSessionController(createAuthenticationService(provider));

    controller.start();
    await Promise.resolve();
    emit("SIGNED_IN", session);
    resolveSession(ok(null));
    await Promise.resolve();
    await Promise.resolve();

    expect(controller.getSnapshot()).toMatchObject({
      session,
      user: session.user,
      loading: false,
      error: null,
    });
  });

  it("ignores session reads that finish after the controller stops", async () => {
    let resolveSession!: (value: Result<AuthSession | null, AuthSessionProviderError>) => void;
    const { provider, unsubscribe } = createProvider({
      getSession: () => new Promise((resolve) => { resolveSession = resolve; }),
    });
    const controller = createAuthenticationSessionController(createAuthenticationService(provider));
    const stop = controller.start();

    await Promise.resolve();
    stop();
    resolveSession(ok(session));
    await Promise.resolve();
    await Promise.resolve();

    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(controller.getSnapshot()).toMatchObject({ session: null, loading: true });
  });

  it("stores sign-in failures and clears the session after successful sign-out", async () => {
    const signInError: AuthSessionProviderError = {
      code: "authentication.oauth_sign_in_failed",
      retryable: false,
    };
    const { provider } = createProvider({
      signInWithOAuth: async () => err(signInError),
    });
    const controller = createAuthenticationSessionController(createAuthenticationService(provider));
    controller.start();
    await Promise.resolve();
    await Promise.resolve();

    await expect(controller.signInWithOAuth({
      provider: "github",
      redirectTo: "https://example.test/auth/callback",
    })).resolves.toEqual(err(signInError));
    expect(controller.getSnapshot().error).toEqual(signInError);

    await expect(controller.signOut()).resolves.toEqual(ok(undefined));
    expect(controller.getSnapshot()).toEqual({
      session: null,
      user: null,
      loading: false,
      error: null,
    });
  });

  it("retains the current session when sign-out fails", async () => {
    const signOutError: AuthSessionProviderError = {
      code: "authentication.sign_out_failed",
      retryable: true,
    };
    const { provider } = createProvider({
      signOut: async () => err(signOutError),
    });
    const controller = createAuthenticationSessionController(createAuthenticationService(provider));
    controller.start();
    await Promise.resolve();
    await Promise.resolve();

    await expect(controller.signOut()).resolves.toEqual(err(signOutError));
    expect(controller.getSnapshot()).toMatchObject({
      session,
      user: session.user,
      loading: false,
      error: signOutError,
    });
  });
});
