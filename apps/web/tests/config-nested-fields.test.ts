import { describe, expect, it } from 'vitest';
import { getValueAtPath, isFieldHidden, setValueAtPath } from '@/lib/config/path';

describe('nested configuration fields', () => {
  it('updates nested object fields without losing sibling execution settings', () => {
    const initial = {
      executionConfig: {
        retry: { enabled: false, maxAttempts: 2, delayMs: 100 },
        timeout: { enabled: true, durationMs: 30000 },
      },
    };

    const next = setValueAtPath(
      initial,
      'executionConfig.retry.maxAttempts',
      5,
    );

    expect(getValueAtPath(next, 'executionConfig.retry.maxAttempts')).toBe(5);
    expect(getValueAtPath(next, 'executionConfig.retry.enabled')).toBe(false);
    expect(getValueAtPath(next, 'executionConfig.timeout.durationMs')).toBe(30000);
    expect(getValueAtPath(initial, 'executionConfig.retry.maxAttempts')).toBe(2);
  });

  it('updates a nested array rule at its indexed path', () => {
    const initial = {
      rules: [
        { id: 'rule-1', operator: 'exists', value: '' },
        { id: 'rule-2', operator: '==', value: 'approved' },
      ],
    };

    const next = setValueAtPath(initial, 'rules.0.operator', '!=');

    expect(getValueAtPath(next, 'rules.0.operator')).toBe('!=');
    expect(getValueAtPath(next, 'rules.1.value')).toBe('approved');
    expect(getValueAtPath(initial, 'rules.0.operator')).toBe('exists');
  });

  it('evaluates array-item visibility against the current rule, not another rule', () => {
    const rootValues = {
      rules: [
        { id: 'rule-1', operator: 'exists', value: '' },
        { id: 'rule-2', operator: '==', value: 'approved' },
      ],
    };
    const hiddenWhenExists = (values: Record<string, unknown>) =>
      (values.operator as string) === 'exists';

    const firstRuleValues = {
      ...rootValues,
      ...rootValues.rules[0],
    };
    const secondRuleValues = {
      ...rootValues,
      ...rootValues.rules[1],
    };

    expect(isFieldHidden(hiddenWhenExists, firstRuleValues)).toBe(true);
    expect(isFieldHidden(hiddenWhenExists, secondRuleValues)).toBe(false);
  });
});
