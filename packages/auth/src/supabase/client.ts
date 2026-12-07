import { createBrowserClient } from '@supabase/ssr';
import { getSupabaseEnvironmentVariables } from "../utils/index.js";

export const createClient = () => {
    const { supabaseUrl, supabaseAnonKey } = getSupabaseEnvironmentVariables();
    return createBrowserClient(supabaseUrl, supabaseAnonKey);
};
