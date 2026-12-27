import {
    pgTable,
    uuid,
    text,
    jsonb,
    timestamp, pgEnum, uniqueIndex,
} from "drizzle-orm/pg-core"
import { workflows } from "./workflowSchema.js"
import { workflowVersions } from "./workflowVersionSchema.js"
import {users} from "./authSchema.js";
import {relations} from "drizzle-orm";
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

    workflowVersionId: uuid("workflow_version_id")
        .references(() => workflowVersions.id),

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
}, (table) => ({
    runtimeIdentityUnique: uniqueIndex("executions_runtime_identity_uidx")
        .on(table.runtimeProviderId, table.runtimeInstanceId, table.runtimeExecutionId),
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