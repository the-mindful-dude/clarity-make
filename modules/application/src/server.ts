export * from "./composition.js";

import {
  createSupabaseServerAuthProvider,
  type AuthCookieStore,
} from "@repo/core/server";
import {
  createServerAuthenticationService,
  type ServerAuthenticationService,
} from "@repo/authentication/server";

/** Host-framework cookie storage is injected; Supabase SDK details stay in core. */
export async function createWebServerAuthentication(
  cookieStore: AuthCookieStore,
): Promise<ServerAuthenticationService> {
  const provider = await createSupabaseServerAuthProvider(cookieStore);
  return createServerAuthenticationService(provider);
}

export type { AuthCookie, AuthCookieStore } from "@repo/core/server";
export * from "./server/realtime.js";
