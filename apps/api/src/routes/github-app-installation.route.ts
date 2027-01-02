import { randomUUID } from "node:crypto";
import { Router } from "express";
import type { Request, Response } from "express";
import { z } from "zod";
import type { ApiApplication } from "@repo/application/api";
import type { GitHubAppInstallationProvider } from "../adapters/github-app-installation-provider.js";
import { compileAndPersistWorkflowVersion } from "../application/workflow-version-artifact.service.js";

export interface GitHubAppInstallationRouterOptions {
  readonly application: Pick<ApiApplication, "registerVerifiedGitHubInstallation" | "connectProjectGitHubRepository" | "getProjectGitHubBinding" | "updateProjectGitHubRepositoryConfiguration" | "getAuthenticatedActor" | "getProject" | "beginProjectGitHubSync" | "completeProjectGitHubSync" | "recordProjectGitHubConflict" | "recordProjectGitHubFailure">;
  readonly provider: GitHubAppInstallationProvider | null;
}
function validGitBranch(value: string): boolean {
  return value.length > 0 && value.length <= 255 && value !== "@" &&
    /^[^\x00-\x20\x7f~^:?*\[\\]+$/.test(value) &&
    !value.includes("..") && !value.includes("@{") &&
    !value.endsWith("/") && !value.endsWith(".") &&
    !value.split("/").some(part => !part || part.startsWith(".") || part.endsWith(".lock"));
}
function projectRevisionFromUpdatedAt(value: string): number | null {
  const match = /\.(\d{1,6})(?:Z|[+-]\d{2}:?\d{2})$/.exec(value);
  const milliseconds = Date.parse(value);
  if (!Number.isFinite(milliseconds)) return null;
  const subMillisecondMicros = Number((match?.[1] ?? "").padEnd(6, "0").slice(3, 6));
  const revision = milliseconds * 1000 + subMillisecondMicros;
  return Number.isSafeInteger(revision) && revision > 0 ? revision : null;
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
  router.post("/:organizationId/projects/:projectId/github/connection", async (req: Request, res: Response) => {
    const auth = authentication(req);
    if (!auth) return res.status(401).json({ error: { code: "AUTH_CREDENTIALS_MISSING", message: "A bearer access token is required.", retryable: false } });
    const organizationId = z.string().uuid().safeParse(req.params.organizationId);
    const projectId = z.string().uuid().safeParse(req.params.projectId);
    const body = z.object({
      installationId: z.string().regex(/^[0-9]{1,32}$/),
      repositoryId: z.string().regex(/^[0-9]{1,32}$/),
      branch: z.string().refine(validGitBranch),
      assemblyPath: z.string().min(1).max(1024)
    }).strict().safeParse(req.body);
    if (!organizationId.success || !projectId.success || !body.success ||
      body.data.assemblyPath.startsWith("/") || body.data.assemblyPath.includes("\\") ||
      body.data.assemblyPath.includes("\0") ||
      body.data.assemblyPath.split("/").some(part => !part || part === "." || part === "..")) {
      return res.status(400).json({ error: { code: "GITHUB_PROJECT_CONNECTION_INVALID", message: "A valid Organization, Project, installation, repository, branch, and relative Assembly path are required.", retryable: false } });
    }
    if (!options.provider) return res.status(503).json({ error: { code: "GITHUB_APP_NOT_CONFIGURED", message: "GitHub App verification is not configured.", retryable: true } });
    try {
      const installation = await options.provider.getInstallation(body.data.installationId);
      const association = await options.application.registerVerifiedGitHubInstallation({
        authentication: auth,
        installation: {
          organizationId: organizationId.data, installationId: installation.id,
          accountLogin: installation.accountLogin, accountType: installation.accountType,
          providerUpdatedAt: installation.providerUpdatedAt
        }
      });
      if (!association.ok) {
        const status = association.error.code.includes("FORBIDDEN") ? 403 :
          association.error.code.includes("CONFLICT") ? 409 : association.error.retryable ? 503 : 400;
        return res.status(status).json({ error: { code: association.error.code, message: status >= 500 ? "The GitHub installation could not be verified for this Organization." : association.error.message, retryable: association.error.retryable } });
      }
      const repositories = await options.provider.listRepositories(installation.id);
      const repository = repositories.find(item => item.id === body.data.repositoryId);
      if (!repository || repository.ownerLogin !== installation.accountLogin || repository.archived) {
        return res.status(422).json({ error: { code: "GITHUB_REPOSITORY_NOT_AVAILABLE", message: "The selected repository is not available to this active Organization installation.", retryable: false } });
      }
      const remoteHeadSha = await options.provider.getBranchHead(installation.id, { ownerLogin: repository.ownerLogin, name: repository.name }, body.data.branch);
      const connected = await options.application.connectProjectGitHubRepository({
        authentication: auth, projectId: projectId.data, installationId: installation.id,
        repositoryId: repository.id, repositoryFullName: repository.fullName,
        repositoryUrl: repository.htmlUrl, defaultBranch: repository.defaultBranch,
        branch: body.data.branch, assemblyPath: body.data.assemblyPath, remoteHeadSha
      });
      if (!connected.ok) {
        const status = connected.error.code.includes("FORBIDDEN") ? 403 :
          connected.error.code.includes("CONFLICT") ? 409 : connected.error.retryable ? 503 : 400;
        return res.status(status).json({ error: { code: connected.error.code, message: status >= 500 ? "The Project GitHub connection could not be saved." : connected.error.message, retryable: connected.error.retryable } });
      }
      return res.status(201).json({ data: connected.value });
    } catch (error) {
      const code = error instanceof Error ? error.message : "GITHUB_PROVIDER_UNAVAILABLE";
      const notFound = code === "GITHUB_INSTALLATION_NOT_FOUND";
      const branchMissing = code === "GITHUB_BRANCH_NOT_FOUND";
      const unavailable = code === "GITHUB_PROVIDER_UNAVAILABLE";
      return res.status(notFound ? 404 : branchMissing ? 422 : unavailable ? 503 : 502).json({
        error: {
          code: notFound || branchMissing ? code : unavailable ? code : "GITHUB_PROVIDER_CONNECTION_VERIFICATION_FAILED",
          message: notFound ? "The installation was not found for this GitHub App." :
            branchMissing ? "The selected branch does not exist in the repository." :
            "GitHub could not verify the selected repository and branch. Try again later.",
          retryable: !notFound && !branchMissing
        }
      });
    }
  });
  router.patch("/:organizationId/projects/:projectId/github/connection/configuration", async (req: Request, res: Response) => {
    const auth = authentication(req);
    if (!auth) return res.status(401).json({ error: { code: "AUTH_CREDENTIALS_MISSING", message: "A bearer access token is required.", retryable: false } });
    const organizationId = z.string().uuid().safeParse(req.params.organizationId);
    const projectId = z.string().uuid().safeParse(req.params.projectId);
    const body = z.object({
      expectedSyncRevision: z.number().int().positive().safe(),
      branch: z.string().refine(validGitBranch),
      assemblyPath: z.string().min(1).max(1024)
    }).strict().safeParse(req.body);
    if (!organizationId.success || !projectId.success || !body.success ||
      body.data.assemblyPath.startsWith("/") || body.data.assemblyPath.includes("\\") ||
      body.data.assemblyPath.includes("\0") ||
      body.data.assemblyPath.split("/").some(part => !part || part === "." || part === "..")) {
      return res.status(400).json({ error: { code: "GITHUB_PROJECT_CONFIGURATION_INVALID", message: "A valid Organization, Project, expected revision, branch, and relative Assembly path are required.", retryable: false } });
    }
    if (!options.provider) return res.status(503).json({ error: { code: "GITHUB_APP_NOT_CONFIGURED", message: "GitHub App verification is not configured.", retryable: true } });
    const current = await options.application.getProjectGitHubBinding({ authentication: auth, projectId: projectId.data });
    if (!current.ok) {
      const status = current.error.code.includes("FORBIDDEN") ? 403 : current.error.retryable ? 503 : 400;
      return res.status(status).json({ error: { code: current.error.code, message: status >= 500 ? "The Project GitHub connection could not be loaded." : current.error.message, retryable: current.error.retryable } });
    }
    if (!current.value || current.value.organizationId !== organizationId.data) {
      return res.status(404).json({ error: { code: "PROJECT_GITHUB_NOT_CONNECTED", message: "The Project has no GitHub connection in this Organization.", retryable: false } });
    }
    if (current.value.syncRevision !== body.data.expectedSyncRevision) {
      return res.status(409).json({ error: { code: "PROJECT_GITHUB_STATE_CONFLICT", message: "The GitHub connection changed. Reload it before updating configuration.", retryable: true } });
    }
    try {
      const installation = await options.provider.getInstallation(current.value.installationId);
      const association = await options.application.registerVerifiedGitHubInstallation({
        authentication: auth,
        installation: {
          organizationId: organizationId.data, installationId: installation.id,
          accountLogin: installation.accountLogin, accountType: installation.accountType,
          providerUpdatedAt: installation.providerUpdatedAt
        }
      });
      if (!association.ok) {
        const status = association.error.code.includes("FORBIDDEN") ? 403 :
          association.error.code.includes("CONFLICT") ? 409 : association.error.retryable ? 503 : 400;
        return res.status(status).json({ error: { code: association.error.code, message: status >= 500 ? "The GitHub installation could not be verified." : association.error.message, retryable: association.error.retryable } });
      }
      const repositories = await options.provider.listRepositories(installation.id);
      const repository = repositories.find(item => item.id === current.value!.repositoryId);
      if (!repository || repository.ownerLogin !== installation.accountLogin || repository.archived ||
        repository.fullName !== current.value.repositoryFullName) {
        return res.status(422).json({ error: { code: "GITHUB_REPOSITORY_NOT_AVAILABLE", message: "The connected repository is no longer available to this installation.", retryable: false } });
      }
      const remoteHeadSha = await options.provider.getBranchHead(installation.id, { ownerLogin: repository.ownerLogin, name: repository.name }, body.data.branch);
      const updated = await options.application.updateProjectGitHubRepositoryConfiguration({
        authentication: auth, projectId: projectId.data,
        expectedSyncRevision: body.data.expectedSyncRevision,
        branch: body.data.branch, assemblyPath: body.data.assemblyPath,
        defaultBranch: repository.defaultBranch, remoteHeadSha
      });
      if (!updated.ok) {
        const status = updated.error.code.includes("FORBIDDEN") ? 403 :
          updated.error.code.includes("CONFLICT") ? 409 : updated.error.retryable ? 503 : 400;
        return res.status(status).json({ error: { code: updated.error.code, message: status >= 500 ? "The Project GitHub configuration could not be updated." : updated.error.message, retryable: updated.error.retryable } });
      }
      return res.status(200).json({ data: updated.value });
    } catch (error) {
      const code = error instanceof Error ? error.message : "GITHUB_PROVIDER_UNAVAILABLE";
      const notFound = code === "GITHUB_INSTALLATION_NOT_FOUND";
      const branchMissing = code === "GITHUB_BRANCH_NOT_FOUND";
      const unavailable = code === "GITHUB_PROVIDER_UNAVAILABLE";
      return res.status(notFound ? 404 : branchMissing ? 422 : unavailable ? 503 : 502).json({
        error: { code: notFound || branchMissing ? code : unavailable ? code : "GITHUB_PROVIDER_CONFIGURATION_VERIFICATION_FAILED",
          message: notFound ? "The installation was not found for this GitHub App." :
            branchMissing ? "The selected branch does not exist in the connected repository." :
            "GitHub could not verify the connected repository configuration. Try again later.",
          retryable: !notFound && !branchMissing }
      });
    }
  });
  router.post("/:organizationId/projects/:projectId/github/sync", async (req: Request, res: Response) => {
    const auth = authentication(req);
    if (!auth) return res.status(401).json({ error: { code: "AUTH_CREDENTIALS_MISSING", message: "A bearer access token is required.", retryable: false } });
    const organizationId = z.string().uuid().safeParse(req.params.organizationId);
    const projectId = z.string().uuid().safeParse(req.params.projectId);
    const body = z.object({
      expectedSyncRevision: z.number().int().positive().safe(),
      workflowVersion: z.number().int().positive().safe()
    }).strict().safeParse(req.body);
    if (!organizationId.success || !projectId.success || !body.success) {
      return res.status(400).json({ error: { code: "GITHUB_PROJECT_SYNC_INVALID", message: "A valid Organization, Project, expected connection revision, and persisted workflow version are required.", retryable: false } });
    }
    if (!options.provider) return res.status(503).json({ error: { code: "GITHUB_APP_NOT_CONFIGURED", message: "GitHub App verification is not configured.", retryable: true } });

    const actor = await options.application.getAuthenticatedActor(auth);
    if (!actor.ok) return res.status(401).json({ error: actor.error });
    const current = await options.application.getProjectGitHubBinding({ authentication: auth, projectId: projectId.data });
    if (!current.ok) {
      const status = current.error.code.includes("FORBIDDEN") ? 403 : current.error.retryable ? 503 : 400;
      return res.status(status).json({ error: current.error });
    }
    const binding = current.value;
    if (!binding || binding.organizationId !== organizationId.data) {
      return res.status(404).json({ error: { code: "PROJECT_GITHUB_NOT_CONNECTED", message: "The Project has no GitHub connection in this Organization.", retryable: false } });
    }
    if (binding.syncRevision !== body.data.expectedSyncRevision) {
      return res.status(409).json({ error: { code: "PROJECT_GITHUB_STATE_CONFLICT", message: "The GitHub connection changed. Reload it before publishing.", retryable: true } });
    }

    const project = await options.application.getProject({ authentication: auth, projectId: projectId.data });
    if (!project.ok) {
      const status = project.error.code.includes("FORBIDDEN") || project.error.code.includes("NOT_FOUND") ? 404 : project.error.retryable ? 503 : 400;
      return res.status(status).json({ error: project.error });
    }
    const projectRevision = projectRevisionFromUpdatedAt(project.value.updatedAt);
    if (projectRevision === null) {
      return res.status(409).json({ error: { code: "PROJECT_REVISION_INVALID", message: "The persisted Project revision could not be verified.", retryable: false } });
    }
    const begun = await options.application.beginProjectGitHubSync({
      ...auth, projectId: projectId.data, expectedSyncRevision: body.data.expectedSyncRevision,
      projectRevision, expectedHeadSha: binding.lastSyncedCommitSha,
      startedAt: new Date().toISOString()
    });
    if (!begun.ok) {
      const status = begun.error.code.includes("FORBIDDEN") ? 403 : begun.error.code.includes("CONFLICT") ? 409 : begun.error.retryable ? 503 : 400;
      return res.status(status).json({ error: begun.error });
    }
    const syncing = begun.value;
    const failSync = async (errorCode: string, status: number, message: string) => {
      await options.application.recordProjectGitHubFailure({
        ...auth, projectId: projectId.data, expectedSyncRevision: syncing.syncRevision, errorCode
      });
      return res.status(status).json({ error: { code: errorCode, message, retryable: status >= 500 } });
    };

    const artifact = await compileAndPersistWorkflowVersion({
      workflowId: projectId.data, userId: actor.value.actorId, versionNumber: body.data.workflowVersion
    });
    if (!artifact.ok) {
      await options.application.recordProjectGitHubFailure({
        ...auth, projectId: projectId.data, expectedSyncRevision: syncing.syncRevision,
        errorCode: "WORKFLOW_ARTIFACT_COMPILE_FAILED"
      });
      const status = artifact.error.retryable ? 503 : 422;
      return res.status(status).json({ error: artifact.error });
    }
    if (!syncing.syncBaseCommitSha) {
      return failSync("GITHUB_SYNC_BASE_MISSING", 409, "The connection has no verified remote baseline. Reconfigure the connection before publishing.");
    }

    try {
      const repository = {
        ownerLogin: syncing.repositoryFullName.split("/")[0]!,
        name: syncing.repositoryFullName.split("/")[1]!
      };
      const remoteHeadSha = await options.provider.getBranchHead(syncing.installationId, repository, syncing.branch);
      if (remoteHeadSha.toLowerCase() !== syncing.syncBaseCommitSha.toLowerCase()) {
        const comparison = await options.provider.compareCommits(
          syncing.installationId, repository, syncing.syncBaseCommitSha, remoteHeadSha
        );
        const conflict = await options.application.recordProjectGitHubConflict({
          ...auth, projectId: projectId.data, expectedSyncRevision: syncing.syncRevision,
          conflict: {
            baseCommitSha: syncing.syncBaseCommitSha, localProjectRevision: projectRevision,
            remoteCommitSha: remoteHeadSha, detectedAt: new Date().toISOString(),
            reason: comparison.aheadBy > 0 && comparison.behindBy === 0 ? "remote_advanced" : "diverged"
          }
        });
        if (!conflict.ok) {
          const status = conflict.error.code.includes("CONFLICT") ? 409 : conflict.error.retryable ? 503 : 400;
          return res.status(status).json({ error: conflict.error });
        }
        return res.status(409).json({ data: conflict.value, error: {
          code: "PROJECT_GITHUB_REMOTE_ADVANCED",
          message: "The remote branch changed after the last synchronization. Resolve the repository conflict before publishing.",
          retryable: false
        } });
      }
      const commit = await options.provider.commitFiles(syncing.installationId, repository, {
        branch: syncing.branch, expectedHeadSha: remoteHeadSha,
        message: "Publish workflow version " + body.data.workflowVersion,
        files: [{ path: syncing.assemblyPath, content: JSON.stringify(artifact.value.content) }]
      });
      const completed = await options.application.completeProjectGitHubSync({
        ...auth, projectId: projectId.data, expectedSyncRevision: syncing.syncRevision,
        projectRevision, commitSha: commit.sha, committedAt: new Date().toISOString()
      });
      if (!completed.ok) {
        let leaseReleased = false;
        try {
          const recovery = await options.application.recordProjectGitHubFailure({
            ...auth, projectId: projectId.data, expectedSyncRevision: syncing.syncRevision,
            errorCode: "GITHUB_SYNC_CHECKPOINT_FAILED"
          });
          leaseReleased = recovery.ok;
        } catch {
          // Keep the accepted remote commit visible even if local lease recovery is unavailable.
        }
        return res.status(completed.error.retryable ? 503 : 409).json({
          error: {
            code: "GITHUB_SYNC_CHECKPOINT_FAILED",
            message: "GitHub accepted the commit, but Clarity could not persist the synchronization checkpoint. Reconcile the remote commit before retrying.",
            retryable: true,
            cause: completed.error.code
          },
          commit: { sha: commit.sha, url: commit.htmlUrl },
          recovery: { leaseReleased }
        });
      }
      return res.status(200).json({ data: completed.value, commit: { sha: commit.sha, url: commit.htmlUrl } });
    } catch (error) {
      const code = error instanceof Error ? error.message : "GITHUB_PROVIDER_UNAVAILABLE";
      const known = new Set(["GITHUB_REMOTE_HEAD_CHANGED", "GITHUB_BRANCH_NOT_FOUND", "GITHUB_INSTALLATION_NOT_FOUND", "GITHUB_PROVIDER_UNAVAILABLE"]);
      const safeCode = known.has(code) ? code : "GITHUB_SYNC_PUBLICATION_FAILED";
      if (safeCode === "GITHUB_REMOTE_HEAD_CHANGED" && syncing.syncBaseCommitSha) {
        try {
          const repository = {
            ownerLogin: syncing.repositoryFullName.split("/")[0]!,
            name: syncing.repositoryFullName.split("/")[1]!
          };
          const remoteHeadSha = await options.provider.getBranchHead(syncing.installationId, repository, syncing.branch);
          const comparison = await options.provider.compareCommits(
            syncing.installationId, repository, syncing.syncBaseCommitSha, remoteHeadSha
          );
          const conflict = await options.application.recordProjectGitHubConflict({
            ...auth, projectId: projectId.data, expectedSyncRevision: syncing.syncRevision,
            conflict: {
              baseCommitSha: syncing.syncBaseCommitSha, localProjectRevision: projectRevision,
              remoteCommitSha: remoteHeadSha, detectedAt: new Date().toISOString(),
              reason: comparison.aheadBy > 0 && comparison.behindBy === 0 ? "remote_advanced" : "diverged"
            }
          });
          if (conflict.ok) return res.status(409).json({ data: conflict.value, error: {
            code: "PROJECT_GITHUB_REMOTE_ADVANCED",
            message: "The remote branch changed during publication. Resolve the repository conflict before publishing.",
            retryable: false
          } });
        } catch { /* Preserve the original provider failure if the remote state cannot be re-read. */ }
      }
      const status = safeCode === "GITHUB_REMOTE_HEAD_CHANGED" ? 409 :
        safeCode === "GITHUB_BRANCH_NOT_FOUND" ? 422 :
        safeCode === "GITHUB_INSTALLATION_NOT_FOUND" ? 404 : 502;
      return failSync(safeCode, status, status === 409
        ? "The remote branch changed during publication. Reload the connection and resolve the conflict."
        : status === 422 ? "The configured branch no longer exists."
        : "The workflow version could not be published to GitHub.");
    }
  });
  return router;
}
