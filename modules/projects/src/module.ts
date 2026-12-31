import { ACTOR_CONTEXT_ESTABLISHED_EVENT } from "@repo/core/client";
import type { ActorContextEstablishedEvent } from "@repo/core/client";
import type { ModuleDescriptor } from "@repo/core/server";
import type { ProjectAccessPort, ProjectCommandPort } from "./contracts.js";
import type { ProjectGitHubSyncPort } from "./github-sync.js";
import type { ProjectGitHubInstallationLifecyclePort } from "./postgres-project-github-installation-lifecycle.js";
import { projectAccessPort, projectCommandPort } from "./contracts.js";
import { projectGitHubSyncPort } from "./github-sync.js";
import { projectGitHubInstallationLifecyclePort } from "./postgres-project-github-installation-lifecycle.js";
export interface ProjectsModuleOptions {
  readonly projectAccess: ProjectAccessPort;
  readonly projectCommands: ProjectCommandPort;
  readonly projectGitHubSync?: ProjectGitHubSyncPort;
  readonly projectGitHubInstallationLifecycle?: ProjectGitHubInstallationLifecyclePort;
  readonly onActorContextEstablished?: (event: ActorContextEstablishedEvent) => void | Promise<void>;
}
export function createProjectsModule(options: ProjectsModuleOptions): ModuleDescriptor {
  return {
    id: "projects", version: "1.0.0",
    register({ ports, events }): void {
      ports.provide(projectAccessPort, options.projectAccess);
      ports.provide(projectCommandPort, options.projectCommands);
      if (options.projectGitHubSync) ports.provide(projectGitHubSyncPort, options.projectGitHubSync);
      if (options.projectGitHubInstallationLifecycle) ports.provide(projectGitHubInstallationLifecyclePort, options.projectGitHubInstallationLifecycle);
      if (options.onActorContextEstablished) events.subscribe<typeof ACTOR_CONTEXT_ESTABLISHED_EVENT, ActorContextEstablishedEvent["payload"]>(ACTOR_CONTEXT_ESTABLISHED_EVENT, options.onActorContextEstablished);
    }
  };
}
