import { createHmac, timingSafeEqual } from "node:crypto";
import { Router } from "express";
import express from "express";
import type { Request, Response } from "express";
import { z } from "zod";
import type { ApiApplication } from "@repo/application/api";

const installationPayload = z.object({
  action: z.enum(["suspend", "unsuspend", "deleted"]),
  installation: z.object({
    id: z.union([z.number().int().positive(), z.string().regex(/^[0-9]{1,32}$/)]),
    updated_at: z.string().datetime({ offset: true })
  })
});

export interface GitHubAppWebhookRouterOptions {
  readonly application: Pick<ApiApplication, "applyVerifiedGitHubInstallationEvent">;
  /** GitHub App webhook secret. Keep this independent from app private keys and user credentials. */
  readonly secret: string | undefined;
}

function hasValidSignature(rawBody: Buffer, signature: string | undefined, secret: string): boolean {
  if (!signature || !/^sha256=[0-9a-f]{64}$/i.test(signature)) return false;
  const supplied = Buffer.from(signature.slice("sha256=".length), "hex");
  const expected = createHmac("sha256", secret).update(rawBody).digest();
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

function sendFailure(response: Response, status: number, code: string, message: string) {
  return response.status(status).json({ error: { code, message, retryable: status >= 500 } });
}

/**
 * GitHub installation lifecycle endpoint. It consumes raw bytes before JSON
 * parsing so HMAC verification is performed over the exact signed payload.
 */
export function createGitHubAppWebhookRouter(options: GitHubAppWebhookRouterOptions): Router {
  if (options.secret !== undefined &&
    (options.secret.length < 32 || options.secret.trim() !== options.secret)) {
    throw new RangeError("GitHub App webhook secret must contain at least 32 non-padded characters.");
  }
  const router = Router();
  router.post("/", express.raw({ type: "application/json", limit: "1mb" }), async (request: Request, response: Response) => {
    response.setHeader("Cache-Control", "no-store, max-age=0");
    if (!options.secret) {
      return sendFailure(response, 503, "GITHUB_WEBHOOK_NOT_CONFIGURED", "GitHub App webhook processing is not configured.");
    }
    if (!Buffer.isBuffer(request.body)) {
      return sendFailure(response, 415, "GITHUB_WEBHOOK_CONTENT_TYPE_INVALID", "A raw application/json webhook body is required.");
    }
    if (!hasValidSignature(request.body, request.header("x-hub-signature-256"), options.secret)) {
      return sendFailure(response, 401, "GITHUB_WEBHOOK_SIGNATURE_INVALID", "The GitHub webhook signature is invalid.");
    }
    if (request.header("x-github-event") !== "installation") {
      return sendFailure(response, 400, "GITHUB_WEBHOOK_EVENT_UNSUPPORTED", "Only GitHub installation lifecycle events are supported.");
    }
    const deliveryId = request.header("x-github-delivery");
    if (!deliveryId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(deliveryId)) {
      return sendFailure(response, 400, "GITHUB_WEBHOOK_DELIVERY_INVALID", "A valid GitHub delivery identifier is required.");
    }
    let decoded: unknown;
    try {
      decoded = JSON.parse(request.body.toString("utf8"));
    } catch {
      return sendFailure(response, 400, "GITHUB_WEBHOOK_PAYLOAD_INVALID", "The signed GitHub webhook payload is not valid JSON.");
    }
    const parsed = installationPayload.safeParse(decoded);
    if (!parsed.success) {
      return sendFailure(response, 400, "GITHUB_WEBHOOK_PAYLOAD_INVALID", "The GitHub installation lifecycle payload is invalid.");
    }
    const result = await options.application.applyVerifiedGitHubInstallationEvent({
      deliveryId,
      installationId: String(parsed.data.installation.id),
      action: parsed.data.action,
      providerUpdatedAt: parsed.data.installation.updated_at
    });
    if (!result.ok) {
      const status = result.error.retryable ? 503 :
        result.error.code === "GITHUB_INSTALLATION_NOT_FOUND" ? 404 : 409;
      return sendFailure(response, status, result.error.code, status >= 500 ? "GitHub installation lifecycle processing is temporarily unavailable." : result.error.message);
    }
    return response.status(202).json({ data: result.value });
  });
  return router;
}
