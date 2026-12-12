import { createSupabaseApiClient } from "./apiClientFactory.js";

/** Legacy shared API client; new server code should create a scoped client. */
export const supabase = createSupabaseApiClient();
