import { createClient } from '@supabase/supabase-js';
import { getSupabaseEnvironmentVariables } from "../utils/index.js";

export function createSupabaseApiClient() {
    const { supabaseUrl, supabaseAnonKey } = getSupabaseEnvironmentVariables();
    return createClient(supabaseUrl, supabaseAnonKey, {
        auth: {
            autoRefreshToken: false,
            persistSession: false,
        },
    });
}

type SupabaseApiClient = ReturnType<typeof createSupabaseApiClient>;
let resolvedClient: SupabaseApiClient | undefined;

function getClient(): SupabaseApiClient {
    resolvedClient ??= createSupabaseApiClient();
    return resolvedClient;
}

/**
 * Backwards-compatible lazy client proxy. Importing the auth package does not
 * read environment variables or initialize a Supabase client.
 */
export const supabase: SupabaseApiClient = new Proxy({} as SupabaseApiClient, {
    get(_target, property) {
        const client = getClient();
        const value = Reflect.get(client, property, client);
        return typeof value === "function" ? value.bind(client) : value;
    },
});
