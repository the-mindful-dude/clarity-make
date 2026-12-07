import { describe, expect, it, vi } from "vitest";
import { createSupabaseTokenAuthenticator } from "./supabase-token-authenticator.js";
import type { SupabaseTokenVerificationClient } from "./supabase-token-authenticator.js";

function createClient(
  getUser: SupabaseTokenVerificationClient["auth"]["getUser"],
): SupabaseTokenVerificationClient {
  return { auth: { getUser } };
}

describe("Supabase access-token adapter", () => {
  it("returns verified identity and trusted server role claims", async () => {
    const getUser = vi.fn(async (token: string) => {
      expect(token).toBe("verified-bearer-token");
      return {
        data: { user: { id: "user-123" } },
        error: null,
      };
    });

    const authenticator = createSupabaseTokenAuthenticator(
      createClient(getUser),
    );

    await expect(
      authenticator.authenticate("verified-bearer-token"),
    ).resolves.toEqual({
      ok: true,
      value: { actorId: "user-123", issuer: "supabase" },
    });
  });

  it("preserves only trusted role claims from the verified user record", async () => {
    const authenticator = createSupabaseTokenAuthenticator(
      createClient(async () => ({
        data: {
          user: {
            id: "service-user",
            role: "authenticated",
            app_metadata: { role: "internal_runtime" },
          },
        },
        error: null,
      })),
    );

    await expect(authenticator.authenticate("verified-token")).resolves.toEqual({
      ok: true,
      value: {
        actorId: "service-user",
        issuer: "supabase",
        role: "authenticated",
        appMetadataRole: "internal_runtime",
      },
    });
  });

  it("rejects an empty bearer token without calling Supabase", async () => {
    const getUser = vi.fn();
    const authenticator = createSupabaseTokenAuthenticator(
      createClient(getUser),
    );

    await expect(authenticator.authenticate("  ")).resolves.toEqual({
      ok: false,
      error: {
        code: "authentication.missing_token",
        retryable: false,
      },
    });
    expect(getUser).not.toHaveBeenCalled();
  });

  it("classifies rejected credentials as non-retryable", async () => {
    const authenticator = createSupabaseTokenAuthenticator(
      createClient(async () => ({
        data: { user: null },
        error: { status: 401 },
      })),
    );

    await expect(authenticator.authenticate("expired-token")).resolves.toEqual({
      ok: false,
      error: {
        code: "authentication.invalid_token",
        retryable: false,
      },
    });
  });

  it("classifies upstream failures as retryable without exposing provider errors", async () => {
    const authenticator = createSupabaseTokenAuthenticator(
      createClient(async () => ({
        data: { user: null },
        error: { status: 503 },
      })),
    );

    await expect(authenticator.authenticate("token")).resolves.toEqual({
      ok: false,
      error: {
        code: "authentication.verification_unavailable",
        retryable: true,
      },
    });
  });

  it("converts thrown network failures to a retryable error", async () => {
    const authenticator = createSupabaseTokenAuthenticator(
      createClient(async () => {
        throw new Error("upstream unreachable");
      }),
    );

    await expect(authenticator.authenticate("token")).resolves.toEqual({
      ok: false,
      error: {
        code: "authentication.verification_unavailable",
        retryable: true,
      },
    });
  });
});
