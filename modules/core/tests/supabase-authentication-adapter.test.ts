import { describe, expect, it, vi } from "vitest";
import { createSupabaseAuthenticationAdapter } from "../src/server.js";
import type { SupabaseTokenVerifier } from "../src/server.js";

const input = {
  credentials: { accessToken: "supabase-access-token" },
  context: { correlationId: "request-123" }
};

describe("core Supabase authentication adapter", () => {
  it("maps a verified Supabase subject and confirmed email to actor context", async () => {
    const verify = vi.fn(async () => ({
      user: {
        id: "user-123",
        email: "member@example.com",
        email_confirmed_at: "2026-12-16T20:00:00.000Z"
      },
      error: null
    }));
    const adapter = createSupabaseAuthenticationAdapter({ verify });

    await expect(adapter.authenticate(input)).resolves.toEqual({
      ok: true,
      value: {
        actorId: "user-123",
        correlationId: "request-123",
        email: "member@example.com",
        emailVerified: true
      }
    });
    expect(verify).toHaveBeenCalledWith("supabase-access-token");
  });

  it("does not mark an unconfirmed provider email as verified", async () => {
    const verify = vi.fn(async () => ({
      user: { id: "user-123", email: "member@example.com", email_confirmed_at: null },
      error: null
    }));
    const adapter = createSupabaseAuthenticationAdapter({ verify });

    await expect(adapter.authenticate(input)).resolves.toMatchObject({
      ok: true,
      value: {
        actorId: "user-123",
        email: "member@example.com",
        emailVerified: false
      }
    });
  });

  it("rejects missing or empty access tokens without calling the provider", async () => {
    const verify = vi.fn<SupabaseTokenVerifier["verify"]>(async () => ({
      user: null,
      error: null
    }));
    const adapter = createSupabaseAuthenticationAdapter({ verify });

    await expect(adapter.authenticate({
      credentials: {},
      context: { correlationId: "request-124" }
    })).resolves.toEqual({
      ok: false,
      error: {
        code: "AUTH_CREDENTIALS_MISSING",
        message: "A valid access token is required.",
        retryable: false
      }
    });
    expect(verify).not.toHaveBeenCalled();
  });

  it("normalizes invalid-provider responses without exposing provider errors", async () => {
    const verify = vi.fn(async () => ({
      user: null,
      error: new Error("provider detail must not escape")
    }));
    const adapter = createSupabaseAuthenticationAdapter({ verify });

    await expect(adapter.authenticate(input)).resolves.toEqual({
      ok: false,
      error: {
        code: "AUTH_INVALID_CREDENTIALS",
        message: "The supplied authentication credentials are invalid.",
        retryable: false
      }
    });
  });

  it("returns a retryable error when the provider throws", async () => {
    const verify = vi.fn(async () => {
      throw new Error("provider outage");
    });
    const adapter = createSupabaseAuthenticationAdapter({ verify });

    await expect(adapter.authenticate(input)).resolves.toEqual({
      ok: false,
      error: {
        code: "AUTH_PROVIDER_UNAVAILABLE",
        message: "Authentication could not be completed. Retry the request.",
        retryable: true
      }
    });
  });
});
