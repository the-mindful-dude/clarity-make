import { createSign } from "node:crypto";

export interface GitHubAppInstallationMetadata {
  readonly id: string;
  readonly accountLogin: string;
  readonly accountType: "Organization";
  readonly providerUpdatedAt: string;
}
export interface GitHubAppInstallationProvider {
  getInstallation(installationId: string): Promise<GitHubAppInstallationMetadata>;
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
  return {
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
