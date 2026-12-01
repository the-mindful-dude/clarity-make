export function delay(ms: number, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) return Promise.reject(signal.reason ?? new Error("Execution cancelled"));

    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            signal?.removeEventListener("abort", onAbort);
            resolve();
        }, ms);
        const onAbort = () => {
            clearTimeout(timer);
            signal?.removeEventListener("abort", onAbort);
            reject(signal?.reason ?? new Error("Execution cancelled"));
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
    if (timeoutMs === undefined && !parentSignal) return fn();

    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let removeParentListener = () => {};
    let resolveInterruption!: (reason: {kind: "timeout"; error: ExecutionTimeoutError} | {kind: "aborted"; error: unknown}) => void;

    const interruption = new Promise<{kind: "timeout"; error: ExecutionTimeoutError} | {kind: "aborted"; error: unknown}>(resolve => {
        resolveInterruption = resolve;
    });

    const onParentAbort = () => {
        const error = parentSignal?.reason ?? new Error("Execution cancelled");
        if (!controller.signal.aborted) controller.abort(error);
        resolveInterruption({kind: "aborted", error});
    };

    if (parentSignal) {
        parentSignal.addEventListener("abort", onParentAbort, {once: true});
        removeParentListener = () => parentSignal.removeEventListener("abort", onParentAbort);
        // Close the race between the initial check and listener registration.
        if (parentSignal.aborted) onParentAbort();
    }

    if (timeoutMs !== undefined) {
        timer = setTimeout(() => {
            const error = new ExecutionTimeoutError();
            if (!controller.signal.aborted) controller.abort(error);
            resolveInterruption({kind: "timeout", error});
        }, timeoutMs);
    }

    const execution = Promise.resolve().then(() => {
        if (controller.signal.aborted) throw controller.signal.reason ?? new Error("Execution cancelled");
        return fn(controller.signal);
    });
    try {
        const outcome = await Promise.race([
            execution.then(value => ({kind: "success" as const, value})),
            interruption
        ]);

        if (outcome.kind === "success") return outcome.value;

        const abortReason = outcome.error;
        if (!controller.signal.aborted) controller.abort(abortReason);

        // Do not let a late side effect overlap retries or compensation.
        await execution.then(() => undefined, () => undefined);
        throw abortReason;
    } finally {
        if (timer !== undefined) clearTimeout(timer);
        removeParentListener();
    }
}
