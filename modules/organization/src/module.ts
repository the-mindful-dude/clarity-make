import type { ModuleDescriptor } from "@repo/core/server";
import { organizationAuthorizationService } from "./authorization.js";
import {
  organizationAuthorizationPort,
  organizationInvitationPort,
  organizationInvitationRepositoryPort
} from "./contracts.js";
import type { OrganizationInvitationRepositoryPort } from "./contracts.js";
import { createOrganizationInvitationService } from "./invitations.js";

export interface OrganizationModuleOptions {
  readonly invitations?: OrganizationInvitationRepositoryPort;
  readonly now?: () => Date;
}

export function createOrganizationModule(options: OrganizationModuleOptions = {}): ModuleDescriptor {
  return {
    id: "organization",
    version: "1.0.0",
    register({ ports }): void {
      ports.provide(organizationAuthorizationPort, organizationAuthorizationService);
      if (options.invitations) {
        ports.provide(organizationInvitationRepositoryPort, options.invitations);
        ports.provide(organizationInvitationPort, createOrganizationInvitationService({
          authorization: organizationAuthorizationService,
          repository: options.invitations,
          ...(options.now ? { now: options.now } : {})
        }));
      }
    }
  };
}
