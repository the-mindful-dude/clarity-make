import { describe, expect, it, vi } from "vitest";
import { success } from "@repo/core/client";
import type { ActorContext, PersistencePort, PersistenceSession, SqlStatement } from "@repo/core/client";
import type { AuthenticationPort } from "@repo/authentication/client";
import type { ProjectAccessPort, ProjectCommandPort, ProjectSummary } from "@repo/projects/client";
import type { WorkspaceAccessPort, WorkspaceAuthorizationContext } from "@repo/workspace/client";
import { createApiApplication } from "../src/api.js";

function createPersistence(queryRows: (statement: SqlStatement) => readonly Record<string, unknown>[] = () => []) {
  const rowsFor = (statement: SqlStatement) => {
    if (statement.text.includes('WITH "cancelled"')) return [{ count: "1" }];
    if (statement.text.includes('WITH "event_clock"')) {
      return [{ accepted: true, history_recorded: true }];
    }
    if (statement.text.includes('SELECT "id" FROM "organizations"') && (statement.text.includes("FOR KEY SHARE") || statement.text.includes("FOR UPDATE"))) {
      return statement.values[0] === "different-organization" ? [] : [{ id: statement.values[0] }];
    }
    if (statement.text.includes('SELECT "id" FROM "workspaces"') && (statement.text.includes("FOR KEY SHARE") || statement.text.includes("FOR UPDATE"))) {
      return [{ id: statement.values[0] }];
    }
    if (statement.text.includes('UPDATE "workspace_invitations"') && statement.text.includes("RETURNING")) {
      return [{ id: "workspace-invitation-1", role: "editor", organization_id: "organization-1" }];
    }
    return queryRows(statement);
  };
  const query = vi.fn(async <T extends Record<string, unknown>>(statement: SqlStatement) =>
    success(rowsFor(statement) as readonly T[])
  );
  const sessionQuery = vi.fn(async <T extends Record<string, unknown>>(statement: SqlStatement) =>
    rowsFor(statement) as readonly T[]
  );
  const session: PersistenceSession = { query: sessionQuery };
  const persistence: PersistencePort = {
    query,
    transaction: vi.fn(async <T>(work: (session: PersistenceSession) => Promise<T>) =>
      success(await work(session)))
  };
  return { persistence, query, sessionQuery };
}

function createWorkspaceAccess(): WorkspaceAccessPort {
  return {
    listAccessibleWorkspaceIds: vi.fn(async () => success(["workspace-1"])),
    getWorkspaceAuthorizationContext: vi.fn(async () => success(null)),
    getProjectAuthorizationContext: vi.fn(async () => success(null))
  };
}

describe("application module composition", () => {
  it("searches only the authenticated actor's Organizations with a literal substring filter", async () => {
    const authentication: AuthenticationPort = { authenticate: vi.fn(async () => success({ actorId: "member-1", correlationId: "org-page" })) };
    const row = { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", name: "A%_cme", is_personal: false, role: "member", updated_at: "2026-12-21T12:00:00.000Z" };
    const { persistence, query } = createPersistence(statement => statement.text.includes('FROM "organization_memberships"') ? [row] : []);
    const application = await createApiApplication({ authentication, workspaceAccess: createWorkspaceAccess(), persistence });
    await expect(application.listOrganizationsPage({ authentication: { credentials: {}, context: { correlationId: "org-page" } }, limit: 10, search: " A%_cme " }))
      .resolves.toEqual(success({ organizations: [{ id: row.id, name: row.name, isPersonal: false, role: "member", updatedAt: row.updated_at }], nextCursor: null }));
    expect(query).toHaveBeenCalledWith(expect.objectContaining({
      text: expect.stringContaining('strpos(lower("organizations"."name"), lower($4)) > 0'),
      values: ["member-1", null, 11, "A%_cme"]
    }));
  });

  it("binds Organization discovery cursors to the normalized search filter", async () => {
    const authenticate = vi.fn(async () => success({ actorId: "member-1", correlationId: "org-page-cursor" }));
    const authentication: AuthenticationPort = { authenticate };
    const rows = [
      { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", name: "Acme North", is_personal: false, role: "member", updated_at: "2026-12-21T12:00:00.000Z" },
      { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", name: "Acme South", is_personal: false, role: "admin", updated_at: "2026-12-21T12:00:00.000Z" }
    ];
    const { persistence, query } = createPersistence(statement => statement.text.includes('FROM "organization_memberships"') ? rows : []);
    const application = await createApiApplication({ authentication, workspaceAccess: createWorkspaceAccess(), persistence });
    const first = await application.listOrganizationsPage({
      authentication: { credentials: {}, context: { correlationId: "org-page-cursor" } },
      limit: 1, search: "  ACME "
    });
    expect(first).toMatchObject({ ok: true, value: { organizations: [{ id: rows[0]!.id }], nextCursor: expect.any(String) } });
    if (!first.ok || !first.value.nextCursor) throw new Error("Expected a continuation cursor");
    await expect(application.listOrganizationsPage({
      authentication: { credentials: {}, context: { correlationId: "org-page-cursor" } },
      limit: 1, search: "South", cursor: first.value.nextCursor
    })).resolves.toMatchObject({ ok: false, error: { code: "INVALID_ORGANIZATION_LIST_PAGE" } });
    expect(authenticate).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it("rejects blank Organization discovery search before authentication or persistence", async () => {
    const authenticate = vi.fn(async () => success({ actorId: "member-1", correlationId: "org-page" }));
    const authentication: AuthenticationPort = { authenticate };
    const { persistence, query } = createPersistence();
    const application = await createApiApplication({ authentication, workspaceAccess: createWorkspaceAccess(), persistence });
    await expect(application.listOrganizationsPage({ authentication: { credentials: {}, context: { correlationId: "org-page" } }, search: "   " }))
      .resolves.toMatchObject({ ok: false, error: { code: "INVALID_ORGANIZATION_LIST_PAGE" } });
    expect(authenticate).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
  });
  it("creates an Organization with its initial Owner membership and audit event atomically", async () => {
    const authentication: AuthenticationPort = { authenticate: vi.fn(async () => success({ actorId: "creator-1", correlationId: "org-create" })) };
    const { persistence, sessionQuery } = createPersistence();
    sessionQuery.mockImplementation(async <T extends Record<string, unknown>>(statement: SqlStatement) => {
      if (statement.text.includes('INSERT INTO "organizations"')) return [{ id: "org-created", name: "Acme", is_personal: false, updated_at: "2026-12-21T12:00:00.000000Z" }] as readonly T[];
      if (statement.text.includes('INSERT INTO "organization_memberships"')) return [{ user_id: "creator-1" }] as readonly T[];
      if (statement.text.includes('WITH "event_clock"')) return [{ accepted: true, history_recorded: true }] as readonly T[];
      return [] as readonly T[];
    });
    const application = await createApiApplication({ authentication, workspaceAccess: createWorkspaceAccess(), persistence });
    await expect(application.createOrganization({ authentication: { credentials: { accessToken: "verified" }, context: { correlationId: "org-create" } }, name: "  Acme  " }))
      .resolves.toEqual(success({ id: "org-created", name: "Acme", isPersonal: false, role: "owner", updatedAt: "2026-12-21T12:00:00.000000Z" }));
    expect(sessionQuery).toHaveBeenCalledWith(expect.objectContaining({ text: expect.stringContaining('INSERT INTO "organizations"'), values: ["Acme", "creator-1"] }));
    expect(sessionQuery).toHaveBeenCalledWith(expect.objectContaining({ text: expect.stringContaining('INSERT INTO "organization_memberships"'), values: ["org-created", "creator-1"] }));
    expect(sessionQuery).toHaveBeenCalledWith(expect.objectContaining({ text: expect.stringContaining('WITH "event_clock"') }));
  });

  it("protects Personal Organizations and blocks deletion while Workspaces remain", async () => {
    const authentication: AuthenticationPort = { authenticate: vi.fn(async () => success({ actorId: "owner-1", correlationId: "org-delete" })) };
    const { persistence, query, sessionQuery } = createPersistence(statement => { if (statement.text.includes('SELECT "role"') && statement.text.includes('"organization_memberships"')) return [{ role: "owner" }]; return []; });
    let isPersonal = true; let hasWorkspace = false;
    sessionQuery.mockImplementation(async <T extends Record<string, unknown>>(statement: SqlStatement) => {
      if (statement.text.includes('FROM "organizations"') && statement.text.includes("FOR UPDATE")) return [{ id: "org-1", name: "Acme", is_personal: isPersonal }] as readonly T[];
      if (statement.text.includes('FROM "organization_memberships"') && statement.text.includes("FOR UPDATE")) return [{ user_id: "owner-1" }] as readonly T[];
      if (statement.text.includes('WITH "cancelled"')) return [{ count: "1" }] as readonly T[];
      if (statement.text.includes('FROM "workspaces"')) return (hasWorkspace ? [{ id: "workspace-1" }] : []) as readonly T[];
      if (statement.text.includes('FROM "organization_invitations"') && statement.text.startsWith('SELECT')) return [{ id: "invitation-1" }] as readonly T[];
      if (statement.text.startsWith('DELETE FROM "organizations"')) return [{ id: "org-1" }] as readonly T[];
      if (statement.text.includes('WITH "event_clock"')) return [{ accepted: true, history_recorded: true }] as readonly T[];
      return [] as readonly T[];
    });
    const application = await createApiApplication({ authentication, workspaceAccess: createWorkspaceAccess(), persistence });
    const authenticationInput = { credentials: {}, context: { correlationId: "org-delete" } };
    await expect(application.deleteOrganization({ authentication: authenticationInput, organizationId: "org-1" })).resolves.toMatchObject({ ok: false, error: { code: "ORGANIZATION_PERSONAL_DELETE_FORBIDDEN" } });
    expect(sessionQuery.mock.calls.some(([statement]) => statement.text.startsWith('DELETE FROM "organizations"'))).toBe(false);
    isPersonal = false; hasWorkspace = true;
    await expect(application.deleteOrganization({ authentication: authenticationInput, organizationId: "org-1" })).resolves.toMatchObject({ ok: false, error: { code: "ORGANIZATION_HAS_WORKSPACES" } });
    expect(sessionQuery.mock.calls.some(([statement]) => statement.text.startsWith('DELETE FROM "organizations"'))).toBe(false);
    hasWorkspace = false;
    await expect(application.deleteOrganization({ authentication: authenticationInput, organizationId: "org-1" })).resolves.toEqual(success(undefined));
    expect(sessionQuery).toHaveBeenCalledWith(expect.objectContaining({
      text: expect.stringContaining('UPDATE "invitation_delivery_intents"'),
      values: ["organization", "org-1"]
    }));
    const cancellationIndex = sessionQuery.mock.calls.findIndex(([statement]) =>
      statement.text.includes('UPDATE "invitation_delivery_intents"') && statement.text.includes('"tenant_id"')
    );
    const deletionIndex = sessionQuery.mock.calls.findIndex(([statement]) =>
      statement.text.startsWith('DELETE FROM "organizations"')
    );
    expect(cancellationIndex).toBeGreaterThanOrEqual(0);
    expect(sessionQuery.mock.calls[cancellationIndex]?.[0].text).toContain('"tenant_id"');
    expect(deletionIndex).toBeGreaterThan(cancellationIndex);
    expect(sessionQuery).toHaveBeenCalledWith(expect.objectContaining({ text: expect.stringContaining('DELETE FROM "organizations"') }));
    expect(sessionQuery).toHaveBeenCalledWith(expect.objectContaining({ text: expect.stringContaining('WITH "event_clock"') }));
    expect(query).toHaveBeenCalledTimes(3);
  });


  it("lists only Organizations joined by the authenticated actor and decodes persisted roles", async () => {
    const authentication: AuthenticationPort = {
      authenticate: vi.fn(async () => success({ actorId: "member-1", correlationId: "org-list" }))
    };
    const { persistence, query } = createPersistence(statement => {
      if (statement.text.includes('FROM "organization_memberships"') &&
        statement.text.includes('INNER JOIN "organizations"')) {
        return [
          { id: "org-1", name: "Acme", is_personal: false, role: "admin", updated_at: "2026-12-20 12:00:00+00" },
          { id: "org-2", name: "Personal", is_personal: true, role: "owner", updated_at: "2026-12-20 12:00:00+00" }
        ];
      }
      return [];
    });
    const application = await createApiApplication({
      authentication, workspaceAccess: createWorkspaceAccess(), persistence
    });
    await expect(application.listOrganizations({
      credentials: { accessToken: "verified" }, context: { correlationId: "org-list" }
    })).resolves.toEqual(success([
      { id: "org-1", name: "Acme", isPersonal: false, role: "admin", updatedAt: "2026-12-20 12:00:00+00" },
      { id: "org-2", name: "Personal", isPersonal: true, role: "owner", updatedAt: "2026-12-20 12:00:00+00" }
    ]));
    expect(query).toHaveBeenCalledWith(expect.objectContaining({
      text: expect.stringContaining('WHERE "organization_memberships"."user_id" = $1'),
      values: ["member-1"]
    }));
  });

  it("loads the Organization member directory for members but restricts pending invitation visibility to administrators", async () => {
    const authentication: AuthenticationPort = {
      authenticate: vi.fn(async () => success({ actorId: "member-1", correlationId: "org-directory" }))
    };
    const { persistence, sessionQuery } = createPersistence(statement => {
      if (statement.text.includes('SELECT "role"') && statement.text.includes('"organization_memberships"')) {
        return [{ role: "member" }];
      }
      if (statement.text.includes('FROM "organizations"')) {
        return [{ id: "org-1", name: "Acme", is_personal: false, updated_at: "2026-12-20 12:00:00+00" }];
      }
      if (statement.text.includes('SELECT "user_id", "role", "created_at"')) {
        return [
          { user_id: "11111111-1111-4111-8111-111111111111", role: "member", created_at: new Date("2026-12-01T00:00:00.000Z") },
          { user_id: "22222222-2222-4222-8222-222222222222", role: "member", created_at: new Date("2026-12-02T00:00:00.000Z") }
        ];
      }
      return [];
    });
    const application = await createApiApplication({
      authentication, workspaceAccess: createWorkspaceAccess(), persistence
    });
    await expect(application.getOrganizationDirectory({
      authentication: { credentials: {}, context: { correlationId: "org-directory" } },
      organizationId: "org-1",
      limit: 1
    })).resolves.toEqual(success({
      organization: { id: "org-1", name: "Acme", isPersonal: false, role: "member", updatedAt: "2026-12-20 12:00:00+00" },
      members: [{ userId: "11111111-1111-4111-8111-111111111111", role: "member", joinedAt: "2026-12-01T00:00:00.000Z" }],
      membersNextCursor: expect.stringMatching(/^[A-Za-z0-9_-]+$/),
      pendingInvitations: [],
      invitationsNextCursor: null
    }));
    expect(sessionQuery).toHaveBeenCalledWith(expect.objectContaining({
      text: expect.stringContaining('("created_at", "user_id") >'),
      values: ["org-1", null, null, 2]
    }));
    const readStatements = sessionQuery.mock.calls.map(([statement]) => statement.text);
    expect(readStatements[0]).toContain("FOR KEY SHARE");
    expect(readStatements[1]).toContain("FOR SHARE");
    expect(readStatements.findIndex(statement => statement.includes('SELECT "user_id", "role", "created_at"'))).toBeGreaterThan(1);
    await expect(application.getOrganizationDirectory({
      authentication: { credentials: {}, context: { correlationId: "invalid-directory-cursor" } },
      organizationId: "org-1", memberCursor: "invalid-cursor"
    })).resolves.toMatchObject({ ok: false, error: { code: "INVALID_ORGANIZATION_DIRECTORY_PAGE" } });
    expect(sessionQuery.mock.calls.some(([statement]) => statement.text.includes('FROM "organization_invitations"'))).toBe(false);
  });


  it("binds Organization directory cursors to member and invitation filters", async () => {
    const authentication: AuthenticationPort = {
      authenticate: vi.fn(async () => success({ actorId: "admin-1", correlationId: "org-directory-cursor" }))
    };
    const memberRows = [
      { user_id: "11111111-1111-4111-8111-111111111111", role: "member", created_at: "2026-12-01T00:00:00.000Z" },
      { user_id: "22222222-2222-4222-8222-222222222222", role: "member", created_at: "2026-12-02T00:00:00.000Z" }
    ];
    const invitationRows = [
      { id: "33333333-3333-4333-8333-333333333333", normalized_email: "one@example.com", role: "member", created_at: "2026-12-02T00:00:00.000Z", expires_at: "2026-12-09T00:00:00.000Z" },
      { id: "44444444-4444-4444-8444-444444444444", normalized_email: "two@example.com", role: "admin", created_at: "2026-12-01T00:00:00.000Z", expires_at: "2026-12-08T00:00:00.000Z" }
    ];
    const { persistence, sessionQuery } = createPersistence(statement => {
      if (statement.text.includes('SELECT "role"') && statement.text.includes('"organization_memberships"')) return [{ role: "admin" }];
      if (statement.text.includes('FROM "organizations"')) return [{ id: "org-1", name: "Acme", is_personal: false, updated_at: "2026-12-20 12:00:00+00" }];
      if (statement.text.includes('SELECT "user_id", "role", "created_at"')) return memberRows;
      if (statement.text.includes('FROM "organization_user_profiles"')) return [];
      if (statement.text.includes('FROM "organization_invitations"')) return invitationRows;
      return [];
    });
    const application = await createApiApplication({ authentication, workspaceAccess: createWorkspaceAccess(), persistence });
    const auth = { credentials: {}, context: { correlationId: "org-directory-cursor" } };
    const first = await application.getOrganizationDirectory({
      authentication: auth, organizationId: "org-1", limit: 1,
      memberSearch: "Alice", memberRole: "member",
      invitationSearch: "example.com", invitationRole: "member"
    });
    expect(first).toMatchObject({
      ok: true,
      value: {
        membersNextCursor: expect.any(String),
        invitationsNextCursor: expect.any(String)
      }
    });
    if (!first.ok) throw new Error("Expected filtered directory pages");
    const { membersNextCursor, invitationsNextCursor } = first.value;
    if (!membersNextCursor || !invitationsNextCursor) throw new Error("Expected both continuation cursors");
    const callsAfterFirstPage = sessionQuery.mock.calls.length;
    await expect(application.getOrganizationDirectory({
      authentication: auth, organizationId: "org-1", limit: 1,
      memberCursor: membersNextCursor, memberSearch: "Bob", memberRole: "member",
      invitationSearch: "example.com", invitationRole: "member"
    })).resolves.toMatchObject({ ok: false, error: { code: "INVALID_ORGANIZATION_DIRECTORY_PAGE" } });
    await expect(application.getOrganizationDirectory({
      authentication: auth, organizationId: "org-1", limit: 1,
      memberSearch: "Alice", memberRole: "member",
      invitationCursor: invitationsNextCursor, invitationSearch: "example.com", invitationRole: "admin"
    })).resolves.toMatchObject({ ok: false, error: { code: "INVALID_ORGANIZATION_DIRECTORY_PAGE" } });
    expect(sessionQuery).toHaveBeenCalledTimes(callsAfterFirstPage);
    expect(authentication.authenticate).toHaveBeenCalledTimes(1);
  });

  it("filters Organization members without exposing email search to ordinary Members", async () => {
    const authentication: AuthenticationPort = {
      authenticate: vi.fn(async () => success({ actorId: "member-1", correlationId: "org-directory-search-member" }))
    };
    const { persistence, sessionQuery } = createPersistence(statement => {
      if (statement.text.includes('SELECT "role"') && statement.text.includes('"organization_memberships"')) return [{ role: "member" }];
      if (statement.text.includes('FROM "organizations"')) return [{ id: "org-1", name: "Acme", is_personal: false, updated_at: "2026-12-20 12:00:00+00" }];
      if (statement.text.includes('SELECT "user_id", "role", "created_at"')) return [{ user_id: "11111111-1111-4111-8111-111111111111", role: "member", created_at: "2026-12-01T00:00:00.000Z" }];
      return [];
    });
    const application = await createApiApplication({ authentication, workspaceAccess: createWorkspaceAccess(), persistence });
    await expect(application.getOrganizationDirectory({
      authentication: { credentials: {}, context: { correlationId: "org-directory-search-member" } },
      organizationId: "org-1", memberSearch: "  Alice  ", memberRole: "member"
    })).resolves.toMatchObject({ ok: true, value: { members: [{ userId: "11111111-1111-4111-8111-111111111111" }] } });
    const memberQuery = sessionQuery.mock.calls.find(([statement]) => statement.text.includes('SELECT "user_id", "role", "created_at"'))?.[0];
    expect(memberQuery?.text).toContain('"display_name"');
    expect(memberQuery?.text).not.toContain('"email"');
    expect(memberQuery?.values).toEqual(["org-1", null, null, 51, "member", "alice"]);
  });

  it("allows verified-email member search and pending-invitation filters only for Organization administrators", async () => {
    const authentication: AuthenticationPort = {
      authenticate: vi.fn(async () => success({ actorId: "admin-1", correlationId: "org-directory-search-admin" }))
    };
    const { persistence, sessionQuery } = createPersistence(statement => {
      if (statement.text.includes('SELECT "role"') && statement.text.includes('"organization_memberships"')) return [{ role: "admin" }];
      if (statement.text.includes('FROM "organizations"')) return [{ id: "org-1", name: "Acme", is_personal: false, updated_at: "2026-12-20 12:00:00+00" }];
      if (statement.text.includes('SELECT "user_id", "role", "created_at"')) return [{ user_id: "11111111-1111-4111-8111-111111111111", role: "member", created_at: "2026-12-01T00:00:00.000Z" }];
      if (statement.text.includes('FROM "organization_invitations"')) return [{ id: "22222222-2222-4222-8222-222222222222", normalized_email: "invitee@example.com", role: "admin", created_at: "2026-12-02T00:00:00.000Z", expires_at: "2026-12-09T00:00:00.000Z" }];
      return [];
    });
    const application = await createApiApplication({ authentication, workspaceAccess: createWorkspaceAccess(), persistence });
    await expect(application.getOrganizationDirectory({
      authentication: { credentials: {}, context: { correlationId: "org-directory-search-admin" } },
      organizationId: "org-1", memberSearch: "  EXAMPLE.COM ", memberRole: "member",
      invitationSearch: " Invitee@Example.com ", invitationRole: "admin"
    })).resolves.toMatchObject({ ok: true, value: { pendingInvitations: [{ email: "invitee@example.com", role: "admin" }] } });
    const memberQuery = sessionQuery.mock.calls.find(([statement]) => statement.text.includes('SELECT "user_id", "role", "created_at"'))?.[0];
    const invitationQuery = sessionQuery.mock.calls.find(([statement]) => statement.text.includes('FROM "organization_invitations"'))?.[0];
    expect(memberQuery?.text).toContain('"email_verified"');
    expect(memberQuery?.text).toContain('"email"');
    expect(memberQuery?.values).toEqual(["org-1", null, null, 51, "member", "example.com"]);
    expect(invitationQuery?.text).toContain('position($5 in lower("normalized_email"))');
    expect(invitationQuery?.text).toContain('"role" = $6');
    expect(invitationQuery?.values).toEqual(["org-1", null, null, 51, "invitee@example.com", "admin"]);

    const fullLengthSearch = "a".repeat(308) + "@example.com";
    await expect(application.getOrganizationDirectory({
      authentication: { credentials: {}, context: { correlationId: "org-directory-search-admin" } },
      organizationId: "org-1", memberSearch: fullLengthSearch
    })).resolves.toMatchObject({ ok: true });
    const fullLengthMemberQuery = sessionQuery.mock.calls.filter(([statement]) =>
      statement.text.includes('SELECT "user_id", "role", "created_at"')
    ).at(-1)?.[0];
    expect(fullLengthMemberQuery?.values).toEqual(["org-1", null, null, 51, fullLengthSearch]);
  });

  it("rejects malformed Organization directory search and role filters before querying", async () => {
    const authentication: AuthenticationPort = { authenticate: vi.fn(async () => success({ actorId: "owner-1", correlationId: "org-directory-invalid-filter" })) };
    const { persistence, query } = createPersistence(statement => {
      if (statement.text.includes('SELECT "role"') && statement.text.includes('"organization_memberships"')) return [{ role: "owner" }];
      return [];
    });
    const application = await createApiApplication({ authentication, workspaceAccess: createWorkspaceAccess(), persistence });
    const authInput = { credentials: {}, context: { correlationId: "org-directory-invalid-filter" } };
    await expect(application.getOrganizationDirectory({ authentication: authInput, organizationId: "org-1", memberSearch: "   " })).resolves.toMatchObject({ ok: false, error: { code: "INVALID_ORGANIZATION_DIRECTORY_PAGE" } });
    await expect(application.getOrganizationDirectory({ authentication: authInput, organizationId: "org-1", memberSearch: "x".repeat(321) })).resolves.toMatchObject({ ok: false, error: { code: "INVALID_ORGANIZATION_DIRECTORY_PAGE" } });
    await expect(application.getOrganizationDirectory({ authentication: authInput, organizationId: "org-1", invitationSearch: "x".repeat(321) })).resolves.toMatchObject({ ok: false, error: { code: "INVALID_ORGANIZATION_DIRECTORY_PAGE" } });
    await expect(application.getOrganizationDirectory({ authentication: authInput, organizationId: "org-1", memberRole: "superadmin" as never })).resolves.toMatchObject({ ok: false, error: { code: "INVALID_ORGANIZATION_DIRECTORY_PAGE" } });
    // Invalid page state is rejected before authentication and before every persistence query.
    expect(authentication.authenticate).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
  });

  it("fails closed when the persisted Organization role changes before the directory read transaction", async () => {
    const authentication: AuthenticationPort = {
      authenticate: vi.fn(async () => success({ actorId: "owner-1", correlationId: "org-directory-role-race" }))
    };
    let roleRead = 0;
    const { persistence, sessionQuery } = createPersistence(statement => {
      if (statement.text.includes('SELECT "role"') && statement.text.includes('"organization_memberships"')) {
        roleRead += 1;
        return [{ role: roleRead === 1 ? "owner" : "member" }];
      }
      if (statement.text.includes('FROM "organizations"')) {
        return [{ id: "org-1", name: "Acme", is_personal: false, updated_at: "2026-12-20 12:00:00+00" }];
      }
      return [];
    });
    const application = await createApiApplication({
      authentication, workspaceAccess: createWorkspaceAccess(), persistence
    });
    await expect(application.getOrganizationDirectory({
      authentication: { credentials: {}, context: { correlationId: "org-directory-role-race" } },
      organizationId: "org-1"
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "ORGANIZATION_ACCESS_DENIED" }
    });
    const statements = sessionQuery.mock.calls.map(([statement]) => statement.text);
    expect(statements[0]).toContain("FOR KEY SHARE");
    expect(statements[1]).toContain("FOR SHARE");
    expect(statements.some(statement => statement.includes('SELECT "user_id", "role", "created_at"'))).toBe(false);
    expect(statements.some(statement => statement.includes('FROM "organization_invitations"'))).toBe(false);
  });

  it("updates Organization metadata for Owners and appends the audit event in the same transaction", async () => {
    const authentication: AuthenticationPort = {
      authenticate: vi.fn(async () => success({ actorId: "owner-1", correlationId: "org-rename" }))
    };
    const { persistence, sessionQuery } = createPersistence(statement => {
      if (statement.text.includes('SELECT "role"') && statement.text.includes('"organization_memberships"')) return [{ role: "owner" }];
      return [];
    });
    sessionQuery.mockImplementation(async <T extends Record<string, unknown>>(statement: SqlStatement) => {
      if (statement.text.includes('FROM "organizations"')) return [{
        id: "org-1", name: "Acme", expected_updated_at_matches: true
      }] as readonly T[];
      if (statement.text.includes('FROM "organization_memberships"') && statement.text.includes("FOR SHARE")) return [{ role: "owner" }] as readonly T[];
      if (statement.text.includes('UPDATE "organizations"')) return [{
        id: "org-1", name: "Renamed", updated_at: "2026-12-20T13:00:00.000000Z"
      }] as readonly T[];
      if (statement.text.includes('WITH "event_clock"')) return [{ accepted: true, history_recorded: true }] as readonly T[];
      return [];
    });
    const application = await createApiApplication({ authentication, workspaceAccess: createWorkspaceAccess(), persistence });
    await expect(application.updateOrganizationMetadata({
      authentication: { credentials: { accessToken: "verified" }, context: { correlationId: "org-rename" } },
      organizationId: "org-1", name: "  Renamed  ",
      expectedUpdatedAt: "2026-12-20T12:00:00.000Z"
    })).resolves.toEqual(success({
      id: "org-1", name: "Renamed", updatedAt: "2026-12-20T13:00:00.000000Z"
    }));
    expect(sessionQuery.mock.calls[0]?.[0]?.text).toContain('FROM "organizations"');
    expect(sessionQuery.mock.calls[0]?.[0]?.text).toContain("FOR UPDATE");
    expect(sessionQuery.mock.calls[1]?.[0]?.text).toContain('FROM "organization_memberships"');
    expect(sessionQuery.mock.calls[1]?.[0]?.text).toContain("FOR SHARE");
    expect(sessionQuery.mock.calls[2]?.[0]?.text).toContain('UPDATE "organizations"');
    expect(sessionQuery.mock.calls[0]?.[0]?.values).toEqual(["org-1", "2026-12-20T12:00:00.000Z"]);
    expect(sessionQuery.mock.calls[2]?.[0]?.values).toEqual(["org-1", "Renamed"]);
    expect(sessionQuery).toHaveBeenCalledWith(expect.objectContaining({
      text: expect.stringContaining('WITH "event_clock"')
    }));
  });

  it("rechecks Organization settings authority inside the transaction after the access snapshot becomes stale", async () => {
    const authentication: AuthenticationPort = {
      authenticate: vi.fn(async () => success({ actorId: "owner-1", correlationId: "org-rename-race" }))
    };
    const { persistence, sessionQuery } = createPersistence(statement => {
      if (statement.text.includes('SELECT "role"') && statement.text.includes('"organization_memberships"')) return [{ role: "owner" }];
      return [];
    });
    sessionQuery.mockImplementation(async <T extends Record<string, unknown>>(statement: SqlStatement) => {
      if (statement.text.includes('FROM "organizations"')) return [{
        id: "org-1", name: "Acme", expected_updated_at_matches: true
      }] as readonly T[];
      if (statement.text.includes('FROM "organization_memberships"') && statement.text.includes("FOR SHARE")) return [{ role: "member" }] as readonly T[];
      return [];
    });
    const application = await createApiApplication({ authentication, workspaceAccess: createWorkspaceAccess(), persistence });
    await expect(application.updateOrganizationMetadata({
      authentication: { credentials: {}, context: { correlationId: "org-rename-race" } },
      organizationId: "org-1", name: "Unauthorized rename",
      expectedUpdatedAt: "2026-12-20T12:00:00.000Z"
    })).resolves.toMatchObject({ ok: false, error: { code: "ORGANIZATION_FORBIDDEN" } });
    expect(sessionQuery).toHaveBeenCalledTimes(2);
    expect(sessionQuery.mock.calls.some(([statement]) => statement.text.includes('UPDATE "organizations"'))).toBe(false);
  });

  it("rejects Organization metadata writes from ordinary Members before opening a transaction", async () => {
    const authentication: AuthenticationPort = {
      authenticate: vi.fn(async () => success({ actorId: "member-1", correlationId: "org-rename-denied" }))
    };
    const { persistence, query } = createPersistence(statement => {
      if (statement.text.includes('SELECT "role"') && statement.text.includes('"organization_memberships"')) return [{ role: "member" }];
      return [];
    });
    const application = await createApiApplication({ authentication, workspaceAccess: createWorkspaceAccess(), persistence });
    await expect(application.updateOrganizationMetadata({
      authentication: { credentials: {}, context: { correlationId: "org-rename-denied" } },
      organizationId: "org-1", name: "Renamed",
      expectedUpdatedAt: "2026-12-20T12:00:00.000Z"
    })).resolves.toMatchObject({ ok: false, error: { code: "ORGANIZATION_FORBIDDEN" } });
    expect(persistence.transaction).not.toHaveBeenCalled();
    expect(query).toHaveBeenCalledTimes(1);
  });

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
      listAccessibleProjects: vi.fn(async () => success(projects)), getAccessibleProject: vi.fn(async () => success({ id: "project-1", name: "Project", workspaceId: "workspace-1", description: null, status: "draft" as const, createdAt: "2026-12-20T12:00:00.000Z", updatedAt: "2026-12-20T12:00:00.000Z" }))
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
      listAccessibleProjects: vi.fn(async () => success([])), getAccessibleProject: vi.fn(async () => success({ id: "project-1", name: "Project", workspaceId: "workspace-1", description: null, status: "draft", createdAt: "2026-12-20T12:00:00.000Z", updatedAt: "2026-12-20T12:00:00.000Z" }))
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
    const projectAccess: ProjectAccessPort = { listAccessibleProjects: vi.fn(async () => success([])), getAccessibleProject: vi.fn(async () => success({ id: "project-1", name: "Project", workspaceId: "workspace-1", description: null, status: "draft" as const, createdAt: "2026-12-20T12:00:00.000Z", updatedAt: "2026-12-20T12:00:00.000Z" })) };
    const { persistence, query, sessionQuery } = createPersistence(statement => {
      if (statement.text.includes('FROM "organizations"')) return [{ id: "organization-1" }];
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
    expect(sessionQuery).toHaveBeenCalledWith(expect.objectContaining({
      text: expect.stringContaining('UPDATE "organization_memberships"'),
      values: ["organization-1", "member-1", "member", "admin"]
    }));
  });

  it("denies Organization membership operations when the authenticated actor has no persisted membership", async () => {
    const authentication: AuthenticationPort = {
      authenticate: vi.fn(async () => success({ actorId: "outsider", correlationId: "request-4" }))
    };
    const projectAccess: ProjectAccessPort = { listAccessibleProjects: vi.fn(async () => success([])), getAccessibleProject: vi.fn(async () => success({ id: "project-1", name: "Project", workspaceId: "workspace-1", description: null, status: "draft" as const, createdAt: "2026-12-20T12:00:00.000Z", updatedAt: "2026-12-20T12:00:00.000Z" })) };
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

  it("issues Organization invitations only after resolving the authenticated persisted role", async () => {
    const actor: ActorContext = { actorId: "owner-1", correlationId: "request-5" };
    const authentication: AuthenticationPort = { authenticate: vi.fn(async () => success(actor)) };
    const projectAccess: ProjectAccessPort = { listAccessibleProjects: vi.fn(async () => success([])), getAccessibleProject: vi.fn(async () => success({ id: "project-1", name: "Project", workspaceId: "workspace-1", description: null, status: "draft" as const, createdAt: "2026-12-20T12:00:00.000Z", updatedAt: "2026-12-20T12:00:00.000Z" })) };
    const { persistence, query, sessionQuery } = createPersistence(statement => {
      if (statement.text.includes('FROM "organizations"')) return [{ id: "organization-1" }];
      if (statement.text.includes('SELECT "role"')) return [{ role: "owner" }];
      if (statement.text.includes('INSERT INTO "organization_invitations"')) return [{ id: "invitation-1" }];
      return [];
    });
    const application = await createApiApplication({
      authentication, projectAccess, workspaceAccess: createWorkspaceAccess(), persistence
    });

    const result = await application.createOrganizationInvitation({
      authentication: { credentials: { accessToken: "verified" }, context: { correlationId: "request-5" } },
      organizationId: "organization-1",
      email: "New.Member@example.com",
      role: "member"
    });

    expect(result).toMatchObject({
      ok: true,
      value: {
        invitationId: "invitation-1",
        normalizedEmail: "new.member@example.com",
        role: "member"
      }
    });
    expect(authentication.authenticate).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(expect.objectContaining({
      values: ["organization-1", "owner-1"]
    }));
    expect(sessionQuery).toHaveBeenCalledWith(expect.objectContaining({
      text: expect.stringContaining('INSERT INTO "organization_invitations"'),
      values: expect.arrayContaining(["organization-1", "new.member@example.com", "member"])
    }));
  });

  it("accepts Organization invitations using only provider-verified identity claims", async () => {
    const actor: ActorContext = {
      actorId: "verified-user",
      correlationId: "request-6",
      email: "member@example.com",
      emailVerified: true
    };
    const authentication: AuthenticationPort = { authenticate: vi.fn(async () => success(actor)) };
    const projectAccess: ProjectAccessPort = { listAccessibleProjects: vi.fn(async () => success([])), getAccessibleProject: vi.fn(async () => success({ id: "project-1", name: "Project", workspaceId: "workspace-1", description: null, status: "draft" as const, createdAt: "2026-12-20T12:00:00.000Z", updatedAt: "2026-12-20T12:00:00.000Z" })) };
    const { persistence, sessionQuery } = createPersistence(statement => {
      if (statement.text.includes('FROM "organization_invitations"') && !statement.text.includes("FOR UPDATE")) {
        return [{ organization_id: "organization-1" }];
      }
      if (statement.text.includes('FROM "organizations"')) return [{ id: "organization-1" }];
      if (statement.text.includes('FROM "organization_invitations"') && statement.text.includes("FOR UPDATE")) {
        return [{
          id: "invitation-2",
          organization_id: "organization-1",
          normalized_email: "member@example.com",
          role: "member",
          status: "pending",
          is_unexpired: true
        }];
      }
      if (statement.text.includes('INSERT INTO "organization_memberships"')) {
        return [{ user_id: "verified-user" }];
      }
      if (statement.text.includes('UPDATE "organization_invitations"') && statement.text.includes("accepted_by")) {
        return [{ id: "invitation-2" }];
      }
      return [];
    });
    const application = await createApiApplication({
      authentication, projectAccess, workspaceAccess: createWorkspaceAccess(), persistence
    });

    await expect(application.acceptOrganizationInvitation({
      authentication: { credentials: { accessToken: "verified" }, context: { correlationId: "request-6" } },
      token: "a".repeat(43)
    })).resolves.toEqual(success({ organizationId: "organization-1", role: "member" }));

    expect(authentication.authenticate).toHaveBeenCalledTimes(1);
    expect(sessionQuery).toHaveBeenCalledWith(expect.objectContaining({
      text: expect.stringContaining('WHERE "token_hash" = $1')
    }));
    expect(sessionQuery).toHaveBeenCalledWith(expect.objectContaining({
      text: expect.stringContaining('INSERT INTO "organization_memberships"'),
      values: ["organization-1", "verified-user", "member"]
    }));
  });

  it("rejects invitation acceptance when the provider has not verified the email", async () => {
    const actor: ActorContext = {
      actorId: "unverified-user",
      correlationId: "request-7",
      email: "member@example.com",
      emailVerified: false
    };
    const authentication: AuthenticationPort = { authenticate: vi.fn(async () => success(actor)) };
    const projectAccess: ProjectAccessPort = { listAccessibleProjects: vi.fn(async () => success([])), getAccessibleProject: vi.fn(async () => success({ id: "project-1", name: "Project", workspaceId: "workspace-1", description: null, status: "draft" as const, createdAt: "2026-12-20T12:00:00.000Z", updatedAt: "2026-12-20T12:00:00.000Z" })) };
    const { persistence, sessionQuery } = createPersistence();
    const application = await createApiApplication({
      authentication, projectAccess, workspaceAccess: createWorkspaceAccess(), persistence
    });

    await expect(application.acceptOrganizationInvitation({
      authentication: { credentials: { accessToken: "verified" }, context: { correlationId: "request-7" } },
      token: "a".repeat(43)
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "AUTH_VERIFIED_EMAIL_REQUIRED" }
    });
    expect(sessionQuery).not.toHaveBeenCalled();
  });


  it("changes Workspace membership only after resolving the authenticated persisted Workspace role", async () => {
    const actor: ActorContext = { actorId: "workspace-admin", correlationId: "request-8" };
    const context: WorkspaceAuthorizationContext = {
      organizationMember: true,
      organizationAdministrator: false,
      role: "admin"
    };
    const authentication: AuthenticationPort = { authenticate: vi.fn(async () => success(actor)) };
    const projectAccess: ProjectAccessPort = { listAccessibleProjects: vi.fn(async () => success([])), getAccessibleProject: vi.fn(async () => success({ id: "project-1", name: "Project", workspaceId: "workspace-1", description: null, status: "draft" as const, createdAt: "2026-12-20T12:00:00.000Z", updatedAt: "2026-12-20T12:00:00.000Z" })) };
    const workspaceAccess = createWorkspaceAccess();
    vi.mocked(workspaceAccess.getWorkspaceAuthorizationContext).mockResolvedValue(success(context));
    const { persistence, sessionQuery } = createPersistence(statement => {
      if (statement.text.includes('SELECT "role"') && statement.text.includes('FROM "organization_memberships"')) return [{ role: "member" }];
      if (statement.text.includes('SELECT "role"') && statement.text.includes('FROM "workspace_memberships"')) return [{ role: "admin" }];
      if (statement.text.includes('UPDATE "workspace_memberships"')) return [{ user_id: "member-1", role: "editor" }];
      return [];
    });
    const application = await createApiApplication({ authentication, projectAccess, workspaceAccess, persistence });

    await expect(application.changeWorkspaceMemberRole({
      authentication: { credentials: { accessToken: "verified" }, context: { correlationId: "request-8" } },
      workspaceId: "workspace-1",
      organizationId: "organization-1",
      userId: "member-1",
      currentRole: "viewer",
      nextRole: "editor"
    })).resolves.toEqual(success(undefined));

    expect(workspaceAccess.getWorkspaceAuthorizationContext).toHaveBeenCalledWith({
      workspaceId: "workspace-1",
      actorId: "workspace-admin"
    });
    expect(sessionQuery).toHaveBeenCalledWith(expect.objectContaining({
      text: expect.stringContaining('UPDATE "workspace_memberships"'),
      values: ["workspace-1", "organization-1", "member-1", "viewer", "editor", ["editor", "viewer"]]
    }));
    expect(sessionQuery.mock.calls.some(([statement]) =>
      statement.text.includes('INSERT INTO "event_log"') &&
      statement.values.includes("request-8")
    )).toBe(true);
  });

  it("rejects a Workspace membership mutation paired with a different Organization through application composition", async () => {
    const actor: ActorContext = { actorId: "workspace-admin", correlationId: "request-8b" };
    const authentication: AuthenticationPort = { authenticate: vi.fn(async () => success(actor)) };
    const projectAccess: ProjectAccessPort = { listAccessibleProjects: vi.fn(async () => success([])), getAccessibleProject: vi.fn(async () => success({ id: "project-1", name: "Project", workspaceId: "workspace-1", description: null, status: "draft" as const, createdAt: "2026-12-20T12:00:00.000Z", updatedAt: "2026-12-20T12:00:00.000Z" })) };
    const workspaceAccess = createWorkspaceAccess();
    vi.mocked(workspaceAccess.getWorkspaceAuthorizationContext).mockResolvedValue(success({
      organizationMember: true,
      organizationAdministrator: false,
      role: "admin"
    }));
    const { persistence, sessionQuery } = createPersistence();
    const application = await createApiApplication({ authentication, projectAccess, workspaceAccess, persistence });

    await expect(application.changeWorkspaceMemberRole({
      authentication: { credentials: { accessToken: "verified" }, context: { correlationId: "request-8b" } },
      workspaceId: "workspace-1",
      organizationId: "different-organization",
      userId: "member-1",
      currentRole: "viewer",
      nextRole: "editor"
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "WORKSPACE_MEMBERSHIP_NOT_FOUND_OR_CHANGED" }
    });

    expect(workspaceAccess.getWorkspaceAuthorizationContext).toHaveBeenCalledWith({
      workspaceId: "workspace-1",
      actorId: "workspace-admin"
    });
    expect(sessionQuery).toHaveBeenCalledWith(expect.objectContaining({
      text: expect.stringContaining('FROM "organizations"'),
      values: ["different-organization"]
    }));
    expect(sessionQuery).not.toHaveBeenCalledWith(expect.objectContaining({
      text: expect.stringContaining('UPDATE "workspace_memberships"')
    }));
  });

  it("denies Workspace operations when the authenticated actor has no persisted Workspace membership", async () => {
    const authentication: AuthenticationPort = {
      authenticate: vi.fn(async () => success({ actorId: "outsider", correlationId: "request-9" }))
    };
    const projectAccess: ProjectAccessPort = { listAccessibleProjects: vi.fn(async () => success([])), getAccessibleProject: vi.fn(async () => success({ id: "project-1", name: "Project", workspaceId: "workspace-1", description: null, status: "draft" as const, createdAt: "2026-12-20T12:00:00.000Z", updatedAt: "2026-12-20T12:00:00.000Z" })) };
    const workspaceAccess = createWorkspaceAccess();
    vi.mocked(workspaceAccess.getWorkspaceAuthorizationContext).mockResolvedValue(success({
      organizationMember: true,
      organizationAdministrator: false,
      role: null
    }));
    const { persistence, query } = createPersistence();
    const application = await createApiApplication({ authentication, projectAccess, workspaceAccess, persistence });

    await expect(application.removeWorkspaceMember({
      authentication: { credentials: {}, context: { correlationId: "request-9" } },
      workspaceId: "workspace-1",
      organizationId: "organization-1",
      userId: "member-1",
      targetRole: "viewer"
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "WORKSPACE_MEMBERSHIP_FORBIDDEN" }
    });
    expect(query).not.toHaveBeenCalled();
  });

  it("issues Workspace invitations from a persisted Organization administrator context", async () => {
    const actor: ActorContext = { actorId: "organization-admin", correlationId: "request-10" };
    const authentication: AuthenticationPort = { authenticate: vi.fn(async () => success(actor)) };
    const projectAccess: ProjectAccessPort = { listAccessibleProjects: vi.fn(async () => success([])), getAccessibleProject: vi.fn(async () => success({ id: "project-1", name: "Project", workspaceId: "workspace-1", description: null, status: "draft" as const, createdAt: "2026-12-20T12:00:00.000Z", updatedAt: "2026-12-20T12:00:00.000Z" })) };
    const workspaceAccess = createWorkspaceAccess();
    vi.mocked(workspaceAccess.getWorkspaceAuthorizationContext).mockResolvedValue(success({
      organizationMember: true,
      organizationAdministrator: true,
      role: null
    }));
    const { persistence, sessionQuery } = createPersistence(statement => {
      if (statement.text.startsWith('SELECT "role"') && statement.text.includes('FROM "organization_memberships"')) return [{ role: "admin" }];
      if (statement.text.startsWith('SELECT "role"') && statement.text.includes('FROM "workspace_memberships"')) return [];
      if (statement.text.includes('INSERT INTO "workspace_invitations"')) return [{ id: "workspace-invitation-1" }];
      return [];
    });
    const application = await createApiApplication({ authentication, projectAccess, workspaceAccess, persistence });

    const result = await application.createWorkspaceInvitation({
      authentication: { credentials: { accessToken: "verified" }, context: { correlationId: "request-10" } },
      workspaceId: "workspace-1",
      organizationId: "organization-1",
      email: "Admin@example.com",
      role: "admin"
    });

    expect(result).toMatchObject({
      ok: true,
      value: {
        invitationId: "workspace-invitation-1",
        workspaceId: "workspace-1",
        normalizedEmail: "admin@example.com",
        role: "admin"
      }
    });
    expect(sessionQuery).toHaveBeenCalledWith(expect.objectContaining({
      text: expect.stringContaining("pg_advisory_xact_lock")
    }));
    expect(sessionQuery.mock.calls.some(([statement]) => statement.values.includes("request-10"))).toBe(true);
    expect(sessionQuery).toHaveBeenCalledWith(expect.objectContaining({
      text: expect.stringContaining('INSERT INTO "workspace_invitations"'),
      values: expect.arrayContaining(["workspace-1", "organization-1", "admin@example.com", "admin"])
    }));
  });

  it("accepts Workspace invitations only with provider-verified email identity", async () => {
    const actor: ActorContext = {
      actorId: "verified-user",
      correlationId: "request-11",
      email: "editor@example.com",
      emailVerified: true
    };
    const authentication: AuthenticationPort = { authenticate: vi.fn(async () => success(actor)) };
    const projectAccess: ProjectAccessPort = { listAccessibleProjects: vi.fn(async () => success([])), getAccessibleProject: vi.fn(async () => success({ id: "project-1", name: "Project", workspaceId: "workspace-1", description: null, status: "draft" as const, createdAt: "2026-12-20T12:00:00.000Z", updatedAt: "2026-12-20T12:00:00.000Z" })) };
    const workspaceAccess = createWorkspaceAccess();
    const { persistence, sessionQuery } = createPersistence(statement => {
      if (statement.text.includes('FROM "workspace_invitations"') && !statement.text.includes("FOR UPDATE")) {
        return [{ organization_id: "organization-1", workspace_id: "workspace-1" }];
      }
      if (statement.text.includes('FROM "workspace_invitations"') && statement.text.includes("FOR UPDATE")) {
        return [{
          id: "workspace-invitation-2",
          workspace_id: "workspace-1",
          organization_id: "organization-1",
          normalized_email: "editor@example.com",
          role: "editor",
          status: "pending",
          is_unexpired: true
        }];
      }
      if (statement.text.includes('INSERT INTO "workspace_memberships"')) return [{ user_id: "verified-user" }];
      if (statement.text.includes('UPDATE "workspace_invitations"') && statement.text.includes("accepted_by")) {
        return [{ id: "workspace-invitation-2" }];
      }
      return [];
    });
    const application = await createApiApplication({ authentication, projectAccess, workspaceAccess, persistence });

    await expect(application.acceptWorkspaceInvitation({
      authentication: { credentials: { accessToken: "verified" }, context: { correlationId: "request-11" } },
      token: "b".repeat(43)
    })).resolves.toEqual(success({
      workspaceId: "workspace-1",
      organizationId: "organization-1",
      role: "editor"
    }));
    expect(sessionQuery).toHaveBeenCalledWith(expect.objectContaining({
      text: expect.stringContaining('INSERT INTO "organization_memberships"'),
      values: ["organization-1", "verified-user"]
    }));
    expect(sessionQuery.mock.calls.some(([statement]) => statement.values.includes("request-11"))).toBe(true);
    expect(sessionQuery).toHaveBeenCalledWith(expect.objectContaining({
      text: expect.stringContaining('INSERT INTO "workspace_memberships"'),
      values: ["workspace-1", "organization-1", "verified-user", "editor"]
    }));
  });

  it("rejects Workspace invitation acceptance without a provider-verified email", async () => {
    const authentication: AuthenticationPort = {
      authenticate: vi.fn(async () => success({
        actorId: "unverified-user",
        correlationId: "request-12",
        email: "editor@example.com",
        emailVerified: false
      }))
    };
    const projectAccess: ProjectAccessPort = { listAccessibleProjects: vi.fn(async () => success([])), getAccessibleProject: vi.fn(async () => success({ id: "project-1", name: "Project", workspaceId: "workspace-1", description: null, status: "draft" as const, createdAt: "2026-12-20T12:00:00.000Z", updatedAt: "2026-12-20T12:00:00.000Z" })) };
    const { persistence, sessionQuery } = createPersistence();
    const application = await createApiApplication({
      authentication, projectAccess, workspaceAccess: createWorkspaceAccess(), persistence
    });

    await expect(application.acceptWorkspaceInvitation({
      authentication: { credentials: { accessToken: "unverified" }, context: { correlationId: "request-12" } },
      token: "b".repeat(43)
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "AUTH_VERIFIED_EMAIL_REQUIRED" }
    });
    expect(sessionQuery).not.toHaveBeenCalled();
  });


  it("removes a Workspace member with a persisted Organization administrator context", async () => {
    const authentication: AuthenticationPort = {
      authenticate: vi.fn(async () => success({ actorId: "organization-admin", correlationId: "request-13" }))
    };
    const projectAccess: ProjectAccessPort = { listAccessibleProjects: vi.fn(async () => success([])), getAccessibleProject: vi.fn(async () => success({ id: "project-1", name: "Project", workspaceId: "workspace-1", description: null, status: "draft" as const, createdAt: "2026-12-20T12:00:00.000Z", updatedAt: "2026-12-20T12:00:00.000Z" })) };
    const workspaceAccess = createWorkspaceAccess();
    vi.mocked(workspaceAccess.getWorkspaceAuthorizationContext).mockResolvedValue(success({
      organizationMember: true,
      organizationAdministrator: true,
      role: null
    }));
    const { persistence, sessionQuery } = createPersistence(statement => {
      if (statement.text.startsWith('SELECT "role"') && statement.text.includes('FROM "organization_memberships"')) return [{ role: "admin" }];
      if (statement.text.startsWith('SELECT "role"') && statement.text.includes('FROM "workspace_memberships"')) return [];
      if (statement.text.includes('DELETE FROM "workspace_memberships"')) return [{ user_id: "member-1", role: "viewer" }];
      return [];
    });
    const application = await createApiApplication({ authentication, projectAccess, workspaceAccess, persistence });

    await expect(application.removeWorkspaceMember({
      authentication: { credentials: { accessToken: "verified" }, context: { correlationId: "request-13" } },
      workspaceId: "workspace-1",
      organizationId: "organization-1",
      userId: "member-1",
      targetRole: "viewer"
    })).resolves.toEqual(success(undefined));

    expect(sessionQuery).toHaveBeenCalledWith(expect.objectContaining({
      text: expect.stringContaining('DELETE FROM "workspace_memberships"'),
      values: ["workspace-1", "organization-1", "member-1", "viewer", ["admin", "editor", "viewer"]]
    }));
    expect(sessionQuery.mock.calls.some(([statement]) =>
      statement.text.includes('INSERT INTO "event_log"') &&
      statement.values.includes("request-13")
    )).toBe(true);
  });

  it("revokes Workspace invitations only after persisted membership authorization", async () => {
    const authentication: AuthenticationPort = {
      authenticate: vi.fn(async () => success({ actorId: "organization-admin", correlationId: "request-14" }))
    };
    const projectAccess: ProjectAccessPort = { listAccessibleProjects: vi.fn(async () => success([])), getAccessibleProject: vi.fn(async () => success({ id: "project-1", name: "Project", workspaceId: "workspace-1", description: null, status: "draft" as const, createdAt: "2026-12-20T12:00:00.000Z", updatedAt: "2026-12-20T12:00:00.000Z" })) };
    const workspaceAccess = createWorkspaceAccess();
    vi.mocked(workspaceAccess.getWorkspaceAuthorizationContext).mockResolvedValue(success({
      organizationMember: true,
      organizationAdministrator: true,
      role: null
    }));
    const { persistence, sessionQuery } = createPersistence(statement => {
      if (statement.text.includes('SELECT "organization_id" FROM "workspaces"')) return [{ organization_id: "organization-1" }];
      if (statement.text.includes('FROM "organization_memberships"') && statement.text.includes('"user_id"')) return [{ role: "admin" }];
      if (statement.text.includes('FROM "workspace_memberships"') && statement.text.includes('"user_id"')) return [];
      if (statement.text.includes('UPDATE "workspace_invitations"')) return [{ id: "invitation-1" }];
      return [];
    });
    const application = await createApiApplication({ authentication, projectAccess, workspaceAccess, persistence });

    await expect(application.revokeWorkspaceInvitation({
      authentication: { credentials: { accessToken: "verified" }, context: { correlationId: "request-14" } },
      workspaceId: "workspace-1",
      invitationId: "invitation-1"
    })).resolves.toEqual(success(undefined));

    expect(sessionQuery.mock.calls.some(([statement]) => statement.values.includes("request-14"))).toBe(true);
    expect(sessionQuery.mock.calls.some(([statement]) =>
      statement.text.includes('UPDATE "workspace_invitations"') &&
      JSON.stringify(statement.values) === JSON.stringify(["invitation-1", "workspace-1", ["admin", "editor", "viewer"], "organization-1"])
    )).toBe(true);
  });


  it("denies Organization invitation issuance when persisted membership is not an administrator", async () => {
    const authentication: AuthenticationPort = {
      authenticate: vi.fn(async () => success({ actorId: "organization-member", correlationId: "request-15" }))
    };
    const projectAccess: ProjectAccessPort = { listAccessibleProjects: vi.fn(async () => success([])), getAccessibleProject: vi.fn(async () => success({ id: "project-1", name: "Project", workspaceId: "workspace-1", description: null, status: "draft" as const, createdAt: "2026-12-20T12:00:00.000Z", updatedAt: "2026-12-20T12:00:00.000Z" })) };
    const { persistence, query, sessionQuery } = createPersistence(statement => {
      if (statement.text.includes('SELECT "role"')) return [{ role: "member" }];
      return [];
    });
    const application = await createApiApplication({
      authentication, projectAccess, workspaceAccess: createWorkspaceAccess(), persistence
    });

    await expect(application.createOrganizationInvitation({
      authentication: { credentials: {}, context: { correlationId: "request-15" } },
      organizationId: "organization-1",
      email: "new.member@example.com",
      role: "member"
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "ORGANIZATION_INVITATION_FORBIDDEN" }
    });

    expect(query).toHaveBeenCalledTimes(1);
    expect(sessionQuery).not.toHaveBeenCalled();
  });

  it("denies Workspace invitation issuance by an Editor without creating a delivery or persistence side effect", async () => {
    const authentication: AuthenticationPort = {
      authenticate: vi.fn(async () => success({ actorId: "workspace-editor", correlationId: "request-16" }))
    };
    const projectAccess: ProjectAccessPort = { listAccessibleProjects: vi.fn(async () => success([])), getAccessibleProject: vi.fn(async () => success({ id: "project-1", name: "Project", workspaceId: "workspace-1", description: null, status: "draft" as const, createdAt: "2026-12-20T12:00:00.000Z", updatedAt: "2026-12-20T12:00:00.000Z" })) };
    const workspaceAccess = createWorkspaceAccess();
    vi.mocked(workspaceAccess.getWorkspaceAuthorizationContext).mockResolvedValue(success({
      organizationMember: true,
      organizationAdministrator: false,
      role: "editor"
    }));
    const { persistence, sessionQuery } = createPersistence();
    const application = await createApiApplication({ authentication, projectAccess, workspaceAccess, persistence });

    await expect(application.createWorkspaceInvitation({
      authentication: { credentials: {}, context: { correlationId: "request-16" } },
      workspaceId: "workspace-1",
      organizationId: "organization-1",
      email: "new.editor@example.com",
      role: "viewer"
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "WORKSPACE_INVITATION_FORBIDDEN" }
    });

    expect(workspaceAccess.getWorkspaceAuthorizationContext).toHaveBeenCalledWith({
      workspaceId: "workspace-1",
      actorId: "workspace-editor"
    });
    expect(sessionQuery).not.toHaveBeenCalled();
  });


  it("uses the PostgreSQL project adapter by default and scopes workflow rows to persisted Workspace access", async () => {
    const workspaceId = "11111111-1111-4111-8111-111111111111";
    const projectId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const actor: ActorContext = { actorId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", correlationId: "request-default-projects" };
    const authentication: AuthenticationPort = {
      authenticate: vi.fn(async () => success(actor))
    };
    const workspaceAccess = createWorkspaceAccess();
    vi.mocked(workspaceAccess.listAccessibleWorkspaceIds).mockResolvedValue(success([workspaceId]));
    const { persistence, query } = createPersistence(statement => {
      if (statement.text.includes('FROM "workflows"')) {
        return [{ id: projectId, name: "Scoped workflow", workspace_id: workspaceId, updated_at: "2026-12-20 12:00:00+00" }];
      }
      return [];
    });
    const application = await createApiApplication({
      authentication, workspaceAccess, persistence
    });

    await expect(application.authenticateAndListProjects({
      credentials: { subject: "actor-1" },
      context: { correlationId: "request-default-projects" }
    })).resolves.toEqual(success([
      { id: projectId, name: "Scoped workflow", workspaceId, updatedAt: "2026-12-20 12:00:00+00" }
    ]));

    expect(query).toHaveBeenCalledWith(expect.objectContaining({
      text: expect.stringContaining('WHERE workflow."workspace_id" = ANY($1::uuid[])'),
      values: [[workspaceId], actor.actorId]
    }));
  });


  it("routes authenticated project lifecycle commands through the Projects module", async () => {
    const actor: ActorContext = { actorId: "actor-commands", correlationId: "request-project-commands" };
    const authentication: AuthenticationPort = { authenticate: vi.fn(async () => success(actor)) };
    const projectAccess: ProjectAccessPort = { listAccessibleProjects: vi.fn(async () => success([])), getAccessibleProject: vi.fn(async () => success({ id: "project-1", name: "Project", workspaceId: "workspace-1", description: null, status: "draft" as const, createdAt: "2026-12-20T12:00:00.000Z", updatedAt: "2026-12-20T12:00:00.000Z" })) };
    const projectCommands: ProjectCommandPort = {
      create: vi.fn(async () => success({ id: "project-1", name: "Created", workspaceId: "workspace-1", description: null, status: "draft", updatedAt: "2026-12-20T12:00:00.000Z" })),
      update: vi.fn(async () => success({ id: "project-1", name: "Renamed", workspaceId: "workspace-1", description: null, status: "draft", updatedAt: "2026-12-20T12:00:01.000Z" })),
      transition: vi.fn(async () => success({ id: "project-1", name: "Renamed", workspaceId: "workspace-1", description: null, status: "active", updatedAt: "2026-12-20T12:00:01.000Z" }))
    };
    const { persistence } = createPersistence();
    const application = await createApiApplication({
      authentication, projectAccess, projectCommands, workspaceAccess: createWorkspaceAccess(), persistence
    });
    const authenticationInput = {
      credentials: { subject: actor.actorId },
      context: { correlationId: actor.correlationId }
    };
    await expect(application.createProject({
      authentication: authenticationInput, workspaceId: "workspace-1", name: "Created"
    })).resolves.toEqual(success({
      id: "project-1", name: "Created", workspaceId: "workspace-1", description: null, status: "draft", updatedAt: "2026-12-20T12:00:00.000Z"
    }));
    await expect(application.updateProject({
      authentication: authenticationInput, projectId: "project-1", expectedUpdatedAt: "2026-12-20T12:00:00.000Z", description: null
    })).resolves.toEqual(success({
      id: "project-1", name: "Renamed", workspaceId: "workspace-1", description: null, status: "draft", updatedAt: "2026-12-20T12:00:01.000Z"
    }));
    await expect(application.transitionProject({
      authentication: authenticationInput, projectId: "project-1", status: "active", expectedUpdatedAt: "2026-12-20T12:00:00.000Z"
    })).resolves.toEqual(success({
      id: "project-1", name: "Renamed", workspaceId: "workspace-1", description: null, status: "active", updatedAt: "2026-12-20T12:00:01.000Z"
    }));
    expect(projectCommands.create).toHaveBeenCalledWith(actor, { workspaceId: "workspace-1", name: "Created" });
    expect(projectCommands.update).toHaveBeenCalledWith(actor, { projectId: "project-1", expectedUpdatedAt: "2026-12-20T12:00:00.000Z", description: null });
    expect(projectCommands.transition).toHaveBeenCalledWith(actor, { projectId: "project-1", status: "active", expectedUpdatedAt: "2026-12-20T12:00:00.000Z" });
    expect(authentication.authenticate).toHaveBeenCalledTimes(3);
  });


  it("loads project details only through the authenticated project access port", async () => {
    const actor: ActorContext = { actorId: "detail-reader", correlationId: "request-project-detail" };
    const authentication: AuthenticationPort = { authenticate: vi.fn(async () => success(actor)) };
    const detail = { id: "project-1", name: "Project", workspaceId: "workspace-1", description: "Persisted description", status: "active" as const, createdAt: "2026-12-20T10:00:00.000Z", updatedAt: "2026-12-20T12:00:00.000Z" };
    const projectAccess: ProjectAccessPort = {
      listAccessibleProjects: vi.fn(async () => success([])),
      getAccessibleProject: vi.fn(async () => success(detail))
    };
    const { persistence } = createPersistence();
    const application = await createApiApplication({ authentication, projectAccess, workspaceAccess: createWorkspaceAccess(), persistence });
    const authenticationInput = { credentials: { subject: actor.actorId }, context: { correlationId: actor.correlationId } };
    await expect(application.getProject({ authentication: authenticationInput, projectId: "project-1" })).resolves.toEqual(success(detail));
    expect(projectAccess.getAccessibleProject).toHaveBeenCalledWith(actor, "project-1");
    expect(authentication.authenticate).toHaveBeenCalledTimes(1);
  });

  it("continues Organization member pages with the exact composite keyset cursor", async () => {
    const authentication: AuthenticationPort = {
      authenticate: vi.fn(async () => success({ actorId: "member-1", correlationId: "org-directory-pages" }))
    };
    const firstId = "11111111-1111-4111-8111-111111111111";
    const secondId = "22222222-2222-4222-8222-222222222222";
    const firstCreatedAt = "2026-12-01 00:00:00+00";
    let memberPage = 0;
    const { persistence, sessionQuery } = createPersistence(statement => {
      if (statement.text.includes('SELECT "role"') && statement.text.includes('"organization_memberships"')) {
        return [{ role: "member" }];
      }
      if (statement.text.includes('FROM "organizations"')) {
        return [{ id: "org-1", name: "Acme", is_personal: false, updated_at: "2026-12-20 12:00:00+00" }];
      }
      if (statement.text.includes('SELECT "user_id", "role", "created_at"')) {
        memberPage += 1;
        if (memberPage === 1) return [
          { user_id: firstId, role: "member", created_at: firstCreatedAt },
          { user_id: secondId, role: "member", created_at: "2026-12-02 00:00:00+00" }
        ];
        return [{ user_id: secondId, role: "member", created_at: "2026-12-02 00:00:00+00" }];
      }
      return [];
    });
    const application = await createApiApplication({
      authentication, workspaceAccess: createWorkspaceAccess(), persistence
    });
    const authInput = {
      credentials: { accessToken: "verified" },
      context: { correlationId: "org-directory-pages" }
    };
    const first = await application.getOrganizationDirectory({
      authentication: authInput, organizationId: "org-1", limit: 1
    });
    expect(first).toMatchObject({
      ok: true,
      value: {
        members: [{ userId: firstId }],
        membersNextCursor: expect.stringMatching(/^[A-Za-z0-9_-]+$/)
      }
    });
    if (!first.ok) throw new Error("Expected first Organization directory page to succeed");
    const second = await application.getOrganizationDirectory({
      authentication: authInput,
      organizationId: "org-1",
      limit: 1,
      memberCursor: first.value.membersNextCursor ?? undefined
    });
    expect(second).toMatchObject({
      ok: true,
      value: { members: [{ userId: secondId }], membersNextCursor: null }
    });
    const memberQueries = sessionQuery.mock.calls.filter(([statement]) =>
      statement.text.includes('SELECT "user_id", "role", "created_at"')
    );
    expect(memberQueries).toHaveLength(2);
    expect(memberQueries[1]?.[0].values).toEqual(["org-1", firstCreatedAt, firstId, 2]);
  });

  it("returns provider-synchronized member profiles and verified email only to Organization administrators", async () => {
    const memberId = "33333333-3333-4333-8333-333333333333";
    const authInput = { credentials: { accessToken: "verified" }, context: { correlationId: "profile-directory" } };
    const createForRole = async (role: "owner" | "member") => {
      const authentication: AuthenticationPort = {
        authenticate: vi.fn(async () => success({ actorId: "actor-1", correlationId: "profile-directory" }))
      };
      const { persistence, sessionQuery } = createPersistence(statement => {
        if (statement.text.includes('SELECT "role"') && statement.text.includes('"organization_memberships"')) {
          return [{ role }];
        }
        if (statement.text.includes('FROM "organizations"')) {
          return [{ id: "org-1", name: "Acme", is_personal: false, updated_at: "2026-12-20 12:00:00+00" }];
        }
        if (statement.text.includes('SELECT "user_id", "role", "created_at"')) {
          return [{ user_id: memberId, role: "member", created_at: "2026-12-01 00:00:00+00" }];
        }
        if (statement.text.includes('FROM "organization_user_profiles"')) {
          return [{
            user_id: memberId,
            display_name: "Member Name",
            avatar_url: "https://cdn.example.com/member.png",
            ...(role === "owner" ? { email: "member@example.com" } : {})
          }];
        }
        return [];
      });
      const application = await createApiApplication({
        authentication, workspaceAccess: createWorkspaceAccess(), persistence
      });
      return {
        result: await application.getOrganizationDirectory({
          authentication: authInput, organizationId: "org-1", limit: 10
        }),
        sessionQuery
      };
    };

    const owner = await createForRole("owner");
    expect(owner.result).toMatchObject({
      ok: true,
      value: {
        members: [{
          userId: memberId,
          displayName: "Member Name",
          avatarUrl: "https://cdn.example.com/member.png",
          email: "member@example.com"
        }]
      }
    });
    const ownerProfileQuery = owner.sessionQuery.mock.calls.find(([statement]) =>
      statement.text.includes('FROM "organization_user_profiles"')
    )?.[0].text ?? "";
    expect(ownerProfileQuery).toContain('CASE WHEN "email_verified"');

    const member = await createForRole("member");
    expect(member.result).toMatchObject({
      ok: true,
      value: {
        members: [{
          userId: memberId,
          displayName: "Member Name",
          avatarUrl: "https://cdn.example.com/member.png"
        }]
      }
    });
    if (member.result.ok) expect(member.result.value.members[0]).not.toHaveProperty("email");
    const memberProfileQuery = member.sessionQuery.mock.calls.find(([statement]) =>
      statement.text.includes('FROM "organization_user_profiles"')
    )?.[0].text ?? "";
    expect(memberProfileQuery).not.toContain('"email"');
  });

});
