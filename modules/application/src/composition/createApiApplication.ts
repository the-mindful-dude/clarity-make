import { ACTOR_CONTEXT_ESTABLISHED_EVENT } from "@repo/core/client";
import type { ActorContextEstablishedEvent, Result } from "@repo/core/client";
import { createModuleRuntime } from "@repo/core/server";
import { createAuthenticationModule } from "@repo/authentication/server";
import type { AuthenticationInput, AuthenticationPort } from "@repo/authentication/client";
import { authenticationPort } from "@repo/authentication/client";
import { createProjectsModule } from "@repo/projects/server";
import type { ProjectAccessPort, ProjectSummary } from "@repo/projects/client";
import { projectAccessPort } from "@repo/projects/client";

export interface CreateApiApplicationOptions {
  readonly authentication: AuthenticationPort;
  readonly projectAccess: ProjectAccessPort;
  readonly onActorContextEstablished?: (event: ActorContextEstablishedEvent) => void | Promise<void>;
}

export interface ApiApplication {
  authenticateAndListProjects(input: AuthenticationInput): Promise<Result<readonly ProjectSummary[]>>;
}

export async function createApiApplication(options: CreateApiApplicationOptions): Promise<ApiApplication> {
  const runtime = createModuleRuntime();
  const projectsOptions = {
    projectAccess: options.projectAccess,
    ...(options.onActorContextEstablished
      ? { onActorContextEstablished: options.onActorContextEstablished }
      : {})
  };

  await runtime.modules.registerAll(
    [
      createAuthenticationModule(options.authentication),
      createProjectsModule(projectsOptions)
    ],
    { ports: runtime.ports, events: runtime.events }
  );

  const authentication = runtime.ports.resolve(authenticationPort);
  const projects = runtime.ports.resolve(projectAccessPort);

  return {
    async authenticateAndListProjects(input) {
      const authenticated = await authentication.authenticate(input);
      if (!authenticated.ok) return { ok: false, error: authenticated.error };

      const event: ActorContextEstablishedEvent = {
        id: `${input.context.correlationId}:actor-context-established`,
        type: ACTOR_CONTEXT_ESTABLISHED_EVENT,
        version: 1,
        occurredAt: new Date().toISOString(),
        correlationId: input.context.correlationId,
        payload: { actor: authenticated.value }
      };
      await runtime.events.publish(event);
      return projects.listAccessibleProjects(authenticated.value);
    }
  };
}
