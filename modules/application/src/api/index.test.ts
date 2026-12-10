import { describe, expect, it, vi } from "vitest";
import { err, ok } from "@repo/core";
import type { AccessTokenAuthenticator, AuthenticationError } from "@repo/core/server";
import { createApiApplication } from "./index.js";

describe("API application facade", () => {
  it("routes workflow and runtime publishers through the injected transport", async () => {
    const publish = vi.fn(async () => ok(undefined));
    const application = createApiApplication({
      authenticator: { authenticate: vi.fn(async () => ok({ actorId: "actor-1" })) },
      realtimeTransport: { publish },
      workflowReader: { listByUser: vi.fn(async () => []) }, workflowCreator: { create: vi.fn(), createFromTemplate: vi.fn() }, workspaceCommands: { create: vi.fn(), update: vi.fn(), delete: vi.fn(async () => undefined) },
      workflowWorkspaceMover: { moveToWorkspace: vi.fn() }, workspaceReader: { listByUser: vi.fn(async () => []) },
    });

    await application.realtime.workflow("workflow-1").dispatch("workflow.updated", { revision: 2 });
    await application.realtime.workflowRuntime("workflow-1").dispatch("execution.started", { executionId: "run-1" });

    expect(publish).toHaveBeenNthCalledWith(1, {
      channel: "workflow_workflow-1",
      event: "workflow_action",
      payload: { type: "workflow.updated", revision: 2 },
    });
    expect(publish).toHaveBeenNthCalledWith(2, {
      channel: "workflow_workflow-1",
      event: "workflow_runtime_action",
      payload: { type: "execution.started", executionId: "run-1" },
    });
  });


  it("delegates access-token verification to the injected authenticator", async () => {
    const authenticator: AccessTokenAuthenticator = {
      authenticate: vi.fn(async () => ok({ actorId: "actor-1" })),
    };
    const application = createApiApplication({ authenticator, realtimeTransport: { publish: vi.fn(async () => ok(undefined)) }, workflowReader: { listByUser: vi.fn(async () => []) }, workflowCreator: { create: vi.fn(), createFromTemplate: vi.fn() }, workspaceCommands: { create: vi.fn(), update: vi.fn(), delete: vi.fn(async () => undefined) },
      workflowWorkspaceMover: { moveToWorkspace: vi.fn() }, workspaceReader: { listByUser: vi.fn(async () => []) }, });

    await expect(
      application.authentication.authenticateAccessToken("verified-token"),
    ).resolves.toEqual(ok({ actorId: "actor-1" }));
    expect(authenticator.authenticate).toHaveBeenCalledWith("verified-token");
  });

  it("preserves normalized authentication failures", async () => {
    const authenticator: AccessTokenAuthenticator = {
      authenticate: vi.fn(async () => err<AuthenticationError>({
        code: "authentication.invalid_token",
        retryable: false,
      })),
    };
    const application = createApiApplication({ authenticator, realtimeTransport: { publish: vi.fn(async () => ok(undefined)) }, workflowReader: { listByUser: vi.fn(async () => []) }, workflowCreator: { create: vi.fn(), createFromTemplate: vi.fn() }, workspaceCommands: { create: vi.fn(), update: vi.fn(), delete: vi.fn(async () => undefined) },
      workflowWorkspaceMover: { moveToWorkspace: vi.fn() }, workspaceReader: { listByUser: vi.fn(async () => []) }, });

    await expect(
      application.authentication.authenticateAccessToken("invalid-token"),
    ).resolves.toEqual(err({
      code: "authentication.invalid_token",
      retryable: false,
    }));
  });
  it("delegates authenticated workflow listing to the injected reader", async () => {
    const createdAt = new Date("2026-12-09T12:00:00.000Z");
    const workflows = [{
      id: "workflow-1",
      userId: "actor-1",
      workspaceId: null,
      name: "Example",
      description: null,
      runs: 0,
      isActive: false,
      status: "draft" as const,
      createdAt,
      updatedAt: createdAt,
    }];
    const workflowReader = { listByUser: vi.fn(async () => workflows) };
    const application = createApiApplication({
      authenticator: { authenticate: vi.fn(async () => ok({ actorId: "actor-1" })) },
      realtimeTransport: { publish: vi.fn(async () => ok(undefined)) },
      workflowReader,
      workflowCreator: { create: vi.fn(), createFromTemplate: vi.fn() }, workspaceCommands: { create: vi.fn(), update: vi.fn(), delete: vi.fn(async () => undefined) },
      workflowWorkspaceMover: { moveToWorkspace: vi.fn() }, workspaceReader: { listByUser: vi.fn(async () => []) },
    });

    await expect(application.workflows.listByUser("actor-1")).resolves.toBe(workflows);
    expect(workflowReader.listByUser).toHaveBeenCalledWith("actor-1");
  });

  it("delegates normal and template-based workflow creation to the injected creator", async () => {
    const createdAt = new Date("2026-12-09T12:00:00.000Z");
    const workflow = {
      id: "workflow-created",
      userId: "actor-1",
      workspaceId: null,
      name: "Example",
      description: null,
      runs: 0,
      isActive: true,
      status: "draft" as const,
      createdAt,
      updatedAt: createdAt,
    };
    const workflowCreator = {
      create: vi.fn(async () => workflow),
      createFromTemplate: vi.fn(async () => workflow),
    };
    const application = createApiApplication({
      authenticator: { authenticate: vi.fn(async () => ok({ actorId: "actor-1" })) },
      realtimeTransport: { publish: vi.fn(async () => ok(undefined)) },
      workflowReader: { listByUser: vi.fn(async () => []) },
      workflowCreator,
      workspaceCommands: { create: vi.fn(), update: vi.fn(), delete: vi.fn(async () => undefined) },
      workflowWorkspaceMover: { moveToWorkspace: vi.fn() }, workspaceReader: { listByUser: vi.fn(async () => []) },
    });

    const createInput = { userId: "actor-1", name: "Example", description: "Description" };
    const templateInput = { ...createInput, templateId: "template-1", workspaceId: "workspace-1" };
    await expect(application.workflows.create(createInput)).resolves.toBe(workflow);
    await expect(application.workflows.createFromTemplate(templateInput)).resolves.toBe(workflow);
    expect(workflowCreator.create).toHaveBeenCalledWith(createInput);
    expect(workflowCreator.createFromTemplate).toHaveBeenCalledWith(templateInput);
  });

  it("delegates workspace mutations and workflow reassignment to injected commands", async () => {
    const createdAt = new Date("2026-12-10T09:00:00.000Z");
    const workspace = {
      id: "workspace-1",
      userId: "actor-1",
      name: "Workspace",
      description: null,
      createdAt,
      updatedAt: createdAt,
    };
    const workflow = {
      id: "workflow-1",
      userId: "actor-1",
      workspaceId: "workspace-1",
      name: "Example",
      description: null,
      runs: 0,
      isActive: true,
      status: "draft" as const,
      createdAt,
      updatedAt: createdAt,
    };
    const workspaceCommands = {
      create: vi.fn(async () => workspace),
      update: vi.fn(async () => workspace),
      delete: vi.fn(async () => undefined),
    };
    const workflowWorkspaceMover = { moveToWorkspace: vi.fn(async () => workflow) };
    const application = createApiApplication({
      authenticator: { authenticate: vi.fn(async () => ok({ actorId: "actor-1" })) },
      realtimeTransport: { publish: vi.fn(async () => ok(undefined)) },
      workflowReader: { listByUser: vi.fn(async () => []) },
      workflowCreator: { create: vi.fn(), createFromTemplate: vi.fn() },
      workspaceCommands,
      workflowWorkspaceMover,
      workspaceReader: { listByUser: vi.fn(async () => []) },
    });

    const createInput = { userId: "actor-1", name: "Workspace" };
    const updateInput = { id: "workspace-1", userId: "actor-1", data: { name: "Renamed" } };
    const deleteInput = { id: "workspace-1", userId: "actor-1" };
    const moveInput = { workflowId: "workflow-1", workspaceId: "workspace-1", userId: "actor-1" };

    await expect(application.workspaces.create(createInput)).resolves.toBe(workspace);
    await expect(application.workspaces.update(updateInput)).resolves.toBe(workspace);
    await expect(application.workspaces.delete(deleteInput)).resolves.toBeUndefined();
    await expect(application.workflows.moveToWorkspace(moveInput)).resolves.toBe(workflow);

    expect(workspaceCommands.create).toHaveBeenCalledWith(createInput);
    expect(workspaceCommands.update).toHaveBeenCalledWith(updateInput);
    expect(workspaceCommands.delete).toHaveBeenCalledWith(deleteInput);
    expect(workflowWorkspaceMover.moveToWorkspace).toHaveBeenCalledWith(moveInput);
  });

  it("delegates workspace-with-workflows listing to the injected reader", async () => {
    const createdAt = new Date("2026-12-10T09:30:00.000Z");
    const workspaces = [{
      id: "workspace-1",
      userId: "actor-1",
      name: "Workspace",
      description: null,
      createdAt,
      updatedAt: createdAt,
      workflows: [{
        id: "workflow-1",
        userId: "actor-1",
        workspaceId: "workspace-1",
        name: "Example",
        description: null,
        runs: 0,
        isActive: true,
        status: "draft" as const,
        createdAt,
        updatedAt: createdAt,
      }],
    }];
    const workspaceReader = { listByUser: vi.fn(async () => workspaces) };
    const application = createApiApplication({
      authenticator: { authenticate: vi.fn(async () => ok({ actorId: "actor-1" })) },
      realtimeTransport: { publish: vi.fn(async () => ok(undefined)) },
      workflowReader: { listByUser: vi.fn(async () => []) },
      workflowCreator: { create: vi.fn(), createFromTemplate: vi.fn() },
      workspaceCommands: { create: vi.fn(), update: vi.fn(), delete: vi.fn(async () => undefined) },
      workspaceReader,
      workflowWorkspaceMover: { moveToWorkspace: vi.fn() },
    });

    await expect(application.workspaces.listByUser("actor-1")).resolves.toBe(workspaces);
    expect(workspaceReader.listByUser).toHaveBeenCalledWith("actor-1");
  });

});