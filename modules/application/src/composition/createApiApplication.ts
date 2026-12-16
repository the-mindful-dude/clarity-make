import { ACTOR_CONTEXT_ESTABLISHED_EVENT } from "@repo/core/client";
import type { ActorContextEstablishedEvent, Result } from "@repo/core/client";
import { createModuleRuntime } from "@repo/core/server";
import { createAuthenticationModule } from "@repo/authentication/server";
import type { AuthenticationInput, AuthenticationPort } from "@repo/authentication/client";
import { authenticationPort } from "@repo/authentication/client";
import { createProjectsModule } from "@repo/projects/server";
import { createOrganizationModule } from "@repo/organization/server";
import { createWorkspaceModule } from "@repo/workspace/server";
import type { ProjectAccessPort, ProjectSummary } from "@repo/projects/client";
import { projectAccessPort } from "@repo/projects/client";
import type { WorkspaceAccessPort } from "@repo/workspace/client";
import { workspaceAccessPort } from "@repo/workspace/client";

export interface CreateApiApplicationOptions {
  readonly authentication: AuthenticationPort;
  readonly projectAccess: ProjectAccessPort;
  readonly workspaceAccess: WorkspaceAccessPort;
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
      createOrganizationModule(),
      createWorkspaceModule({ access: options.workspaceAccess }),
      createProjectsModule(projectsOptions)
    ],
    { ports: runtime.ports, events: runtime.events }
  );

  const authentication = runtime.ports.resolve(authenticationPort);
  const projects = runtime.ports.resolve(projectAccessPort);
  const workspaceAccess = runtime.ports.resolve(workspaceAccessPort);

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

      const workspaceIds = await workspaceAccess.listAccessibleWorkspaceIds(authenticated.value.actorId);
      if (!workspaceIds.ok) return { ok: false, error: workspaceIds.error };
      if (workspaceIds.value.length === 0) return { ok: true, value: [] };

      const projectResult = await projects.listAccessibleProjects(authenticated.value, workspaceIds.value);
      if (!projectResult.ok) return { ok: false, error: projectResult.error };
      const permittedWorkspaceIds = new Set(workspaceIds.value);
      return {
        ok: true,
        value: projectResult.value.filter(project => permittedWorkspaceIds.has(project.workspaceId))
      };
    }
  };
}
