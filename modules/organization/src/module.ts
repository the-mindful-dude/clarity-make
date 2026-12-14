import type { ModuleDescriptor } from "@repo/core/server";
import { organizationAuthorizationPort } from "./contracts.js";
import { organizationAuthorizationService } from "./authorization.js";

export function createOrganizationModule(): ModuleDescriptor {
  return {
    id: "organization",
    version: "1.0.0",
    register({ ports }): void {
      ports.provide(organizationAuthorizationPort, organizationAuthorizationService);
    }
  };
}
