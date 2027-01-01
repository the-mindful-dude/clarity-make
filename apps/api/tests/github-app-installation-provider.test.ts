import { generateKeyPairSync } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { createGitHubAppInstallationProvider } from "../src/adapters/github-app-installation-provider.js";

function initHeaders(init?: RequestInit): Record<string, string> { return init?.headers as Record<string, string>; }

describe("GitHub App installation provider", () => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  it("authenticates with a short-lived App JWT and returns only verified Organization metadata", async () => {
    const fetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      expect(init?.headers).toMatchObject({
        accept: "application/vnd.github+json",
        "x-github-api-version": "2022-11-28"
      });
      const authorization = (init?.headers as Record<string, string>).authorization;
        expect((init?.headers as Record<string, string>).authorization).toMatch(/^Bearer [^.]+\.[^.]+\.[^.]+$/);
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
  it("exchanges an App JWT for an installation token and returns normalized repository metadata without exposing the token", async () => {
    const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url).endsWith("/access_tokens")) {
        expect(init?.method).toBe("POST");
        expect((init?.headers as Record<string, string>).authorization).toMatch(/^Bearer [^.]+\.[^.]+\.[^.]+$/);
        return new Response(JSON.stringify({ token: "installation-secret-token", expires_at: "2027-01-01T13:00:00Z" }), { status: 201 });
      }
      expect(String(url)).toContain("/installation/repositories?per_page=100&page=1");
      expect((init?.headers as Record<string, string>).authorization).toBe("Bearer installation-secret-token");
      return new Response(JSON.stringify({ repositories: [{
        id: 70001, name: "assembly", full_name: "Acme/assembly",
        html_url: "https://github.com/Acme/assembly", default_branch: "main",
        private: true, archived: false, owner: { login: "Acme" }
      }] }), { status: 200 });
    });
    const provider = createGitHubAppInstallationProvider({
      appId: "12345", privateKey: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
      fetch: fetch as typeof globalThis.fetch, now: () => Date.parse("2026-12-31T12:00:00Z")
    });
    await expect(provider.listRepositories("90001")).resolves.toEqual([{
      id: "70001", ownerLogin: "acme", name: "assembly", fullName: "Acme/assembly",
      htmlUrl: "https://github.com/Acme/assembly", defaultBranch: "main", private: true, archived: false
    }]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it("verifies the selected branch through the installation-scoped repository API", async () => {
    const fetch = vi.fn(async (url: string | URL | Request) => {
      if (String(url).endsWith("/access_tokens")) return new Response(JSON.stringify({ token: "installation-secret-token" }), { status: 201 });
      expect(String(url)).toContain("/repos/acme/assembly/branches/feature%2Fready");
      expect((initHeaders(fetch.mock.calls[1]?.[1])).authorization).toBe("Bearer installation-secret-token");
      return new Response(JSON.stringify({ name: "feature/ready", commit: { sha: "A".repeat(40) } }), { status: 200 });
    });
    const provider = createGitHubAppInstallationProvider({
      appId: "12345", privateKey: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
      fetch: fetch as typeof globalThis.fetch
    });
    await expect(provider.getBranchHead("90001", { ownerLogin: "acme", name: "assembly" }, "feature/ready"))
      .resolves.toBe("a".repeat(40));
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("rejects malformed default branches from GitHub repository metadata", async () => {
    const fetch = vi.fn(async (url: string | URL | Request) => String(url).endsWith("/access_tokens")
      ? new Response(JSON.stringify({ token: "temporary-token" }), { status: 201 })
      : new Response(JSON.stringify({ repositories: [{
        id: 70001, name: "assembly", full_name: "Acme/assembly",
        html_url: "https://github.com/Acme/assembly", default_branch: "release..broken",
        private: true, archived: false, owner: { login: "Acme" }
      }] }), { status: 200 }));
    const provider = createGitHubAppInstallationProvider({
      appId: "12345", privateKey: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
      fetch: fetch as typeof globalThis.fetch
    });
    await expect(provider.listRepositories("90001")).rejects.toThrow("GITHUB_PROVIDER_RESPONSE_INVALID");
  });
  it("rejects malformed branch refs before exchanging an installation token", async () => {
    const fetch = vi.fn();
    const provider = createGitHubAppInstallationProvider({
      appId: "12345", privateKey: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
      fetch: fetch as typeof globalThis.fetch
    });
    await expect(provider.getBranchHead("90001", { ownerLogin: "acme", name: "assembly" }, "feature..bad"))
      .rejects.toThrow("invalid");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("rejects missing branches without treating them as provider outages", async () => {
    const fetch = vi.fn(async (url: string | URL | Request) => String(url).endsWith("/access_tokens")
      ? new Response(JSON.stringify({ token: "temporary-token" }), { status: 201 })
      : new Response("{}", { status: 404 }));
    const provider = createGitHubAppInstallationProvider({
      appId: "12345", privateKey: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
      fetch: fetch as typeof globalThis.fetch
    });
    await expect(provider.getBranchHead("90001", { ownerLogin: "acme", name: "assembly" }, "missing"))
      .rejects.toThrow("GITHUB_BRANCH_NOT_FOUND");
  });
  it("rejects malformed repository metadata and never follows an unbounded page sequence", async () => {
    const fetch = vi.fn(async (url: string | URL | Request) => String(url).endsWith("/access_tokens")
      ? new Response(JSON.stringify({ token: "temporary-token" }), { status: 201 })
      : new Response(JSON.stringify({ repositories: [{ id: 1, name: "bad" }] }), { status: 200 }));
    const provider = createGitHubAppInstallationProvider({
      appId: "12345", privateKey: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
      fetch: fetch as typeof globalThis.fetch
    });
    await expect(provider.listRepositories("90001")).rejects.toThrow("GITHUB_PROVIDER_RESPONSE_INVALID");
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it("rejects repository metadata whose owner, full name, and canonical URL disagree", async () => {
    const fetch = vi.fn(async (url: string | URL | Request) => String(url).endsWith("/access_tokens")
      ? new Response(JSON.stringify({ token: "temporary-token" }), { status: 201 })
      : new Response(JSON.stringify({ repositories: [{
        id: 70001, name: "assembly", full_name: "Other/assembly",
        html_url: "https://github.com/Other/assembly", default_branch: "main",
        private: true, archived: false, owner: { login: "Acme" }
      }] }), { status: 200 }));
    const provider = createGitHubAppInstallationProvider({
      appId: "12345", privateKey: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
      fetch: fetch as typeof globalThis.fetch
    });
    await expect(provider.listRepositories("90001")).rejects.toThrow("GITHUB_PROVIDER_RESPONSE_INVALID");
  });
  it("fails closed on invalid server credentials", () => {
    expect(() => createGitHubAppInstallationProvider({ appId: "x", privateKey: "bad" })).toThrow();
  });
});
