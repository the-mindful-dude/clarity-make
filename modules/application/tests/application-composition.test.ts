import { describe, expect, it, vi } from "vitest";
import { success } from "@repo/core/client";
import type { ActorContext, PersistencePort, PersistenceSession, SqlStatement } from "@repo/core/client";
import type { AuthenticationPort } from "@repo/authentication/client";
import type { ProjectAccessPort, ProjectSummary } from "@repo/projects/client";
import type { WorkspaceAccessPort } from "@repo/workspace/client";
import { createApiApplication } from "../src/api.js";

function createPersistence(queryRows: (statement: SqlStatement) => readonly Record<string, unknown>[] = () => []) {
  const query = vi.fn(async <T extends Record<string, unknown>>(statement: SqlStatement) =>
    success(queryRows(statement) as readonly T[])
  );
  const session: PersistenceSession = {
    query: vi.fn(async <T extends Record<string, unknown>>(_statement: SqlStatement) => [] as readonly T[])
  };
  const persistence: PersistencePort = {
    query,
    transaction: vi.fn(async <T>(work: (session: PersistenceSession) => Promise<T>) =>
      success(await work(session)))
  };
  return { persistence, query };
}

function createWorkspaceAccess(): WorkspaceAccessPort {
  return {
    listAccessibleWorkspaceIds: vi.fn(async () => success(["workspace-1"])),
    getWorkspaceAuthorizationContext: vi.fn(async () => success(null)),
    getProjectAuthorizationContext: vi.fn(async () => success(null))
  };
}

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
    const { persistence } = createPersistence();
    const application = await createApiApplication({
      authentication, projectAccess, workspaceAccess: createWorkspaceAccess(), persistence,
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
    const { persistence } = createPersistence();
    const application = await createApiApplication({
      authentication, projectAccess, workspaceAccess: createWorkspaceAccess(), persistence
    });
    const result = await application.authenticateAndListProjects({
      credentials: {}, context: { correlationId: "request-2" }
    });

    expect(result).toEqual({
      ok: false,
      error: { code: "AUTH_INVALID", message: "Invalid credentials", retryable: false }
    });
    expect(projectAccess.listAccessibleProjects).not.toHaveBeenCalled();
  });

  it("derives the Organization role from persisted membership before changing a member role", async () => {
    const actor: ActorContext = { actorId: "owner-1", correlationId: "request-3" };
    const authentication: AuthenticationPort = { authenticate: vi.fn(async () => success(actor)) };
    const projectAccess: ProjectAccessPort = { listAccessibleProjects: vi.fn(async () => success([])) };
    const { persistence, query } = createPersistence(statement => {
      if (statement.text.includes("SELECT \"role\"")) return [{ role: "owner" }];
      if (statement.text.includes("UPDATE \"organization_memberships\"")) {
        return [{ user_id: "member-1", role: "admin" }];
      }
      return [];
    });
    const application = await createApiApplication({
      authentication, projectAccess, workspaceAccess: createWorkspaceAccess(), persistence
    });

    await expect(application.changeOrganizationMemberRole({
      authentication: { credentials: { accessToken: "verified" }, context: { correlationId: "request-3" } },
      organizationId: "organization-1",
      userId: "member-1",
      currentRole: "member",
      nextRole: "admin"
    })).resolves.toEqual(success(undefined));

    expect(authentication.authenticate).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0]?.[0]?.values).toEqual(["organization-1", "owner-1"]);
    expect(query.mock.calls[1]?.[0]?.values).toEqual([
      "organization-1", "member-1", "member", "admin"
    ]);
  });

  it("denies Organization membership operations when the authenticated actor has no persisted membership", async () => {
    const authentication: AuthenticationPort = {
      authenticate: vi.fn(async () => success({ actorId: "outsider", correlationId: "request-4" }))
    };
    const projectAccess: ProjectAccessPort = { listAccessibleProjects: vi.fn(async () => success([])) };
    const { persistence, query } = createPersistence();
    const application = await createApiApplication({
      authentication, projectAccess, workspaceAccess: createWorkspaceAccess(), persistence
    });

    await expect(application.removeOrganizationMember({
      authentication: { credentials: {}, context: { correlationId: "request-4" } },
      organizationId: "organization-1",
      userId: "member-1",
      targetRole: "member"
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "ORGANIZATION_ACCESS_DENIED" }
    });
    expect(query).toHaveBeenCalledTimes(1);
  });
});
