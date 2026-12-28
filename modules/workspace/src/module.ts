import type { ModuleDescriptor } from "@repo/core/server";
import type { SecretEncryptionPort } from "@repo/core/client";
import type { WorkspaceAccessPort, WorkspaceInvitationRepositoryPort, WorkspaceMembershipRepositoryPort } from "./contracts.js";
import {
  workspaceAccessPort,
  workspaceAuthorizationPort,
  workspaceInvitationPort,
  workspaceInvitationRepositoryPort,
  workspaceMembershipPort,
  workspaceMembershipRepositoryPort
} from "./contracts.js";
import { workspaceAuthorizationService } from "./authorization.js";
import { createWorkspaceInvitationService } from "./invitations.js";
import { createWorkspaceMembershipService } from "./memberships.js";

export interface WorkspaceModuleOptions {
  readonly access: WorkspaceAccessPort;
  readonly invitations?: WorkspaceInvitationRepositoryPort;
  readonly memberships?: WorkspaceMembershipRepositoryPort;
  readonly now?: () => Date;
  readonly deliveryEncryption?: SecretEncryptionPort;
}

export function createWorkspaceModule(options: WorkspaceModuleOptions): ModuleDescriptor {
  return {
    id: "workspace",
    version: "1.0.0",
    register({ ports }): void {
      ports.provide(workspaceAuthorizationPort, workspaceAuthorizationService);
      ports.provide(workspaceAccessPort, options.access);
      if (options.memberships) {
        ports.provide(workspaceMembershipRepositoryPort, options.memberships);
        ports.provide(workspaceMembershipPort, createWorkspaceMembershipService({
          authorization: workspaceAuthorizationService,
          repository: options.memberships
        }));
      }
      if (options.invitations) {
        ports.provide(workspaceInvitationRepositoryPort, options.invitations);
        ports.provide(workspaceInvitationPort, createWorkspaceInvitationService({
          authorization: workspaceAuthorizationService,
          repository: options.invitations,
          ...(options.now ? { now: options.now } : {}),
          ...(options.deliveryEncryption ? { deliveryEncryption: options.deliveryEncryption } : {})
        }));
      }
    }
  };
}
