import type { Result } from "@repo/core";
import type {
  AccessTokenAuthenticator,
  AuthenticationError,
  AuthenticatedPrincipal,
} from "@repo/core/server";

import type { RealtimeTransport } from "@repo/core";
import { workflowBroadcast, workflowRuntimeBroadcast } from "../server/realtime.js";
export type { RealtimeTransport } from "@repo/core";

export interface WorkflowRealtimePublisher {
  dispatch(type: string, payload: object): Promise<void>;
}

export interface ApiWorkflowSummary {
  readonly id: string;
  readonly userId: string;
  readonly workspaceId: string | null;
  readonly name: string;
  readonly description: string | null;
  readonly runs: number | null;
  readonly isActive: boolean;
  readonly status: "draft" | "active" | "archived";
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface WorkflowListReader {
  listByUser(userId: string): Promise<readonly ApiWorkflowSummary[]>;
}

export interface CreateWorkflowInput {
  readonly userId: string;
  readonly name: string;
  readonly description?: string;
  readonly workspaceId?: string;
}

export interface CreateWorkflowFromTemplateInput extends CreateWorkflowInput {
  readonly templateId: string;
}

export interface WorkflowCreator {
  create(input: CreateWorkflowInput): Promise<ApiWorkflowSummary>;
  createFromTemplate(input: CreateWorkflowFromTemplateInput): Promise<ApiWorkflowSummary>;
}

export interface ApiWorkflowExecutionSummary {
  readonly id: string;
  readonly workflowId: string;
  readonly userId: string;
  readonly workflowVersionId: string | null;
  readonly status: "pending" | "running" | "success" | "failed";
  readonly startedAt: Date;
  readonly finishedAt: Date | null;
  readonly result: unknown;
}

export interface WorkflowExecutionReader {
  listByWorkflow(input: { readonly workflowId: string; readonly userId: string }): Promise<readonly ApiWorkflowExecutionSummary[]>;
}

export interface WorkflowManagement {
  duplicate(input: { readonly workflowId: string; readonly userId: string; readonly name?: string }): Promise<ApiWorkflowSummary>;
  delete(input: { readonly workflowId: string; readonly userId: string }): Promise<void>;
  updateMetadata(input: {
    readonly workflowId: string;
    readonly userId: string;
    readonly updates: {
      readonly name?: string;
      readonly description?: string | null;
      readonly status?: "draft" | "active" | "archived";
      readonly isActive?: boolean;
    };
  }): Promise<ApiWorkflowSummary | null>;
}

export interface ApiWorkspaceSummary {
  readonly id: string;
  readonly userId: string;
  readonly name: string;
  readonly description: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface ApiWorkspaceWithWorkflows extends ApiWorkspaceSummary {
  readonly workflows: readonly ApiWorkflowSummary[];
}

export interface WorkspaceListReader {
  listByUser(userId: string): Promise<readonly ApiWorkspaceWithWorkflows[]>;
}

export interface CreateWorkspaceInput {
  readonly userId: string;
  readonly name: string;
  readonly description?: string;
}

export interface UpdateWorkspaceInput {
  readonly id: string;
  readonly userId: string;
  readonly data: {
    readonly name?: string;
    readonly description?: string | null;
  };
}

export interface WorkspaceCommands {
  create(input: CreateWorkspaceInput): Promise<ApiWorkspaceSummary | undefined>;
  update(input: UpdateWorkspaceInput): Promise<ApiWorkspaceSummary | undefined>;
  delete(input: { readonly id: string; readonly userId: string }): Promise<void>;
}

export interface WorkflowWorkspaceMover {
  moveToWorkspace(input: {
    readonly workflowId: string;
    readonly workspaceId: string | null;
    readonly userId: string;
  }): Promise<ApiWorkflowSummary | undefined>;
}

export interface ApiWorkflowNode {
  readonly id: string;
  readonly workflowId: string;
  readonly type: string;
  readonly config: unknown;
  readonly positionX: number | null;
  readonly positionY: number | null;
}

export interface AddWorkflowNodeInput {
  readonly workflowId: string;
  readonly userId: string;
  readonly node: {
    readonly id: string;
    readonly type: string;
    readonly position: { readonly x: number; readonly y: number };
    readonly config: unknown;
  };
}

export interface WorkflowNodeAppender {
  addNode(input: AddWorkflowNodeInput): Promise<ApiWorkflowNode | undefined>;
}

export interface ApiWorkflowGraphNode {
  readonly id: string;
  readonly workflowId: string;
  readonly type: string;
  readonly config: unknown;
  readonly positionX: number | null;
  readonly positionY: number | null;
}

export interface ApiWorkflowGraphEdge {
  readonly id: string;
  readonly workflowId: string;
  readonly source: string;
  readonly target: string;
  readonly sourceHandle: string;
  readonly targetHandle: string | null;
  readonly config: unknown;
}

export interface ApiWorkflowGraph {
  readonly nodes: readonly ApiWorkflowGraphNode[];
  readonly edges: readonly ApiWorkflowGraphEdge[];
}

export interface ApiGlobalVariableSummary {
  readonly id: string;
  readonly workflowId: string;
  readonly key: string;
  readonly value: string | null;
  readonly type: string;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface ApiWorkflowGraphState {
  readonly graph: ApiWorkflowGraph;
  readonly globalVariables: readonly ApiGlobalVariableSummary[];
}

export interface WorkflowGraphReader {
  getGraph(input: { readonly workflowId: string; readonly userId: string }): Promise<ApiWorkflowGraph>;
  getGraphState(input: { readonly workflowId: string; readonly userId: string }): Promise<ApiWorkflowGraphState>;
}

export interface SaveWorkflowGraphInput {
  readonly workflowId: string;
  readonly userId: string;
  readonly nodes: readonly unknown[];
  readonly edges: readonly unknown[];
  readonly globalVariables: readonly unknown[];
}

export interface SaveWorkflowGraphResult {
  readonly result: {
    readonly nodes: readonly unknown[];
    readonly edges: readonly unknown[];
  };
  readonly variables: readonly unknown[];
}

export interface WorkflowGraphWriter {
  save(input: SaveWorkflowGraphInput): Promise<SaveWorkflowGraphResult>;
}

export interface ApiApplication {
  readonly workflows: {
    listByUser(userId: string): Promise<readonly ApiWorkflowSummary[]>;
    create(input: CreateWorkflowInput): Promise<ApiWorkflowSummary>;
    createFromTemplate(input: CreateWorkflowFromTemplateInput): Promise<ApiWorkflowSummary>;
    duplicate(input: { readonly workflowId: string; readonly userId: string; readonly name?: string }): Promise<ApiWorkflowSummary>;
    delete(input: { readonly workflowId: string; readonly userId: string }): Promise<void>;
    listExecutionsByWorkflow(input: { readonly workflowId: string; readonly userId: string }): Promise<readonly ApiWorkflowExecutionSummary[]>;
    updateMetadata(input: {
      readonly workflowId: string;
      readonly userId: string;
      readonly updates: {
        readonly name?: string;
        readonly description?: string | null;
        readonly status?: "draft" | "active" | "archived";
        readonly isActive?: boolean;
      };
    }): Promise<ApiWorkflowSummary | null>;
    moveToWorkspace(input: {
      readonly workflowId: string;
      readonly workspaceId: string | null;
      readonly userId: string;
    }): Promise<ApiWorkflowSummary | undefined>;
    addNode(input: AddWorkflowNodeInput): Promise<ApiWorkflowNode | undefined>;
    getGraph(input: { readonly workflowId: string; readonly userId: string }): Promise<ApiWorkflowGraph>;
    getGraphState(input: { readonly workflowId: string; readonly userId: string }): Promise<ApiWorkflowGraphState>;
    saveGraph(input: SaveWorkflowGraphInput): Promise<SaveWorkflowGraphResult>;
  };
  readonly workspaces: {
    listByUser(userId: string): Promise<readonly ApiWorkspaceWithWorkflows[]>;
    create(input: CreateWorkspaceInput): Promise<ApiWorkspaceSummary | undefined>;
    update(input: UpdateWorkspaceInput): Promise<ApiWorkspaceSummary | undefined>;
    delete(input: { readonly id: string; readonly userId: string }): Promise<void>;
  };
  readonly realtime: {
    workflow(workflowId: string): WorkflowRealtimePublisher;
    workflowRuntime(workflowId: string): WorkflowRealtimePublisher;
  };
  readonly authentication: {
    authenticateAccessToken(
      accessToken: string,
    ): Promise<Result<AuthenticatedPrincipal, AuthenticationError>>;
  };
}

export interface ApiApplicationOptions {
  readonly authenticator: AccessTokenAuthenticator;
  readonly realtimeTransport: RealtimeTransport;
  readonly workflowReader: WorkflowListReader;
  readonly workflowCreator: WorkflowCreator;
  readonly workflowManagement: WorkflowManagement;
  readonly workflowExecutionReader: WorkflowExecutionReader;
  readonly workspaceCommands: WorkspaceCommands;
  readonly workspaceReader: WorkspaceListReader;
  readonly workflowWorkspaceMover: WorkflowWorkspaceMover;
  readonly workflowNodeAppender: WorkflowNodeAppender;
  readonly workflowGraphReader: WorkflowGraphReader;
  readonly workflowGraphWriter: WorkflowGraphWriter;
}

/** Creates the server-side application facade from provider-neutral ports. */
export function createApiApplication(options: ApiApplicationOptions): ApiApplication {
  return {
    workflows: {
      listByUser: (userId) => options.workflowReader.listByUser(userId),
      create: (input) => options.workflowCreator.create(input),
      createFromTemplate: (input) => options.workflowCreator.createFromTemplate(input),
      duplicate: (input) => options.workflowManagement.duplicate(input),
      delete: (input) => options.workflowManagement.delete(input),
      updateMetadata: (input) => options.workflowManagement.updateMetadata(input),
      listExecutionsByWorkflow: (input) => options.workflowExecutionReader.listByWorkflow(input),
      moveToWorkspace: (input) => options.workflowWorkspaceMover.moveToWorkspace(input),
      addNode: (input) => options.workflowNodeAppender.addNode(input),
      getGraph: (input) => options.workflowGraphReader.getGraph(input),
      getGraphState: (input) => options.workflowGraphReader.getGraphState(input),
      saveGraph: (input) => options.workflowGraphWriter.save(input),
    },
    workspaces: {
      listByUser: (userId) => options.workspaceReader.listByUser(userId),
      create: (input) => options.workspaceCommands.create(input),
      update: (input) => options.workspaceCommands.update(input),
      delete: (input) => options.workspaceCommands.delete(input),
    },
    realtime: {
      workflow: (workflowId) => workflowBroadcast(options.realtimeTransport, workflowId),
      workflowRuntime: (workflowId) => workflowRuntimeBroadcast(options.realtimeTransport, workflowId),
    },
    authentication: {
      authenticateAccessToken: (accessToken) => options.authenticator.authenticate(accessToken),
    },
  };
}
