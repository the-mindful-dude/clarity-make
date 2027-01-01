import { createSign } from "node:crypto";

export interface GitHubAppInstallationMetadata {
  readonly id: string;
  readonly accountLogin: string;
  readonly accountType: "Organization";
  readonly providerUpdatedAt: string;
}
export interface GitHubAppRepositoryMetadata {
  readonly id: string;
  readonly ownerLogin: string;
  readonly name: string;
  readonly fullName: string;
  readonly htmlUrl: string;
  readonly defaultBranch: string;
  readonly private: boolean;
  readonly archived: boolean;
}
export interface GitHubAppCommitMetadata {
  readonly sha: string;
  readonly treeSha: string;
  readonly parentShas: readonly string[];
  readonly htmlUrl: string;
}
export interface GitHubAppCommitComparison {
  readonly aheadBy: number;
  readonly behindBy: number;
  readonly mergeBaseSha: string;
  readonly filesChanged: number;
}
export interface GitHubAppInstallationProvider {
  getInstallation(installationId: string): Promise<GitHubAppInstallationMetadata>;
  listRepositories(installationId: string): Promise<readonly GitHubAppRepositoryMetadata[]>;
  getBranchHead(installationId: string, repository: { readonly ownerLogin: string; readonly name: string }, branch: string): Promise<string>;
  commitFiles(
    installationId: string,
    repository: { readonly ownerLogin: string; readonly name: string },
    input: { readonly branch: string; readonly expectedHeadSha: string; readonly message: string; readonly files: readonly { readonly path: string; readonly content: string }[] }
  ): Promise<GitHubAppCommitMetadata>;
  compareCommits(
    installationId: string,
    repository: { readonly ownerLogin: string; readonly name: string },
    baseSha: string,
    headSha: string
  ): Promise<GitHubAppCommitComparison>;
}
export interface GitHubAppInstallationProviderOptions {
  readonly appId: string;
  readonly privateKey: string;
  readonly fetch?: typeof fetch;
  readonly now?: () => number;
}
function encode(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}
function createAppJwt(appId: string, privateKey: string, now: number): string {
  const issuedAt = Math.floor(now / 1000) - 60;
  const header = encode({ alg: "RS256", typ: "JWT" });
  const payload = encode({ iat: issuedAt, exp: issuedAt + 9 * 60, iss: appId });
  const unsigned = header + "." + payload;
  const signer = createSign("RSA-SHA256");
  signer.update(unsigned);
  signer.end();
  return unsigned + "." + signer.sign(privateKey).toString("base64url");
}
function validGitBranch(value: string): boolean {
  return value.length > 0 && value.length <= 255 && value !== "@" &&
    /^[^\x00-\x20\x7f~^:?*\[\\]+$/.test(value) &&
    !value.includes("..") && !value.includes("@{") &&
    !value.endsWith("/") && !value.endsWith(".") &&
    !value.split("/").some(part => !part || part.startsWith(".") || part.endsWith(".lock"));
}
function normalizePrivateKey(value: string): string {
  return value.replace(/\\n/g, "\n").trim();
}

/**
 * Uses GitHub App JWT authentication to verify an installation belongs to
 * this App. It never creates or returns an installation access token.
 */
export function createGitHubAppInstallationProvider(
  options: GitHubAppInstallationProviderOptions
): GitHubAppInstallationProvider {
  const appId = options.appId.trim();
  const privateKey = normalizePrivateKey(options.privateKey);
  const request = options.fetch ?? fetch;
  if (!/^[0-9]{1,32}$/.test(appId)) throw new Error("GITHUB_APP_ID must be a numeric GitHub App identifier.");
  if (!privateKey.includes("-----BEGIN") || !privateKey.includes("PRIVATE KEY-----")) {
    throw new Error("GITHUB_APP_PRIVATE_KEY must contain a PEM-encoded private key.");
  }
  async function installationToken(installationId: string): Promise<string> {
    if (!/^[0-9]{1,32}$/.test(installationId)) throw new TypeError("GitHub installation ID is invalid.");
    const jwt = createAppJwt(appId, privateKey, (options.now ?? Date.now)());
    let response: Response;
    try {
      response = await request("https://api.github.com/app/installations/" + installationId + "/access_tokens", {
        method: "POST",
        headers: {
          accept: "application/vnd.github+json",
          authorization: "Bearer " + jwt,
          "x-github-api-version": "2022-11-28",
          "user-agent": "Clarity-Make-GitHub-App"
        },
        signal: AbortSignal.timeout(10_000)
      });
    } catch { throw new Error("GITHUB_PROVIDER_UNAVAILABLE"); }
    if (response.status === 404) throw new Error("GITHUB_INSTALLATION_NOT_FOUND");
    if (!response.ok) throw new Error("GITHUB_PROVIDER_AUTHENTICATION_FAILED");
    let data: unknown;
    try { data = await response.json(); } catch { throw new Error("GITHUB_PROVIDER_RESPONSE_INVALID"); }
    if (!data || typeof data !== "object" || typeof (data as Record<string, unknown>).token !== "string" ||
      !(data as Record<string, unknown>).token) throw new Error("GITHUB_PROVIDER_RESPONSE_INVALID");
    return (data as Record<string, unknown>).token as string;
  }
  async function listRepositories(installationId: string): Promise<readonly GitHubAppRepositoryMetadata[]> {
    const token = await installationToken(installationId);
    const repositories: GitHubAppRepositoryMetadata[] = [];
    for (let page = 1; page <= 100; page += 1) {
      let response: Response;
      try {
        response = await request("https://api.github.com/installation/repositories?per_page=100&page=" + page, {
          method: "GET",
          headers: {
            accept: "application/vnd.github+json",
            authorization: "Bearer " + token,
            "x-github-api-version": "2022-11-28",
            "user-agent": "Clarity-Make-GitHub-App"
          },
          signal: AbortSignal.timeout(10_000)
        });
      } catch { throw new Error("GITHUB_PROVIDER_UNAVAILABLE"); }
      if (!response.ok) throw new Error("GITHUB_PROVIDER_REPOSITORY_LIST_FAILED");
      let data: unknown;
      try { data = await response.json(); } catch { throw new Error("GITHUB_PROVIDER_RESPONSE_INVALID"); }
      if (!data || typeof data !== "object" || !Array.isArray((data as Record<string, unknown>).repositories)) {
        throw new Error("GITHUB_PROVIDER_RESPONSE_INVALID");
      }
      const pageItems = (data as { repositories: unknown[] }).repositories;
      for (const item of pageItems) {
        if (!item || typeof item !== "object") throw new Error("GITHUB_PROVIDER_RESPONSE_INVALID");
        const repository = item as Record<string, unknown>;
        const owner = repository.owner && typeof repository.owner === "object"
          ? repository.owner as Record<string, unknown> : null;
        if (!/^[0-9]{1,32}$/.test(String(repository.id)) || !owner ||
          typeof owner.login !== "string" || !/^[A-Za-z0-9-]{1,39}$/.test(owner.login) ||
          typeof repository.name !== "string" || !/^[A-Za-z0-9_.-]{1,100}$/.test(repository.name) ||
          typeof repository.full_name !== "string" || repository.full_name !== owner.login + "/" + repository.name ||
          typeof repository.html_url !== "string" || repository.html_url !== "https://github.com/" + repository.full_name ||
          typeof repository.default_branch !== "string" || !validGitBranch(repository.default_branch) ||
          typeof repository.private !== "boolean" || typeof repository.archived !== "boolean") {
          throw new Error("GITHUB_PROVIDER_RESPONSE_INVALID");
        }
        repositories.push({
          id: String(repository.id), ownerLogin: owner.login.toLowerCase(), name: repository.name,
          fullName: repository.full_name, htmlUrl: repository.html_url,
          defaultBranch: repository.default_branch, private: repository.private, archived: repository.archived
        });
      }
      if (pageItems.length < 100) return repositories;
    }
    throw new Error("GITHUB_PROVIDER_REPOSITORY_LIMIT_EXCEEDED");
  }
  async function getBranchHead(installationId: string, repository: { readonly ownerLogin: string; readonly name: string }, branch: string): Promise<string> {
    if (!/^[0-9]{1,32}$/.test(installationId) || !/^[A-Za-z0-9-]{1,39}$/.test(repository.ownerLogin) ||
      !/^[A-Za-z0-9_.-]{1,100}$/.test(repository.name) || !validGitBranch(branch)) {
      throw new TypeError("GitHub branch lookup input is invalid.");
    }
    const token = await installationToken(installationId);
    let response: Response;
    try {
      response = await request("https://api.github.com/repos/" + encodeURIComponent(repository.ownerLogin) + "/" +
        encodeURIComponent(repository.name) + "/branches/" + encodeURIComponent(branch), {
        method: "GET",
        headers: {
          accept: "application/vnd.github+json",
          authorization: "Bearer " + token,
          "x-github-api-version": "2022-11-28",
          "user-agent": "Clarity-Make-GitHub-App"
        },
        signal: AbortSignal.timeout(10_000)
      });
    } catch { throw new Error("GITHUB_PROVIDER_UNAVAILABLE"); }
    if (response.status === 404) throw new Error("GITHUB_BRANCH_NOT_FOUND");
    if (!response.ok) throw new Error("GITHUB_PROVIDER_BRANCH_LOOKUP_FAILED");
    let data: unknown;
    try { data = await response.json(); } catch { throw new Error("GITHUB_PROVIDER_RESPONSE_INVALID"); }
    const record = data && typeof data === "object" ? data as Record<string, unknown> : null;
    const commit = record?.commit && typeof record.commit === "object" ? record.commit as Record<string, unknown> : null;
    if (typeof record?.name !== "string" || record.name !== branch ||
      typeof commit?.sha !== "string" || !/^[0-9a-f]{40}$/i.test(commit.sha)) {
      throw new Error("GITHUB_PROVIDER_RESPONSE_INVALID");
    }
    return commit.sha.toLowerCase();
  }
  async function commitFiles(
    installationId: string,
    repository: { readonly ownerLogin: string; readonly name: string },
    input: { readonly branch: string; readonly expectedHeadSha: string; readonly message: string; readonly files: readonly { readonly path: string; readonly content: string }[] }
  ): Promise<GitHubAppCommitMetadata> {
    if (!/^[0-9]{1,32}$/.test(installationId) ||
      !/^[A-Za-z0-9-]{1,39}$/.test(repository.ownerLogin) ||
      !/^[A-Za-z0-9_.-]{1,100}$/.test(repository.name) ||
      !validGitBranch(input.branch) || !/^[0-9a-f]{40}$/i.test(input.expectedHeadSha) ||
      typeof input.message !== "string" || !input.message.trim() || input.message.length > 500 ||
      !Array.isArray(input.files) || input.files.length === 0 || input.files.length > 500) {
      throw new TypeError("GitHub commit input is invalid.");
    }
    const seen = new Set<string>();
    for (const file of input.files) {
      if (!file || typeof file.path !== "string" || !file.path || file.path.length > 1024 ||
        file.path.startsWith("/") || file.path.includes("\\") || file.path.includes(String.fromCharCode(0)) ||
        file.path.split("/").some((part: string) => !part || part === "." || part === ".." || part.toLowerCase() === ".git") ||
        typeof file.content !== "string" || Buffer.byteLength(file.content, "utf8") > 5_000_000 || seen.has(file.path)) {
        throw new TypeError("GitHub commit file input is invalid.");
      }
      seen.add(file.path);
    }
    const token = await installationToken(installationId);
    const base = "https://api.github.com/repos/" + encodeURIComponent(repository.ownerLogin) + "/" + encodeURIComponent(repository.name);
    const headers = {
      accept: "application/vnd.github+json",
      authorization: "Bearer " + token,
      "content-type": "application/json",
      "x-github-api-version": "2022-11-28",
      "user-agent": "Clarity-Make-GitHub-App"
    };
    async function jsonRequest(url: string, method: string, body?: unknown): Promise<{ response: Response; data: Record<string, unknown> }> {
      let response: Response;
      try {
        response = await request(url, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(10_000) });
      } catch { throw new Error("GITHUB_PROVIDER_UNAVAILABLE"); }
      let data: unknown = {};
      try { data = await response.json(); } catch {
        if (response.ok) throw new Error("GITHUB_PROVIDER_RESPONSE_INVALID");
      }
      if (!data || typeof data !== "object" || Array.isArray(data)) {
        if (response.ok) throw new Error("GITHUB_PROVIDER_RESPONSE_INVALID");
        data = {};
      }
      return { response, data: data as Record<string, unknown> };
    }
    const current = await jsonRequest(base + "/git/refs/heads/" + encodeURIComponent(input.branch), "GET");
    if (current.response.status === 404) throw new Error("GITHUB_BRANCH_NOT_FOUND");
    if (!current.response.ok) throw new Error("GITHUB_PROVIDER_BRANCH_LOOKUP_FAILED");
    const refObject = current.data.object && typeof current.data.object === "object" ? current.data.object as Record<string, unknown> : null;
    if (typeof refObject?.sha !== "string" || !/^[0-9a-f]{40}$/i.test(refObject.sha)) {
      throw new Error("GITHUB_PROVIDER_RESPONSE_INVALID");
    }
    if (refObject.sha.toLowerCase() !== input.expectedHeadSha.toLowerCase()) {
      throw new Error("GITHUB_REMOTE_HEAD_CHANGED");
    }
    const parent = await jsonRequest(base + "/git/commits/" + input.expectedHeadSha, "GET");
    if (!parent.response.ok) throw new Error("GITHUB_PROVIDER_COMMIT_LOOKUP_FAILED");
    const parentTree = parent.data.tree && typeof parent.data.tree === "object" ? parent.data.tree as Record<string, unknown> : null;
    if (typeof parentTree?.sha !== "string" || !/^[0-9a-f]{40}$/i.test(parentTree.sha)) {
      throw new Error("GITHUB_PROVIDER_RESPONSE_INVALID");
    }
    const entries: Array<{ path: string; mode: "100644"; type: "blob"; sha: string }> = [];
    for (const file of input.files) {
      const blob = await jsonRequest(base + "/git/blobs", "POST", { content: file.content, encoding: "utf-8" });
      if (blob.response.status === 403 || blob.response.status === 422) throw new Error("GITHUB_PROVIDER_BLOB_CREATE_FAILED");
      if (!blob.response.ok || typeof blob.data.sha !== "string" || !/^[0-9a-f]{40}$/i.test(blob.data.sha)) {
        throw new Error("GITHUB_PROVIDER_BLOB_CREATE_FAILED");
      }
      entries.push({ path: file.path, mode: "100644", type: "blob", sha: blob.data.sha });
    }
    const tree = await jsonRequest(base + "/git/trees", "POST", { base_tree: parentTree.sha, tree: entries });
    if (!tree.response.ok || typeof tree.data.sha !== "string" || !/^[0-9a-f]{40}$/i.test(tree.data.sha)) {
      throw new Error("GITHUB_PROVIDER_TREE_CREATE_FAILED");
    }
    const commit = await jsonRequest(base + "/git/commits", "POST", {
      message: input.message.trim(), tree: tree.data.sha, parents: [input.expectedHeadSha.toLowerCase()]
    });
    const commitTree = commit.data.tree && typeof commit.data.tree === "object" ? commit.data.tree as Record<string, unknown> : null;
    if (!commit.response.ok || typeof commit.data.sha !== "string" || !/^[0-9a-f]{40}$/i.test(commit.data.sha) ||
      typeof commitTree?.sha !== "string" || !/^[0-9a-f]{40}$/i.test(commitTree.sha)) {
      throw new Error("GITHUB_PROVIDER_COMMIT_CREATE_FAILED");
    }
    // Re-read immediately before moving the ref. The GitHub REST ref API does
    // not expose an expected-SHA compare-and-swap parameter; this second fence
    // closes the commit-construction window for ordinary concurrent pushes.
    const beforeUpdate = await jsonRequest(base + "/git/refs/heads/" + encodeURIComponent(input.branch), "GET");
    if (beforeUpdate.response.status === 404) throw new Error("GITHUB_BRANCH_NOT_FOUND");
    const latestRef = beforeUpdate.data.object && typeof beforeUpdate.data.object === "object"
      ? beforeUpdate.data.object as Record<string, unknown> : null;
    if (!beforeUpdate.response.ok || typeof latestRef?.sha !== "string" ||
      !/^[0-9a-f]{40}$/i.test(latestRef.sha)) {
      throw new Error("GITHUB_PROVIDER_BRANCH_LOOKUP_FAILED");
    }
    if (latestRef.sha.toLowerCase() !== input.expectedHeadSha.toLowerCase()) {
      throw new Error("GITHUB_REMOTE_HEAD_CHANGED");
    }
    const update = await jsonRequest(base + "/git/refs/heads/" + encodeURIComponent(input.branch), "PATCH", {
      sha: commit.data.sha, force: false
    });
    if (update.response.status === 409 || update.response.status === 422) throw new Error("GITHUB_REMOTE_HEAD_CHANGED");
    if (!update.response.ok) throw new Error("GITHUB_PROVIDER_REF_UPDATE_FAILED");
    const htmlUrl = typeof commit.data.html_url === "string"
      ? commit.data.html_url
      : "https://github.com/" + repository.ownerLogin + "/" + repository.name + "/commit/" + commit.data.sha;
    return {
      sha: commit.data.sha.toLowerCase(),
      treeSha: commitTree.sha.toLowerCase(),
      parentShas: [input.expectedHeadSha.toLowerCase()],
      htmlUrl
    };
  }
  async function compareCommits(
    installationId: string,
    repository: { readonly ownerLogin: string; readonly name: string },
    baseSha: string,
    headSha: string
  ): Promise<GitHubAppCommitComparison> {
    if (!/^[0-9]{1,32}$/.test(installationId) ||
      !/^[A-Za-z0-9-]{1,39}$/.test(repository.ownerLogin) ||
      !/^[A-Za-z0-9_.-]{1,100}$/.test(repository.name) ||
      !/^[0-9a-f]{40}$/i.test(baseSha) || !/^[0-9a-f]{40}$/i.test(headSha)) {
      throw new TypeError("GitHub comparison input is invalid.");
    }
    const token = await installationToken(installationId);
    let response: Response;
    try {
      response = await request(
        "https://api.github.com/repos/" + encodeURIComponent(repository.ownerLogin) + "/" +
        encodeURIComponent(repository.name) + "/compare/" + baseSha.toLowerCase() + "..." + headSha.toLowerCase(),
        {
          method: "GET",
          headers: {
            accept: "application/vnd.github+json",
            authorization: "Bearer " + token,
            "x-github-api-version": "2022-11-28",
            "user-agent": "Clarity-Make-GitHub-App"
          },
          signal: AbortSignal.timeout(10_000)
        }
      );
    } catch { throw new Error("GITHUB_PROVIDER_UNAVAILABLE"); }
    if (response.status === 404) throw new Error("GITHUB_COMMIT_NOT_FOUND");
    if (!response.ok) throw new Error("GITHUB_PROVIDER_COMPARISON_FAILED");
    let data: unknown;
    try { data = await response.json(); } catch { throw new Error("GITHUB_PROVIDER_RESPONSE_INVALID"); }
    const record = data && typeof data === "object" ? data as Record<string, unknown> : null;
    const mergeBase = record?.merge_base_commit && typeof record.merge_base_commit === "object"
      ? record.merge_base_commit as Record<string, unknown> : null;
    if (!record || !Number.isSafeInteger(record.ahead_by) || (record.ahead_by as number) < 0 ||
      !Number.isSafeInteger(record.behind_by) || (record.behind_by as number) < 0 ||
      typeof mergeBase?.sha !== "string" || !/^[0-9a-f]{40}$/i.test(mergeBase.sha) ||
      !Array.isArray(record.files)) throw new Error("GITHUB_PROVIDER_RESPONSE_INVALID");
    return {
      aheadBy: record.ahead_by as number,
      behindBy: record.behind_by as number,
      mergeBaseSha: mergeBase.sha.toLowerCase(),
      filesChanged: record.files.length
    };
  }
  return {
    listRepositories,
    getBranchHead,
    commitFiles,
    compareCommits,
    async getInstallation(installationId) {
      if (!/^[0-9]{1,32}$/.test(installationId)) throw new TypeError("GitHub installation ID is invalid.");
      const jwt = createAppJwt(appId, privateKey, (options.now ?? Date.now)());
      let response: Response;
      try {
        response = await request("https://api.github.com/app/installations/" + installationId, {
          method: "GET",
          headers: {
            accept: "application/vnd.github+json",
            authorization: "Bearer " + jwt,
            "x-github-api-version": "2022-11-28",
            "user-agent": "Clarity-Make-GitHub-App"
          },
          signal: AbortSignal.timeout(10_000)
        });
      } catch {
        throw new Error("GITHUB_PROVIDER_UNAVAILABLE");
      }
      if (response.status === 404) throw new Error("GITHUB_INSTALLATION_NOT_FOUND");
      if (!response.ok) throw new Error("GITHUB_PROVIDER_AUTHENTICATION_FAILED");
      let data: unknown;
      try { data = await response.json(); } catch { throw new Error("GITHUB_PROVIDER_RESPONSE_INVALID"); }
      if (!data || typeof data !== "object") throw new Error("GITHUB_PROVIDER_RESPONSE_INVALID");
      const record = data as Record<string, unknown>;
      const account = record.account && typeof record.account === "object"
        ? record.account as Record<string, unknown> : null;
      if (String(record.id) !== installationId || !account ||
        account.type !== "Organization" || typeof account.login !== "string" ||
        !/^[A-Za-z0-9-]{1,39}$/.test(account.login) ||
        typeof record.updated_at !== "string" || !Number.isFinite(Date.parse(record.updated_at))) {
        throw new Error("GITHUB_INSTALLATION_ACCOUNT_UNSUPPORTED");
      }
      return {
        id: installationId,
        accountLogin: account.login.toLowerCase(),
        accountType: "Organization" as const,
        providerUpdatedAt: record.updated_at
      };
    }
  };
}
