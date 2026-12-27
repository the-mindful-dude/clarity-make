import type { Result } from "../contracts/result.js";
import type { PersistenceSession } from "./persistence.js";
import type { SecretCiphertextEnvelope } from "./secret-encryption.js";
import { createPortToken } from "./token.js";

export type InvitationDeliveryResourceType = "organization" | "workspace";
export interface InvitationDeliveryPayload { readonly recipientEmail: string; readonly invitationToken: string; }
export interface InvitationDeliveryIntent {
  readonly id: string; readonly tenantId: string; readonly resourceType: InvitationDeliveryResourceType;
  readonly resourceId: string; readonly expiresAt: string; readonly envelope: SecretCiphertextEnvelope;
  readonly leaseToken: string; readonly attempts: number;
}
export interface CreateInvitationDeliveryIntent {
  readonly id?: string; readonly tenantId: string; readonly resourceType: InvitationDeliveryResourceType;
  readonly resourceId: string; readonly expiresAt: string; readonly envelope: SecretCiphertextEnvelope;
}
/** create() uses the invitation's active transaction session for atomic issuance + enqueue. */
export interface InvitationDeliveryIntentRepositoryPort {
  create(session: PersistenceSession, input: CreateInvitationDeliveryIntent): Promise<Result<{ readonly id: string }>>;
  cancel(session: PersistenceSession, input: { readonly resourceType: InvitationDeliveryResourceType; readonly resourceId: string }): Promise<Result<number>>;
  /** Cancels every pending/leased intent for one tenant and resource class in one transaction-bound statement. */
  cancelForTenant?(session: PersistenceSession, input: { readonly resourceType: InvitationDeliveryResourceType; readonly tenantId: string }): Promise<Result<number>>;
  /** Cancels and erases up to 500 pending/leased intents in one transaction-bound statement. IDs are deduplicated and must be canonical UUIDs. */
  cancelMany?(session: PersistenceSession, input: { readonly resourceType: InvitationDeliveryResourceType; readonly resourceIds: readonly string[] }): Promise<Result<number>>;
  claim(input: { readonly limit: number; readonly leaseDurationMs: number; readonly maxAttempts: number }): Promise<Result<readonly InvitationDeliveryIntent[]>>;
  /** Revalidates a claim immediately before decrypting or contacting the transport. */
  isLeaseActive(id: string, leaseToken: string): Promise<Result<boolean>>;
  /** Extends a still-active lease immediately before an external delivery side effect. */
  renewLease(id: string, leaseToken: string, leaseDurationMs: number): Promise<Result<void>>;
  /** Returns a claimed-but-not-started intent to the ready queue without consuming an attempt. */
  releaseLease(id: string, leaseToken: string): Promise<Result<void>>;
  markDelivered(id: string, leaseToken: string): Promise<Result<void>>;
  reschedule(id: string, leaseToken: string, delayMs: number, failureCode: string): Promise<Result<void>>;
  markFailed(id: string, leaseToken: string, failureCode: string): Promise<Result<void>>;
  cancelForResource(input: { readonly resourceType: InvitationDeliveryResourceType; readonly resourceId: string }): Promise<Result<number>>;
}
export interface InvitationDeliveryHealthSnapshot { readonly pendingCount:number; readonly leasedCount:number; readonly deliveredCount:number; readonly failedCount:number; readonly cancelledCount:number; readonly expiredCount:number; readonly oldestPendingAgeMs:number; /** Age of the oldest currently leased intent since it was created, not lease duration. */ readonly oldestLeasedIntentAgeMs:number; readonly readyPendingCount:number; readonly expiredLeaseCount:number; readonly retryExhaustedCount:number; readonly oldestFailedAgeMs:number; }
export interface InvitationDeliveryHealthReader { read():Promise<Result<InvitationDeliveryHealthSnapshot>>; }
export interface InvitationDeliveryTransportPort {
  /** Delivery is at-least-once; provider integrations must deduplicate by idempotencyKey. */
  send(input: {
    readonly idempotencyKey: string; readonly recipientEmail: string; readonly invitationToken: string;
    readonly resourceType: InvitationDeliveryResourceType; readonly resourceId: string; readonly expiresAt: string;
  }): Promise<Result<void>>;
}
export const invitationDeliveryIntentRepositoryPort = createPortToken<InvitationDeliveryIntentRepositoryPort>("core.invitation-delivery-intents");
export const invitationDeliveryTransportPort = createPortToken<InvitationDeliveryTransportPort>("core.invitation-delivery-transport");
