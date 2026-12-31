import {pgTable, uuid, text, timestamp, jsonb, boolean, check, foreignKey} from "drizzle-orm/pg-core";
import {sql} from "drizzle-orm";
import {users} from "./authSchema.js";
import {workflows} from "./workflowSchema.js";
import {workflowVersions} from "./workflowVersionSchema.js";
import {workflowRuntimeArtifacts} from "./workflowRuntimeArtifactSchema.js";

export const deployedWorkflows = pgTable("deployed_workflows", {
    id: uuid("id").primaryKey().defaultRandom(),

    workflowId: uuid("workflow_id")
        .references(() => workflows.id)
        .notNull(),

    workflowVersionId: uuid("workflow_version_id")
        .references(() => workflowVersions.id, { onDelete: "restrict" }),
    runtimeArtifactId: uuid("runtime_artifact_id")
        .references(() => workflowRuntimeArtifacts.id, { onDelete: "restrict" }),

    nodes: jsonb("nodes").notNull(),
    edges: jsonb("edges").notNull(),

    userId: uuid('user_id')
        .notNull()
        .references(() => users.id, { onDelete: 'cascade' }),

    secretKey: text("secret_key"),

    name: text("name").notNull(),
    private: boolean("private").default(true).notNull(),
    isActive: boolean("status").default(true).notNull(),

    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => ({
    workflowVersionOwner: foreignKey({
        name: "deployed_workflows_workflow_version_owner_fk",
        columns: [table.workflowId, table.workflowVersionId],
        foreignColumns: [workflowVersions.workflowId, workflowVersions.id],
    }).onDelete("restrict"),
    workflowUserOwner: foreignKey({
        name: "deployed_workflows_workflow_user_owner_fk",
        columns: [table.workflowId, table.userId],
        foreignColumns: [workflows.id, workflows.userId],
    }).onDelete("restrict"),
    runtimeArtifactVersion: foreignKey({
        name: "deployed_workflows_runtime_artifact_version_fk",
        columns: [table.runtimeArtifactId, table.workflowVersionId],
        foreignColumns: [workflowRuntimeArtifacts.id, workflowRuntimeArtifacts.workflowVersionId],
    }).onDelete("restrict"),
    runtimeArtifactPair: check(
        "deployed_workflows_runtime_artifact_pair_check",
        sql`(${table.workflowVersionId} IS NULL) = (${table.runtimeArtifactId} IS NULL)`,
    ),
}));