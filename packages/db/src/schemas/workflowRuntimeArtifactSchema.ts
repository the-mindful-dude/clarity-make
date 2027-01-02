import { pgTable, uuid, text, jsonb, timestamp, uniqueIndex, index } from "drizzle-orm/pg-core";
import { workflowVersions } from "./workflowVersionSchema.js";

/**
 * Provider-specific compilation/registration identity for one immutable Clarity artifact.
 * This is deliberately separate from workflow_versions.artifact_* canonical data.
 */
export const workflowRuntimeArtifacts = pgTable("workflow_runtime_artifacts", {
    id: uuid("id").primaryKey().defaultRandom(),
    workflowVersionId: uuid("workflow_version_id")
        .notNull()
        .references(() => workflowVersions.id, { onDelete: "cascade" }),
    providerId: text("provider_id").notNull(),
    canonicalDigest: text("canonical_digest").notNull(),
    artifactFormat: text("artifact_format").notNull(),
    artifactId: text("artifact_id").notNull(),
    artifactRevision: text("artifact_revision").notNull(),
    artifactDigest: text("artifact_digest"),
    metadata: jsonb("metadata"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
    identityUnique: uniqueIndex("workflow_runtime_artifacts_identity_uidx")
        .on(table.workflowVersionId, table.providerId, table.canonicalDigest),
    idVersionUnique: uniqueIndex("workflow_runtime_artifacts_id_version_uidx")
        .on(table.id, table.workflowVersionId),
    providerLookup: index("workflow_runtime_artifacts_provider_idx")
        .on(table.providerId, table.artifactId),
}));
