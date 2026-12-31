import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import express from "express";
import { success, failure } from "@repo/core/client";
import { createGitHubAppWebhookRouter } from "../src/routes/github-app-webhook.route.js";

const secret = "github-app-webhook-test-secret-with-at-least-32-characters";
const deliveryId = "00000000-0000-4000-8000-000000000001";
const payload = JSON.stringify({
  action: "suspend",
  installation: { id: 90001, updated_at: "2026-12-31T12:00:00.000Z" }
});
const signature = "sha256=" + createHmac("sha256", secret).update(Buffer.from(payload)).digest("hex");

describe("GitHub App installation webhook route", () => {
  let server: ReturnType<typeof createServer> | undefined;
  async function withServer(application: { applyVerifiedGitHubInstallationEvent: ReturnType<typeof vi.fn> }, run: (url: string) => Promise<void>, configuredSecret: string | undefined = secret) {
    const app = express();
    app.use("/api/v1/github/webhooks", createGitHubAppWebhookRouter({ application: application as never, secret: configuredSecret }));
    server = app.listen(0);
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Expected an ephemeral TCP listener.");
    await run(`http://127.0.0.1:${address.port}/api/v1/github/webhooks`);
  }
  afterEach(async () => {
    if (server?.listening) {
      const closed = once(server, "close");
      server.close();
      await closed;
    }
    server = undefined;
  });

  it("verifies the raw request bytes before dispatching a lifecycle event", async () => {
    const applyVerifiedGitHubInstallationEvent = vi.fn(async () => success({
      outcome: "applied" as const, organizationId: "org-1", status: "suspended" as const
    }));
    await withServer({ applyVerifiedGitHubInstallationEvent }, async url => {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-github-event": "installation",
          "x-github-delivery": deliveryId,
          "x-hub-signature-256": signature
        },
        body: payload
      });
      expect(response.status).toBe(202);
      expect(applyVerifiedGitHubInstallationEvent).toHaveBeenCalledWith({
        deliveryId, installationId: "90001", action: "suspend",
        providerUpdatedAt: "2026-12-31T12:00:00.000Z"
      });
    });
  });

  it("rejects invalid signatures without invoking application persistence", async () => {
    const applyVerifiedGitHubInstallationEvent = vi.fn();
    await withServer({ applyVerifiedGitHubInstallationEvent }, async url => {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-github-event": "installation",
          "x-github-delivery": deliveryId,
          "x-hub-signature-256": "sha256=" + "0".repeat(64)
        },
        body: payload
      });
      expect(response.status).toBe(401);
      expect(applyVerifiedGitHubInstallationEvent).not.toHaveBeenCalled();
    });
  });

  it("rejects non-installation events and malformed signed payloads", async () => {
    const applyVerifiedGitHubInstallationEvent = vi.fn();
    await withServer({ applyVerifiedGitHubInstallationEvent }, async url => {
      const otherEvent = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-github-event": "push",
          "x-github-delivery": deliveryId,
          "x-hub-signature-256": signature
        },
        body: payload
      });
      expect(otherEvent.status).toBe(400);
      const invalidPayload = "{";
      const invalidSignature = "sha256=" + createHmac("sha256", secret).update(invalidPayload).digest("hex");
      const malformed = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-github-event": "installation",
          "x-github-delivery": deliveryId,
          "x-hub-signature-256": invalidSignature
        },
        body: invalidPayload
      });
      expect(malformed.status).toBe(400);
      expect(applyVerifiedGitHubInstallationEvent).not.toHaveBeenCalled();
    });
  });

  it("fails closed when the webhook secret is not configured", async () => {
    const applyVerifiedGitHubInstallationEvent = vi.fn();
    await withServer({ applyVerifiedGitHubInstallationEvent }, async url => {
      const response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: payload
      });
      expect(response.status).toBe(503);
      expect(applyVerifiedGitHubInstallationEvent).not.toHaveBeenCalled();
    }, undefined);
  });

  it("normalizes lifecycle persistence failures", async () => {
    const applyVerifiedGitHubInstallationEvent = vi.fn(async () => failure({
      code: "GITHUB_INSTALLATION_LIFECYCLE_UNAVAILABLE",
      message: "private database detail",
      retryable: true
    }));
    await withServer({ applyVerifiedGitHubInstallationEvent }, async url => {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-github-event": "installation",
          "x-github-delivery": deliveryId,
          "x-hub-signature-256": signature
        },
        body: payload
      });
      expect(response.status).toBe(503);
      expect(await response.text()).not.toContain("private database detail");
    });
  });

  it("rejects weak webhook secrets at router construction", () => {
    const application = { applyVerifiedGitHubInstallationEvent: vi.fn() };
    expect(() => createGitHubAppWebhookRouter({ application: application as never, secret: "weak" }))
      .toThrow(/at least 32/);
  });
});
