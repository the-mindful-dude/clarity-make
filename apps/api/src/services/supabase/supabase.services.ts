import { supabaseTokenAuthenticator } from "@repo/core/server";
import { logger } from "@neuron/shared";

export async function getUserFromRequest(req: any): Promise<{ id: string } | null> {
    const authorization = req.headers.authorization;
    const token = typeof authorization === "string"
        ? authorization.replace(/^Bearer\s+/i, "")
        : "";
    if (!token) return null;

    const result = await supabaseTokenAuthenticator.authenticate(token);
    if (result.ok === false) {
        if (result.error.retryable) {
            logger.warn("Auth", "Authentication verification is temporarily unavailable");
        } else {
            logger.warn("Auth", "Request contains an invalid authentication token");
        }
        return null;
    }

    return { id: result.value.actorId };
}
