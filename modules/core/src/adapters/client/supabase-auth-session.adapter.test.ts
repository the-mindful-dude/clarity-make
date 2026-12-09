import { describe, expect, it, vi } from "vitest";
import { createSupabaseAuthSessionProvider } from "./supabase-auth-session.adapter.js";

describe("Supabase browser auth-session adapter", () => {
  it("maps provider sessions to vendor-neutral auth sessions", async () => {
    const auth = {
      getSession: vi.fn(async () => ({
        data: {
          session: {
            access_token: "access-token",
            expires_at: 1_800_000_000,
            user: {
              id: "user-1",
              email: "user@example.test",
              user_metadata: { display_name: "User" },
              app_metadata: { provider: "google" },
            },
          },
        },
        error: null,
      })),
      signInWithOAuth: vi.fn(async () => ({ error: null })),
      signOut: vi.fn(async () => ({ error: null })),
      onAuthStateChange: vi.fn(() => ({
        data: { subscription: { unsubscribe: vi.fn() } },
      })),
    };
    const provider = createSupabaseAuthSessionProvider(
      { auth } as unknown as NonNullable<Parameters<typeof createSupabaseAuthSessionProvider>[0]>,
    );

    await expect(provider.getSession()).resolves.toEqual({
      ok: true,
      value: {
        accessToken: "access-token",
        expiresAt: 1_800_000_000,
        user: {
          id: "user-1",
          email: "user@example.test",
          userMetadata: { display_name: "User" },
        },
      },
    });
  });

  it("forwards OAuth and sign-out requests without exposing SDK response types", async () => {
    const auth = {
      getSession: vi.fn(),
      signInWithOAuth: vi.fn(async () => ({ error: null })),
      signOut: vi.fn(async () => ({ error: null })),
      onAuthStateChange: vi.fn(() => ({
        data: { subscription: { unsubscribe: vi.fn() } },
      })),
    };
    const provider = createSupabaseAuthSessionProvider(
      { auth } as unknown as NonNullable<Parameters<typeof createSupabaseAuthSessionProvider>[0]>,
    );

    await expect(provider.signInWithOAuth({
      provider: "github",
      redirectTo: "https://example.test/auth/callback",
    })).resolves.toEqual({ ok: true, value: undefined });
    await expect(provider.signOut()).resolves.toEqual({ ok: true, value: undefined });
    expect(auth.signInWithOAuth).toHaveBeenCalledWith({
      provider: "github",
      options: { redirectTo: "https://example.test/auth/callback" },
    });
  });

  it("unsubscribes the underlying session listener", () => {
    const unsubscribe = vi.fn();
    const auth = {
      getSession: vi.fn(),
      signInWithOAuth: vi.fn(),
      signOut: vi.fn(),
      onAuthStateChange: vi.fn(() => ({
        data: { subscription: { unsubscribe } },
      })),
    };
    const provider = createSupabaseAuthSessionProvider(
      { auth } as unknown as NonNullable<Parameters<typeof createSupabaseAuthSessionProvider>[0]>,
    );

    provider.subscribe(vi.fn())();
    expect(unsubscribe).toHaveBeenCalledOnce();
  });
  it("normalizes provider event names to the core session lifecycle contract", () => {
    let notify: ((event: string, session: null) => void) | undefined;
    const auth = {
      getSession: vi.fn(),
      signInWithOAuth: vi.fn(),
      signOut: vi.fn(),
      onAuthStateChange: vi.fn((handler: (event: string, session: null) => void) => {
        notify = handler;
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      }),
    };
    const provider = createSupabaseAuthSessionProvider(
      { auth } as unknown as NonNullable<Parameters<typeof createSupabaseAuthSessionProvider>[0]>,
    );
    const handler = vi.fn();
    provider.subscribe(handler);

    notify?.("SIGNED_IN", null);
    notify?.("TOKEN_REFRESHED", null);
    notify?.("PASSWORD_RECOVERY", null);

    expect(handler.mock.calls.map(([event]) => event)).toEqual([
      "session.signed_in",
      "session.refreshed",
      "session.updated",
    ]);
  });

});
