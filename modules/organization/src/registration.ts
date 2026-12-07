import {
  createModuleId,
  definePort,
  err,
  ok,
  type ModuleRegistration,
  type PortRegistry,
} from "@repo/core";
import { organizationDomain } from "./domain/organization.js";

export const organizationDomainPort = definePort<typeof organizationDomain>(
  "organization.domain",
);

function registerOrganizationDomain(registry: PortRegistry) {
  const registered = registry.register(organizationDomainPort, organizationDomain);
  if (!registered.ok) {
    return err({
      code: registered.error.code,
      message: `Unable to register the organization domain port: ${registered.error.port}.`,
    });
  }
  return ok(undefined);
}

export const organizationModule: ModuleRegistration = {
  id: createModuleId("organization"),
  version: "0.1.0",
  register: registerOrganizationDomain,
};
