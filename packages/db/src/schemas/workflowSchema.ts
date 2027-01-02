import {
    pgTable,
    uuid,
    text,
    boolean,
    timestamp, primaryKey, serial, pgEnum, integer, uniqueIndex,
} from "drizzle-orm/pg-core"
import {users} from "./authSchema.js";
import {relations} from "drizzle-orm";
import {workflowNodes} from "./workflowNodes.js";
import {workflowEdges} from "./workflowEdges.js";
import {executions} from "./executionSchema.js";
import {workspaces} from "./workspaceSchema.js";

export const workflowStatusEnum = pgEnum("workflow_status", [
    "draft",
    "active",
    "archived",
])

export const workflows = pgTable("workflows", {
    id: uuid("id")
        .primaryKey()
        .unique()
        .defaultRandom(),

    userId: uuid('user_id')
        .notNull()
        .references(() => users.id, { onDelete: 'cascade' }),

    workspaceId: uuid('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'restrict' }),

    name: text("name")
        .notNull(),

    description: text("description"),

    runs: integer("runs"),

    isActive: boolean("is_active")
        .default(true)
        .notNull(),

    status: workflowStatusEnum("status").default('draft').notNull(),

    createdAt: timestamp("created_at", { withTimezone: true })
        .defaultNow()
        .notNull(),

    updatedAt: timestamp("updated_at", { withTimezone: true })
        .defaultNow()
        .notNull(),
}, (table) => ({
    ownerIdentity: uniqueIndex("workflows_id_user_id_uidx").on(table.id, table.userId),
    projectWorkspaceIdentity: uniqueIndex("workflows_id_workspace_id_uidx").on(table.id, table.workspaceId),
}))

export const workflowRelations = relations(workflows, ({ many }) => ({
    nodes: many(workflowNodes),
    edges: many(workflowEdges),
    executions: many(executions),
}));