import { describe, expect, it, vi } from "vitest";
import { err, ok } from "@repo/core";
import type { AccessTokenAuthenticator, AuthenticationError, AuthenticatedPrincipal } from "@repo/core/server";
import { createApiApplication } from "./index.js";

describe("API application facade", () => {
  it("delegates access-token verification to the injected authenticator", async () => {
    const authenticator: AccessTokenAuthenticator = {
      authenticate: vi.fn(async () => ok({ actorId: "actor-1" })),
    };
    const application = createApiApplication({ authenticator });

    await expect(
      application.authentication.authenticateAccessToken("verified-token"),
    ).resolves.toEqual(ok({ actorId: "actor-1" }));
    expect(authenticator.authenticate).toHaveBeenCalledWith("verified-token");
  });

  it("preserves normalized authentication failures", async () => {
    const authenticator: AccessTokenAuthenticator = {
      authenticate: vi.fn(async () => err<AuthenticatedPrincipal, AuthenticationError>({
        code: "authentication.invalid_token",
        retryable: false,
      })),
    };
    const application = createApiApplication({ authenticator });

    await expect(
      application.authentication.authenticateAccessToken("invalid-token"),
    ).resolves.toEqual(err({
      code: "authentication.invalid_token",
      retryable: false,
    }));
  });
});
