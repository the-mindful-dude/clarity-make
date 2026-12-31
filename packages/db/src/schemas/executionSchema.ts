import {
    pgTable,
    check,
    uuid,
    text,
    integer,
    boolean,
    jsonb,
    timestamp, pgEnum, uniqueIndex, foreignKey,
} from "drizzle-orm/pg-core"
import { workflows } from "./workflowSchema.js"
import { workflowVersions } from "./workflowVersionSchema.js"
import {users} from "./authSchema.js";
import {relations, sql} from "drizzle-orm";
import {executionLogs} from "./executionLogSchema.js";

export const executionStatusEnum = pgEnum("execution_status", [
    "pending",
    "running",
    "success",
    "failed",
    "timeout",
    "cancelled",
])

export const executions = pgTable("executions", {
    id: uuid("id")
        .primaryKey()
        .unique()
        .defaultRandom(),

    workflowId: uuid("workflow_id")
        .notNull()
        .references(() => workflows.id),

    userId: uuid('user_id')
        .notNull()
        .references(() => users.id, { onDelete: 'cascade' }),

    workflowVersionId: uuid("workflow_version_id"),

    status: executionStatusEnum("status").notNull().default("pending"),

    startedAt: timestamp("started_at", { withTimezone: true })
        .defaultNow()
        .notNull(),

    finishedAt: timestamp("finished_at", { withTimezone: true }),

    result: jsonb("result"),
    runtimeProviderId: text("runtime_provider_id"),
    runtimeInstanceId: text("runtime_instance_id"),
    runtimeExecutionId: text("runtime_execution_id"),
    runtimeProviderStatus: text("runtime_provider_status"),
    runtimeCleanupRequired: boolean("runtime_cleanup_required").notNull().default(false),
    runtimeReconciliationFailureCount: integer("runtime_reconciliation_failure_count").notNull().default(0),
    runtimeReconciliationLeaseToken: text("runtime_reconciliation_lease_token"),
    runtimeReconciliationLeaseUntil: timestamp("runtime_reconciliation_lease_until", { withTimezone: true }),
}, (table) => ({
    runtimeIdentityUnique: uniqueIndex("executions_runtime_identity_uidx")
        .on(table.runtimeProviderId, table.runtimeInstanceId, table.runtimeExecutionId),
    workflowVersionOwner: foreignKey({
        name: "executions_workflow_version_owner_fk",
        columns: [table.workflowId, table.workflowVersionId],
        foreignColumns: [workflowVersions.workflowId, workflowVersions.id],
    }).onDelete("restrict"),
    workflowUserOwner: foreignKey({
        name: "executions_workflow_user_owner_fk",
        columns: [table.workflowId, table.userId],
        foreignColumns: [workflows.id, workflows.userId],
    }).onDelete("restrict"),
    runtimeReconciliationFailureCountNonnegative: check(
        "executions_runtime_reconciliation_failure_count_nonnegative_check",
        sql`${table.runtimeReconciliationFailureCount} >= 0`,
    ),
    runtimeIdentityComplete: check(
        "executions_runtime_identity_complete_check",
        sql`(
            (${table.runtimeProviderId} IS NULL AND ${table.runtimeInstanceId} IS NULL AND ${table.runtimeExecutionId} IS NULL)
            OR
            (${table.runtimeProviderId} IS NOT NULL AND length(btrim(${table.runtimeProviderId})) > 0
             AND ${table.runtimeInstanceId} IS NOT NULL AND length(btrim(${table.runtimeInstanceId})) > 0
             AND ${table.runtimeExecutionId} IS NOT NULL AND length(btrim(${table.runtimeExecutionId})) > 0)
        )`,
    ),
}))

// Relations
export const executionRelations = relations(
    executions,
    ({ one, many }) => ({
        workflow: one(workflows, {
            fields: [executions.workflowId],
            references: [workflows.id],
        }),
        logs: many(executionLogs),
    })
);