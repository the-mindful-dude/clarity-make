import { ACTOR_CONTEXT_ESTABLISHED_EVENT } from "@repo/core/client";
import type { ActorContextEstablishedEvent } from "@repo/core/client";
import type { ModuleDescriptor } from "@repo/core/server";
import type { ProjectAccessPort } from "./contracts.js";
import { projectAccessPort } from "./contracts.js";

export interface ProjectsModuleOptions {
  readonly projectAccess: ProjectAccessPort;
  readonly onActorContextEstablished?: (event: ActorContextEstablishedEvent) => void | Promise<void>;
}

export function createProjectsModule(options: ProjectsModuleOptions): ModuleDescriptor {
  return {
    id: "projects",
    version: "1.0.0",
    register({ ports, events }): void {
      ports.provide(projectAccessPort, options.projectAccess);
      if (options.onActorContextEstablished) {
        events.subscribe<
          typeof ACTOR_CONTEXT_ESTABLISHED_EVENT,
          ActorContextEstablishedEvent["payload"]
        >(ACTOR_CONTEXT_ESTABLISHED_EVENT, options.onActorContextEstablished);
      }
    }
  };
}
