import { describe, expect, it, vi } from "vitest";
import { ok } from "@repo/core";
import type { AuthServerSessionProvider } from "@repo/core/server";
import { createWebServerAuthentication } from "./server.js";

describe("server application authentication composition", () => {
  it("delegates to the provider supplied by the host composition root", async () => {
    const provider: AuthServerSessionProvider = {
      getUser: vi.fn(async () => ok(null)),
      exchangeCodeForSession: vi.fn(async () => ok(undefined)),
      signInWithOAuth: vi.fn(async () => ok("https://identity.example.test/authorize")),
      refreshSession: vi.fn(async () => ok(undefined)),
      signOut: vi.fn(async () => ok(undefined)),
    };
    const authentication = createWebServerAuthentication(provider);

    await expect(authentication.getUser()).resolves.toEqual(ok(null));
    await expect(authentication.exchangeCodeForSession("code")).resolves.toEqual(ok(undefined));
    await expect(authentication.signInWithOAuth({
      provider: "github",
      redirectTo: "https://app.example.test/auth/callback",
    })).resolves.toEqual(ok("https://identity.example.test/authorize"));
    await expect(authentication.refreshSession()).resolves.toEqual(ok(undefined));
    await expect(authentication.signOut()).resolves.toEqual(ok(undefined));

    expect(provider.getUser).toHaveBeenCalledOnce();
    expect(provider.exchangeCodeForSession).toHaveBeenCalledWith("code");
    expect(provider.signInWithOAuth).toHaveBeenCalledOnce();
    expect(provider.refreshSession).toHaveBeenCalledOnce();
    expect(provider.signOut).toHaveBeenCalledOnce();
  });
});
