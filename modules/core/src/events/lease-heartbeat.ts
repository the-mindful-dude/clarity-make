import type { Result } from "../contracts/result.js";

/**
 * Keeps a fenced database lease alive while an external side effect is in flight.
 * Renewal is serialized; a failed renewal permanently fences the current action
 * from acknowledging or rescheduling the record after the action returns.
 */
export async function runWithLeaseHeartbeat<T>(input: {
  readonly leaseDurationMs: number;
  readonly renewLease: () => Promise<Result<void>>;
  readonly action: () => Promise<T>;
}): Promise<{ readonly value: T; readonly leaseLost: boolean }> {
  let leaseLost = false;
  let renewal: Promise<void> | undefined;
  const intervalMs = Math.max(1, Math.floor(input.leaseDurationMs / 3));
  const timer = setInterval(() => {
    if (leaseLost || renewal) return;
    renewal = (async () => {
      try {
        const result = await input.renewLease();
        if (!result.ok) leaseLost = true;
      } catch {
        leaseLost = true;
      } finally {
        renewal = undefined;
      }
    })();
  }, intervalMs);

  let value!: T;
  try {
    value = await input.action();
  } finally {
    clearInterval(timer);
    if (renewal) await renewal;
  }
  return { value, leaseLost };
}
