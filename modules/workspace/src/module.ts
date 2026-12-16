import type { ModuleDescriptor } from "@repo/core/server";
import type { WorkspaceAccessPort, WorkspaceInvitationRepositoryPort } from "./contracts.js";
import { workspaceAccessPort, workspaceAuthorizationPort } from "./contracts.js";
import { workspaceAuthorizationService } from "./authorization.js";
import { workspaceInvitationPort, workspaceInvitationRepositoryPort } from "./contracts.js";
import { createWorkspaceInvitationService } from "./invitations.js";

export interface WorkspaceModuleOptions {
  readonly access: WorkspaceAccessPort;
  readonly invitations?: WorkspaceInvitationRepositoryPort;
  readonly now?: () => Date;
}

export function createWorkspaceModule(options: WorkspaceModuleOptions): ModuleDescriptor {
  return {
    id: "workspace",
    version: "1.0.0",
    register({ ports }): void {
      ports.provide(workspaceAuthorizationPort, workspaceAuthorizationService);
      ports.provide(workspaceAccessPort, options.access);
      if (options.invitations) {
        ports.provide(workspaceInvitationRepositoryPort, options.invitations);
        ports.provide(workspaceInvitationPort, createWorkspaceInvitationService({
          authorization: workspaceAuthorizationService,
          repository: options.invitations,
          ...(options.now ? { now: options.now } : {})
        }));
      }
    }
  };
}
