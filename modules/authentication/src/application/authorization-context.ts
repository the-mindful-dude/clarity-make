import { err, ok } from "@repo/core";
import type {
  AuthorizationContext,
  AuthorizationMembership,
  Result,
} from "@repo/core";
import type { AuthenticatedPrincipal } from "@repo/core/server";

export interface AuthorizationMembershipReadError {
  readonly retryable: boolean;
}

export interface TrustedAuthorizationMembershipReader {
  /**
   * Reads membership rows for this verified actor from a trusted server-side
   * source. Implementations must scope the query by actorId and must not use
   * request-supplied membership, tenant, or role values.
   */
  listForActor(
    actorId: string,
  ): Promise<Result<readonly AuthorizationMembership[], AuthorizationMembershipReadError>>;
}

export type AuthorizationContextResolutionError =
  | {
      readonly code: "authentication.authorization_context_unavailable";
      readonly retryable: boolean;
    }
  | {
      readonly code: "authentication.authorization_context_invalid";
      readonly retryable: false;
    };

export interface AuthorizationContextResolver {
  resolve(
    principal: AuthenticatedPrincipal,
  ): Promise<Result<AuthorizationContext, AuthorizationContextResolutionError>>;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.trim() === value;
}

function isValidMembership(
  membership: AuthorizationMembership,
  actorId: string,
): boolean {
  if (
    !isNonEmptyString(membership.resourceType) ||
    !isNonEmptyString(membership.resourceId) ||
    !isNonEmptyString(membership.actorId) ||
    membership.actorId !== actorId ||
    !isNonEmptyString(membership.role) ||
    (membership.status !== "active" && membership.status !== "suspended")
  ) {
    return false;
  }

  return membership.parent === undefined || (
    isNonEmptyString(membership.parent.resourceType) &&
    isNonEmptyString(membership.parent.resourceId)
  );
}

function immutableMembership(
  membership: AuthorizationMembership,
): AuthorizationMembership {
  return Object.freeze({
    ...membership,
    ...(membership.parent
      ? { parent: Object.freeze({ ...membership.parent }) }
      : {}),
  });
}

/**
 * Builds a per-request authorization snapshot from verified identity and a
 * trusted membership reader. It intentionally grants no implicit tenant.
 */
export function createAuthorizationContextResolver(
  reader: TrustedAuthorizationMembershipReader,
): AuthorizationContextResolver {
  return {
    async resolve(principal) {
      if (
        principal.issuer !== "supabase" ||
        !isNonEmptyString(principal.actorId)
      ) {
        return err({
          code: "authentication.authorization_context_invalid",
          retryable: false,
        });
      }

      let result: Awaited<ReturnType<TrustedAuthorizationMembershipReader["listForActor"]>>;
      try {
        result = await reader.listForActor(principal.actorId);
      } catch {
        return err({
          code: "authentication.authorization_context_unavailable",
          retryable: true,
        });
      }

      if (result.ok === false) {
        return err({
          code: "authentication.authorization_context_unavailable",
          retryable: result.error.retryable,
        });
      }

      const seen = new Set<string>();
      for (const membership of result.value) {
        if (!isValidMembership(membership, principal.actorId)) {
          return err({
            code: "authentication.authorization_context_invalid",
            retryable: false,
          });
        }
        const key = `${membership.resourceType}\u0000${membership.resourceId}`;
        if (seen.has(key)) {
          return err({
            code: "authentication.authorization_context_invalid",
            retryable: false,
          });
        }
        seen.add(key);
      }

      const memberships = Object.freeze(result.value.map(immutableMembership));
      const actor = Object.freeze({
        actorId: principal.actorId,
        actorType: "user" as const,
      });
      const context: AuthorizationContext = Object.freeze({
        actor,
        memberships,
        scopes: Object.freeze([]),
      });
      return ok(context);
    },
  };
}
