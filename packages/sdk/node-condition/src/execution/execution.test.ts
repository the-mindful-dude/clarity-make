import { describe, expect, it } from 'vitest';
import type { NodeExecutorContext } from '@neuron/shared';
import { conditionNodeExecutor } from './execution';

function execute(config: Record<string, unknown>) {
  return conditionNodeExecutor({ config } as unknown as NodeExecutorContext);
}

describe('condition node executor', () => {
  it('evaluates contains using string values', async () => {
    const result = await execute({
      leftValue: 'clarity make',
      operator: 'contains',
      rightValue: 'make',
    });

    expect(result).toMatchObject({ success: true, output: true });
  });

  it('keeps contains false when the comparison value is absent', async () => {
    const result = await execute({
      leftValue: 'clarity make',
      operator: 'contains',
      rightValue: undefined,
    });

    expect(result).toMatchObject({ success: true, output: false });
  });

  it('evaluates strict equality and the exists operator', async () => {
    const equal = await execute({
      leftValue: '1',
      operator: '==',
      rightValue: 1,
    });
    const exists = await execute({
      leftValue: '',
      operator: 'exists',
      rightValue: '',
    });

    expect(equal.output).toBe(false);
    expect(exists.output).toBe(true);
  });
});
