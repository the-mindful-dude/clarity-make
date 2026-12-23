import type { Result } from "../contracts/result.js";

/**
 * Keeps a fenced database lease alive while an external side effect is in flight.
 * Renewal is serialized and bounded: a stalled renewal marks the lease as lost
 * rather than allowing the worker to hang indefinitely after its action settles.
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

    let timeout: ReturnType<typeof setTimeout> | undefined;
    const request = Promise.resolve()
      .then(input.renewLease)
      .then(result => {
        if (!result.ok) leaseLost = true;
      }, () => {
        leaseLost = true;
      });
    const deadline = new Promise<void>(resolve => {
      timeout = setTimeout(() => {
        leaseLost = true;
        resolve();
      }, intervalMs);
    });

    renewal = Promise.race([request, deadline]).finally(() => {
      if (timeout !== undefined) clearTimeout(timeout);
      renewal = undefined;
    });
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
