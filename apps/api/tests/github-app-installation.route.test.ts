import { createServer } from "node:http";
import { once } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import express from "express";
import { success } from "@repo/core/client";
import { createGitHubAppInstallationRouter } from "../src/routes/github-app-installation.route.js";

const organizationId = "00000000-0000-4000-8000-000000000001";
const installationId = "90001";
describe("GitHub App installation verification route", () => {
  let server: ReturnType<typeof createServer> | undefined;
  async function withServer(provider: { getInstallation: ReturnType<typeof vi.fn>; listRepositories?: ReturnType<typeof vi.fn> } | null,
    application: { registerVerifiedGitHubInstallation: ReturnType<typeof vi.fn> },
    run: (url: string) => Promise<void>) {
    const app = express();
    app.use(express.json());
    app.use("/api/v1/organizations", createGitHubAppInstallationRouter({ provider: provider as never, application: application as never }));
    server = app.listen(0);
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Expected an ephemeral TCP listener.");
    await run("http://127.0.0.1:" + address.port + "/api/v1/organizations/" + organizationId + "/github/installation/verify");
  }
  afterEach(async () => {
    if (server?.listening) {
      const closed = once(server, "close");
      server.close();
      await closed;
    }
    server = undefined;
  });
  it("verifies installation metadata with GitHub before associating it to the authorized Organization", async () => {
    const provider = { getInstallation: vi.fn(async () => ({
      id: installationId, accountLogin: "acme", accountType: "Organization" as const,
      providerUpdatedAt: "2026-12-31T12:00:00Z"
    })) };
    const registerVerifiedGitHubInstallation = vi.fn(async () => success({
      organizationId, installationId, accountLogin: "acme", status: "active" as const,
      providerUpdatedAt: "2026-12-31T12:00:00.000000Z"
    }));
    await withServer(provider, { registerVerifiedGitHubInstallation }, async url => {
      const response = await fetch(url, {
        method: "POST",
        headers: { authorization: "Bearer user-token", "content-type": "application/json" },
        body: JSON.stringify({ installationId })
      });
      expect(response.status).toBe(201);
      expect(provider.getInstallation).toHaveBeenCalledWith(installationId);
      expect(registerVerifiedGitHubInstallation).toHaveBeenCalledWith(expect.objectContaining({
        authentication: expect.objectContaining({ credentials: { accessToken: "user-token" } }),
        installation: expect.objectContaining({ organizationId, installationId, accountLogin: "acme", accountType: "Organization" })
      }));
    });
  });
  it("rechecks Organization authorization before listing installation-scoped repositories", async () => {
    const provider = {
      getInstallation: vi.fn(async () => ({
        id: installationId, accountLogin: "acme", accountType: "Organization" as const,
        providerUpdatedAt: "2026-12-31T12:00:00Z"
      })),
      listRepositories: vi.fn(async () => [{
        id: "70001", ownerLogin: "acme", name: "assembly", fullName: "Acme/assembly",
        htmlUrl: "https://github.com/Acme/assembly", defaultBranch: "main", private: true, archived: false
      }])
    };
    const registerVerifiedGitHubInstallation = vi.fn(async () => success({
      organizationId, installationId, accountLogin: "acme", status: "active" as const,
      providerUpdatedAt: "2026-12-31T12:00:00.000000Z"
    }));
    await withServer(provider, { registerVerifiedGitHubInstallation }, async verifyUrl => {
      const url = verifyUrl.replace("/github/installation/verify", "/github/installation/" + installationId + "/repositories");
      const response = await fetch(url, { headers: { authorization: "Bearer user-token" } });
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ data: [{ id: "70001", fullName: "Acme/assembly", defaultBranch: "main" }] });
      expect(provider.getInstallation).toHaveBeenCalledWith(installationId);
      expect(registerVerifiedGitHubInstallation).toHaveBeenCalledTimes(1);
      expect(provider.listRepositories).toHaveBeenCalledWith(installationId);
    });
  });
  it("requires authentication and does not call GitHub for malformed input", async () => {
    const provider = { getInstallation: vi.fn() };
    const registerVerifiedGitHubInstallation = vi.fn();
    await withServer(provider, { registerVerifiedGitHubInstallation }, async url => {
      const response = await fetch(url, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ installationId: "bad" })
      });
      expect(response.status).toBe(401);
      expect(provider.getInstallation).not.toHaveBeenCalled();
      expect(registerVerifiedGitHubInstallation).not.toHaveBeenCalled();
    });
  });
  it("fails closed when the provider is not configured", async () => {
    const registerVerifiedGitHubInstallation = vi.fn();
    await withServer(null, { registerVerifiedGitHubInstallation }, async url => {
      const response = await fetch(url, {
        method: "POST",
        headers: { authorization: "Bearer user-token", "content-type": "application/json" },
        body: JSON.stringify({ installationId })
      });
      expect(response.status).toBe(503);
      expect(registerVerifiedGitHubInstallation).not.toHaveBeenCalled();
    });
  });
});
