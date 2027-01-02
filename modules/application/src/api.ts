export { createDefaultApiApplication, createDefaultApiApplicationRuntime } from "./composition/createDefaultApiApplication.js";
export { createApiApplication } from "./composition/createApiApplication.js";
export type {
  AcceptOrganizationInvitationOperation,
  CreateOrganizationOperation,
  DeleteOrganizationOperation,
  GetOrganizationDirectoryOperation,
  OrganizationSummary,
  OrganizationListPage,
  OrganizationListPageOperation,
  OrganizationMemberSummary,
  OrganizationInvitationSummary,
  OrganizationDirectory,
  UpdateOrganizationMetadataOperation,
  ApiApplication,
  ChangeOrganizationMemberRoleOperation,
  CreateApiApplicationOptions,
  CreateOrganizationInvitationOperation,
  OrganizationMembershipOperation,
  RemoveOrganizationMemberOperation,
  RevokeOrganizationInvitationOperation,
  TransferOrganizationOwnershipOperation,
  WorkspaceMembershipOperation,
  ChangeWorkspaceMemberRoleOperation,
  RemoveWorkspaceMemberOperation,
  CreateWorkspaceInvitationOperation,
  RevokeWorkspaceInvitationOperation,
  AcceptWorkspaceInvitationOperation,
  GetProjectOperation,
  GetProjectGitHubBindingOperation,
  ConnectProjectGitHubRepositoryOperation,
  UpdateProjectGitHubRepositoryConfigurationOperation,
  DisconnectProjectGitHubRepositoryOperation,
  CreateProjectOperation,
  UpdateProjectOperation,
  TransitionProjectOperation
} from "./composition/createApiApplication.js";

export { createInvitationExpiryMaintenance, createPostgresInvitationExpiryMaintenance } from "./maintenance.js";
export type { InvitationExpiryMaintenance, InvitationExpiryMaintenanceResult, InvitationExpiryRepositories } from "./maintenance.js";

export { createOperationalHealthReader, createPostgresOperationalHealthReaderForApplication } from "./maintenance/operational-health.js";
export type { OperationalHealthReader, OperationalHealthSnapshot, OperationalHealthSignal, OperationalHealthThresholds } from "./maintenance/operational-health.js";

// Server-side credential crypto is exposed through the application facade so API entrypoints do not depend on core internals.
export { createNodeLegacySecretDecryptor, createNodeSecretEncryptionAdapter, createEnvironmentSecretEncryptionKeyProvider, createPostgresPersistenceAdapter, parseSecretCiphertextEnvelope, serializeSecretCiphertextEnvelope } from "@repo/core/server";
export { success } from "@repo/core/client";
export type { LegacySecretDecryptor, SecretEncryptionPort } from "@repo/core/server";

// Workflow artifact compilation and runtime contracts are exposed through the API facade.
export { compileAssembly, failure } from "@repo/core/server";
export type { ImmutableAssembly, Result, RuntimeArtifactReference } from "@repo/core/server";

export { createWorkflowArtifactCompilerResolver, createWorkflowArtifactCompilationApplication } from "@repo/core/server";
export type { WorkflowArtifactCompilerPort, WorkflowArtifactCompilerResolver, WorkflowArtifactCompilationApplication, CompiledWorkflowArtifact } from "@repo/core/server";

export { createXironAssemblyCompiler } from "@repo/core/server";
export type { XironAssemblyCompilerOptions, XironNodeCompiler, XironEdgeCompiler, XironCapabilityTranslation, XironBindingTranslation, XironPort } from "@repo/core/server";

export { createWorkflowRuntimeResolver, createXironHttpAdapter } from "@repo/core/server";
export type { WorkflowRuntimeResolver, WorkflowRuntimePort, RuntimeArtifact, RuntimeExecutionStatus, RuntimeExecutionResult } from "@repo/core/server";

export { createWorkerSupervisor } from "./maintenance/worker-supervisor.js";
export type { WorkerSupervisor, WorkerSupervisorOptions, WorkerSupervisorSnapshot } from "./maintenance/worker-supervisor.js";
