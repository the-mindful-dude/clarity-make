import { supabase } from "@neuron/auth/api";
import { createSupabaseTokenAuthenticator } from "./supabase-token-authenticator.js";

export const supabaseTokenAuthenticator =
  createSupabaseTokenAuthenticator(supabase);
