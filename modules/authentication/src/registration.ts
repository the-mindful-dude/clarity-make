import {
  authSessionProviderPort,
  createModuleId,
  definePort,
  err,
  ok,
  type ModuleRegistration,
} from "@repo/core";
import { createAuthenticationService } from "./domain/authentication.js";
import type { AuthenticationService } from "./domain/authentication.js";

export const authenticationServicePort = definePort<AuthenticationService>(
  "authentication.service",
);

export const authenticationModule: ModuleRegistration = {
  id: createModuleId("authentication"),
  version: "0.1.0",
  register(registry) {
    const provider = registry.resolve(authSessionProviderPort);
    if (provider.ok === false) {
      return err({
        code: provider.error.code,
        message: `Authentication requires the core session provider: ${provider.error.port}.`,
      });
    }

    const registered = registry.register(
      authenticationServicePort,
      createAuthenticationService(provider.value),
    );
    return registered.ok
      ? ok(undefined)
      : err({
          code: registered.error.code,
          message: `Unable to register authentication service: ${registered.error.port}.`,
        });
  },
};
