import { createClient } from '@supabase/supabase-js';
import { getSupabaseEnvironmentVariables } from "../utils/index.js";

/** Creates the API-side client on demand; importing this module is side-effect free. */
export function createSupabaseApiClient() {
    const { supabaseUrl, supabaseAnonKey } = getSupabaseEnvironmentVariables();
    return createClient(supabaseUrl, supabaseAnonKey, {
        auth: {
            autoRefreshToken: false,
            persistSession: false,
        },
    });
}
