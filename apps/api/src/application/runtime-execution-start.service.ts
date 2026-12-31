const MAX_START_ATTEMPTS = 3;
const INITIAL_RETRY_DELAY_MS = 100;
const MAX_RETRY_DELAY_MS = 1_000;

type StartResult<T, E extends {readonly retryable: boolean}> =
    | {readonly ok: true; readonly value: T}
    | {readonly ok: false; readonly error: E};

/**
 * Retry only provider-classified transient Result failures. The caller must
 * enforce the provider's durable idempotency capability before using this.
 * Every attempt invokes the same closure and preserves its logical-operation
 * key and request payload.
 */
export async function startRuntimeExecutionWithRetry<
    T,
    E extends {readonly retryable: boolean},
>(
    start: () => Promise<StartResult<T, E>>,
): Promise<StartResult<T, E>> {
    for (let attempt = 1; attempt <= MAX_START_ATTEMPTS; attempt += 1) {
        const result = await start();
        if (result.ok || !result.error.retryable || attempt === MAX_START_ATTEMPTS) {
            return result;
        }
        const delayMs = Math.min(INITIAL_RETRY_DELAY_MS * 2 ** (attempt - 1), MAX_RETRY_DELAY_MS);
        await new Promise<void>((resolve) => setTimeout(resolve, delayMs));
    }
    throw new Error("Unreachable runtime start retry state.");
}
