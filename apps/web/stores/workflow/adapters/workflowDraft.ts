import type { GlobalVariable, WorkflowDefinition } from '@neuron/shared';
import type { DraftRow } from '../../../lib/graphMappers';

/**
 * Typed boundary around the Dexie drafts table. Only this adapter and the
 * bootstrap composition touch the local draft; stores never see row objects.
 */

export interface DraftTable {
  get(id: string): Promise<DraftRow | undefined>;
  put(row: DraftRow): Promise<unknown>;
  update(id: string, changes: Partial<DraftRow>): Promise<unknown>;
}

export interface WorkflowDraftAdapter {
  get(id: string): Promise<DraftRow | undefined>;
  put(
    id: string,
    graph: WorkflowDefinition,
    globalVariables: Record<string, GlobalVariable>
  ): Promise<unknown>;
  markSynced(id: string, expectedUpdatedAt?: number): Promise<boolean>;
}

export function createWorkflowDraftAdapter(
  table: DraftTable,
  now: () => number = Date.now
): WorkflowDraftAdapter {
  // Serialize writes so rapid edits cannot complete out of order and let an
  // older graph snapshot overwrite a newer one in IndexedDB.
  let writeQueue: Promise<unknown> = Promise.resolve();

  const enqueueWrite = <T,>(operation: () => Promise<T>): Promise<T> => {
    const next = writeQueue.then(operation, operation);
    writeQueue = next.then(() => undefined, () => undefined);
    return next;
  };

  return {
    get: async (id) => {
      await writeQueue;
      return table.get(id);
    },
    put: (id, graph, globalVariables) =>
      enqueueWrite(async () => {
        const previous = await table.get(id);
        return table.put({
          id,
          graph,
          globalVariables,
          updatedAt: Math.max(now(), (previous?.updatedAt ?? 0) + 1),
          synced: false,
        });
      }),
    markSynced: (id, expectedUpdatedAt) =>
      enqueueWrite(async () => {
        const current = await table.get(id);
        if (
          !current ||
          (expectedUpdatedAt !== undefined &&
            current.updatedAt !== expectedUpdatedAt)
        ) {
          return false;
        }
        await table.update(id, {
          synced: true,
          updatedAt: Math.max(now(), current.updatedAt + 1),
        });
        return true;
      }),
  };
}
