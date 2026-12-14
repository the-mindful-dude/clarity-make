import { createClient } from "@supabase/supabase-js";
import { getSupabaseEnvironmentVariables } from "../utils/index.js";

/** Create a stateless Supabase client for server-side token verification. */
export function createSupabaseApiClient() {
  const { supabaseUrl, supabaseAnonKey } = getSupabaseEnvironmentVariables();
  return createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false
    }
  });
}
