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

  it("creates a commit from the expected remote head and updates the branch without force", async () => {
    const expected = "a".repeat(40);
    const next = "b".repeat(40);
    const treeSha = "c".repeat(40);
    const calls: Array<{ url: string; method: string; body?: Record<string, unknown> }> = [];
    const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const value = String(url);
      const method = init?.method ?? "GET";
      const body = typeof init?.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : undefined;
      calls.push({ url: value, method, body });
      if (value.endsWith("/access_tokens")) return new Response(JSON.stringify({ token: "installation-secret-token" }), { status: 201 });
      if (value.endsWith("/git/refs/heads/main") && method === "GET") return new Response(JSON.stringify({ object: { sha: expected } }), { status: 200 });
      if (value.endsWith("/git/commits/" + expected)) return new Response(JSON.stringify({ tree: { sha: treeSha } }), { status: 200 });
      if (value.endsWith("/git/blobs")) return new Response(JSON.stringify({ sha: "d".repeat(40) }), { status: 201 });
      if (value.endsWith("/git/trees")) return new Response(JSON.stringify({ sha: "e".repeat(40) }), { status: 201 });
      if (value.endsWith("/git/commits")) return new Response(JSON.stringify({
        sha: next, tree: { sha: "e".repeat(40) }, html_url: "https://github.com/acme/assembly/commit/" + next
      }), { status: 201 });
      if (value.endsWith("/git/refs/heads/main") && method === "PATCH") return new Response(JSON.stringify({ object: { sha: next } }), { status: 200 });
      if (method === "PATCH") return new Response(JSON.stringify({ object: { sha: next } }), { status: 200 });
      throw new Error("Unexpected GitHub request: " + method + " " + value);
    });
    const provider = createGitHubAppInstallationProvider({
      appId: "12345", privateKey: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
      fetch: fetch as typeof globalThis.fetch
    });
    await expect(provider.commitFiles?.("90001", { ownerLogin: "acme", name: "assembly" }, {
      branch: "main", expectedHeadSha: expected, message: "Sync Assembly revision",
      files: [{ path: "assembly.json", content: "{\\"version\\":1}" }]
    })).resolves.toMatchObject({ sha: next, treeSha: "e".repeat(40), parentShas: [expected] });
    expect(calls.map(call => call.method)).toEqual(["POST", "GET", "GET", "POST", "POST", "POST", "GET", "PATCH"]);
    expect(calls.at(-1)?.body).toEqual({ sha: next, force: false });
    expect(calls.find(call => call.url.endsWith("/git/commits"))?.body?.parents).toEqual([expected]);
  });
  it("fences a commit when the remote branch has moved since sync began", async () => {
    const fetch = vi.fn(async (url: string | URL | Request) => String(url).endsWith("/access_tokens")
      ? new Response(JSON.stringify({ token: "temporary-token" }), { status: 201 })
      : new Response(JSON.stringify({ object: { sha: "f".repeat(40) } }), { status: 200 }));
    const provider = createGitHubAppInstallationProvider({
      appId: "12345", privateKey: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
      fetch: fetch as typeof globalThis.fetch
    });
    await expect(provider.commitFiles?.("90001", { ownerLogin: "acme", name: "assembly" }, {
      branch: "main", expectedHeadSha: "a".repeat(40), message: "Sync",
      files: [{ path: "assembly.json", content: "{}" }]
    })).rejects.toThrow("GITHUB_REMOTE_HEAD_CHANGED");
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it("compares commits using GitHub's merge-base and ahead/behind metadata", async () => {
    const fetch = vi.fn(async (url: string | URL | Request) => String(url).endsWith("/access_tokens")
      ? new Response(JSON.stringify({ token: "temporary-token" }), { status: 201 })
      : new Response(JSON.stringify({
        ahead_by: 3, behind_by: 1, merge_base_commit: { sha: "c".repeat(40) },
        files: [{ filename: "assembly.json" }, { filename: "README.md" }]
      }), { status: 200 }));
    const provider = createGitHubAppInstallationProvider({
      appId: "12345", privateKey: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
      fetch: fetch as typeof globalThis.fetch
    });
    await expect(provider.compareCommits?.(
      "90001", { ownerLogin: "acme", name: "assembly" }, "a".repeat(40), "b".repeat(40)
    )).resolves.toEqual({ aheadBy: 3, behindBy: 1, mergeBaseSha: "c".repeat(40), filesChanged: 2 });
  });
  it("rejects unsafe commit paths before exchanging credentials", async () => {
    const fetch = vi.fn();
    const provider = createGitHubAppInstallationProvider({
      appId: "12345", privateKey: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
      fetch: fetch as typeof globalThis.fetch
    });
    await expect(provider.commitFiles?.("90001", { ownerLogin: "acme", name: "assembly" }, {
      branch: "main", expectedHeadSha: "a".repeat(40), message: "Sync",
      files: [{ path: "../escape", content: "{}" }]
    })).rejects.toThrow("invalid");
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(["nested\\\\escape", "bad" + String.fromCharCode(0) + "path"])("rejects unsafe repository path %s before token exchange", async (unsafePath) => {
    const fetch = vi.fn();
    const provider = createGitHubAppInstallationProvider({
      appId: "12345", privateKey: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
      fetch: fetch as typeof globalThis.fetch
    });
    await expect(provider.commitFiles?.("90001", { ownerLogin: "acme", name: "assembly" }, {
      branch: "main", expectedHeadSha: "a".repeat(40), message: "Sync",
      files: [{ path: unsafePath, content: "{}" }]
    })).rejects.toThrow("invalid");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("rechecks the branch head after constructing the commit and before moving the ref", async () => {
    const expected = "a".repeat(40);
    const advanced = "f".repeat(40);
    let branchReads = 0;
    const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const value = String(url);
      const method = init?.method ?? "GET";
      if (value.endsWith("/access_tokens")) return new Response(JSON.stringify({ token: "temporary-token" }), { status: 201 });
      if (value.endsWith("/git/refs/heads/main") && method === "GET") {
        branchReads += 1;
        return new Response(JSON.stringify({ object: { sha: branchReads === 1 ? expected : advanced } }), { status: 200 });
      }
      if (value.endsWith("/git/commits/" + expected)) return new Response(JSON.stringify({ tree: { sha: "c".repeat(40) } }), { status: 200 });
      if (value.endsWith("/git/blobs")) return new Response(JSON.stringify({ sha: "d".repeat(40) }), { status: 201 });
      if (value.endsWith("/git/trees")) return new Response(JSON.stringify({ sha: "e".repeat(40) }), { status: 201 });
      if (value.endsWith("/git/commits")) return new Response(JSON.stringify({
        sha: "b".repeat(40), tree: { sha: "e".repeat(40) }
      }), { status: 201 });
      throw new Error("Unexpected GitHub request: " + method + " " + value);
    });
    const provider = createGitHubAppInstallationProvider({
      appId: "12345", privateKey: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
      fetch: fetch as typeof globalThis.fetch
    });
    await expect(provider.commitFiles("90001", { ownerLogin: "acme", name: "assembly" }, {
      branch: "main", expectedHeadSha: expected, message: "Sync",
      files: [{ path: "assembly.json", content: "{}" }]
    })).rejects.toThrow("GITHUB_REMOTE_HEAD_CHANGED");
    expect(branchReads).toBe(2);
    expect(fetch).toHaveBeenCalledTimes(7);
  });
  it("rejects Git metadata paths and oversized file content before token exchange", async () => {
    const fetch = vi.fn();
    const provider = createGitHubAppInstallationProvider({
      appId: "12345", privateKey: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
      fetch: fetch as typeof globalThis.fetch
    });
    for (const file of [
      { path: ".git/config", content: "{}" },
      { path: "assembly.json", content: "x".repeat(5_000_001) }
    ]) {
      await expect(provider.commitFiles("90001", { ownerLogin: "acme", name: "assembly" }, {
        branch: "main", expectedHeadSha: "a".repeat(40), message: "Sync", files: [file]
      })).rejects.toThrow("invalid");
    }
    expect(fetch).not.toHaveBeenCalled();
  });
});
