import { createPortToken } from "./token.js";
import type { Result } from "../contracts/result.js";

/** Stable GitHub App installation identity; credentials are deliberately excluded. */
export interface GitHubInstallation {
  readonly id: string;
  readonly accountLogin: string;
  readonly accountType: "organization" | "user";
  readonly suspended: boolean;
}

export interface GitHubRepository {
  readonly id: string;
  readonly ownerLogin: string;
  readonly name: string;
  readonly fullName: string;
  readonly htmlUrl: string;
  readonly defaultBranch: string;
  readonly private: boolean;
  readonly archived: boolean;
}

export interface GitHubRepositoryFile {
  readonly path: string;
  readonly content: string;
  readonly encoding: "utf-8";
  readonly sha?: string;
}

export interface GitHubRepositoryCommit {
  readonly sha: string;
  readonly treeSha: string;
  readonly parentShas: readonly string[];
  readonly htmlUrl: string;
}

export interface GitHubRepositoryComparison {
  readonly aheadBy: number;
  readonly behindBy: number;
  readonly mergeBaseSha: string;
  readonly filesChanged: number;
}

/**
 * Vendor-neutral GitHub App boundary. Implementations own OAuth/App token
 * exchange and must never return installation access tokens to domain callers.
 */
export interface GitHubRepositoryPort {
  getInstallation(installationId: string, signal?: AbortSignal): Promise<Result<GitHubInstallation>>;
  listRepositories(installationId: string, signal?: AbortSignal): Promise<Result<readonly GitHubRepository[]>>;
  getRepository(installationId: string, repositoryId: string, signal?: AbortSignal): Promise<Result<GitHubRepository>>;
  createRepository(
    installationId: string,
    input: { readonly name: string; readonly description?: string; readonly private: boolean; readonly initializeReadme: boolean },
    signal?: AbortSignal
  ): Promise<Result<GitHubRepository>>;
  getBranchHead(
    installationId: string,
    repositoryId: string,
    branch: string,
    signal?: AbortSignal
  ): Promise<Result<GitHubRepositoryCommit>>;
  commitFiles(
    installationId: string,
    repositoryId: string,
    input: { readonly branch: string; readonly expectedHeadSha: string; readonly message: string; readonly files: readonly GitHubRepositoryFile[] },
    signal?: AbortSignal
  ): Promise<Result<GitHubRepositoryCommit>>;
  compareCommits(
    installationId: string,
    repositoryId: string,
    baseSha: string,
    headSha: string,
    signal?: AbortSignal
  ): Promise<Result<GitHubRepositoryComparison>>;
}

export const githubRepositoryPort = createPortToken<GitHubRepositoryPort>("github.repositories");
