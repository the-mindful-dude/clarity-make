import { failure, success } from "@repo/core/client";
import type { OrganizationInvitationRepositoryPort } from "@repo/organization/client";
import type { WorkspaceInvitationRepositoryPort } from "@repo/workspace/client";
import type { PersistencePort, PersistenceSession, EventOutboxPort } from "@repo/core/client";
import { createPostgresOrganizationInvitationRepository } from "@repo/organization/server";
import { createPostgresWorkspaceInvitationRepository } from "@repo/workspace/server";
import { createPostgresEventOutboxTransactionAdapter } from "@repo/core/server";
import { createWorkerSupervisor } from "./worker-supervisor.js";
import type { WorkerSupervisor, WorkerSupervisorOptions } from "./worker-supervisor.js";

const DEFAULT_EXPIRY_BATCH_SIZE = 100;
const MAX_EXPIRY_BATCH_SIZE = 500;

export interface InvitationExpiryMaintenanceResult {
  readonly organizationExpired: number;
  readonly workspaceExpired: number;
  readonly totalExpired: number;
}

export interface InvitationExpiryMaintenance {
  /**
   * Runs one bounded maintenance pass. Safe to invoke concurrently from
   * multiple scheduled workers because repositories claim rows with SKIP LOCKED.
   */
  run(input?: { readonly limit?: number }): Promise<import("@repo/core/client").Result<InvitationExpiryMaintenanceResult>>;
}

export interface InvitationExpiryRepositories {
  readonly organization: Pick<OrganizationInvitationRepositoryPort, "expirePending">;
  readonly workspace: Pick<WorkspaceInvitationRepositoryPort, "expirePending">;
}

/** Creates an independently testable, provider-neutral maintenance operation. */
export function createInvitationExpiryMaintenance(
  repositories: InvitationExpiryRepositories
): InvitationExpiryMaintenance {
  return {
    async run(input = {}) {
      const limit = input.limit ?? DEFAULT_EXPIRY_BATCH_SIZE;
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_EXPIRY_BATCH_SIZE) {
        return failure({
          code: "INVALID_INVITATION_EXPIRY_BATCH",
          message: `The invitation expiry batch size must be an integer between 1 and ${MAX_EXPIRY_BATCH_SIZE}.`,
          retryable: false
        });
      }

      try {
        // Process domains sequentially so one run has predictable database
        // pressure. A later retry is safe: already-expired rows are no longer
        // eligible, and each repository commits its own audit events atomically.
        const organization = await repositories.organization.expirePending({ limit });
        if (!organization.ok) return failure(organization.error);

        const workspace = await repositories.workspace.expirePending({ limit });
        if (!workspace.ok) return failure(workspace.error);

        return success({
          organizationExpired: organization.value,
          workspaceExpired: workspace.value,
          totalExpired: organization.value + workspace.value
        });
      } catch {
        return failure({
          code: "INVITATION_EXPIRY_MAINTENANCE_FAILED",
          message: "Invitation expiry maintenance could not be completed.",
          retryable: true
        });
      }
    }
  };
}

type TransactionalOutboxFactory = (session: PersistenceSession) => Pick<EventOutboxPort, "enqueue">;

/**
 * Server-side factory for the scheduled worker entry point. Invoke run() from
 * the deployment's scheduler/cron process; this module deliberately does not
 * start timers or background work inside API request processes.
 */
export function createPostgresInvitationExpiryMaintenance(
  persistence: PersistencePort,
  outboxForSession: TransactionalOutboxFactory = createPostgresEventOutboxTransactionAdapter
): InvitationExpiryMaintenance {
  return createInvitationExpiryMaintenance({
    organization: createPostgresOrganizationInvitationRepository(persistence, outboxForSession),
    workspace: createPostgresWorkspaceInvitationRepository(persistence, outboxForSession)
  });
}


/** Repeats bounded Organization and Workspace expiry passes with backoff and graceful shutdown. */
export function createInvitationExpiryWorkerSupervisor(worker: InvitationExpiryMaintenance, batch: { readonly limit?: number } | undefined, options: WorkerSupervisorOptions): WorkerSupervisor {
  return createWorkerSupervisor(() => worker.run(batch), options);
}
