import { describe, expect, it, vi } from "vitest";
import { err, ok } from "@repo/core";
import type { AuthorizationMembership } from "@repo/core";
import type { AuthenticatedPrincipal } from "@repo/core/server";
import { createAuthorizationContextResolver } from "./authorization-context.js";

const principal: AuthenticatedPrincipal = {
  actorId: "user-1",
  issuer: "supabase",
};

const memberships: readonly AuthorizationMembership[] = [
  {
    resourceType: "organization",
    resourceId: "org-1",
    actorId: "user-1",
    role: "owner",
    status: "active",
  },
  {
    resourceType: "workspace",
    resourceId: "workspace-1",
    actorId: "user-1",
    role: "editor",
    status: "active",
    parent: { resourceType: "organization", resourceId: "org-1" },
  },
];

describe("trusted authorization context resolver", () => {
  it("builds an immutable membership snapshot for the verified actor", async () => {
    const listForActor = vi.fn(async () => ok(memberships));
    const resolver = createAuthorizationContextResolver({ listForActor });

    const result = await resolver.resolve(principal);

    expect(listForActor).toHaveBeenCalledOnce();
    expect(listForActor).toHaveBeenCalledWith("user-1");
    expect(result).toEqual(ok({
      actor: { actorId: "user-1", actorType: "user" },
      memberships,
      scopes: [],
    }));
    if (result.ok) {
      expect(Object.isFrozen(result.value)).toBe(true);
      expect(Object.isFrozen(result.value.memberships)).toBe(true);
      expect(Object.isFrozen(result.value.memberships[0])).toBe(true);
      expect(Object.isFrozen(result.value.memberships[1]?.parent)).toBe(true);
    }
  });

  it("returns an empty tenant context for an authenticated user with no memberships", async () => {
    const resolver = createAuthorizationContextResolver({
      listForActor: async () => ok([]),
    });

    await expect(resolver.resolve(principal)).resolves.toEqual(ok({
      actor: { actorId: "user-1", actorType: "user" },
      memberships: [],
      scopes: [],
    }));
  });

  it("fails closed when the trusted membership source is unavailable", async () => {
    const resolver = createAuthorizationContextResolver({
      listForActor: async () => err({ retryable: true }),
    });

    await expect(resolver.resolve(principal)).resolves.toEqual(err({
      code: "authentication.authorization_context_unavailable",
      retryable: true,
    }));
  });

  it("fails closed when the trusted membership source throws", async () => {
    const resolver = createAuthorizationContextResolver({
      listForActor: async () => { throw new Error("database details"); },
    });

    await expect(resolver.resolve(principal)).resolves.toEqual(err({
      code: "authentication.authorization_context_unavailable",
      retryable: true,
    }));
  });

  it("rejects membership rows belonging to a different actor", async () => {
    const resolver = createAuthorizationContextResolver({
      listForActor: async () => ok([{
        ...memberships[0]!,
        actorId: "attacker",
      }]),
    });

    await expect(resolver.resolve(principal)).resolves.toEqual(err({
      code: "authentication.authorization_context_invalid",
      retryable: false,
    }));
  });

  it("rejects duplicate resource memberships instead of choosing one", async () => {
    const resolver = createAuthorizationContextResolver({
      listForActor: async () => ok([memberships[0]!, memberships[0]!]),
    });

    await expect(resolver.resolve(principal)).resolves.toEqual(err({
      code: "authentication.authorization_context_invalid",
      retryable: false,
    }));
  });

  it("rejects malformed membership roles and parent resource references", async () => {
    const malformed: AuthorizationMembership[] = [
      { ...memberships[0]!, role: " " },
      {
        ...memberships[1]!,
        parent: { resourceType: "organization", resourceId: " " },
      },
    ];

    for (const membership of malformed) {
      const resolver = createAuthorizationContextResolver({
        listForActor: async () => ok([membership]),
      });
      await expect(resolver.resolve(principal)).resolves.toEqual(err({
        code: "authentication.authorization_context_invalid",
        retryable: false,
      }));
    }
  });
});
