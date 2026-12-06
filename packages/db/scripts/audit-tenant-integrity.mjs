#!/usr/bin/env node
/**
 * Read-only tenant-integrity audit for the Clarity Make PostgreSQL schema.
 *
 * Usage:
 *   DATABASE_URL=... node packages/db/scripts/audit-tenant-integrity.mjs
 *
 * The audit opens a READ ONLY transaction and never changes application data.
 * It reports counts and a bounded sample of offending identifiers. A non-zero
 * exit code means findings exist; it does not attempt to repair them.
 */
import dotenv from "dotenv";
import { fileURLToPath } from "node:url";
import postgres from "postgres";

dotenv.config({ path: fileURLToPath(new URL("../../../.env", import.meta.url)) });

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
    console.error("DATABASE_URL is required.");
    process.exit(2);
}

const checks = [
    {
        id: "workspace_owner_missing",
        description: "Workspace owner does not exist in auth.users (workspaces.user_id currently has no FK).",
        query: `
            SELECT w.id AS workspace_id, w.user_id
            FROM public.workspaces w
            LEFT JOIN auth.users u ON u.id = w.user_id
            WHERE u.id IS NULL
        `,
    },
    {
        id: "workflow_workspace_owner_mismatch",
        description: "A workflow is assigned to a workspace owned by a different user.",
        query: `
            SELECT f.id AS workflow_id, f.user_id AS workflow_user_id,
                   w.id AS workspace_id, w.user_id AS workspace_user_id
            FROM public.workflows f
            JOIN public.workspaces w ON w.id = f.workspace_id
            WHERE f.user_id <> w.user_id
        `,
    },
    {
        id: "execution_workflow_owner_mismatch",
        description: "An execution user differs from the owning workflow user.",
        query: `
            SELECT e.id AS execution_id, e.user_id AS execution_user_id,
                   f.id AS workflow_id, f.user_id AS workflow_user_id
            FROM public.executions e
            JOIN public.workflows f ON f.id = e.workflow_id
            WHERE e.user_id <> f.user_id
        `,
    },
    {
        id: "execution_workflow_version_mismatch",
        description: "An execution references a workflow version belonging to another workflow.",
        query: `
            SELECT e.id AS execution_id, e.workflow_id,
                   e.workflow_version_id, v.workflow_id AS version_workflow_id
            FROM public.executions e
            JOIN public.workflow_versions v ON v.id = e.workflow_version_id
            WHERE e.workflow_version_id IS NOT NULL
              AND e.workflow_id <> v.workflow_id
        `,
    },
    {
        id: "execution_log_relationship_mismatch",
        description: "An execution log's execution, workflow, or user tuple is inconsistent.",
        query: `
            SELECT l.id AS execution_log_id, l.execution_id,
                   l.workflow_id AS log_workflow_id, l.user_id AS log_user_id,
                   e.workflow_id AS execution_workflow_id, e.user_id AS execution_user_id,
                   f.user_id AS workflow_user_id
            FROM public.execution_logs l
            JOIN public.executions e ON e.id = l.execution_id
            JOIN public.workflows f ON f.id = e.workflow_id
            WHERE l.workflow_id <> e.workflow_id
               OR l.user_id <> e.user_id
               OR l.user_id <> f.user_id
        `,
    },
    {
        id: "deployment_workflow_owner_mismatch",
        description: "A deployment user differs from the owning workflow user.",
        query: `
            SELECT d.id AS deployment_id, d.workflow_id,
                   d.user_id AS deployment_user_id, f.user_id AS workflow_user_id
            FROM public.deployed_workflows d
            JOIN public.workflows f ON f.id = d.workflow_id
            WHERE d.user_id <> f.user_id
        `,
    },
    {
        id: "duplicate_global_variable_keys",
        description: "A workflow contains duplicate global-variable keys; current schema has no unique (workflow_id, key) constraint.",
        query: `
            SELECT workflow_id, key, count(*)::int AS duplicate_count
            FROM public.global_variables
            GROUP BY workflow_id, key
            HAVING count(*) > 1
        `,
    },
];

const sql = postgres(connectionString, {
    max: 1,
    connect_timeout: 10,
    idle_timeout: 5,
    onnotice: () => {},
});

try {
    const results = await sql.begin(async (tx) => {
        await tx.unsafe("SET TRANSACTION READ ONLY");
        await tx.unsafe("SET LOCAL statement_timeout = '15s'");

        const output = [];
        for (const check of checks) {
            const rows = await tx.unsafe(`${check.query} LIMIT 20`);
            const [{ count }] = await tx.unsafe(
                `SELECT count(*)::int AS count FROM (${check.query}) AS audit_findings`,
            );
            output.push({
                id: check.id,
                description: check.description,
                count,
                sample: rows,
            });
        }
        return output;
    });

    const findingCount = results.reduce((sum, result) => sum + result.count, 0);
    console.log(JSON.stringify({
        mode: "READ ONLY",
        generatedAt: new Date().toISOString(),
        checks: results,
        findingCount,
        status: findingCount === 0 ? "clean" : "findings_detected",
    }, null, 2));

    if (findingCount > 0) process.exitCode = 1;
} catch (error) {
    console.error("Tenant-integrity audit failed:", error);
    process.exitCode = 2;
} finally {
    await sql.end({ timeout: 5 });
}
