import type { ModuleDescriptor } from "@repo/core/server";
import type { WorkspaceAccessPort } from "./contracts.js";
import { workspaceAccessPort, workspaceAuthorizationPort } from "./contracts.js";
import { workspaceAuthorizationService } from "./authorization.js";

export interface WorkspaceModuleOptions {
  readonly access: WorkspaceAccessPort;
}

export function createWorkspaceModule(options: WorkspaceModuleOptions): ModuleDescriptor {
  return {
    id: "workspace",
    version: "1.0.0",
    register({ ports }): void {
      ports.provide(workspaceAuthorizationPort, workspaceAuthorizationService);
      ports.provide(workspaceAccessPort, options.access);
    }
  };
}
