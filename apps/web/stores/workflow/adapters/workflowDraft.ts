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
  ): Promise<number>;
  markSynced(id: string, expectedUpdatedAt?: number): Promise<boolean>;
}

const draftWriteQueues = new WeakMap<DraftTable, Promise<unknown>>();

export function createWorkflowDraftAdapter(
  table: DraftTable,
  now: () => number = Date.now
): WorkflowDraftAdapter {
  // Multiple composition roots use this adapter (bootstrap + command API).
  // Share the write queue by table instance so their read/modify/write
  // operations cannot race and overwrite a newer local revision.
  const enqueueWrite = <T,>(operation: () => Promise<T>): Promise<T> => {
    const current = draftWriteQueues.get(table) ?? Promise.resolve();
    const next = current.then(operation, operation);
    draftWriteQueues.set(table, next.then(() => undefined, () => undefined));
    return next;
  };

  const waitForWrites = async (): Promise<void> => {
    await draftWriteQueues.get(table);
  };

  return {
    get: async (id) => {
      await waitForWrites();
      return table.get(id);
    },
    put: (id, graph, globalVariables) =>
      enqueueWrite(async () => {
        const previous = await table.get(id);
        const row: DraftRow = {
          id,
          graph,
          globalVariables,
          updatedAt: Math.max(now(), (previous?.updatedAt ?? 0) + 1),
          synced: false,
        };
        await table.put(row);
        return row.updatedAt;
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
