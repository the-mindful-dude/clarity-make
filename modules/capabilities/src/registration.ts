import { createModuleId, definePort, err, ok, type ModuleRegistration, type PortRegistry } from "@repo/core";
import { capabilitiesDomain, type CapabilitiesDomain } from "./domain/capability.js";

export const capabilitiesDomainPort = definePort<CapabilitiesDomain>("capabilities.domain");
function register(registry: PortRegistry): ReturnType<ModuleRegistration["register"]> {
  const result = registry.register(capabilitiesDomainPort, capabilitiesDomain);
  return result.ok ? ok(undefined) : err({ code: result.error.code, message: "Unable to register capabilities domain port: " + result.error.port + "." });
}
export const capabilitiesModule: ModuleRegistration = { id: createModuleId("capabilities"), version: "0.1.0", register };
