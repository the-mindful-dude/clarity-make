import { describe, expect, it } from 'vitest';
import { getValueAtPath, setValueAtPath } from './path';

describe('config path updates', () => {
  it('immutably clones only containers on the edited path', () => {
    const untouched = { enabled: true };
    const original = {
      headers: {
        authorization: { token: 'old' },
        metadata: untouched,
      },
      settings: { retries: 2 },
    };

    const next = setValueAtPath(original, 'headers.authorization.token', 'new');

    expect(getValueAtPath(next, 'headers.authorization.token')).toBe('new');
    expect(getValueAtPath(original, 'headers.authorization.token')).toBe('old');
    expect(next).not.toBe(original);
    expect(next.headers).not.toBe(original.headers);
    expect(next.headers.authorization).not.toBe(original.headers.authorization);
    expect(next.headers.metadata).toBe(untouched);
    expect(next.settings).toBe(original.settings);
  });

  it('supports indexed paths without mutating the original array', () => {
    const original = { items: [{ value: 'first' }, { value: 'second' }] };
    const next = setValueAtPath(original, 'items[1].value', 'updated');

    expect(next.items[1].value).toBe('updated');
    expect(original.items[1].value).toBe('second');
    expect(next.items[0]).toBe(original.items[0]);
    expect(next.items).not.toBe(original.items);
  });

  it('returns the original object for an empty path', () => {
    const original = { value: true };
    expect(setValueAtPath(original, '', false)).toBe(original);
  });
});
