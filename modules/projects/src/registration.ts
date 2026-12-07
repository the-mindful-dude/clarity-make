import {
  createModuleId,
  definePort,
  err,
  ok,
  type ModuleRegistration,
  type PortRegistry,
} from "@clarity/core";
import {
  projectsDomain,
  type ProjectsDomain,
} from "./domain/project.js";

export const projectsDomainPort =
  definePort<ProjectsDomain>("projects.domain");

function registerProjectsDomain(
  registry: PortRegistry,
): ReturnType<ModuleRegistration["register"]> {
  const registered = registry.register(projectsDomainPort, projectsDomain);

  if (!registered.ok) {
    return err({
      code: registered.error.code,
      message: `Unable to register the projects domain port: ${registered.error.port}.`,
    });
  }

  return ok(undefined);
}

export const projectsModule: ModuleRegistration = {
  id: createModuleId("projects"),
  version: "0.1.0",
  register: registerProjectsDomain,
};
