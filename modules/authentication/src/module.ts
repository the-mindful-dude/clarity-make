import type { ModuleDescriptor } from "@repo/core/server";
import type { AuthenticationPort } from "./contracts.js";
import { authenticationPort } from "./contracts.js";

export function createAuthenticationModule(authentication: AuthenticationPort): ModuleDescriptor {
  return {
    id: "authentication",
    version: "1.0.0",
    register({ ports }): void {
      ports.provide(authenticationPort, authentication);
    }
  };
}
