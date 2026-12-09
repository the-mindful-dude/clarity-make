export * from "./composition.js";

import type { AuthServerSessionProvider } from "@repo/core/server";
import {
  createServerAuthenticationService,
  type ServerAuthenticationService,
} from "@repo/authentication/server";

/** The host composition root selects and constructs the authentication provider. */
export function createWebServerAuthentication(
  provider: AuthServerSessionProvider,
): ServerAuthenticationService {
  return createServerAuthenticationService(provider);
}

export type { AuthCookie, AuthCookieStore, AuthServerSessionProvider } from "@repo/core/server";
export * from "./server/realtime.js";
