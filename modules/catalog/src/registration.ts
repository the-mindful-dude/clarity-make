import { createModuleId, definePort, err, ok, type ModuleRegistration, type PortRegistry } from "@repo/core";
import { catalogDomain, type CatalogDomain } from "./domain/catalog-entry.js";

export const catalogDomainPort = definePort<CatalogDomain>("catalog.domain");
function register(registry: PortRegistry): ReturnType<ModuleRegistration["register"]> {
  const result = registry.register(catalogDomainPort, catalogDomain);
  return result.ok ? ok(undefined) : err({ code: result.error.code, message: "Unable to register catalog domain port: " + result.error.port + "." });
}
export const catalogModule: ModuleRegistration = { id: createModuleId("catalog"), version: "0.1.0", register };
