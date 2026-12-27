import { failure, success } from "../contracts/result.js";
import type { Result } from "../contracts/result.js";
import type { InvitationDeliveryTransportPort } from "../ports/invitation-delivery.js";

export interface HttpInvitationDeliveryTransportOptions {
  readonly endpoint: string;
  readonly bearerToken: string;
  readonly timeoutMs?: number;
  readonly fetch?: typeof fetch;
}

const DELIVERY_FAILED = {
  code: "INVITATION_DELIVERY_TRANSPORT_FAILED",
  message: "The invitation delivery provider rejected the request.",
  retryable: false
} as const;
const DELIVERY_UNAVAILABLE = {
  code: "INVITATION_DELIVERY_TRANSPORT_UNAVAILABLE",
  message: "The invitation delivery provider is temporarily unavailable.",
  retryable: true
} as const;

function isAllowedEndpoint(value: string): boolean {
  try {
    const url = new URL(value);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    return (url.protocol === "https:" || (local && url.protocol === "http:")) &&
      url.username.length === 0 && url.password.length === 0 && url.hash.length === 0;
  } catch {
    return false;
  }
}

/**
 * Sends invitation messages to a deployment-owned HTTP gateway. The durable
 * intent ID is forwarded as an idempotency key. Redirects are rejected so
 * bearer credentials and invitation tokens cannot be forwarded elsewhere.
 */
export function createHttpInvitationDeliveryTransport(
  options: HttpInvitationDeliveryTransportOptions
): InvitationDeliveryTransportPort {
  const timeoutMs = options.timeoutMs ?? 10_000;
  const fetcher = options.fetch ?? fetch;
  if (
    !isAllowedEndpoint(options.endpoint) ||
    typeof options.bearerToken !== "string" ||
    options.bearerToken.length < 32 ||
    /[\r\n]/.test(options.bearerToken) ||
    !Number.isSafeInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 60_000 ||
    typeof fetcher !== "function"
  ) throw new TypeError("Invitation delivery HTTP transport configuration is invalid.");

  return {
    async send(input): Promise<Result<void>> {
      if (
        typeof input.idempotencyKey !== "string" || input.idempotencyKey.length === 0 ||
        typeof input.recipientEmail !== "string" || input.recipientEmail.length === 0 ||
        typeof input.invitationToken !== "string" || input.invitationToken.length === 0 ||
        (input.resourceType !== "organization" && input.resourceType !== "workspace") ||
        typeof input.resourceId !== "string" || input.resourceId.length === 0 ||
        !Number.isFinite(Date.parse(input.expiresAt))
      ) return failure(DELIVERY_FAILED);

      try {
        const response = await fetcher(options.endpoint, {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(timeoutMs),
          headers: {
            authorization: `Bearer ${options.bearerToken}`,
            "content-type": "application/json",
            accept: "application/json",
            "idempotency-key": input.idempotencyKey
          },
          body: JSON.stringify({
            recipientEmail: input.recipientEmail,
            invitationToken: input.invitationToken,
            resourceType: input.resourceType,
            resourceId: input.resourceId,
            expiresAt: input.expiresAt
          })
        });
        if (response.ok) return success(undefined);
        if ([408, 425, 429].includes(response.status) || response.status >= 500) {
          return failure(DELIVERY_UNAVAILABLE);
        }
        return failure(DELIVERY_FAILED);
      } catch {
        // Fetch errors can include endpoint/request details; expose only a
        // normalized retry signal. The gateway must deduplicate by intent ID.
        return failure(DELIVERY_UNAVAILABLE);
      }
    }
  };
}
