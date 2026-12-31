import type {InferSelectModel, InferInsertModel} from "drizzle-orm";

import {
    deployedWorkflows,
    executionLogs,
    executions,
    globalVariables, vaultSecrets,
    workflowEdges,
    workflowNodes,
    workflows,
    workflowTemplates,
    workflowVersions, workflowRuntimeArtifacts, workspaces
} from "../schemas/index.js";

export type Workflow = InferSelectModel<typeof workflows>;
export type NewWorkflow = InferInsertModel<typeof workflows>;

export type WorkflowTemplate = InferSelectModel<typeof workflowTemplates>;
export type NewWorkflowTemplate = InferInsertModel<typeof workflowTemplates>;

export type WorkflowVersion = InferSelectModel<typeof workflowVersions>;
export type NewWorkflowVersion = InferInsertModel<typeof workflowVersions>;

export type Execution = InferSelectModel<typeof executions>;
export type NewExecution = InferInsertModel<typeof executions>;

export type ExecutionLog = InferSelectModel<typeof executionLogs>;
export type NewExecutionLog = InferInsertModel<typeof executionLogs>;

export type GlobalVariable = typeof globalVariables.$inferSelect;
export type NewGlobalVariable = typeof globalVariables.$inferInsert;

export type WorkflowNode = InferSelectModel<typeof workflowNodes>;
export type NewWorkflowNode = InferInsertModel<typeof workflowNodes>;

export type WorkflowEdge = InferSelectModel<typeof workflowEdges>;
export type NewWorkflowEdge = InferInsertModel<typeof workflowEdges>;

export type Vault = InferSelectModel<typeof vaultSecrets>;
export type NewVault = InferInsertModel<typeof vaultSecrets>;

export type DeployedWorkflow = InferSelectModel<typeof deployedWorkflows>;
export type NewDeployedWorkflow = InferInsertModel<typeof deployedWorkflows>;

export type Workspace = InferSelectModel<typeof workspaces>;
export type NewWorkspace = InferInsertModel<typeof workspaces>;


export type VaultPayload = {
    id: string
    name: string
    content: string
    iv: string
    tag: string
}


/** Minimal persisted deployment shape required by the execution boundary. */
export type DeploymentExecutionRecord = Pick<
    DeployedWorkflow,
    "id" | "workflowId" | "userId" | "private" | "secretKey" | "nodes" | "edges" | "workflowVersionId" | "runtimeArtifactId"
> & {
    runtimeArtifact: {
        provider: string;
        artifactId: string;
        revision: string;
        digest?: string;
        metadata?: Readonly<Record<string, unknown>>;
    } | null;
};

export type WorkflowRuntimeArtifact = InferSelectModel<typeof workflowRuntimeArtifacts>;
export type NewWorkflowRuntimeArtifact = InferInsertModel<typeof workflowRuntimeArtifacts>;
