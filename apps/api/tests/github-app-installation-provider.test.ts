import { generateKeyPairSync } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { createGitHubAppInstallationProvider } from "../src/adapters/github-app-installation-provider.js";

describe("GitHub App installation provider", () => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  it("authenticates with a short-lived App JWT and returns only verified Organization metadata", async () => {
    const fetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      expect(init?.headers).toMatchObject({
        accept: "application/vnd.github+json",
        "x-github-api-version": "2022-11-28"
      });
      const authorization = (init?.headers as Record<string, string>).authorization;
      expect(authorization).toMatch(/^Bearer [^.]+\\.[^.]+\\.[^.]+$/);
      return new Response(JSON.stringify({
        id: 90001, account: { login: "Acme", type: "Organization" },
        updated_at: "2026-12-31T12:00:00Z"
      }), { status: 200 });
    });
    const provider = createGitHubAppInstallationProvider({
      appId: "12345", privateKey: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
      fetch: fetch as typeof globalThis.fetch, now: () => Date.parse("2026-12-31T12:00:00Z")
    });
    await expect(provider.getInstallation("90001")).resolves.toEqual({
      id: "90001", accountLogin: "acme", accountType: "Organization",
      providerUpdatedAt: "2026-12-31T12:00:00Z"
    });
    const [, init] = fetch.mock.calls[0]!;
    const jwt = (init?.headers as Record<string, string>).authorization.slice(7);
    const payload = JSON.parse(Buffer.from(jwt.split(".")[1]!, "base64url").toString("utf8"));
    expect(payload.iss).toBe("12345");
    expect(payload.exp - payload.iat).toBe(540);
  });
  it("rejects User installations without returning their metadata", async () => {
    const provider = createGitHubAppInstallationProvider({
      appId: "12345", privateKey: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
      fetch: (async () => new Response(JSON.stringify({
        id: 90001, account: { login: "user", type: "User" }, updated_at: "2026-12-31T12:00:00Z"
      }), { status: 200 })) as typeof globalThis.fetch
    });
    await expect(provider.getInstallation("90001")).rejects.toThrow("GITHUB_INSTALLATION_ACCOUNT_UNSUPPORTED");
  });
  it("maps missing installations and rejects malformed identifiers before network access", async () => {
    const fetch = vi.fn(async () => new Response("{}", { status: 404 }));
    const provider = createGitHubAppInstallationProvider({
      appId: "12345", privateKey: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
      fetch: fetch as typeof globalThis.fetch
    });
    await expect(provider.getInstallation("90001")).rejects.toThrow("GITHUB_INSTALLATION_NOT_FOUND");
    await expect(provider.getInstallation("not-an-id")).rejects.toThrow("invalid");
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("fails closed on invalid server credentials", () => {
    expect(() => createGitHubAppInstallationProvider({ appId: "x", privateKey: "bad" })).toThrow();
  });
});
