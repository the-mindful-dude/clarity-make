export function delay(ms: number) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

export async function runWithTimeout<T>(
    fn: () => Promise<T>,
    timeoutMs?: number
): Promise<T> {
    if (timeoutMs === undefined) return fn();

    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(
            () => reject(new Error("Execution timeout")),
            timeoutMs
        );
    });

    try {
        return await Promise.race([Promise.resolve().then(fn), timeout]);
    } finally {
        if (timer !== undefined) clearTimeout(timer);
    }
}
