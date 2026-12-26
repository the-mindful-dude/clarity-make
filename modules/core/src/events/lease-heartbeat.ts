import type { Result } from "../contracts/result.js";

/**
 * Keeps a fenced database lease alive while an external side effect is in flight.
 * Renewal is serialized and bounded: a stalled renewal marks the lease as lost
 * and remains the sole in-flight request until it settles. We do not start
 * overlapping renewals when a database request outlives its deadline.
 */
export async function runWithLeaseHeartbeat<T>(input: {
  readonly leaseDurationMs: number;
  readonly renewLease: () => Promise<Result<void>>;
  readonly action: () => Promise<T>;
}): Promise<{ readonly value: T; readonly leaseLost: boolean }> {
  let leaseLost = false;
  let renewal: Promise<void> | undefined;
  let renewalDeadline: ReturnType<typeof setTimeout> | undefined;
  const intervalMs = Math.max(1, Math.floor(input.leaseDurationMs / 3));
  const timer = setInterval(() => {
    if (leaseLost || renewal) return;

    renewalDeadline = setTimeout(() => {
      leaseLost = true;
    }, intervalMs);
    renewal = Promise.resolve()
      .then(input.renewLease)
      .then(result => {
        if (!result.ok) leaseLost = true;
      }, () => {
        leaseLost = true;
      })
      .finally(() => {
        if (renewalDeadline !== undefined) clearTimeout(renewalDeadline);
        renewalDeadline = undefined;
        renewal = undefined;
      });
  }, intervalMs);

  let value!: T;
  try {
    value = await input.action();
  } finally {
    clearInterval(timer);
    if (renewal && !leaseLost) {
      const inFlight = renewal;
      let deadline: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        inFlight,
        new Promise<void>(resolve => {
          deadline = setTimeout(resolve, intervalMs);
        })
      ]);
      if (deadline !== undefined) clearTimeout(deadline);
      if (renewal === inFlight) leaseLost = true;
    }
  }
  return { value, leaseLost };
}
