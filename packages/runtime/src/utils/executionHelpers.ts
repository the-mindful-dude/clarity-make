export function delay(ms: number, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) return Promise.reject(signal.reason ?? new Error("Execution aborted"));

    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            signal?.removeEventListener("abort", onAbort);
            resolve();
        }, ms);
        const onAbort = () => {
            clearTimeout(timer);
            signal?.removeEventListener("abort", onAbort);
            reject(signal?.reason ?? new Error("Execution aborted"));
        };
        signal?.addEventListener("abort", onAbort, {once: true});
    });
}

export class ExecutionTimeoutError extends Error {
    constructor() {
        super("Execution timeout");
        this.name = "ExecutionTimeoutError";
    }
}

/**
 * Runs one executor attempt with a child signal linked to its workflow signal.
 *
 * A timeout/cancellation requests cooperative termination and waits for the
 * executor promise to settle before rejecting. This prevents the runtime from
 * starting retries or saga compensation while an executor is still running.
 * Executors must observe AbortSignal; JavaScript cannot forcibly stop
 * non-cooperative work.
 */
export async function runWithTimeout<T>(
    fn: (signal?: AbortSignal) => Promise<T>,
    timeoutMs?: number,
    parentSignal?: AbortSignal
): Promise<T> {
    if (parentSignal?.aborted) {
        throw parentSignal.reason ?? new Error("Execution cancelled");
    }
    const con¶»§q«^