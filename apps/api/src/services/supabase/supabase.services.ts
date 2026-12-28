import {supabase} from "@neuron/auth";
import {logger} from "@neuron/shared";

export async function getUserFromRequest(req: any): Promise<any> {
    const token = req.headers.authorization?.replace("Bearer ", "");
    if (!token) return null;

    try {
        // Wrap the execution in the retry helper
        return await retryWithBackoff(async () => {
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 5000);

            try {
                const { data, error } = await supabase.auth.getUser(token);

                if (error) {
                    // Critical: If Supabase says the token is bad, don't retry.
                    // Just throw so we can handle it in the catch block.
                    throw error;
                }
                return data.user;
            } finally {
                clearTimeout(timeout);
            }
        });
    } catch (err: any) {
        if (err.name === 'AbortError') {
            logger.warn("Auth", "All retry attempts timed out");
        } else {
            logger.error("Auth", "Permanent authentication error", err);
        }
        return null;
    }
}


async function retryWithBackoff<T>(
    fn: () => Promise<T>,
    maxRetries: number = 3,
    baseDelay: number = 500 // Start with 500ms
): Promise<T> {
    let lastError: any;

    for (let attempt = 0; attempt < maxRetries; attempt++) {
        try {
            return await fn();
        } catch (err: any) {
            lastError = err;

            const isNetworkError = err.name === 'AbortError' || err.message?.includes('fetch');
            if (!isNetworkError || attempt === maxRetries - 1) break;

            // Calculate delay: baseDelay * 2^attempt + random jitter
            const delay = (baseDelay * Math.pow(2, attempt)) + (Math.random() * 100);

            logger.warn("Auth", "Retrying authentication request", {
                attempt: attempt + 1,
                delayMs: Math.round(delay),
            });
            await new Promise(resolve => setTimeout(resolve, delay));
        }
    }
    throw lastError;
}

