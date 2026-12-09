import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
  auth: {
    getUser: vi.fn(),
    exchangeCodeForSession: vi.fn(),
    signInWithOAuth: vi.fn(),
    getClaims: vi.fn(),
    signOut: vi.fn(),
  },
}));

vi.mock("@repo/auth/server", () => ({
  createSupabaseServerClient: mocks.createClient,
}));

import { createSupabaseServerAuthProvider } from "./supabase-auth-session.adapter.js";

describe("Supabase server auth-session adapter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.createClient.mockImplementation(async (cookies: () => Promise<unknown>) => {
      await cookies();
      return { auth: mocks.auth };
    });
    mocks.auth.getUser.mockResolvedValue({
      data: {
        user: {
          id: "user-1",
          email: "user@example.test",
          user_metadata: { name: "User" },
          app_metadata: { role: "admin" },
        },
      },
      error: null,
    });
    mocks.auth.exchangeCodeForSession.mockResolvedValue({ error: null });
    mocks.auth.signInWithOAuth.mockResolvedValue({
      data: { url: "https://identity.example.test/authorize" },
      error: null,
    });
    mocks.auth.getClaims.mockResolvedValue({ error: null });
    mocks.auth.signOut.mockResolvedValue({ error: null });
  });

  it("maps verified user data and server-side session operations", async () => {
    const cookieStore = {
      getAll: vi.fn(() => [{ name: "sb-session", value: "cookie" }]),
      setAll: vi.fn(),
    };
    const provider = await createSupabaseServerAuthProvider(cookieStore);

    await expect(provider.getUser()).resolves.toEqual({
      ok: true,
      value: {
        id: "user-1",
        email: "user@example.test",
        userMetadata: { name: "User" },
      },
    });
    await expect(provider.exchangeCodeForSession("auth-code")).resolves.toEqual({
      ok: true,
      value: undefined,
    });
    await expect(provider.signInWithOAuth({
      provider: "github",
      redirectTo: "https://example.test/auth/callback",
    })).resolves.toEqual({
      ok: true,
      value: "https://identity.example.test/authorize",
    });
    await expect(provider.refreshSession()).resolves.toEqual({ ok: true, value: undefined });
    await expect(provider.signOut()).resolves.toEqual({ ok: true, value: undefined });
    expect(mocks.createClient).toHaveBeenCalledOnce();
  });
});
