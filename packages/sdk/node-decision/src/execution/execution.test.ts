import { describe, expect, it } from 'vitest';
import type { NodeExecutorContext } from '@neuron/shared';
import { decisionNodeExecutor } from './execution';

function execute(config: Record<string, unknown>) {
  return decisionNodeExecutor({ config } as unknown as NodeExecutorContext);
}

describe('decision node executor', () => {
  it('returns the matching rule handle IDs in rule order', async () => {
    const result = await execute({
      input: 'approved',
      rules: [
        { id: 'approved', operator: '==', value: 'approved', transforms: [] },
        { id: 'contains-approve', operator: 'includes', value: 'approv', transforms: [] },
      ],
      includeDefault: true,
    });

    expect(result).toMatchObject({
      success: true,
      output: ['approved', 'contains-approve'],
    });
  });

  it('uses stable output IDs for legacy rules that do not have IDs', async () => {
    const result = await execute({
      input: 'high',
      rules: [
        { operator: '==', value: 'low', transforms: [] },
        { operator: '==', value: 'high', transforms: [] },
      ],
      includeDefault: true,
    });

    expect(result.output).toEqual(['case-2']);
  });

  it('emits the default handle only when the default path is enabled', async () => {
    const withDefault = await execute({
      input: 'unmatched',
      rules: [{ id: 'yes', operator: '==', value: 'matched', transforms: [] }],
      includeDefault: true,
    });
    const withoutDefault = await execute({
      input: 'unmatched',
      rules: [{ id: 'yes', operator: '==', value: 'matched', transforms: [] }],
      includeDefault: false,
    });

    expect(withDefault.output).toEqual(['default-else']);
    expect(withoutDefault.output).toEqual([]);
  });

  it('treats missing rules as an empty rule list', async () => {
    const result = await execute({
      input: 'value',
      includeDefault: true,
    });

    expect(result.output).toEqual(['default-else']);
  });
});
