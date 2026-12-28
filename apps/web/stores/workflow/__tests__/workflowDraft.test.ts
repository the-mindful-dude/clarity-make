import { describe, expect, it } from 'vitest';
import type { WorkflowDefinition } from '@neuron/shared';
import { createWorkflowDraftAdapter, type DraftTable } from '../adapters/workflowDraft';
import type { DraftRow } from '../../../lib/graphMappers';

function makeGraph(message?: string): WorkflowDefinition {
  return {
    nodes: message
      ? {
          n1: {
            id: 'n1',
            type: 'Utility.Debug',
            position: { x: 1, y: 2 },
            config: { meta: { label: 'Debug' }, message },
          },
        }
      : {},
    edges: {},
  } as WorkflowDefinition;
}

describe('workflow draft persistence adapter', () => {
  it('serializes writes and keeps revisions monotonic in the same millisecond', async () => {
    let row: DraftRow | undefined;
    const table: DraftTable = {
      get: async () => row,
      put: async (next) => {
        row = next;
      },
      update: async (_id, changes) => {
        if (row) row = { ...row, ...changes };
      },
    };
    const adapter = createWorkflowDraftAdapter(table, () => 100);
    const bootstrapAdapter = createWorkflowDraftAdapter(table, () => 100);

    const revisions = await Promise.all([
      adapter.put('wf-1', makeGraph('first'), {}),
      bootstrapAdapter.put('wf-1', makeGraph('latest'), {}),
    ]);

    expect(revisions).toEqual([100, 101]);
    expect(row?.graph).toEqual(makeGraph('latest'));
    expect(row?.updatedAt).toBe(101);
    expect(row?.synced).toBe(false);
  });

  it('does not mark a newer local revision synced after uploading an older revision', async () => {
    let row: DraftRow | undefined;
    const table: DraftTable = {
      get: async () => row,
      put: async (next) => {
        row = next;
      },
      update: async (_id, changes) => {
        if (row) row = { ...row, ...changes };
      },
    };
    const adapter = createWorkflowDraftAdapter(table, () => 200);
    const uploadedRevision = await adapter.put('wf-1', makeGraph(), {});

    await adapter.put('wf-1', makeGraph('newer revision'), {});

    await expect(
      adapter.markSynced('wf-1', uploadedRevision)
    ).resolves.toBe(false);
    expect((await adapter.get('wf-1'))?.synced).toBe(false);

    const latest = await adapter.get('wf-1');
    await expect(
      adapter.markSynced('wf-1', latest?.updatedAt)
    ).resolves.toBe(true);
    expect((await adapter.get('wf-1'))?.synced).toBe(true);
  });
});
