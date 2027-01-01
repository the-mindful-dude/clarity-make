import { randomUUID } from "node:crypto";
import { Router } from "express";
import type { Request, Response } from "express";
import { z } from "zod";
import type { ApiApplication } from "@repo/application/api";
import type { GitHubAppInstallationProvider } from "../adapters/github-app-installation-provider.js";

export interface GitHubAppInstallationRouterOptions {
  readonly application: Pick<ApiApplication, "registerVerifiedGitHubInstallation">;
  readonly provider: GitHubAppInstallationProvider | null;
}
function authentication(req: Request) {
  const match = req.header("authorization")?.match(/^Bearer\s+(.+)$/i);
  if (!match?.[1]?.trim()) return null;
  return { credentials: { accessToken: match[1].trim() }, context: { correlationId: randomUUID() } };
}
export function createGitHubAppInstallationRouter(options: GitHubAppInstallationRouterOptions): Router {
  const router = Router();
  router.post("/:organizationId/github/installation/verify", async (req: Request, res: Response) => {
    const auth = authentication(req);
    if (!auth) return res.status(401).json({ error: { code: "AUTH_CREDENTIALS_MISSING", message: "A bearer access token is required.", retryable: false } });
    const organizationId = z.string().uuid().safeParse(req.params.organizationId);
    const body = z.object({ installationId: z.string().regex(/^[0-9]{1,32}$/) }).strict().safeParse(req.body);
    if (!organizationId.success || !body.success) {
      return res.status(400).json({ error: { code: "GITHUB_INSTALLATION_REQUEST_INVALID", message: "A valid Organization ID and GitHub installation ID are required.", retryable: false } });
    }
    if (!options.provider) {
      return res.status(503).json({ error: { code: "GITHUB_APP_NOT_CONFIGURED", message: "GitHub App verification is not configured.", retryable: true } });
    }
    let metadata;
    try {
      metadata = await options.provider.getInstallation(body.data.installationId);
    } catch (error) {
      const code = error instanceof Error ? error.message : "GITHUB_PROVIDER_UNAVAILABLE";
      const notFound = code === "GITHUB_INSTALLATION_NOT_FOUND";
      const unsupported = code === "GITHUB_INSTALLATION_ACCOUNT_UNSUPPORTED";
      const unavailable = code === "GITHUB_PROVIDER_UNAVAILABLE";
      return res.status(notFound ? 404 : unsupported ? 422 : unavailable ? 503 : 502).json({
        error: {
          code: notFound ? code : unsupported ? code : unavailable ? code : "GITHUB_PROVIDER_VERIFICATION_FAILED",
          message: notFound ? "The installation was not found for this GitHub App." :
            unsupported ? "Only GitHub Organization installations can be connected." :
            "GitHub could not verify the installation. Try again later.",
          retryable: !notFound && !unsupported
        }
      });
    }
    const result = await options.application.registerVerifiedGitHubInstallation({
      authentication: auth,
      installation: {
        organizationId: organizationId.data,
        installationId: metadata.id,
        accountLogin: metadata.accountLogin,
        accountType: metadata.accountType,
        providerUpdatedAt: metadata.providerUpdatedAt
      }
    });
    if (!result.ok) {
      const status = result.error.code.includes("FORBIDDEN") ? 403 :
        result.error.code.includes("CONFLICT") ? 409 :
        result.error.retryable ? 503 : 400;
      return res.status(status).json({ error: {
        code: result.error.code,
        message: status >= 500 ? "The GitHub installation association could not be saved." : result.error.message,
        retryable: result.error.retryable
      } });
    }
    return res.status(201).json({ data: result.value });
  });
  router.get("/:organizationId/github/installation/:installationId/repositories", async (req: Request, res: Response) => {
    const auth = authentication(req);
    if (!auth) return res.status(401).json({ error: { code: "AUTH_CREDENTIALS_MISSING", message: "A bearer access token is required.", retryable: false } });
    const organizationId = z.string().uuid().safeParse(req.params.organizationId);
    const installationId = z.string().regex(/^[0-9]{1,32}$/).safeParse(req.params.installationId);
    if (!organizationId.success || !installationId.success) {
      return res.status(400).json({ error: { code: "GITHUB_INSTALLATION_REQUEST_INVALID", message: "A valid Organization ID and installation ID are required.", retryable: false } });
    }
    if (!options.provider) {
      return res.status(503).json({ error: { code: "GITHUB_APP_NOT_CONFIGURED", message: "GitHub App verification is not configured.", retryable: true } });
    }
    try {
      const metadata = await options.provider.getInstallation(installationId.data);
      const association = await options.application.registerVerifiedGitHubInstallation({
        authentication: auth,
        installation: {
          organizationId: organizationId.data,
          installationId: metadata.id,
          accountLogin: metadata.accountLogin,
          accountType: metadata.accountType,
          providerUpdatedAt: metadata.providerUpdatedAt
        }
      });
      if (!association.ok) {
        const status = association.error.code.includes("FORBIDDEN") ? 403 :
          association.error.code.includes("CONFLICT") ? 409 :
          association.error.retryable ? 503 : 400;
        return res.status(status).json({ error: {
          code: association.error.code,
          message: status >= 500 ? "The GitHub installation could not be verified for this Organization." : association.error.message,
          retryable: association.error.retryable
        } });
      }
      const repositories = await options.provider.listRepositories(installationId.data);
      return res.status(200).json({ data: repositories });
    } catch (error) {
      const code = error instanceof Error ? error.message : "GITHUB_PROVIDER_UNAVAILABLE";
      const notFound = code === "GITHUB_INSTALLATION_NOT_FOUND";
      const unavailable = code === "GITHUB_PROVIDER_UNAVAILABLE";
      return res.status(notFound ? 404 : unavailable ? 503 : 502).json({ error: {
        code: notFound ? code : unavailable ? code : "GITHUB_PROVIDER_REPOSITORY_LIST_FAILED",
        message: notFound ? "The installation was not found for this GitHub App." :
          "GitHub repositories could not be retrieved. Try again later.",
        retryable: !notFound
      } });
    }
  });
  return router;
}
