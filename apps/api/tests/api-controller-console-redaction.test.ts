import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";

const CONTROLLER_FILES = [
    "../src/controllers/deploy.workflow.controller.ts",
    "../src/controllers/execution.controller.ts",
    "../src/controllers/workflow.controllers.ts",
    "../src/controllers/workspace.controller.ts",
] as const;
const INDEX_FILE = "../src/index.ts";
const ALL_FILES = [...CONTROLLER_FILES, INDEX_FILE];

function read(relative: string): string {
    return readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8");
}

function escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

describe("API controller logging redaction (SC-07.1)", () => {
    it("has zero raw console calls in the leased sources", () => {
        for (const file of ALL_FILES) {
            expect(read(file), file).not.toMatch(
                /console\s*\.\s*(?:log|error|warn|info|debug|dir)\s*\(/,
            );
        }
    });

    it("imports the shared redacting logger in every leased controller", () => {
        for (const file of CONTROLLER_FILES) {
            expect(read(file), file).toMatch(
                /import\s*\{\s*logger\s*\}\s*from\s*["']@repo\/shared["']/,
            );
        }
    });

    it("preserves benign deployment diagnostics as structured context", () => {
        const source = read(CONTROLLER_FILES[0]);
        expect(source).toMatch(/logger\.info\(/);
        expect(source).toContain("Deployment validated");
        expect(source).toMatch(/workflowId/);
        expect(source).toMatch(/nodeCount:\s*nodes\.length/);
        expect(source).toMatch(/edgeCount:\s*edges\.length/);
    });

    it("replaces whole-object dumps with bounded structured fields", () => {
        const deploy = read(CONTROLLER_FILES[0]);
        expect(deploy).not.toMatch(/logger\.\w+\([^)]*,\s*deployment\s*\)/);
        expect(deploy).toMatch(/deploymentId:\s*deployment\?\.id/);
        expect(deploy).toMatch(/count:\s*deployment\?\.length/);

        const executions = read(CONTROLLER_FILES[1]);
        expect(executions).not.toMatch(/logger\.\w+\([^)]*,\s*executions\s*\)/);
        expect(executions).toMatch(/count:\s*executions\?\.length/);
    });

    it("keeps progress diagnostics inside logger calls instead of dropping them", () => {
        const expected: Array<[string, string[]]> = [
            [CONTROLLER_FILES[0], ["Deploying Workflow", "Deployment validated", "[Neuron] Deployments..."]],
            [CONTROLLER_FILES[1], ["fetching executions..."]],
            [CONTROLLER_FILES[2], ["Creating workflow...", "fetching workflow graph...", "Saving Graph..."]],
            [CONTROLLER_FILES[3], ["Creating new workspace...", "Loading Workspaces...", "Assigning Workspace..."]],
        ];

        for (const [file, snippets] of expected) {
            const source = read(file);
            for (const snippet of snippets) {
                expect(source, `${file}: ${snippet}`).toContain(snippet);
                expect(source, `${file}: ${snippet} must reach the logger`).toMatch(
                    new RegExp(`logger\\.\\w+\\([^;]*${escapeRegExp(snippet)}`),
                );
            }
        }
    });

    it("routes every caught error through logger.error with the error object", () => {
        for (const file of CONTROLLER_FILES) {
            const source = read(file);
            expect(source, file).toMatch(/logger\.error\(/);
            expect(source, file).not.toMatch(/console\.error\(/);
        }
    });

    it("preserves the frozen error and success response literals", () => {
        const deploy = read(CONTROLLER_FILES[0]);
        for (const literal of [
            'error: "Missing or invalid authorization token"',
            'error: "Unauthorized"',
            'error: "Workflow ID is required"',
            'error: "Invalid deployment payload"',
            'error: "Internal server error"',
            'message: "No active deployment found for this workflow."',
            'message: "Orchestration terminated successfully."',
            'error: "Internal Orchestration Failure"',
        ]) {
            expect(deploy).toContain(literal);
        }

        const execution = read(CONTROLLER_FILES[1]);
        for (const literal of [
            '{ message: "Authentication required" }',
            '{ message: "Internal runtime role required" }',
            '{ message: "Execution not found" }',
        ]) {
            expect(execution).toContain(literal);
        }

        const workflow = read(CONTROLLER_FILES[2]);
        for (const literal of [
            '{ message: "Internal Server Error" }',
            'error: "Internal server error"',
            'message: "Graph saved successfully"',
        ]) {
            expect(workflow).toContain(literal);
        }

        const workspace = read(CONTROLLER_FILES[3]);
        for (const literal of [
            'res.status(401).json({ error: "Unauthorized" })',
            'res.status(400).json({ error: "Name is required" })',
            'res.status(500).json({ error: "Internal server error" })',
        ]) {
            expect(workspace).toContain(literal);
        }
    });

    it("derives workflow ownership from the authenticated session", () => {
        const source = read("../src/controllers/workflow.controllers.ts");
        expect(source).toContain("userId: user.id");
        expect(source).toContain("const body = req.body");
        expect(source).not.toMatch(/createWorkflow\(req\.body\)/);
        expect(source).toContain('typeof body.name !== "string"');
        expect(source).toContain('typeof body.description !== "string"');
        expect(source).toContain('typeof body.workspaceId !== "string"');
        expect(source).not.toContain("...body");
    });

    it("inserts each replacement workflow graph only once", () => {
        const source = read("../../../packages/db/src/repository/workflow.repository.ts");
        const replacement = source.split("export async function saveWorkflowGraph")[1]?.split("import type {GraphNodeV1}")[0] ?? "";
        expect(replacement.match(/tx\.insert\(workflowNodes\)/g)).toHaveLength(1);
        expect(replacement.match(/tx\.insert\(workflowEdges\)/g)).toHaveLength(1);
    });

    it("enforces workspace ownership for workflow assignment and creation", () => {
        const workflowRepository = read("../../../packages/db/src/repository/workflow.repository.ts");
        const workspaceRepository = read("../../../packages/db/src/repository/workspace.repository.ts");

        expect(workflowRepository).toContain("eq(workspaces.userId, data.userId)");
        expect(workspaceRepository).toContain("eq(workspaces.userId, params.userId)");
        expect(workspaceRepository).toContain("where: eq(workflows.userId, userId)");
        expect(workspaceRepository).not.toContain("...params.data");
        expect(workspaceRepository).toContain('typeof params.data?.name === "string"');
        const workflowController = read("../src/controllers/workflow.controllers.ts");
        expect(workflowController).not.toContain("res.status(error.statusCode)");
        expect(workflowController).toContain('error.message === "Workflow not found or unauthorized"');
    });

    it("orders vault secrets by the vault table creation timestamp", () => {
        const source = read("../../../packages/db/src/repository/vault.repository.ts");
        expect(source).toContain("desc(vaultSecrets.createdAt)");
        expect(source).not.toContain("workspaces.createdAt");
    });
});

const mocks = vi.hoisted(() => ({
    info: vi.fn(),
    warn: vi.fn(),
    debug: vi.fn(),
    error: vi.fn(),
    createWorkspace: vi.fn(),
    createWorkflow: vi.fn(),
    addNodeToWorkflow: vi.fn(),
    getWorkflowGraph: vi.fn(),
    getGlobalVariables: vi.fn(),
    readWorkflowGraphState: vi.fn(),
    saveGraph: vi.fn(),
    duplicateWorkflow: vi.fn(),
    deleteWorkflow: vi.fn(),
    updateWorkflowMetadata: vi.fn(),
    createWorkflowFromTemplate: vi.fn(),
    getWorkspacesByUser: vi.fn(),
    getWorkflowsByUser: vi.fn(),
    moveWorkflowToWorkspace: vi.fn(),
    updateWorkspace: vi.fn(),
    deleteWorkspace: vi.fn(),
    createExecution: vi.fn(),
    getExecutionsByUser: vi.fn(),
    getExecutionsByWorkflow: vi.fn(),
    getExecutionById: vi.fn(),
    updateExecutionStatus: vi.fn(),
    deleteExecution: vi.fn(),
    deleteExecutionsByWorkflow: vi.fn(),
    getExecutionMetrics: vi.fn(),
    getRecentExecutions: vi.fn(),
}));

vi.mock("@repo/shared", () => ({
    NODE_EXECUTION_START: "NODE_EXECUTION_START",
    NODE_EXECUTION_SUCCESS: "NODE_EXECUTION_SUCCESS",
    NODE_EXECUTION_ERROR: "NODE_EXECUTION_ERROR",
    logger: {
        info: mocks.info,
        warn: mocks.warn,
        debug: mocks.debug,
        error: mocks.error,
    },
}));

vi.mock("@/composition/executeWorkflow", () => ({ executeWorkflow: vi.fn() }));
vi.mock("../src/composition/providers.js", () => ({
    apiApplication: {
        workflows: {
            listByUser: mocks.getWorkflowsByUser,
            create: mocks.createWorkflow,
            createFromTemplate: mocks.createWorkflowFromTemplate,
            duplicate: mocks.duplicateWorkflow,
            delete: mocks.deleteWorkflow,
            updateMetadata: mocks.updateWorkflowMetadata,
            listExecutionsByWorkflow: mocks.getExecutionsByWorkflow,
            moveToWorkspace: mocks.moveWorkflowToWorkspace,
            addNode: mocks.addNodeToWorkflow,
            getGraph: mocks.getWorkflowGraph,
            getGraphState: mocks.readWorkflowGraphState,
            saveGraph: mocks.saveGraph,
        },
        workspaces: {
            listByUser: mocks.getWorkspacesByUser,
            create: mocks.createWorkspace,
            update: mocks.updateWorkspace,
            delete: mocks.deleteWorkspace,
        },
    },
}));
vi.mock("../src/application/index.js", () => ({
    InternalExecutionService: class {},
}));

vi.mock("@repo/db", () => ({
    createWorkspace: mocks.createWorkspace,
    createWorkflow: mocks.createWorkflow,
    addNodeToWorkflow: mocks.addNodeToWorkflow,
    getWorkflowGraph: mocks.getWorkflowGraph,
    getGlobalVariables: mocks.getGlobalVariables,
    duplicateWorkflow: mocks.duplicateWorkflow,
    deleteWorkflow: mocks.deleteWorkflow,
    updateWorkflowMetadata: mocks.updateWorkflowMetadata,
    createWorkflowFromTemplate: mocks.createWorkflowFromTemplate,
    getWorkspacesByUser: mocks.getWorkspacesByUser,
    getWorkflowsByUser: mocks.getWorkflowsByUser,
    moveWorkflowToWorkspace: mocks.moveWorkflowToWorkspace,
    updateWorkspace: mocks.updateWorkspace,
    deleteWorkspace: mocks.deleteWorkspace,
    createExecution: mocks.createExecution,
    getExecutionsByUser: mocks.getExecutionsByUser,
    getExecutionsByWorkflow: mocks.getExecutionsByWorkflow,
    getExecutionById: mocks.getExecutionById,
    updateExecutionStatus: mocks.updateExecutionStatus,
    deleteExecution: mocks.deleteExecution,
    deleteExecutionsByWorkflow: mocks.deleteExecutionsByWorkflow,
    getExecutionMetrics: mocks.getExecutionMetrics,
    getRecentExecutions: mocks.getRecentExecutions,
}));

import { createWorkspaceController, getWorkspacesController, getWorkspacesWithWorkflowsController, updateWorkspaceController, deleteWorkspaceController, assignWorkflowToWorkspaceController } from "../src/controllers/workspace.controller";
import { createWorkflowController, getWorkflowController, getWorkflowFullStateController, duplicateWorkflowController, deleteWorkflowController, updateWorkflowMetadataController, addNodeController, fetchWorkflowGraphController, saveWorkflowGraphController } from "../src/controllers/workflow.controllers";

function makeResponse() {
    return {
        statusCode: 200,
        body: undefined as unknown,
        status(code: number) {
            this.statusCode = code;
            return this;
        },
        json(payload: unknown) {
            this.body = payload;
            return this;
        },
    };
}

describe("workflow creation ownership", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("ignores a caller-supplied userId and uses the authenticated identity", async () => {
        const workflow = { id: "workflow-1", userId: "authenticated-user" };
        mocks.createWorkflow.mockResolvedValueOnce(workflow);
        const response = makeResponse();

        await createWorkflowController({
            user: { id: "authenticated-user" },
            body: { name: "  Example  ", userId: "attacker-controlled-user" },
        } as any, response as any);

        expect(mocks.createWorkflow).toHaveBeenCalledWith({
            name: "Example",
            userId: "authenticated-user",
        });
        expect(response.statusCode).toBe(201);
        expect(response.body).toEqual(workflow);
    });


    it("creates from a template using the authenticated owner rather than a body userId", async () => {
        const workflow = { id: "workflow-template-1", userId: "authenticated-user" };
        mocks.createWorkflowFromTemplate.mockResolvedValueOnce(workflow);
        const response = makeResponse();

        await createWorkflowController({
            user: { id: "authenticated-user" },
            body: {
                name: "  From template  ",
                templateId: "template-1",
                description: "Created from a template",
                workspaceId: "workspace-1",
                userId: "attacker-controlled-user",
            },
        } as any, response as any);

        expect(mocks.createWorkflowFromTemplate).toHaveBeenCalledWith({
            name: "From template",
            userId: "authenticated-user",
            templateId: "template-1",
            description: "Created from a template",
            workspaceId: "workspace-1",
        });
        expect(mocks.createWorkflow).not.toHaveBeenCalled();
        expect(response.statusCode).toBe(201);
        expect(response.body).toEqual(workflow);
    });


    it("duplicates a workflow through the API facade using the authenticated owner", async () => {
        const duplicated = { id: "copy-1", userId: "session-user" };
        mocks.duplicateWorkflow.mockResolvedValueOnce(duplicated);
        const response = makeResponse();

        await duplicateWorkflowController({
            user: { id: "session-user" },
            params: { workflowId: "source-1" },
            body: { name: "Copy", userId: "attacker-id" },
        } as any, response as any);

        expect(mocks.duplicateWorkflow).toHaveBeenCalledWith({
            workflowId: "source-1",
            userId: "session-user",
            name: "Copy",
        });
        expect(response.statusCode).toBe(201);
        expect(response.body).toEqual(duplicated);
    });

    it("deletes a workflow through the API facade using the authenticated owner", async () => {
        const response = makeResponse();

        await deleteWorkflowController({
            user: { id: "session-user" },
            params: { workflowId: "workflow-1" },
        } as any, response as any);

        expect(mocks.deleteWorkflow).toHaveBeenCalledWith({
            workflowId: "workflow-1",
            userId: "session-user",
        });
        expect(response.body).toEqual({ success: true, message: "Workflow deleted successfully" });
    });

    it("updates workflow metadata through the API facade without accepting body ownership", async () => {
        const updated = { id: "workflow-1", userId: "session-user", name: "Renamed" };
        mocks.updateWorkflowMetadata.mockResolvedValueOnce(updated);
        const response = makeResponse();

        await updateWorkflowMetadataController({
            user: { id: "session-user" },
            params: { workflowId: "workflow-1" },
            body: { name: "Renamed", status: "active", userId: "attacker-id" },
        } as any, response as any);

        expect(mocks.updateWorkflowMetadata).toHaveBeenCalledWith({
            workflowId: "workflow-1",
            userId: "session-user",
            updates: { name: "Renamed", status: "active" },
        });
        expect(response.statusCode).toBe(200);
        expect(response.body).toEqual(updated);
    });


    it("adds a workflow node through the API facade using the authenticated owner", async () => {
        const node = {
            id: "node-1",
            workflowId: "workflow-1",
            type: "Utility.Debug",
            config: { meta: { label: "Debug" } },
            positionX: 120,
            positionY: 80,
        };
        mocks.addNodeToWorkflow.mockResolvedValueOnce(node);
        const response = makeResponse();

        await addNodeController({
            user: { id: "session-user" },
            params: { workflowId: "workflow-1" },
            body: {
                node: {
                    id: "node-1",
                    type: "Utility.Debug",
                    position: { x: 120, y: 80 },
                    config: { meta: { label: "Debug" } },
                },
            },
        } as any, response as any);

        expect(mocks.addNodeToWorkflow).toHaveBeenCalledWith({
            workflowId: "workflow-1",
            userId: "session-user",
            node: {
                id: "node-1",
                type: "Utility.Debug",
                position: { x: 120, y: 80 },
                config: { meta: { label: "Debug" } },
            },
        });
        expect(response.statusCode).toBe(201);
        expect(response.body).toEqual(node);
    });



    it("saves graph and global variables through the API facade with session ownership", async () => {
        const result = { nodes: [{ id: "node-1" }], edges: [{ id: "edge-1" }] };
        const variables = [{ key: "TOKEN", value: "value", type: "string" }];
        mocks.saveGraph.mockResolvedValueOnce({ result, variables });
        const response = makeResponse();

        await saveWorkflowGraphController({
            user: { id: "session-user" },
            params: { workflowId: "workflow-1" },
            body: { graph: { nodes: result.nodes, edges: result.edges }, globalVariables: variables },
        } as any, response as any);

        expect(mocks.saveGraph).toHaveBeenCalledWith({
            workflowId: "workflow-1",
            userId: "session-user",
            nodes: result.nodes,
            edges: result.edges,
            globalVariables: variables,
        });
        expect(response.statusCode).toBe(200);
        expect(response.body).toEqual({ message: "Graph saved successfully", result, variables });
    });


    it("reads workflow execution history through the API facade with session ownership", async () => {
        const graph = { nodes: [{ id: "node-1" }], edges: [] };
        const globalVariables = [{ id: "variable-1", key: "TOKEN", value: "value", type: "string" }];
        const executions = [{ id: "execution-1", workflowId: "workflow-1", userId: "session-user" }];
        mocks.readWorkflowGraphState.mockResolvedValueOnce({ graph, globalVariables });
        mocks.getExecutionsByWorkflow.mockResolvedValueOnce(executions);
        const response = makeResponse();

        await getWorkflowFullStateController({
            user: { id: "session-user" },
            params: { workflowId: "workflow-1" },
        } as any, response as any);

        expect(mocks.getExecutionsByWorkflow).toHaveBeenCalledWith({
            workflowId: "workflow-1",
            userId: "session-user",
        });
        expect(response.statusCode).toBe(200);
        expect(response.body).toEqual({ graph, globalVariables, executions });
    });

    it("reads workflow graph state through the API facade with session ownership", async () => {
        const graph = { nodes: [{ id: "node-1" }], edges: [] };
        const globalVariables = [{ id: "variable-1", key: "TOKEN", value: "value", type: "string" }];
        mocks.readWorkflowGraphState.mockResolvedValueOnce({ graph, globalVariables });
        const response = makeResponse();

        await fetchWorkflowGraphController({
            user: { id: "session-user" },
            params: { workflowId: "workflow-1" },
        } as any, response as any);

        expect(mocks.readWorkflowGraphState).toHaveBeenCalledWith({
            workflowId: "workflow-1",
            userId: "session-user",
        });
        expect(response.statusCode).toBe(200);
        expect(response.body).toEqual({ graph, globalVariables });
    });

    it("rejects missing or blank workflow names before persistence", async () => {
        const response = makeResponse();

        await createWorkflowController({
            user: { id: "authenticated-user" },
            body: { name: "   " },
        } as any, response as any);

        expect(mocks.createWorkflow).not.toHaveBeenCalled();
        expect(response.statusCode).toBe(400);
        expect(response.body).toEqual({ error: "Name is required" });
    });
});


describe("workflow listing application facade", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("passes the authenticated actor to the API workflow reader", async () => {
        const workflows = [{ id: "workflow-1", userId: "session-user" }];
        mocks.getWorkflowsByUser.mockResolvedValueOnce(workflows);
        const response = makeResponse();

        await getWorkflowController(
            { user: { id: "session-user" } } as any,
            response as any,
        );

        expect(mocks.getWorkflowsByUser).toHaveBeenCalledWith("session-user");
        expect(response.statusCode).toBe(200);
        expect(response.body).toEqual({ data: workflows });
    });


    it("lists workspaces through the API facade for the authenticated owner", async () => {
        const workspaces = [{ id: "workspace-1", userId: "session-user", workflows: [] }];
        mocks.getWorkspacesByUser.mockResolvedValueOnce(workspaces);
        const response = makeResponse();

        await getWorkspacesController(
            { user: { id: "session-user" } } as any,
            response as any,
        );

        expect(mocks.getWorkspacesByUser).toHaveBeenCalledWith("session-user");
        expect(response.statusCode).toBe(200);
        expect(response.body).toEqual({ data: workspaces });
    });

    it("uses the API workspace and workflow readers when composing their lists", async () => {
        const workspaces = [{ id: "workspace-1" }];
        const workflows = [{ id: "workflow-1", userId: "session-user" }];
        mocks.getWorkspacesByUser.mockResolvedValueOnce(workspaces);
        mocks.getWorkflowsByUser.mockResolvedValueOnce(workflows);
        const response = makeResponse();

        await getWorkspacesWithWorkflowsController(
            { user: { id: "session-user" } } as any,
            response as any,
        );

        expect(mocks.getWorkspacesByUser).toHaveBeenCalledWith("session-user");
        expect(mocks.getWorkflowsByUser).toHaveBeenCalledWith("session-user");
        expect(response.statusCode).toBe(200);
        expect(response.body).toEqual({ workspaces, workflows });
    });
});

describe("workspace controller runtime logging", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });


    it("updates only supported workspace fields through the API facade", async () => {
        const updated = { id: "workspace-1", userId: "user-1", name: "Updated" };
        mocks.updateWorkspace.mockResolvedValueOnce(updated);
        const response = makeResponse();

        await updateWorkspaceController({
            user: { id: "user-1" },
            params: { id: "workspace-1" },
            body: { name: "Updated", description: null, userId: "attacker-id" },
        } as any, response as any);

        expect(mocks.updateWorkspace).toHaveBeenCalledWith({
            id: "workspace-1",
            userId: "user-1",
            data: { name: "Updated", description: null },
        });
        expect(response.statusCode).toBe(200);
        expect(response.body).toEqual(updated);
    });

    it("deletes a workspace using the authenticated owner through the facade", async () => {
        const response = makeResponse();

        await deleteWorkspaceController({
            user: { id: "user-1" },
            params: { id: "workspace-1" },
        } as any, response as any);

        expect(mocks.deleteWorkspace).toHaveBeenCalledWith({ id: "workspace-1", userId: "user-1" });
        expect(response.statusCode).toBe(204);
    });

    it("assigns a workflow using the authenticated owner through the facade", async () => {
        const result = { id: "workflow-1", workspaceId: "workspace-1" };
        mocks.moveWorkflowToWorkspace.mockResolvedValueOnce(result);
        const response = makeResponse();

        await assignWorkflowToWorkspaceController({
            user: { id: "user-1" },
            body: { workflowId: "workflow-1", workspaceId: "workspace-1", userId: "attacker-id" },
        } as any, response as any);

        expect(mocks.moveWorkflowToWorkspace).toHaveBeenCalledWith({
            workflowId: "workflow-1",
            workspaceId: "workspace-1",
            userId: "user-1",
        });
        expect(response.statusCode).toBe(200);
        expect(response.body).toEqual({
            message: "Workflow reassigned successfully",
            result,
        });
    });

    it("emits progress through the shared logger and keeps the 201 body", async () => {
        const workspace = { id: "workspace-1" };
        mocks.createWorkspace.mockResolvedValueOnce(workspace);
        const response = makeResponse();

        await createWorkspaceController(
            { user: { id: "user-1" }, body: { name: "test" } } as any,
            response as any,
        );

        expect(response.statusCode).toBe(201);
        expect(response.body).toEqual(workspace);
        expect(mocks.info).toHaveBeenCalledWith("WorkspaceController", "Creating new workspace...");
    });

    it("routes caught failures through logger.error and keeps the 500 body", async () => {
        const failure = new Error("write failed with nrn_live_abcdef123456");
        mocks.createWorkspace.mockRejectedValueOnce(failure);
        const response = makeResponse();

        await createWorkspaceController(
            { user: { id: "user-1" }, body: { name: "test" } } as any,
            response as any,
        );

        expect(response.statusCode).toBe(500);
        expect(response.body).toEqual({ error: "Internal server error" });
        expect(mocks.error).toHaveBeenCalledWith("WorkspaceController", "Create Workspace Error", failure);
    });
});
