import {
    pgTable,
    uuid,
    integer,
    jsonb,
    timestamp,
    text,
    uniqueIndex,
} from "drizzle-orm/pg-core"
import { workflows } from "./workflowSchema.js"

export const workflowVersions = pgTable("workflow_versions", {
    id: uuid("id")
        .primaryKey()
        .unique()
        .defaultRandom(),

    workflowId: uuid("workflow_id")
        .notNull()
        .references(() => workflows.id, { onDelete: "cascade" }),

    versionNumber: integer("version_number")
        .notNull(),

    nodes: jsonb("nodes")
        .notNull(),

    edges: jsonb("edges")
        .notNull(),

    // Set once after compilation; null means this version has not been compiled.
    artifactFormat: text("artifact_format"),
    artifactDigest: text("artifact_digest"),
    artifactContent: jsonb("artifact_content"),

    createdAt: timestamp("created_at", { withTimezone: true })
        .defaultNow()
        .notNull(),
}, (table) => ({
    workflowIdUnique: uniqueIndex("workflow_versions_workflow_id_id_uidx")
        .on(table.workflowId, table.id),
}))
