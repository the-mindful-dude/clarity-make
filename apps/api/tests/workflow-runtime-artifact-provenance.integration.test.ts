import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabaseClient } from "@neuron/db/server";
import { createPostgresPersistenceAdapter } from "@repo/core/server";

const databaseUrl = process.env.DATABASE_URL;
const describeWithDatabase = databaseUrl ? describe : describe.skip;

describeWithDatabase("PostgreSQL deployment artifact/version provenance", () => {
    const client = databaseUrl ? createDatabaseClient(databaseUrl) : undefined;
    const persistence = client ? createPostgresPersistenceAdapter(client) : undefined;

    const userId = randomUUID();
    const otherUserId = randomUUID();
    const organizationId = randomUUID();
    const workspaceId = randomUUID();
    const workflowId = randomUUID();
    const otherWorkflowId = randomUUID();
    const workflowVersionA = randomUUID();
    const workflowVersionB = randomUUID();
    const otherWorkflowVersion = randomUUID();
    const runtimeArtifactA = randomUUID();
    const runtimeArtifactB = randomUUID();
    const otherWorkflowRuntimeArtifact = randomUUID();
    const deploymentId = randomUUID();
    const executionId = randomUUID();
    const legacyExecutionId = randomUUID();

    const digestA = `sha256:${"a".repeat(64)}`;
    const digestB = `sha256:${"b".repeat(64)}`;
    const otherWorkflowDigest = `sha256:${"c".repeat(64)}`;

    async function query<T extends Record<string, unknown> = Record<string, unknown>>(
        text: string,
        values: readonly unknown[] = [],
    ): Promise<readonly T[]> {
        const result = await persistence!.query<T>({ text, values });
        if (!result.ok) throw new Error(result.error.message);
        return result.value;
    }

    beforeAll(async () => {
        await query('INSERT INTO "auth"."users" ("id") VALUES ($1), ($2)', [userId, otherUserId]);
        await query(
            'WITH created AS (INSERT INTO "organizations" ("id", "name", "created_by") VALUES ($1, $2, $3) RETURNING "id") INSERT INTO "organization_memberships" ("organization_id", "user_id", "role") SELECT "id", $3, \'owner\' FROM created',
            [organizationId, `provenance-${organizationId}`, userId],
        );
        await query(
            'INSERT INTO "workspaces" ("id", "organization_id", "name", "user_id") VALUES ($1, $2, $3, $4)',
            [workspaceId, organizationId, `provenance-${workspaceId}`, userId],
        );
        await query(
            'INSERT INTO "workflows" ("id", "user_id", "workspace_id", "name") VALUES ($1, $2, $3, $4), ($5, $2, $3, $6)',
            [workflowId, userId, workspaceId, `provenance-${workflowId}`, otherWorkflowId, `provenance-${otherWorkflowId}`],
        );
        await query(
            'INSERT INTO "workflow_versions" ("id", "workflow_id", "version_number", "nodes", "edges") VALUES ($1, $2, 1, \'[]\'::jsonb, \'[]\'::jsonb), ($3, $2, 2, \'[]\'::jsonb, \'[]\'::jsonb), ($4, $5, 1, \'[]\'::jsonb, \'[]\'::jsonb)',
            [workflowVersionA, workflowId, workflowVersionB, otherWorkflowVersion, otherWorkflowId],
        );
        await query(
            'INSERT INTO "workflow_runtime_artifacts" ("id", "workflow_version_id", "provider_id", "canonical_digest", "artifact_format", "artifact_id", "artifact_revision") VALUES ($1, $2, \'xiron\', $3, \'xiron-assembly\', \'artifact-a\', \'1\'), ($4, $5, \'xiron\', $6, \'xiron-assembly\', \'artifact-b\', \'2\'), ($7, $8, \'xiron\', $9, \'xiron-assembly\', \'artifact-c\', \'3\')',
            [runtimeArtifactA, workflowVersionA, digestA, runtimeArtifactB, workflowVersionB, digestB, otherWorkflowRuntimeArtifact, otherWorkflowVersion, otherWorkflowDigest],
        );
        await query(
            'UPDATE "workflow_versions" SET "artifact_format" = $2, "artifact_digest" = $3, "artifact_content" = $4::jsonb WHERE "id" = $1',
            [workflowVersionA, "clarity-assembly-v1", digestA, JSON.stringify({ schemaVersion: 1, workflowId, revision: 1, nodes: [], edges: [] })],
        );
    });

    afterAll(async () => {
        try {
            if (persistence) {
                await query('DELETE FROM "project_github_repositories" WHERE "project_id" = ANY($1::uuid[])', [[workflowId, otherWorkflowId]]);
                await query('DELETE FROM "executions" WHERE "id" = ANY($1::uuid[])', [[executionId, legacyExecutionId]]);
                await query('DELETE FROM "deployed_workflows" WHERE "id" = $1', [deploymentId]);
                await query('DELETE FROM "workflows" WHERE "id" = ANY($1::uuid[])', [[workflowId, otherWorkflowId]]);
                await query('DELETE FROM "workspaces" WHERE "id" = $1', [workspaceId]);
                await query('DELETE FROM "organizations" WHERE "id" = $1', [organizationId]);
                await query('DELETE FROM "auth"."users" WHERE "id" = ANY($1::uuid[])', [[userId, otherUserId]]);
            }
        } finally {
            if (client) await client.end({ timeout: 5 });
        }
    });

    it("rejects cross-version mappings and cross-workflow version pins while accepting the matching pair", async () => {
        const deploymentInsert = 'INSERT INTO "deployed_workflows" ("id", "workflow_id", "workflow_version_id", "runtime_artifact_id", "user_id", "nodes", "edges", "name") VALUES ($1, $2, $3, $5, $4, \'[]\'::jsonb, \'[]\'::jsonb, \'provenance-test\')';

        await expect(query(
            deploymentInsert,
            [deploymentId, workflowId, workflowVersionA, userId, runtimeArtifactB],
        )).rejects.toThrow();

        await expect(query(
            deploymentInsert,
            [deploymentId, workflowId, otherWorkflowVersion, userId, otherWorkflowRuntimeArtifact],
        )).rejects.toThrow();

        await expect(query(
            deploymentInsert,
            [deploymentId, workflowId, workflowVersionA, otherUserId, runtimeArtifactA],
        )).rejects.toThrow();

        await expect(query(
            `${deploymentInsert} RETURNING "id"`,
            [deploymentId, workflowId, workflowVersionA, userId, runtimeArtifactA],
        )).resolves.toEqual([{ id: deploymentId }]);

        await expect(query(
            'UPDATE "workflow_runtime_artifacts" SET "artifact_id" = $2 WHERE "id" = $1',
            [runtimeArtifactA, "replaced-artifact"],
        )).rejects.toThrow();

        await expect(query(
            'SELECT "artifact_id" FROM "workflow_runtime_artifacts" WHERE "id" = $1',
            [runtimeArtifactA],
        )).resolves.toEqual([{ artifact_id: "artifact-a" }]);

        await expect(query(
            'UPDATE "workflow_versions" SET "artifact_digest" = $2 WHERE "id" = $1',
            [workflowVersionA, digestB],
        )).rejects.toThrow();

        await expect(query(
            'SELECT "artifact_digest" FROM "workflow_versions" WHERE "id" = $1',
            [workflowVersionA],
        )).resolves.toEqual([{ artifact_digest: digestA }]);

        await expect(query(
            'UPDATE "workflow_versions" SET "nodes" = $2::jsonb WHERE "id" = $1',
            [workflowVersionA, JSON.stringify([{ id: "tampered", type: "trigger", config: {} }])],
        )).rejects.toThrow();

        await expect(query(
            'SELECT "nodes" FROM "workflow_versions" WHERE "id" = $1',
            [workflowVersionA],
        )).resolves.toEqual([{ nodes: [] }]);
    });

    it("rejects an execution pinned to another workflow's version", async () => {
        const insert = 'INSERT INTO "executions" ("id", "workflow_id", "workflow_version_id", "user_id") VALUES ($1, $2, $3, $4) RETURNING "id"';

        await expect(query(
            insert,
            [executionId, workflowId, otherWorkflowVersion, userId],
        )).rejects.toThrow();

        await expect(query(
            insert,
            [executionId, workflowId, workflowVersionA, otherUserId],
        )).rejects.toThrow();

        await expect(query(
            insert,
            [executionId, workflowId, workflowVersionA, userId],
        )).resolves.toEqual([{ id: executionId }]);

        // Legacy executions without a pinned version remain valid.
        await expect(query(
            insert,
            [legacyExecutionId, workflowId, null, userId],
        )).resolves.toEqual([{ id: legacyExecutionId }]);
    });
});
