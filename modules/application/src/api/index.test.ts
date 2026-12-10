import { describe, expect, it, vi } from "vitest";
import { err, ok } from "@repo/core";
import type { AccessTokenAuthenticator, AuthenticationError } from "@repo/core/server";
import type {
  ApiApplicationOptions,
  ApiWorkflowSummary,
  ApiWorkspaceWithWorkflows,
} from "./index.js";
import { createApiApplication } from "./index.js";

function makeApplication(overrides: Partial<ApiApplicationOptions> = {}) {
  const defaults: ApiApplicationOptions = {
    authenticator: {
      authenticate: vi.fn(async () => ok({ actorId: "actor-1" })),
    },
    realtimeTransport: {
      publish: vi.fn(async () => ok(undefined)),
    },
    workflowReader: {
      listByUser: vi.fn(async (): Promise<readonly ApiWorkflowSummary[]> => []),
    },
    workflowCreator: {
      create: vi.fn(async (): Promise<ApiWorkflowSummary> => { throw new Error("Unexpected workflow create"); }),
      createFromTemplate: vi.fn(async (): Promise<ApiWorkflowSummary> => { throw new Error("Unexpected template create"); }),
    },
    workflowManagement: {
      duplicate: vi.fn(async (): Promise<ApiWorkflowSummary> => { throw new Error("Unexpected workflow duplicate"); }),
      delete: vi.fn(async () => undefined),
      updateMetadata: vi.fn(async (): Promise<ApiWorkflowSummary | null> => { throw new Error("Unexpected workflow update"); }),
    },
    workflowExecutionReader: { listByWorkflow: vi.fn(async () => []) },
    workspaceCommands: {
      create: vi.fn(async () => undefined),
      update: vi.fn(async () => undefined),
      delete: vi.fn(async () => undefined),
    },
    workspaceReader: {
      listByUser: vi.fn(async (): Promise<readonly ApiWorkspaceWithWorkflows[]> => []),
    },
    workflowWorkspaceMover: {
      moveToWorkspace: vi.fn(async () => undefined),
    },
    workflowNodeAppender: {
      addNode: vi.fn(async () => undefined),
    },
    workflowGraphReader: {
      getGraph: vi.fn(async () => ({ nodes: [], edges: [] })),
      getGraphState: vi.fn(async () => ({ graph: { nodes: [], edges: [] }, globalVariables: [] })),
    },
    workflowGraphWriter: {
      save: vi.fn(async () => ({ result: { nodes: [], edges: [] }, variables: [] })),
    },
  };

  return createApiApplication({ ...defaults, ...overrides });
}

describe("API application facade", () => {
  it("routes workflow and runtime publishers through the injected transport", async () => {
    const publish = vi.fn(async () => ok(undefined));
    const application = makeApplication({ realtimeTransport: { publish } });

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
    const application = makeApplication({ authenticator });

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
    const application = makeApplication({ authenticator });

    await expect(
      application.authentication.authenticateAccessToken("invalid-token"),
    ).resolves.toEqual(err({
      code: "authentication.invalid_token",
      retryable: false,
    }));
  });

  it("delegates authenticated workflow listing to the injected reader", async () => {
    const createdAt = new Date("2026-12-09T12:00:00.000Z");
    const workflows: readonly ApiWorkflowSummary[] = [{
      id: "workflow-1",
      userId: "actor-1",
      workspaceId: null,
      name: "Example",
      description: null,
      runs: 0,
      isActive: false,
      status: "draft",
      createdAt,
      updatedAt: createdAt,
    }];
    const workflowReader = { listByUser: vi.fn(async () => workflows) };
    const application = makeApplication({ workflowReader });

    await expect(application.workflows.listByUser("actor-1")).resolves.toBe(workflows);
    expect(workflowReader.listByUser).toHaveBeenCalledWith("actor-1");
  });

  it("delegates normal and template-based workflow creation to the injected creator", async () => {
    const createdAt = new Date("2026-12-09T12:00:00.000Z");
    const workflow: ApiWorkflowSummary = {
      id: "workflow-created",
      userId: "actor-1",
      workspaceId: null,
      name: "Example",
      description: null,
      runs: 0,
      isActive: true,
      status: "draft",
      createdAt,
      updatedAt: createdAt,
    };
    const workflowCreator = {
      create: vi.fn(async () => workflow),
      createFromTemplate: vi.fn(async () => workflow),
    };
    const application = makeApplication({ workflowCreator });

    const createInput = { userId: "actor-1", name: "Example", description: "Description" };
    const templateInput = { ...createInput, templateId: "template-1", workspaceId: "workspace-1" };
    await expect(application.workflows.create(createInput)).resolves.toBe(workflow);
    await expect(application.workflows.createFromTemplate(templateInput)).resolves.toBe(workflow);
    expect(workflowCreator.create).toHaveBeenCalledWith(createInput);
    expect(workflowCreator.createFromTemplate).toHaveBeenCalledWith(templateInput);
  });

  it("delegates workflow duplicate, delete, and metadata updates to injected management commands", async () => {
    const createdAt = new Date("2026-12-10T10:00:00.000Z");
    const workflow: ApiWorkflowSummary = {
      id: "workflow-1",
      userId: "actor-1",
      workspaceId: null,
      name: "Example",
      description: null,
      runs: 0,
      isActive: true,
      status: "draft",
      createdAt,
      updatedAt: createdAt,
    };
    const workflowManagement = {
      duplicate: vi.fn(async () => workflow),
      delete: vi.fn(async () => undefined),
      updateMetadata: vi.fn(async () => workflow),
    };
    const application = makeApplication({ workflowManagement });

    const duplicateInput = { workflowId: "workflow-1", userId: "actor-1", name: "Copy" };
    const deleteInput = { workflowId: "workflow-1", userId: "actor-1" };
    const updateInput = {
      workflowId: "workflow-1",
      userId: "actor-1",
      updates: { name: "Renamed", status: "active" as const },
    };

    await expect(application.workflows.duplicate(duplicateInput)).resolves.toBe(workflow);
    await expect(application.workflows.delete(deleteInput)).resolves.toBeUndefined();
    await expect(application.workflows.updateMetadata(updateInput)).resolves.toBe(workflow);
    expect(workflowManagement.duplicate).toHaveBeenCalledWith(duplicateInput);
    expect(workflowManagement.delete).toHaveBeenCalledWith(deleteInput);
    expect(workflowManagement.updateMetadata).toHaveBeenCalledWith(updateInput);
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
    const workflow: ApiWorkflowSummary = {
      id: "workflow-1",
      userId: "actor-1",
      workspaceId: "workspace-1",
      name: "Example",
      description: null,
      runs: 0,
      isActive: true,
      status: "draft",
      createdAt,
      updatedAt: createdAt,
    };
    const workspaceCommands = {
      create: vi.fn(async () => workspace),
      update: vi.fn(async () => workspace),
      delete: vi.fn(async () => undefined),
    };
    const workflowWorkspaceMover = { moveToWorkspace: vi.fn(async () => workflow) };
    const application = makeApplication({ workspaceCommands, workflowWorkspaceMover });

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
    const workflows: readonly ApiWorkflowSummary[] = [{
      id: "workflow-1",
      userId: "actor-1",
      workspaceId: "workspace-1",
      name: "Example",
      description: null,
      runs: 0,
      isActive: true,
      status: "draft",
      createdAt,
      updatedAt: createdAt,
    }];
    const workspaces: readonly ApiWorkspaceWithWorkflows[] = [{
      id: "workspace-1",
      userId: "actor-1",
      name: "Workspace",
      description: null,
      createdAt,
      updatedAt: createdAt,
      workflows,
    }];
    const workspaceReader = { listByUser: vi.fn(async () => workspaces) };
    const application = makeApplication({ workspaceReader });

    await expect(application.workspaces.listByUser("actor-1")).resolves.toBe(workspaces);
    expect(workspaceReader.listByUser).toHaveBeenCalledWith("actor-1");
  });
  it("delegates node insertion to the injected workflow node appender", async () => {
    const insertedNode = {
      id: "node-1",
      workflowId: "workflow-1",
      type: "Utility.Debug",
      config: { meta: { label: "Debug" } },
      positionX: 120,
      positionY: 80,
    };
    const workflowNodeAppender = { addNode: vi.fn(async () => insertedNode) };
    const application = makeApplication({ workflowNodeAppender });
    const input = {
      workflowId: "workflow-1",
      userId: "actor-1",
      node: {
        id: "node-1",
        type: "Utility.Debug",
        position: { x: 120, y: 80 },
        config: { meta: { label: "Debug" } },
      },
    };

    await expect(application.workflows.addNode(input)).resolves.toBe(insertedNode);
    expect(workflowNodeAppender.addNode).toHaveBeenCalledWith(input);
  });

  it("delegates graph and graph-state reads to the injected reader", async () => {
    const graph = {
      nodes: [{
        id: "node-1",
        workflowId: "workflow-1",
        type: "Utility.Debug",
        config: { meta: { label: "Debug" } },
        positionX: 10,
        positionY: 20,
      }],
      edges: [{
        id: "edge-1",
        workflowId: "workflow-1",
        source: "node-1",
        target: "node-2",
        sourceHandle: "out",
        targetHandle: null,
        config: {},
      }],
    };
    const globalVariables = [{
      id: "variable-1",
      workflowId: "workflow-1",
      key: "TOKEN",
      value: "value",
      type: "string",
      createdAt: new Date("2026-12-10T10:00:00.000Z"),
      updatedAt: new Date("2026-12-10T10:00:00.000Z"),
    }];
    const workflowGraphReader = {
      getGraph: vi.fn(async () => graph),
      getGraphState: vi.fn(async () => ({ graph, globalVariables })),
    };
    const application = makeApplication({ workflowGraphReader });
    const input = { workflowId: "workflow-1", userId: "actor-1" };

    await expect(application.workflows.getGraph(input)).resolves.toBe(graph);
    await expect(application.workflows.getGraphState(input)).resolves.toEqual({ graph, globalVariables });
    expect(workflowGraphReader.getGraph).toHaveBeenCalledWith(input);
    expect(workflowGraphReader.getGraphState).toHaveBeenCalledWith(input);
  });
  it("delegates graph and global-variable persistence to the injected writer", async () => {
    const saveResult = {
      result: { nodes: [{ id: "node-1" }], edges: [{ id: "edge-1" }] },
      variables: [{ key: "TOKEN", value: "value", type: "string" }],
    };
    const workflowGraphWriter = { save: vi.fn(async () => saveResult) };
    const application = makeApplication({ workflowGraphWriter });
    const input = {
      workflowId: "workflow-1",
      userId: "actor-1",
      nodes: [{ id: "node-1" }],
      edges: [{ id: "edge-1" }],
      globalVariables: [{ key: "TOKEN", value: "value", type: "string" }],
    };

    await expect(application.workflows.saveGraph(input)).resolves.toBe(saveResult);
    expect(workflowGraphWriter.save).toHaveBeenCalledWith(input);
  });

  it("delegates workflow execution history reads to the injected reader", async () => {
    const startedAt = new Date("2026-12-10T10:15:00.000Z");
    const executions = [{
      id: "execution-1",
      workflowId: "workflow-1",
      userId: "actor-1",
      workflowVersionId: null,
      status: "success" as const,
      startedAt,
      finishedAt: startedAt,
      result: { ok: true },
    }];
    const workflowExecutionReader = { listByWorkflow: vi.fn(async () => executions) };
    const application = makeApplication({ workflowExecutionReader });
    const input = { workflowId: "workflow-1", userId: "actor-1" };

    await expect(application.workflows.listExecutionsByWorkflow(input)).resolves.toBe(executions);
    expect(workflowExecutionReader.listByWorkflow).toHaveBeenCalledWith(input);
  });

});