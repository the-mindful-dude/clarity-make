import type { ModuleDescriptor } from "@repo/core/server";
import { organizationAuthorizationService } from "./authorization.js";
import {
  organizationAuthorizationPort,
  organizationInvitationPort,
  organizationInvitationRepositoryPort,
  organizationMembershipPort,
  organizationMembershipRepositoryPort
} from "./contracts.js";
import type { OrganizationInvitationRepositoryPort, OrganizationMembershipRepositoryPort } from "./contracts.js";
import { createOrganizationMembershipService } from "./memberships.js";
import { createOrganizationInvitationService } from "./invitations.js";

export interface OrganizationModuleOptions {
  readonly invitations?: OrganizationInvitationRepositoryPort;
  readonly memberships?: OrganizationMembershipRepositoryPort;
  readonly now?: () => Date;
}

export function createOrganizationModule(options: OrganizationModuleOptions = {}): ModuleDescriptor {
  return {
    id: "organization",
    version: "1.0.0",
    register({ ports }): void {
      ports.provide(organizationAuthorizationPort, organizationAuthorizationService);
      if (options.memberships) {
        ports.provide(organizationMembershipRepositoryPort, options.memberships);
        ports.provide(organizationMembershipPort, createOrganizationMembershipService({
          authorization: organizationAuthorizationService,
          repository: options.memberships
        }));
      }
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
