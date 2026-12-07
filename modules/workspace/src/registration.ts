import {
  createModuleId,
  definePort,
  err,
  ok,
  type ModuleRegistration,
  type PortRegistry,
} from "@repo/core";
import { workspaceDomain } from "./domain/workspace.js";

export const workspaceDomainPort = definePort<typeof workspaceDomain>(
  "workspace.domain",
);

function registerWorkspaceDomain(registry: PortRegistry) {
  const registered = registry.register(workspaceDomainPort, workspaceDomain);
  if (!registered.ok) {
    return err({
      code: registered.error.code,
      message: `Unable to register the workspace domain port: ${registered.error.port}.`,
    });
  }
  return ok(undefined);
}

export const workspaceModule: ModuleRegistration = {
  id: createModuleId("workspace"),
  version: "0.1.0",
  register: registerWorkspaceDomain,
};
