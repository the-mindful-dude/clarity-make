import { pgTable, uuid, text, jsonb, timestamp, index, uniqueIndex, boolean } from "drizzle-orm/pg-core";
import { users } from "./authSchema.js";
import { workflows } from "./workflowSchema.js";

export interface WorkflowTemplateSnapshot {
    graph: {
        nodes: Record<string, unknown>;
        edges: Record<string, unknown>;
    };
    globalVariables: Record<string, unknown>;
}

export const workflowTemplates = pgTable("workflow_templates", {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    workflowId: uuid("workflow_id").references(() => workflows.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    isWorkspaceScoped: boolean("is_workspace_scoped").notNull().default(false),
    workspaceIds: uuid("workspace_ids").array().notNull().default([]),
    snapshot: jsonb("snapshot").$type<WorkflowTemplateSnapshot>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
    userIdIdx: index("workflow_templates_user_id_idx").on(table.userId),
    workflowIdUnique: uniqueIndex("workflow_templates_workflow_id_unique").on(table.workflowId),
}));