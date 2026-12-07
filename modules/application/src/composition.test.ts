import { describe, expect, it } from "vitest";
import {
  createModuleId,
  definePort,
  err,
  eventBusPort,
  ok,
  type CoreEventEnvelope,
  type EventBus,
  type EventHandler,
  type ModuleRegistration,
  type ModuleRegistrationError,
} from "@repo/core";
import {
  projectsDomainPort,
  projectsModule,
} from "@repo/projects";
import {
  organizationDomainPort,
  organizationModule,
} from "@repo/organization";
import {
  workspaceDomainPort,
  workspaceModule,
} from "@repo/workspace";
import { composeApplication } from "./composition.js";

function registerPort<T>(
  registry: Parameters<ModuleRegistration["register"]>[0],
  port: ReturnType<typeof definePort<T>>,
  implementation: T,
): ReturnType<ModuleRegistration["register"]> {
  const result = registry.register(port, implementation);
  return result.ok
    ? ok(undefined)
    : err({
        code: result.error.code,
        message: `Unable to register ${result.error.port}.`,
      });
}

class TestEventBus implements EventBus {
  readonly #listeners = new Map<string, Set<EventHandler>>();

  async publish(event: CoreEventEnvelope) {
    for (const listener of this.#listeners.get(event.type) ?? []) {
      await listener(event);
    }

    return ok(undefined);
  }

  subscribe(eventType: string, handler: EventHandler): () => void {
    const listeners =
      this.#listeners.get(eventType) ?? new Set<EventHandler>();
    listeners.add(handler);
    this.#listeners.set(eventType, listeners);

    return () => {
      listeners.delete(handler);
      if (listeners.size === 0) this.#listeners.delete(eventType);
    };
  }
}

describe("application composition", () => {
  it("registers organization and workspace domains through core module ports", () => {
    const application = composeApplication({
      modules: [organizationModule, workspaceModule],
    });
    expect(application.ok).toBe(true);
    if (!application.ok) return;

    const organization = application.value.resolve(organizationDomainPort);
    const workspace = application.value.resolve(workspaceDomainPort);
    expect(organization.ok).toBe(true);
    expect(workspace.ok).toBe(true);
    if (!organization.ok || !workspace.ok) return;

    const createdOrganization = organization.value.create({
      id: "org-1",
      name: "Acme",
      ownerUserId: "owner-1",
      createdAt: "2026-12-07T08:00:00.000Z",
    });
    expect(createdOrganization.ok).toBe(true);
    if (!createdOrganization.ok) return;

    const ownerMembership = createdOrganization.value.ownerMembership;
    const createdWorkspace = workspace.value.create({
      id: "workspace-1",
      organizationId: createdOrganization.value.organization.id,
      name: "Product",
      actorUserId: ownerMembership.userId,
      initialAdminUserId: ownerMembership.userId,
      organizationMembership: {
        organizationId: ownerMembership.organizationId,
        userId: ownerMembership.userId,
        status: ownerMembership.status,
        canCreateWorkspace: organization.value.authorize(
          ownerMembership,
          "organization.create_workspace",
        ),
      },
      createdAt: "2026-12-07T08:01:00.000Z",
    });
    expect(createdWorkspace).toMatchObject({
      ok: true,
      value: {
        workspace: { id: "workspace-1", organizationId: "org-1" },
        initialAdminMembership: { userId: "owner-1", role: "admin" },
      },
    });
  });

  it("registers a domain module through its public registration contract", () => {
    const application = composeApplication({
      modules: [projectsModule],
    });

    expect(application.ok).toBe(true);
    if (!application.ok) return;

    const projects = application.value.resolve(projectsDomainPort);
    expect(projects.ok).toBe(true);
    if (!projects.ok) return;

    expect(
      projects.value.create({
        id: "project-1",
        name: "Portal",
        createdAt: "2026-12-07T08:00:00.000Z",
      }),
    ).toMatchObject({
      ok: true,
      value: { id: "project-1", name: "Portal", revision: 1 },
    });
  });

  it("allows independent modules to exchange versioned events through core", async () => {
    interface AccountWriter {
      create(accountId: string): ReturnType<EventBus["publish"]>;
    }
    interface AuditReader {
      accountCreatedIds(): readonly string[];
    }

    const writerPort = definePort<AccountWriter>("accounts.writer");
    const auditReaderPort = definePort<AuditReader>("audit.reader");
    const eventBus = new TestEventBus();

    const eventBusInfrastructure: ModuleRegistration = {
      id: createModuleId("event-transport"),
      version: "1.0.0",
      register: (registry) =>
        registerPort(registry, eventBusPort, eventBus),
    };

    const auditModule: ModuleRegistration = {
      id: createModuleId("audit"),
      version: "1.0.0",
      register(registry) {
        const resolvedBus = registry.resolve(eventBusPort);
        if (!resolvedBus.ok) {
          return err({
            code: resolvedBus.error.code,
            message: "The event bus is required by the audit module.",
          } satisfies ModuleRegistrationError);
        }

        const accountIds: string[] = [];
        resolvedBus.value.subscribe("accounts.account_created", (event) => {
          const payload = event.payload;
          if (
            typeof payload === "object" &&
            payload !== null &&
            "accountId" in payload &&
            typeof payload.accountId === "string"
          ) {
            accountIds.push(payload.accountId);
          }
        });

        return registerPort(registry, auditReaderPort, {
          accountCreatedIds: () => [...accountIds],
        });
      },
    };

    const accountsModule: ModuleRegistration = {
      id: createModuleId("accounts"),
      version: "1.0.0",
      register(registry) {
        const resolvedBus = registry.resolve(eventBusPort);
        if (!resolvedBus.ok) {
          return err({
            code: resolvedBus.error.code,
            message: "The event bus is required by the accounts module.",
          });
        }

        return registerPort(registry, writerPort, {
          create: async (accountId) =>
            resolvedBus.value.publish({
              id: `account-created-${accountId}`,
              type: "accounts.account_created",
              schemaVersion: 1,
              occurredAt: "2026-12-07T08:00:00.000Z",
              aggregateId: accountId,
              correlationId: "request-1",
              payload: { accountId },
            }),
        });
      },
    };

    const application = composeApplication({
      infrastructure: [eventBusInfrastructure],
      modules: [auditModule, accountsModule],
    });

    expect(application.ok).toBe(true);
    if (!application.ok) return;

    const writer = application.value.resolve(writerPort);
    const audit = application.value.resolve(auditReaderPort);
    expect(writer.ok).toBe(true);
    expect(audit.ok).toBe(true);
    if (!writer.ok || !audit.ok) return;

    await expect(writer.value.create("account-1")).resolves.toEqual(
      ok(undefined),
    );
    expect(audit.value.accountCreatedIds()).toEqual(["account-1"]);
  });

  it("rejects duplicate module identities before registration", () => {
    const registration = projectsModule;

    const application = composeApplication({
      modules: [
        registration,
        { ...registration },
      ],
    });

    expect(application).toEqual(
      err({
        code: "application.module.duplicate_id",
        moduleId: "projects",
      }),
    );
  });
});
