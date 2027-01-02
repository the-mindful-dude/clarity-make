import { randomUUID } from "node:crypto";
import { ACTOR_CONTEXT_ESTABLISHED_EVENT, failure } from "@repo/core/client";
import type { ActorContextEstablishedEvent, PersistencePort, Result } from "@repo/core/client";
import { createModuleRuntime, createPostgresEventOutboxTransactionAdapter, createPostgresInvitationDeliveryIntentRepository } from "@repo/core/server";
import type { SecretEncryptionPort } from "@repo/core/client";
import { createAuthenticationModule } from "@repo/authentication/server";
import type { AuthenticationInput, AuthenticationPort } from "@repo/authentication/client";
import { authenticationPort } from "@repo/authentication/client";
import { createPostgresProjectAccessAdapter, createPostgresProjectCommandAdapter, createPostgresProjectGitHubSyncAdapter, createPostgresProjectGitHubInstallationLifecycleAdapter, createPostgresProjectGitHubInstallationRegistrationAdapter, createProjectsModule } from "@repo/projects/server";
import {
  createOrganizationModule,
  createPostgresOrganizationAccessAdapter,
  createPostgresOrganizationInvitationRepository,
  createPostgresOrganizationMembershipRepository
} from "@repo/organization/server";
import type {
  OrganizationInvitationReceipt,
  OrganizationInvitationRole,
  OrganizationRole
} from "@repo/organization/client";
import {
  organizationAccessPort as organizationAccessToken,
  organizationAuthorizationPort,
  organizationInvitationPort,
  organizationMembershipPort,
  ORGANIZATION_METADATA_UPDATED_EVENT,
  ORGANIZATION_CREATED_EVENT,
  ORGANIZATION_DELETED_EVENT
} from "@repo/organization/client";
import {
  createWorkspaceModule,
  createPostgresWorkspaceInvitationRepository,
  createPostgresWorkspaceMembershipRepository
} from "@repo/workspace/server";
import type { ProjectAccessPort, ProjectCommandPort, ProjectDetail, ProjectLifecycleStatus, ProjectMutationResult, ProjectSummary, ProjectGitHubBinding, ProjectGitHubConflict, ProjectGitHubSyncPort, VerifiedGitHubInstallationEvent, GitHubInstallationLifecycleResult, ProjectGitHubInstallationLifecyclePort, VerifiedGitHubInstallationRegistration, ProjectGitHubInstallationRegistrationPort } from "@repo/projects/server";
import { projectAccessPort, projectCommandPort, projectGitHubSyncPort } from "@repo/projects/client";
import type {
  WorkspaceAccessPort,
  WorkspaceInvitationReceipt,
  WorkspaceRole
} from "@repo/workspace/client";
import {
  workspaceAccessPort,
  workspaceInvitationPort,
  workspaceMembershipPort
} from "@repo/workspace/client";


export interface OrganizationSummary {
  readonly id: string;
  readonly name: string;
  readonly isPersonal: boolean;
  readonly role: OrganizationRole;
  /** Exact persisted PostgreSQL timestamp token used for optimistic concurrency. */
  readonly updatedAt: string;
}
export interface OrganizationListPage {
  readonly organizations: readonly OrganizationSummary[];
  readonly nextCursor: string | null;
}
export interface OrganizationListPageOperation extends AuthenticationInput {
  readonly limit?: number;
  readonly cursor?: string;
  /** Literal case-insensitive substring of Organization name. */
  readonly search?: string;
}
export interface OrganizationMemberSummary {
  readonly userId: string;
  readonly role: OrganizationRole;
  readonly joinedAt: string;
  /** Provider-synchronized profile fields; absent when the user has not supplied them. */
  readonly displayName?: string;
  readonly avatarUrl?: string;
  /** Returned only to Organization Owners/Admins, and only after provider email verification. */
  readonly email?: string;
}
export interface OrganizationInvitationSummary {
  readonly id: string;
  readonly email: string;
  readonly role: OrganizationInvitationRole;
  readonly createdAt: string;
  readonly expiresAt: string;
}
export interface OrganizationDirectory {
  readonly organization: OrganizationSummary;
  readonly members: readonly OrganizationMemberSummary[];
  readonly membersNextCursor: string | null;
  /** Pending invitations are visible only to Organization Owners and Admins. */
  readonly pendingInvitations: readonly OrganizationInvitationSummary[];
  readonly invitationsNextCursor: string | null;
}
export interface GetOrganizationDirectoryOperation {
  readonly authentication: AuthenticationInput;
  readonly organizationId: string;
  /** Bounded page size shared by the member and invitation collections. */
  readonly limit?: number;
  readonly memberCursor?: string;
  readonly invitationCursor?: string;
  /** Case-insensitive literal substring of display name (and verified email for Owners/Admins). */
  readonly memberSearch?: string;
  readonly memberRole?: OrganizationRole;
  /** Case-insensitive literal substring of pending invitation email; Owners/Admins only. */
  readonly invitationSearch?: string;
  readonly invitationRole?: OrganizationInvitationRole;
}

interface OrganizationDirectoryCursor {
  readonly createdAt: string;
  readonly id: string;
  /** Stable normalized filter identity; absent only on legacy unfiltered cursors. */
  readonly filter?: string;
}

const DIRECTORY_CURSOR_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function decodeOrganizationDirectoryCursor(value: string | undefined): OrganizationDirectoryCursor | null | false {
  if (value === undefined) return null;
  if (value.length > 512 || !/^[A-Za-z0-9_-]+$/.test(value)) return false;
  try {
    const decoded: unknown = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    if (!decoded || typeof decoded !== "object") return false;
    const candidate = decoded as Record<string, unknown>;
    if (typeof candidate.createdAt !== "string" || !Number.isFinite(Date.parse(candidate.createdAt)) ||
      typeof candidate.id !== "string" || !DIRECTORY_CURSOR_ID_PATTERN.test(candidate.id) ||
      (candidate.filter !== undefined && (typeof candidate.filter !== "string" || candidate.filter.length > 512))) return false;
    return {
      createdAt: candidate.createdAt,
      id: candidate.id,
      ...(typeof candidate.filter === "string" ? { filter: candidate.filter } : {})
    };
  } catch { return false; }
}

interface OrganizationListCursor { readonly id: string; readonly search: string | null; }

function decodeOrganizationListCursor(value: string | undefined): OrganizationListCursor | null | false {
  if (value === undefined) return null;
  if (value.length > 512 || !/^[A-Za-z0-9_-]+$/.test(value)) return false;
  try {
    const decoded: unknown = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    if (!decoded || typeof decoded !== "object") return false;
    const candidate = decoded as Record<string, unknown>;
    if (typeof candidate.id !== "string" || !DIRECTORY_CURSOR_ID_PATTERN.test(candidate.id)) return false;
    // Cursors issued before search was introduced remain valid only for an unfiltered page.
    const search = candidate.search === undefined ? null : candidate.search;
    return search === null || (typeof search === "string" && search.length > 0 && search.length <= 255)
      ? { id: candidate.id, search } : false;
  } catch { return false; }
}

function encodeOrganizationListCursor(id: string, search: string | null): string {
  return Buffer.from(JSON.stringify({ id, search })).toString("base64url");
}

function encodeOrganizationDirectoryCursor(cursor: OrganizationDirectoryCursor): string {
  return Buffer.from(JSON.stringify(cursor)).toString("base64url");
}

function organizationDirectoryFilter(search: string | undefined, role: string | undefined): string | undefined {
  return search === undefined && role === undefined
    ? undefined
    : JSON.stringify({ search: search ?? null, role: role ?? null });
}

export interface CreateOrganizationOperation {
  readonly authentication: AuthenticationInput;
  readonly name: string;
}
export interface DeleteOrganizationOperation {
  readonly authentication: AuthenticationInput;
  readonly organizationId: string;
}
export interface UpdateOrganizationMetadataOperation {
  readonly authentication: AuthenticationInput;
  readonly organizationId: string;
  readonly name: string;
  readonly expectedUpdatedAt: string;
}

export interface OrganizationMembershipOperation {
  readonly authentication: AuthenticationInput;
  readonly organizationId: string;
  readonly userId: string;
}
export interface ChangeOrganizationMemberRoleOperation extends OrganizationMembershipOperation {
  readonly currentRole: OrganizationRole;
  readonly nextRole: OrganizationRole;
}
export interface RemoveOrganizationMemberOperation extends OrganizationMembershipOperation {
  readonly targetRole: OrganizationRole;
}
export interface TransferOrganizationOwnershipOperation {
  readonly authentication: AuthenticationInput;
  readonly organizationId: string;
  readonly nextOwnerId: string;
}
export interface CreateOrganizationInvitationOperation {
  readonly authentication: AuthenticationInput;
  readonly organizationId: string;
  readonly email: string;
  readonly role: OrganizationInvitationRole;
}
export interface RevokeOrganizationInvitationOperation {
  readonly authentication: AuthenticationInput;
  readonly organizationId: string;
  readonly invitationId: string;
}
export interface AcceptOrganizationInvitationOperation {
  readonly authentication: AuthenticationInput;
  readonly token: string;
}

export interface WorkspaceMembershipOperation {
  readonly authentication: AuthenticationInput;
  readonly workspaceId: string;
  readonly organizationId: string;
  readonly userId: string;
}
export interface ChangeWorkspaceMemberRoleOperation extends WorkspaceMembershipOperation {
  readonly currentRole: WorkspaceRole;
  readonly nextRole: WorkspaceRole;
}
export interface RemoveWorkspaceMemberOperation extends WorkspaceMembershipOperation {
  readonly targetRole: WorkspaceRole;
}
export interface CreateWorkspaceInvitationOperation {
  readonly authentication: AuthenticationInput;
  readonly workspaceId: string;
  readonly organizationId: string;
  readonly email: string;
  readonly role: WorkspaceRole;
}
export interface RevokeWorkspaceInvitationOperation {
  readonly authentication: AuthenticationInput;
  readonly workspaceId: string;
  readonly invitationId: string;
}
export interface AcceptWorkspaceInvitationOperation {
  readonly authentication: AuthenticationInput;
  readonly token: string;
}

export interface GetProjectOperation { readonly authentication: AuthenticationInput; readonly projectId: string; }
export interface GetProjectGitHubBindingOperation { readonly authentication: AuthenticationInput; readonly projectId: string; }
export interface ConnectProjectGitHubRepositoryOperation {
  readonly authentication: AuthenticationInput;
  readonly projectId: string;
  readonly installationId: string;
  readonly repositoryId: string;
  readonly repositoryFullName: string;
  readonly repositoryUrl: string;
  readonly defaultBranch: string;
  readonly branch: string;
  readonly assemblyPath: string;
  readonly remoteHeadSha: string;
}
export interface UpdateProjectGitHubRepositoryConfigurationOperation {
  readonly authentication: AuthenticationInput;
  readonly projectId: string;
  readonly expectedSyncRevision: number;
  readonly branch: string;
  readonly assemblyPath: string;
  readonly defaultBranch: string;
  readonly remoteHeadSha: string;
}
export interface DisconnectProjectGitHubRepositoryOperation { readonly authentication: AuthenticationInput; readonly projectId: string; }

export interface CreateProjectOperation {
  readonly authentication: AuthenticationInput;
  readonly workspaceId: string;
  readonly name: string;
  readonly description?: string | null;
}
export interface UpdateProjectOperation {
  readonly authentication: AuthenticationInput;
  readonly projectId: string;
  readonly expectedUpdatedAt: string;
  readonly name?: string;
  readonly description?: string | null;
}
export interface TransitionProjectOperation {
  readonly authentication: AuthenticationInput;
  readonly projectId: string;
  readonly status: ProjectLifecycleStatus;
  readonly expectedUpdatedAt: string;
}

export interface CreateApiApplicationOptions {
  readonly authentication: AuthenticationPort;
  readonly projectAccess?: ProjectAccessPort;
  readonly projectCommands?: ProjectCommandPort;
  readonly projectGitHubSync?: ProjectGitHubSyncPort;
  readonly projectGitHubInstallationLifecycle?: ProjectGitHubInstallationLifecyclePort;
  readonly projectGitHubInstallationRegistration?: ProjectGitHubInstallationRegistrationPort;
  readonly workspaceAccess: WorkspaceAccessPort;
  readonly persistence: PersistencePort;
  /** When configured, invitation tokens are encrypted into durable delivery intents and omitted from API receipts. */
  readonly invitationDeliveryEncryption?: SecretEncryptionPort;
  readonly onActorContextEstablished?: (event: ActorContextEstablishedEvent) => void | Promise<void>;
}

export interface ApiApplication {
  listOrganizations(input: AuthenticationInput): Promise<Result<readonly OrganizationSummary[]>>;
  listOrganizationsPage(input: OrganizationListPageOperation): Promise<Result<OrganizationListPage>>;
  createOrganization(input: CreateOrganizationOperation): Promise<Result<OrganizationSummary>>;
  deleteOrganization(input: DeleteOrganizationOperation): Promise<Result<void>>;
  getOrganizationDirectory(input: GetOrganizationDirectoryOperation): Promise<Result<OrganizationDirectory>>;
  updateOrganizationMetadata(input: UpdateOrganizationMetadataOperation): Promise<Result<{ readonly id: string; readonly name: string; readonly updatedAt: string }>>;
  authenticateAndListProjects(input: AuthenticationInput): Promise<Result<readonly ProjectSummary[]>>;
  getProject(input: GetProjectOperation): Promise<Result<ProjectDetail>>;
  getAuthenticatedActor(input: AuthenticationInput): Promise<Result<{ readonly actorId: string }>>;
  getProjectGitHubBinding(input: GetProjectGitHubBindingOperation): Promise<Result<ProjectGitHubBinding | null>>;
  beginProjectGitHubSync(input: AuthenticationInput & { readonly projectId: string; readonly expectedSyncRevision: number; readonly projectRevision: number; readonly expectedHeadSha: string | null; readonly startedAt: string }): Promise<Result<ProjectGitHubBinding>>;
  completeProjectGitHubSync(input: AuthenticationInput & { readonly projectId: string; readonly expectedSyncRevision: number; readonly projectRevision: number; readonly commitSha: string; readonly committedAt: string }): Promise<Result<ProjectGitHubBinding>>;
  recordProjectGitHubConflict(input: AuthenticationInput & { readonly projectId: string; readonly expectedSyncRevision: number; readonly conflict: ProjectGitHubConflict }): Promise<Result<ProjectGitHubBinding>>;
  recordProjectGitHubFailure(input: AuthenticationInput & { readonly projectId: string; readonly expectedSyncRevision: number; readonly errorCode: string }): Promise<Result<ProjectGitHubBinding>>;
  connectProjectGitHubRepository(input: ConnectProjectGitHubRepositoryOperation): Promise<Result<ProjectGitHubBinding>>;
  updateProjectGitHubRepositoryConfiguration(input: UpdateProjectGitHubRepositoryConfigurationOperation): Promise<Result<ProjectGitHubBinding>>;
  disconnectProjectGitHubRepository(input: DisconnectProjectGitHubRepositoryOperation): Promise<Result<void>>;
  /** Invoke only from a webhook handler that has verified the raw-body HMAC signature. */
  applyVerifiedGitHubInstallationEvent(event: VerifiedGitHubInstallationEvent): Promise<Result<GitHubInstallationLifecycleResult>>;
  registerVerifiedGitHubInstallation(input: { readonly authentication: AuthenticationInput; readonly installation: VerifiedGitHubInstallationRegistration }): Promise<Result<{ readonly organizationId: string; readonly installationId: string; readonly accountLogin: string; readonly status: "active"; readonly providerUpdatedAt: string }>>;
  createProject(input: CreateProjectOperation): Promise<Result<ProjectMutationResult>>;
  updateProject(input: UpdateProjectOperation): Promise<Result<ProjectMutationResult>>;
  transitionProject(input: TransitionProjectOperation): Promise<Result<ProjectMutationResult>>;
  changeOrganizationMemberRole(input: ChangeOrganizationMemberRoleOperation): Promise<Result<void>>;
  removeOrganizationMember(input: RemoveOrganizationMemberOperation): Promise<Result<void>>;
  transferOrganizationOwnership(input: TransferOrganizationOwnershipOperation): Promise<Result<void>>;
  createOrganizationInvitation(input: CreateOrganizationInvitationOperation): Promise<Result<OrganizationInvitationReceipt>>;
  revokeOrganizationInvitation(input: RevokeOrganizationInvitationOperation): Promise<Result<void>>;
  acceptOrganizationInvitation(input: AcceptOrganizationInvitationOperation): Promise<Result<{
    readonly organizationId: string;
    readonly role: OrganizationInvitationRole;
  }>>;
  changeWorkspaceMemberRole(input: ChangeWorkspaceMemberRoleOperation): Promise<Result<void>>;
  removeWorkspaceMember(input: RemoveWorkspaceMemberOperation): Promise<Result<void>>;
  createWorkspaceInvitation(input: CreateWorkspaceInvitationOperation): Promise<Result<WorkspaceInvitationReceipt>>;
  revokeWorkspaceInvitation(input: RevokeWorkspaceInvitationOperation): Promise<Result<void>>;
  acceptWorkspaceInvitation(input: AcceptWorkspaceInvitationOperation): Promise<Result<{
    readonly workspaceId: string;
    readonly organizationId: string;
    readonly role: WorkspaceRole;
  }>>;
}

const ORGANIZATION_ACCESS_DENIED = {
  code: "ORGANIZATION_ACCESS_DENIED",
  message: "The authenticated actor is not a member of this Organization.",
  retryable: false
} as const;
const WORKSPACE_ACCESS_DENIED = {
  code: "WORKSPACE_ACCESS_DENIED",
  message: "The authenticated actor has no persisted access to this Workspace.",
  retryable: false
} as const;
const VERIFIED_EMAIL_REQUIRED = {
  code: "AUTH_VERIFIED_EMAIL_REQUIRED",
  message: "A provider-verified email address is required to accept this invitation.",
  retryable: false
} as const;

export async function createApiApplication(options: CreateApiApplicationOptions): Promise<ApiApplication> {
  const runtime = createModuleRuntime();
  const projectsOptions = {
    projectAccess: options.projectAccess ?? createPostgresProjectAccessAdapter(options.persistence),
    projectCommands: options.projectCommands ?? createPostgresProjectCommandAdapter(options.persistence),
    projectGitHubSync: options.projectGitHubSync ?? createPostgresProjectGitHubSyncAdapter(options.persistence),
    projectGitHubInstallationLifecycle: options.projectGitHubInstallationLifecycle ?? createPostgresProjectGitHubInstallationLifecycleAdapter(options.persistence),
    projectGitHubInstallationRegistration: options.projectGitHubInstallationRegistration ?? createPostgresProjectGitHubInstallationRegistrationAdapter(options.persistence),
    ...(options.onActorContextEstablished
      ? { onActorContextEstablished: options.onActorContextEstablished }
      : {})
  };
  const organizationAccessAdapter = createPostgresOrganizationAccessAdapter(options.persistence);
  const invitationDeliveryIntents = createPostgresInvitationDeliveryIntentRepository(options.persistence);
  const organizationMemberships = createPostgresOrganizationMembershipRepository(
    options.persistence,
    createPostgresEventOutboxTransactionAdapter
  );
  const organizationInvitations = createPostgresOrganizationInvitationRepository(
    options.persistence,
    createPostgresEventOutboxTransactionAdapter,
    invitationDeliveryIntents
  );
  const workspaceMemberships = createPostgresWorkspaceMembershipRepository(
    options.persistence,
    createPostgresEventOutboxTransactionAdapter
  );
  const workspaceInvitations = createPostgresWorkspaceInvitationRepository(
    options.persistence,
    createPostgresEventOutboxTransactionAdapter,
    invitationDeliveryIntents
  );

  await runtime.modules.registerAll(
    [
      createAuthenticationModule(options.authentication),
      createOrganizationModule({
        access: organizationAccessAdapter,
        memberships: organizationMemberships,
        invitations: organizationInvitations,
        ...(options.invitationDeliveryEncryption ? { deliveryEncryption: options.invitationDeliveryEncryption } : {})
      }),
      createWorkspaceModule({
        access: options.workspaceAccess,
        memberships: workspaceMemberships,
        invitations: workspaceInvitations,
        ...(options.invitationDeliveryEncryption ? { deliveryEncryption: options.invitationDeliveryEncryption } : {})
      }),
      createProjectsModule(projectsOptions)
    ],
    { ports: runtime.ports, events: runtime.events }
  );

  const authentication = runtime.ports.resolve(authenticationPort);
  const projects = runtime.ports.resolve(projectAccessPort);
  const projectCommands = runtime.ports.resolve(projectCommandPort);
  const projectGitHubSync = runtime.ports.resolve(projectGitHubSyncPort);
  const projectGitHubInstallationLifecycle = projectsOptions.projectGitHubInstallationLifecycle;
  const projectGitHubInstallationRegistration = projectsOptions.projectGitHubInstallationRegistration;
  const workspaceAccess = runtime.ports.resolve(workspaceAccessPort);
  const organizationAccess = runtime.ports.resolve(organizationAccessToken);
  const organizationAuthorization = runtime.ports.resolve(organizationAuthorizationPort);
  const organizationMembershipService = runtime.ports.resolve(organizationMembershipPort);
  const organizationInvitationService = runtime.ports.resolve(organizationInvitationPort);
  const workspaceMembershipService = runtime.ports.resolve(workspaceMembershipPort);
  const workspaceInvitationService = runtime.ports.resolve(workspaceInvitationPort);

  async function resolveOrganizationActor(input: {
    readonly authentication: AuthenticationInput;
    readonly organizationId: string;
  }) {
    const authenticated = await authentication.authenticate(input.authentication);
    if (!authenticated.ok) return authenticated;
    const access = await organizationAccess.getAuthorizationContext({
      organizationId: input.organizationId,
      actorId: authenticated.value.actorId
    });
    if (!access.ok) return access;
    if (!access.value) return failure(ORGANIZATION_ACCESS_DENIED);
    return { ok: true as const, value: access.value };
  }

  async function resolveWorkspaceActor(input: {
    readonly authentication: AuthenticationInput;
    readonly workspaceId: string;
  }) {
    const authenticated = await authentication.authenticate(input.authentication);
    if (!authenticated.ok) return authenticated;
    const access = await workspaceAccess.getWorkspaceAuthorizationContext({
      workspaceId: input.workspaceId,
      actorId: authenticated.value.actorId
    });
    if (!access.ok) return access;
    if (!access.value) return failure(WORKSPACE_ACCESS_DENIED);
    return { ok: true as const, value: { actorId: authenticated.value.actorId, context: access.value } };
  }

  return {
    async createOrganization(input) {
      const name = typeof input.name === "string" ? input.name.trim() : "";
      if (name.length === 0 || name.length > 255) return failure({ code: "INVALID_ORGANIZATION_NAME", message: "An Organization name between 1 and 255 characters is required.", retryable: false });
      const authenticated = await authentication.authenticate(input.authentication);
      if (!authenticated.ok) return authenticated;
      const actorId = authenticated.value.actorId;
      const transaction = await options.persistence.transaction(async session => {
        const inserted = await session.query<{ id: string; name: string; is_personal: boolean; updated_at: string }>({
          text: `INSERT INTO "organizations" ("name", "created_by", "is_personal")
            VALUES ($1, $2, false)
            RETURNING "id", "name", "is_personal",
              to_char("updated_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "updated_at"`,
          values: [name, actorId]
        });
        const organization = inserted[0];
        if (!organization || typeof organization.id !== "string" || organization.name !== name || organization.is_personal !== false) throw new Error("ORGANIZATION_CREATE_ROW_INVALID");
        if (typeof organization.updated_at !== "string" || !Number.isFinite(Date.parse(organization.updated_at))) {
          throw new Error("ORGANIZATION_CREATE_TIMESTAMP_INVALID");
        }
        const owner = await session.query<{ user_id: string }>({
          text: `INSERT INTO "organization_memberships" ("organization_id", "user_id", "role") VALUES ($1, $2, 'owner') RETURNING "user_id"`,
          values: [organization.id, actorId]
        });
        if (owner.length !== 1 || owner[0]?.user_id !== actorId) throw new Error("ORGANIZATION_OWNER_MEMBERSHIP_CREATE_FAILED");
        const audit = await createPostgresEventOutboxTransactionAdapter(session).enqueue({
          id: randomUUID(), type: ORGANIZATION_CREATED_EVENT, version: 1, occurredAt: organization.updated_at,
          correlationId: input.authentication.context.correlationId, payload: { organizationId: organization.id, name, createdBy: actorId }
        });
        if (!audit.ok) throw new Error(audit.error.code);
        return { id: organization.id, name, isPersonal: false, role: "owner" as const, updatedAt: organization.updated_at };
      });
      if (!transaction.ok) return failure({ code: "ORGANIZATION_PERSISTENCE_UNAVAILABLE", message: "The Organization could not be created.", retryable: transaction.error.retryable });
      return { ok: true as const, value: transaction.value };
    },

    async deleteOrganization(input) {
      const resolved = await resolveOrganizationActor(input);
      if (!resolved.ok) return resolved;
      if (!organizationAuthorization.authorize({ context: resolved.value, action: "delete-organization" })) return failure({ code: "ORGANIZATION_FORBIDDEN", message: "Only the current Organization Owner can delete this Organization.", retryable: false });
      const transaction = await options.persistence.transaction(async session => {
        const organizations = await session.query<{ id: string; name: string; is_personal: boolean }>({
          text: `SELECT "id", "name", "is_personal" FROM "organizations" WHERE "id" = $1 FOR UPDATE`,
          values: [input.organizationId]
        });
        const organization = organizations[0];
        if (!organization) return { kind: "not-found" as const };
        if (organization.is_personal) return { kind: "personal" as const };
        const owner = await session.query<{ user_id: string }>({
          text: `SELECT "user_id" FROM "organization_memberships" WHERE "organization_id" = $1 AND "user_id" = $2 AND "role" = 'owner' FOR UPDATE`,
          values: [input.organizationId, resolved.value.actorId]
        });
        if (owner.length !== 1) return { kind: "forbidden" as const };
        // Parent-row FOR UPDATE conflicts with the FK key-share lock from concurrent Workspace creation.
        const workspaces = await session.query<{ id: string }>({
          text: `SELECT "id" FROM "workspaces" WHERE "organization_id" = $1 LIMIT 1`,
          values: [input.organizationId]
        });
        if (workspaces.length > 0) return { kind: "has-workspaces" as const };
        // Delivery intents deliberately have no FK to invitation rows: they are
        // leased by independent workers. Cancel and erase each encrypted payload
        // inside this transaction before deleting the invitation dependencies.
        if (invitationDeliveryIntents.cancelForTenant) {
          // Tenant-scoped cancellation avoids loading every invitation ID into
          // application memory or sending an unbounded UUID array to PostgreSQL.
          const cancelled = await invitationDeliveryIntents.cancelForTenant(session, {
            resourceType: "organization",
            tenantId: input.organizationId
          });
          if (!cancelled.ok) throw new Error(cancelled.error.code);
        } else {
          // Preserve compatibility with custom repositories that implement the
          // original per-resource contract but not the optimized tenant scope.
          const invitations = await session.query<{ id: string }>({
            text: `SELECT "id" FROM "organization_invitations" WHERE "organization_id" = $1`,
            values: [input.organizationId]
          });
          if (invitationDeliveryIntents.cancelMany && invitations.length > 0) {
            const cancelled = await invitationDeliveryIntents.cancelMany(session, {
              resourceType: "organization",
              resourceIds: invitations.map(invitation => invitation.id)
            });
            if (!cancelled.ok) throw new Error(cancelled.error.code);
          } else {
            for (const invitation of invitations) {
              const cancelled = await invitationDeliveryIntents.cancel(session, {
                resourceType: "organization",
                resourceId: invitation.id
              });
              if (!cancelled.ok) throw new Error(cancelled.error.code);
            }
          }
        }
        // Invitation rows restrict deletion of their inviter membership. Remove
        // invitations first, then memberships, before deleting the parent row.
        await session.query({
          text: `DELETE FROM "organization_invitations" WHERE "organization_id" = $1`,
          values: [input.organizationId]
        });
        await session.query({
          text: `DELETE FROM "organization_memberships" WHERE "organization_id" = $1`,
          values: [input.organizationId]
        });
        const deleted = await session.query<{ id: string }>({
          text: `DELETE FROM "organizations" WHERE "id" = $1 AND "is_personal" = false RETURNING "id"`,
          values: [input.organizationId]
        });
        if (deleted.length !== 1) throw new Error("ORGANIZATION_DELETE_ROW_INVALID");
        const audit = await createPostgresEventOutboxTransactionAdapter(session).enqueue({
          id: randomUUID(), type: ORGANIZATION_DELETED_EVENT, version: 1, occurredAt: new Date().toISOString(),
          correlationId: input.authentication.context.correlationId, payload: { organizationId: input.organizationId, name: organization.name, deletedBy: resolved.value.actorId }
        });
        if (!audit.ok) throw new Error(audit.error.code);
        return { kind: "deleted" as const };
      });
      if (!transaction.ok) return failure({ code: "ORGANIZATION_PERSISTENCE_UNAVAILABLE", message: "The Organization could not be deleted.", retryable: transaction.error.retryable });
      switch (transaction.value.kind) {
        case "deleted": return { ok: true as const, value: undefined };
        case "not-found": return failure({ code: "ORGANIZATION_NOT_FOUND", message: "The requested Organization could not be found.", retryable: false });
        case "personal": return failure({ code: "ORGANIZATION_PERSONAL_DELETE_FORBIDDEN", message: "A Personal Organization cannot be deleted.", retryable: false });
        case "has-workspaces": return failure({ code: "ORGANIZATION_HAS_WORKSPACES", message: "Move or delete every Workspace before deleting this Organization.", retryable: false });
        case "forbidden": return failure({ code: "ORGANIZATION_FORBIDDEN", message: "The authenticated actor is no longer the Organization Owner.", retryable: false });
      }
    },
    async listOrganizationsPage(input) {
      const limit = input.limit ?? 50;
      const cursor = decodeOrganizationListCursor(input.cursor);
      const search = input.search?.trim();
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100 || cursor === false ||
        (cursor !== null && cursor.search !== (search ?? null)) ||
        (search !== undefined && (search.length === 0 || search.length > 255))) {
        return failure({ code: "INVALID_ORGANIZATION_LIST_PAGE", message: "Organization discovery pages require a limit from 1 to 100, a valid opaque cursor, and a search term of at most 255 characters.", retryable: false });
      }
      const authenticated = await authentication.authenticate(input);
      if (!authenticated.ok) return authenticated;
      const result = await options.persistence.query<{ id: string; name: string; is_personal: boolean; role: string; updated_at: string }>({
        text: `SELECT "organizations"."id", "organizations"."name", "organizations"."is_personal", "organization_memberships"."role", to_char("organizations"."updated_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "updated_at"
          FROM "organization_memberships"
          INNER JOIN "organizations" ON "organizations"."id" = "organization_memberships"."organization_id"
          WHERE "organization_memberships"."user_id" = $1
            AND ($2::uuid IS NULL OR "organizations"."id" > $2::uuid)
            AND ($4::text IS NULL OR strpos(lower("organizations"."name"), lower($4)) > 0)
          ORDER BY "organizations"."id" ASC LIMIT $3`,
        values: [authenticated.value.actorId, cursor?.id ?? null, limit + 1, search ?? null]
      });
      if (!result.ok) return result;
      const hasMore = result.value.length > limit;
      const rows = result.value.slice(0, limit);
      const organizations: OrganizationSummary[] = [];
      for (const row of rows) {
        if (typeof row.id !== "string" || !DIRECTORY_CURSOR_ID_PATTERN.test(row.id) || typeof row.name !== "string" ||
          typeof row.is_personal !== "boolean" || typeof row.updated_at !== "string" || !Number.isFinite(Date.parse(row.updated_at)) ||
          (row.role !== "owner" && row.role !== "admin" && row.role !== "member")) {
          return failure({ code: "ORGANIZATION_DIRECTORY_ROW_INVALID", message: "An Organization membership record could not be decoded.", retryable: false });
        }
        organizations.push({ id: row.id, name: row.name, isPersonal: row.is_personal, role: row.role, updatedAt: row.updated_at });
      }
      const last = rows.at(-1);
      return { ok: true as const, value: { organizations, nextCursor: hasMore && last ? encodeOrganizationListCursor(last.id, search ?? null) : null } };
    },

    async listOrganizations(input) {
      const authenticated = await authentication.authenticate(input);
      if (!authenticated.ok) return authenticated;
      const result = await options.persistence.query<{
        id: string; name: string; is_personal: boolean; role: string; updated_at: string;
      }>({
        text: `SELECT "organizations"."id", "organizations"."name",
            "organizations"."is_personal", "organization_memberships"."role",
            to_char("organizations"."updated_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "updated_at"
          FROM "organization_memberships"
          INNER JOIN "organizations"
            ON "organizations"."id" = "organization_memberships"."organization_id"
          WHERE "organization_memberships"."user_id" = $1
          ORDER BY "organizations"."is_personal" DESC, "organizations"."name" ASC, "organizations"."id" ASC`,
        values: [authenticated.value.actorId]
      });
      if (!result.ok) return result;
      const organizations: OrganizationSummary[] = [];
      for (const row of result.value) {
        if (typeof row.id !== "string" || typeof row.name !== "string" ||
          typeof row.is_personal !== "boolean" || typeof row.updated_at !== "string" ||
          !Number.isFinite(Date.parse(row.updated_at)) ||
          (row.role !== "owner" && row.role !== "admin" && row.role !== "member")) {
          return failure({
            code: "ORGANIZATION_DIRECTORY_ROW_INVALID",
            message: "An Organization membership record could not be decoded.",
            retryable: false
          });
        }
        organizations.push({ id: row.id, name: row.name, isPersonal: row.is_personal, role: row.role, updatedAt: row.updated_at });
      }
      return { ok: true as const, value: organizations };
    },

    async getOrganizationDirectory(input) {
      // Validate opaque continuation state before authenticating or touching tenant data.
      // A cursor is meaningful only for the exact normalized filters that produced it.
      const limit = input.limit ?? 50;
      const memberCursor = decodeOrganizationDirectoryCursor(input.memberCursor);
      const invitationCursor = decodeOrganizationDirectoryCursor(input.invitationCursor);
      const memberSearch = input.memberSearch === undefined ? undefined
        : typeof input.memberSearch === "string" ? input.memberSearch.trim().toLocaleLowerCase("en-US") : "";
      const invitationSearch = input.invitationSearch === undefined ? undefined
        : typeof input.invitationSearch === "string" ? input.invitationSearch.trim().toLocaleLowerCase("en-US") : "";
      const validMemberRole = input.memberRole === undefined ||
        input.memberRole === "owner" || input.memberRole === "admin" || input.memberRole === "member";
      const validInvitationRole = input.invitationRole === undefined ||
        input.invitationRole === "admin" || input.invitationRole === "member";
      const memberFilter = organizationDirectoryFilter(memberSearch, input.memberRole);
      const invitationFilter = organizationDirectoryFilter(invitationSearch, input.invitationRole);
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100 ||
        memberCursor === false || invitationCursor === false ||
        (memberCursor !== null && memberCursor.filter !== memberFilter) ||
        (invitationCursor !== null && invitationCursor.filter !== invitationFilter) ||
        (memberSearch !== undefined && (memberSearch.length < 1 || memberSearch.length > 320)) ||
        (invitationSearch !== undefined && (invitationSearch.length < 1 || invitationSearch.length > 320)) ||
        !validMemberRole || !validInvitationRole) {
        return failure({
          code: "INVALID_ORGANIZATION_DIRECTORY_PAGE",
          message: "Directory pages require a limit from 1 to 100, valid cursors, bounded non-empty search terms, and valid role filters.",
          retryable: false
        });
      }
      const resolved = await resolveOrganizationActor(input);
      if (!resolved.ok) return resolved;
      if (!resolved.value.role) return failure(ORGANIZATION_ACCESS_DENIED);
      const transaction = await options.persistence.transaction(async session => {
        const organizationResult = await session.query<{
          id: string; name: string; is_personal: boolean; updated_at: string;
        }>({
          text: `SELECT "id", "name", "is_personal", to_char("updated_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "updated_at"
            FROM "organizations" WHERE "id" = $1 FOR KEY SHARE`,
          values: [input.organizationId]
        });
        const organization = organizationResult[0];
        if (!organization || typeof organization.id !== "string" ||
          typeof organization.name !== "string" || typeof organization.is_personal !== "boolean" ||
          typeof organization.updated_at !== "string" || !Number.isFinite(Date.parse(organization.updated_at))) {
          return failure({ code: "ORGANIZATION_NOT_FOUND", message: "The requested Organization could not be found.", retryable: false });
        }
        const actorMembership = await session.query<{ role: string }>({
          text: `SELECT "role" FROM "organization_memberships"
            WHERE "organization_id" = $1 AND "user_id" = $2
            FOR SHARE`,
          values: [input.organizationId, resolved.value.actorId]
        });
        if (actorMembership[0]?.role !== resolved.value.role) return failure(ORGANIZATION_ACCESS_DENIED);
        const canSearchMemberEmail = resolved.value.role === "owner" || resolved.value.role === "admin";
        const memberValues: unknown[] = [input.organizationId, memberCursor?.createdAt ?? null, memberCursor?.id ?? null, limit + 1];
        const memberPredicates: string[] = [];
        if (input.memberRole !== undefined) {
          memberValues.push(input.memberRole);
          memberPredicates.push(`"organization_memberships"."role" = $${memberValues.length}`);
        }
        if (memberSearch !== undefined) {
          memberValues.push(memberSearch);
          const searchParameter = `$${memberValues.length}`;
          const profileSearch = canSearchMemberEmail
            ? `(position(${searchParameter} in lower(coalesce("organization_user_profiles"."display_name", ''))) > 0
                OR ("organization_user_profiles"."email_verified" = true
                  AND position(${searchParameter} in lower(coalesce("organization_user_profiles"."email", ''))) > 0))`
            : `position(${searchParameter} in lower(coalesce("organization_user_profiles"."display_name", ''))) > 0`;
          memberPredicates.push(`EXISTS (
            SELECT 1 FROM "organization_user_profiles"
            WHERE "organization_user_profiles"."user_id" = "organization_memberships"."user_id"
              AND ${profileSearch}
          )`);
        }
        const membersResult = await session.query<{
          user_id: string; role: string; created_at: Date | string;
        }>({
          text: `SELECT "user_id", "role", "created_at"::text AS "created_at"
            FROM "organization_memberships"
            WHERE "organization_id" = $1
              AND ($2::timestamptz IS NULL OR ("created_at", "user_id") > ($2::timestamptz, $3::uuid))
              ${memberPredicates.length ? `AND ${memberPredicates.join(" AND ")}` : ""}
            ORDER BY "created_at" ASC, "user_id" ASC
            LIMIT $4`,
          values: memberValues
        });

        const hasMoreMembers = membersResult.length > limit;
        const memberRows = membersResult.slice(0, limit);
        const profilesByUserId = new Map<string, {
          display_name: string | null;
          avatar_url: string | null;
          email?: string | null;
        }>();
        if (memberRows.length > 0) {
          const canViewMemberEmails = resolved.value.role === "owner" || resolved.value.role === "admin";
          const profileResult = await session.query<{
            user_id: string;
            display_name: string | null;
            avatar_url: string | null;
            email?: string | null;
          }>({
            text: `SELECT "user_id", "display_name", "avatar_url"
                ${canViewMemberEmails ? ', CASE WHEN "email_verified" THEN "email" ELSE NULL END AS "email"' : ''}
              FROM "organization_user_profiles"
              WHERE "user_id" = ANY($1::uuid[])`,
            values: [memberRows.map(row => row.user_id)]
          });

          for (const profile of profileResult) {
            if (typeof profile.user_id !== "string" ||
              (profile.display_name !== null && typeof profile.display_name !== "string") ||
              (profile.avatar_url !== null && typeof profile.avatar_url !== "string") ||
              (profile.email !== undefined && profile.email !== null && typeof profile.email !== "string")) {
              return failure({
                code: "ORGANIZATION_PROFILE_ROW_INVALID",
                message: "An Organization member profile could not be decoded.",
                retryable: false
              });
            }
            profilesByUserId.set(profile.user_id, profile);
          }
        }
        const members: OrganizationMemberSummary[] = [];
        for (const row of memberRows) {
          const joinedAt = new Date(row.created_at).getTime();
          if (typeof row.user_id !== "string" || !DIRECTORY_CURSOR_ID_PATTERN.test(row.user_id) ||
            (row.role !== "owner" && row.role !== "admin" && row.role !== "member") || !Number.isFinite(joinedAt)) {
            return failure({ code: "ORGANIZATION_DIRECTORY_ROW_INVALID", message: "An Organization member record could not be decoded.", retryable: false });
          }
          const profile = profilesByUserId.get(row.user_id);
          members.push({
            userId: row.user_id,
            role: row.role,
            joinedAt: new Date(joinedAt).toISOString(),
            ...(profile?.display_name ? { displayName: profile.display_name } : {}),
            ...(profile?.avatar_url ? { avatarUrl: profile.avatar_url } : {}),
            ...(profile?.email ? { email: profile.email } : {})
          });
        }
        const lastMember = memberRows.at(-1);
        const membersNextCursor = hasMoreMembers && lastMember
          ? encodeOrganizationDirectoryCursor({ createdAt: String(lastMember.created_at), id: lastMember.user_id, ...(memberFilter ? { filter: memberFilter } : {}) })
          : null;

        const pendingInvitations: OrganizationInvitationSummary[] = [];
        let invitationsNextCursor: string | null = null;
        if (resolved.value.role === "owner" || resolved.value.role === "admin") {
          const invitationValues: unknown[] = [input.organizationId, invitationCursor?.createdAt ?? null, invitationCursor?.id ?? null, limit + 1];
          const invitationPredicates: string[] = [];
          if (invitationSearch !== undefined) {
            invitationValues.push(invitationSearch);
            invitationPredicates.push(`position($${invitationValues.length} in lower("normalized_email")) > 0`);
          }
          if (input.invitationRole !== undefined) {
            invitationValues.push(input.invitationRole);
            invitationPredicates.push(`"role" = $${invitationValues.length}`);
          }
          const invitationsResult = await session.query<{
            id: string; normalized_email: string; role: string; created_at: Date | string; expires_at: Date | string;
          }>({
            text: `SELECT "id", "normalized_email", "role", "created_at"::text AS "created_at", "expires_at"
              FROM "organization_invitations"
              WHERE "organization_id" = $1 AND "status" = 'pending'
                AND ($2::timestamptz IS NULL OR "created_at" < $2::timestamptz
                  OR ("created_at" = $2::timestamptz AND "id" > $3::uuid))
                ${invitationPredicates.length ? `AND ${invitationPredicates.join(" AND ")}` : ""}
              ORDER BY "created_at" DESC, "id" ASC
              LIMIT $4`,
            values: invitationValues
          });

          const hasMoreInvitations = invitationsResult.length > limit;
          const invitationRows = invitationsResult.slice(0, limit);
          for (const row of invitationRows) {
            const createdAt = new Date(row.created_at).getTime();
            const expiresAt = new Date(row.expires_at).getTime();
            if (typeof row.id !== "string" || !DIRECTORY_CURSOR_ID_PATTERN.test(row.id) ||
              typeof row.normalized_email !== "string" || (row.role !== "admin" && row.role !== "member") ||
              !Number.isFinite(createdAt) || !Number.isFinite(expiresAt)) {
              return failure({ code: "ORGANIZATION_DIRECTORY_ROW_INVALID", message: "A pending Organization invitation could not be decoded.", retryable: false });
            }
            pendingInvitations.push({
              id: row.id, email: row.normalized_email, role: row.role,
              createdAt: new Date(createdAt).toISOString(), expiresAt: new Date(expiresAt).toISOString()
            });
          }
          const lastInvitation = invitationRows.at(-1);
          if (hasMoreInvitations && lastInvitation) {
            invitationsNextCursor = encodeOrganizationDirectoryCursor({
              createdAt: String(lastInvitation.created_at), id: lastInvitation.id,
              ...(invitationFilter ? { filter: invitationFilter } : {})
            });
          }
        }
        return {
          ok: true as const,
          value: {
            organization: { id: organization.id, name: organization.name, isPersonal: organization.is_personal, role: resolved.value.role, updatedAt: organization.updated_at },
            members, membersNextCursor, pendingInvitations, invitationsNextCursor
          }
        };
      });
      if (!transaction.ok) return failure({
        code: "ORGANIZATION_PERSISTENCE_UNAVAILABLE",
        message: "The Organization directory could not be loaded.",
        retryable: transaction.error.retryable
      });
      return transaction.value;
    },

    async updateOrganizationMetadata(input) {
      const name = typeof input.name === "string" ? input.name.trim() : "";
      if (name.length === 0 || name.length > 255 ||
        typeof input.expectedUpdatedAt !== "string" ||
        !Number.isFinite(Date.parse(input.expectedUpdatedAt))) {
        return failure({
          code: "INVALID_ORGANIZATION_METADATA",
          message: "A non-empty Organization name and valid expected update timestamp are required.",
          retryable: false
        });
      }
      const resolved = await resolveOrganizationActor(input);
      if (!resolved.ok) return resolved;
      if (!organizationAuthorization.authorize({ context: resolved.value, action: "manage-settings" })) {
        return failure({
          code: "ORGANIZATION_FORBIDDEN",
          message: "The authenticated actor cannot manage this Organization's settings.",
          retryable: false
        });
      }
      const transaction = await options.persistence.transaction(async session => {
        // Parent-before-child locking serializes this write against deletion and
        // ownership transfer, then freezes the actor's current role for the write.
        const organizations = await session.query<{
          id: string; name: string; updated_at: string; expected_updated_at_matches: boolean;
        }>({
          text: `SELECT "id", "name",
              to_char("updated_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "updated_at",
              to_char("updated_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') = $2::text AS "expected_updated_at_matches"
            FROM "organizations" WHERE "id" = $1 FOR UPDATE`,
          values: [input.organizationId, input.expectedUpdatedAt]
        });
        const organization = organizations[0];
        if (!organization) return { kind: "not-found" as const };
        const actorMembership = await session.query<{ role: string }>({
          text: `SELECT "role" FROM "organization_memberships"
            WHERE "organization_id" = $1 AND "user_id" = $2
            FOR SHARE`,
          values: [input.organizationId, resolved.value.actorId]
        });
        const actorRole = actorMembership[0]?.role;
        if (actorRole !== "owner" && actorRole !== "admin") {
          return { kind: "forbidden" as const };
        }
        // The row lock makes this compare-and-write atomic. Compare the exact
        // canonical PostgreSQL token only after revalidating the actor's role,
        // then update that same row by its primary key.
        if (organization.expected_updated_at_matches !== true) return { kind: "conflict" as const };
        const updated = await session.query<{
          id: string; name: string; updated_at: string;
        }>({
          text: `UPDATE "organizations"
            SET "name" = $2, "updated_at" = clock_timestamp()
            WHERE "id" = $1
            RETURNING "id", "name",
              to_char("updated_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "updated_at"`,
          values: [input.organizationId, name]
        });
        const row = updated[0];
        if (!row) return { kind: "conflict" as const };
        if (typeof row.id !== "string" || row.name !== name ||
          typeof organization.name !== "string" || typeof row.updated_at !== "string" ||
          !Number.isFinite(Date.parse(row.updated_at))) {
          throw new Error("ORGANIZATION_METADATA_ROW_INVALID");
        }
        const audit = await createPostgresEventOutboxTransactionAdapter(session).enqueue({
          id: randomUUID(),
          type: ORGANIZATION_METADATA_UPDATED_EVENT,
          version: 1,
          occurredAt: row.updated_at,
          correlationId: input.authentication.context.correlationId,
          payload: {
            organizationId: input.organizationId,
            previousName: organization.name,
            name,
            actorId: resolved.value.actorId
          }
        });
        if (!audit.ok) throw new Error(audit.error.code);
        return {
          kind: "updated" as const,
          value: { id: row.id, name: row.name, updatedAt: row.updated_at }
        };
      });
      if (!transaction.ok) return failure({
        code: "ORGANIZATION_PERSISTENCE_UNAVAILABLE",
        message: "The Organization settings could not be updated.",
        retryable: transaction.error.retryable
      });
      switch (transaction.value.kind) {
        case "updated": return { ok: true as const, value: transaction.value.value };
        case "not-found": return failure({
          code: "ORGANIZATION_NOT_FOUND",
          message: "The requested Organization could not be found.",
          retryable: false
        });
        case "forbidden": return failure({
          code: "ORGANIZATION_FORBIDDEN",
          message: "The persisted Organization role cannot manage its settings.",
          retryable: false
        });
        case "conflict": return failure({
          code: "ORGANIZATION_CONFLICT",
          message: "The Organization was changed by another request. Reload it before saving again.",
          retryable: true
        });
      }
    },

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
    },

    async getProject(input) {
      const authenticated = await authentication.authenticate(input.authentication);
      if (!authenticated.ok) return authenticated;
      return projects.getAccessibleProject(authenticated.value, input.projectId);
    },

    async getAuthenticatedActor(input) {
      const authenticated = await authentication.authenticate(input);
      if (!authenticated.ok) return authenticated;
      return { ok: true as const, value: { actorId: authenticated.value.actorId } };
    },

    async getProjectGitHubBinding(input) {
      const authenticated = await authentication.authenticate(input.authentication);
      if (!authenticated.ok) return authenticated;
      return projectGitHubSync.getBinding(authenticated.value.actorId, input.projectId);
    },

    async beginProjectGitHubSync(input) {
      const authenticated = await authentication.authenticate(input);
      if (!authenticated.ok) return authenticated;
      return projectGitHubSync.beginSync(authenticated.value.actorId, input.projectId, {
        expectedSyncRevision: input.expectedSyncRevision, projectRevision: input.projectRevision,
        expectedHeadSha: input.expectedHeadSha, startedAt: input.startedAt
      });
    },

    async completeProjectGitHubSync(input) {
      const authenticated = await authentication.authenticate(input);
      if (!authenticated.ok) return authenticated;
      return projectGitHubSync.completeSync(authenticated.value.actorId, input.projectId, {
        expectedSyncRevision: input.expectedSyncRevision, projectRevision: input.projectRevision,
        commitSha: input.commitSha, committedAt: input.committedAt
      });
    },

    async recordProjectGitHubConflict(input) {
      const authenticated = await authentication.authenticate(input);
      if (!authenticated.ok) return authenticated;
      return projectGitHubSync.recordConflict(authenticated.value.actorId, input.projectId, {
        expectedSyncRevision: input.expectedSyncRevision, conflict: input.conflict
      });
    },

    async recordProjectGitHubFailure(input) {
      const authenticated = await authentication.authenticate(input);
      if (!authenticated.ok) return authenticated;
      return projectGitHubSync.recordFailure(authenticated.value.actorId, input.projectId, {
        expectedSyncRevision: input.expectedSyncRevision, errorCode: input.errorCode
      });
    },

    async connectProjectGitHubRepository(input) {
      const authenticated = await authentication.authenticate(input.authentication);
      if (!authenticated.ok) return authenticated;
      return projectGitHubSync.connect(authenticated.value.actorId, {
        projectId: input.projectId,
        installationId: input.installationId,
        repositoryId: input.repositoryId,
        repositoryFullName: input.repositoryFullName,
        repositoryUrl: input.repositoryUrl,
        defaultBranch: input.defaultBranch,
        branch: input.branch,
        assemblyPath: input.assemblyPath,
        remoteHeadSha: input.remoteHeadSha
      });
    },

    async registerVerifiedGitHubInstallation(input) {
      const authenticated = await authentication.authenticate(input.authentication);
      if (!authenticated.ok) return authenticated;
      return projectGitHubInstallationRegistration.registerVerifiedInstallation(
        authenticated.value.actorId,
        input.installation
      );
    },

    async applyVerifiedGitHubInstallationEvent(event) {
      // Signature verification belongs to the HTTP adapter, which must pass
      // the original raw request body through its HMAC verification first.
      return projectGitHubInstallationLifecycle.applyVerifiedEvent(event);
    },

    async updateProjectGitHubRepositoryConfiguration(input) {
      const authenticated = await authentication.authenticate(input.authentication);
      if (!authenticated.ok) return authenticated;
      return projectGitHubSync.updateConfiguration(authenticated.value.actorId, input.projectId, {
        expectedSyncRevision: input.expectedSyncRevision,
        branch: input.branch, assemblyPath: input.assemblyPath, defaultBranch: input.defaultBranch,
        remoteHeadSha: input.remoteHeadSha
      });
    },

    async disconnectProjectGitHubRepository(input) {
      const authenticated = await authentication.authenticate(input.authentication);
      if (!authenticated.ok) return authenticated;
      const binding = await projectGitHubSync.getBinding(authenticated.value.actorId, input.projectId);
      if (!binding.ok) return binding;
      if (!binding.value) return failure({
        code: "PROJECT_GITHUB_NOT_CONNECTED",
        message: "The Project does not have a connected GitHub repository.",
        retryable: false
      });
      return projectGitHubSync.disconnect(authenticated.value.actorId, input.projectId, binding.value.syncRevision);
    },

    async createProject(input) {
      const authenticated = await authentication.authenticate(input.authentication);
      if (!authenticated.ok) return authenticated;
      return projectCommands.create(authenticated.value, {
        workspaceId: input.workspaceId, name: input.name,
        ...(input.description !== undefined ? { description: input.description } : {})
      });
    },

    async updateProject(input) {
      const authenticated = await authentication.authenticate(input.authentication);
      if (!authenticated.ok) return authenticated;
      return projectCommands.update(authenticated.value, {
        projectId: input.projectId,
        expectedUpdatedAt: input.expectedUpdatedAt,
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {})
      });
    },

    async transitionProject(input) {
      const authenticated = await authentication.authenticate(input.authentication);
      if (!authenticated.ok) return authenticated;
      return projectCommands.transition(authenticated.value, { projectId: input.projectId, status: input.status, expectedUpdatedAt: input.expectedUpdatedAt });
    },

    async changeOrganizationMemberRole(input) {
      const resolved = await resolveOrganizationActor(input);
      if (!resolved.ok) return resolved;
      return organizationMembershipService.changeRole({
        context: resolved.value,
        correlationId: input.authentication.context.correlationId,
        userId: input.userId,
        currentRole: input.currentRole,
        nextRole: input.nextRole
      });
    },

    async removeOrganizationMember(input) {
      const resolved = await resolveOrganizationActor(input);
      if (!resolved.ok) return resolved;
      return organizationMembershipService.remove({
        context: resolved.value,
        correlationId: input.authentication.context.correlationId,
        userId: input.userId,
        targetRole: input.targetRole
      });
    },

    async transferOrganizationOwnership(input) {
      const resolved = await resolveOrganizationActor(input);
      if (!resolved.ok) return resolved;
      return organizationMembershipService.transferOwnership({
        context: resolved.value,
        correlationId: input.authentication.context.correlationId,
        nextOwnerId: input.nextOwnerId
      });
    },

    async createOrganizationInvitation(input) {
      const resolved = await resolveOrganizationActor(input);
      if (!resolved.ok) return resolved;
      return organizationInvitationService.create({
        context: resolved.value,
        correlationId: input.authentication.context.correlationId,
        email: input.email,
        role: input.role
      });
    },

    async revokeOrganizationInvitation(input) {
      const resolved = await resolveOrganizationActor(input);
      if (!resolved.ok) return resolved;
      return organizationInvitationService.revoke({
        context: resolved.value,
        correlationId: input.authentication.context.correlationId,
        invitationId: input.invitationId
      });
    },

    async acceptOrganizationInvitation(input) {
      const authenticated = await authentication.authenticate(input.authentication);
      if (!authenticated.ok) return authenticated;
      const actor = authenticated.value;
      if (actor.emailVerified !== true || typeof actor.email !== "string" || actor.email.trim().length === 0) {
        return failure(VERIFIED_EMAIL_REQUIRED);
      }
      return organizationInvitationService.accept({
        correlationId: input.authentication.context.correlationId,
        token: input.token,
        userId: actor.actorId,
        verifiedEmail: actor.email,
        emailVerified: true
      });
    },

    async changeWorkspaceMemberRole(input) {
      const resolved = await resolveWorkspaceActor(input);
      if (!resolved.ok) return resolved;
      return workspaceMembershipService.changeRole({
        correlationId: input.authentication.context.correlationId,
        workspaceId: input.workspaceId,
        organizationId: input.organizationId,
        context: resolved.value.context,
        actorId: resolved.value.actorId,
        userId: input.userId,
        currentRole: input.currentRole,
        nextRole: input.nextRole
      });
    },

    async removeWorkspaceMember(input) {
      const resolved = await resolveWorkspaceActor(input);
      if (!resolved.ok) return resolved;
      return workspaceMembershipService.remove({
        correlationId: input.authentication.context.correlationId,
        workspaceId: input.workspaceId,
        organizationId: input.organizationId,
        context: resolved.value.context,
        actorId: resolved.value.actorId,
        userId: input.userId,
        targetRole: input.targetRole
      });
    },

    async createWorkspaceInvitation(input) {
      const resolved = await resolveWorkspaceActor(input);
      if (!resolved.ok) return resolved;
      return workspaceInvitationService.create({
        correlationId: input.authentication.context.correlationId,
        workspaceId: input.workspaceId,
        organizationId: input.organizationId,
        context: resolved.value.context,
        actorId: resolved.value.actorId,
        email: input.email,
        role: input.role
      });
    },

    async revokeWorkspaceInvitation(input) {
      const resolved = await resolveWorkspaceActor(input);
      if (!resolved.ok) return resolved;
      return workspaceInvitationService.revoke({
        correlationId: input.authentication.context.correlationId,
        workspaceId: input.workspaceId,
        context: resolved.value.context,
        actorId: resolved.value.actorId,
        invitationId: input.invitationId
      });
    },

    async acceptWorkspaceInvitation(input) {
      const authenticated = await authentication.authenticate(input.authentication);
      if (!authenticated.ok) return authenticated;
      const actor = authenticated.value;
      if (actor.emailVerified !== true || typeof actor.email !== "string" || actor.email.trim().length === 0) {
        return failure(VERIFIED_EMAIL_REQUIRED);
      }
      return workspaceInvitationService.accept({
        correlationId: input.authentication.context.correlationId,
        token: input.token,
        userId: actor.actorId,
        verifiedEmail: actor.email,
        emailVerified: true
      });
    }
  };
}
