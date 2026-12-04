import { pgTable, uuid, text, jsonb, timestamp } from "drizzle-orm/pg-core";
import { users } from "./authSchema.js";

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
    name: text("name").notNull(),
    description: text("description"),
    snapshot: jsonb("snapshot").$type<WorkflowTemplateSnapshot>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});
