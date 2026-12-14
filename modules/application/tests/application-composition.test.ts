import { describe, expect, it, vi } from "vitest";
import { success } from "@repo/core/client";
import type { ActorContext } from "@repo/core/client";
import type { AuthenticationPort } from "@repo/authentication/client";
import type { ProjectAccessPort, ProjectSummary } from "@repo/projects/client";
import type { WorkspaceAccessPort } from "@repo/workspace/client";
import { createApiApplication } from "../src/api.js";

describe("application module composition", () => {
  it("registers independent modules and bridges actor context through a core event", async () => {
    const actor: ActorContext = {
      actorId: "actor-1", organizationId: "org-1",
      workspaceId: "workspace-1", correlationId: "request-1"
    };
    const projects: readonly ProjectSummary[] = [
      { id: "project-1", name: "First project", workspaceId: "workspace-1" },
      { id: "project-2", name: "Private project", workspaceId: "workspace-2" }
    ];
    const observedActors: ActorContext[] = [];
    const authentication: AuthenticationPort = {
      authenticate: vi.fn(async () => success(actor))
    };
    const projectAccess: ProjectAccessPort = {
      listAccessibleProjects: vi.fn(async () => success(projects))
    };

    const workspaceAccess: WorkspaceAccessPort = {
      listAccessibleWorkspaceIds: vi.fn(async () => success(["workspace-1"])),
      getWorkspaceAuthorizationContext: vi.fn(async () => success(null)),
      getProjectAuthorizationContext: vi.fn(async () => success(null))
    };
    const application = await createApiApplication({
      authentication, projectAccess, workspaceAccess,
      onActorContextEstablished: event => observedActors.push(event.payload.actor)
    });
    const result = await application.authenticateAndListProjects({
      credentials: { subject: "user-1" },
      context: { correlationId: "request-1" }
    });

    expect(result).toEqual(success([projects[0]]));
    expect(authentication.authenticate).toHaveBeenCalledTimes(1);
    expect(projectAccess.listAccessibleProjects).toHaveBeenCalledWith(actor, ["workspace-1"]);
    expect(observedActors).toEqual([actor]);
  });

  it("does not query projects when authentication fails", async () => {
    const authentication: AuthenticationPort = {
      authenticate: vi.fn(async () => ({
        ok: false as const,
        error: { code: "AUTH_INVALID", message: "Invalid credentials", retryable: false }
      }))
    };
    const projectAccess: ProjectAccessPort = {
      listAccessibleProjects: vi.fn(async () => success([]))
    };
    const workspaceAccess: WorkspaceAccessPort = {
      listAccessibleWorkspaceIds: vi.fn(async () => success(["workspace-1"])),
      getWorkspaceAuthorizationContext: vi.fn(async () => success(null)),
      getProjectAuthorizationContext: vi.fn(async () => success(null))
    };
    const application = await createApiApplication({ authentication, projectAccess, workspaceAccess });
    const result = await application.authenticateAndListProjects({
      credentials: {}, context: { correlationId: "request-2" }
    });

    expect(result).toEqual({
      ok: false,
      error: { code: "AUTH_INVALID", message: "Invalid credentials", retryable: false }
    });
    expect(projectAccess.listAccessibleProjects).not.toHaveBeenCalled();
    expect(workspaceAccess.listAccessibleWorkspaceIds).not.toHaveBeenCalled();
  });
});
