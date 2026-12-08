import { createIdentifier, err, ok, type Identifier, type Result } from "@repo/core";

export type CatalogEntryId = Identifier<"CatalogEntryId">;
export interface CatalogEntry {
  readonly id: CatalogEntryId;
  readonly kind: "capability";
  readonly capabilityId: string;
  readonly version: string;
  readonly title: string;
  readonly summary: string;
  readonly publisherId: string;
  readonly status: "draft" | "published" | "withdrawn";
  readonly createdAt: string;
  readonly publishedAt?: string;
  readonly withdrawnAt?: string;
}

export interface CreateCatalogEntryInput {
  readonly id: string;
  readonly capabilityId: string;
  readonly version: string;
  readonly title: string;
  readonly summary: string;
  readonly publisherId: string;
  readonly createdAt: string;
}

export interface CatalogPublisherAuthority {
  readonly publisherId: string;
  readonly mayPublish: boolean;
  readonly mayWithdraw: boolean;
}

export type CatalogError =
  | { readonly code: "catalog.invalid_id" | "catalog.invalid_capability_id" | "catalog.invalid_version" }
  | { readonly code: "catalog.invalid_title" | "catalog.invalid_publisher" | "catalog.invalid_timestamp" }
  | { readonly code: "catalog.publisher_forbidden" | "catalog.invalid_transition" }
  | { readonly code: "catalog.published_entry_immutable" };

const semver = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const iso = (value: string) => Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;

export interface CatalogDomain {
  create(input: CreateCatalogEntryInput): Result<CatalogEntry, CatalogError>;
  publish(entry: CatalogEntry, authority: CatalogPublisherAuthority, publishedAt: string): Result<CatalogEntry, CatalogError>;
  withdraw(entry: CatalogEntry, authority: CatalogPublisherAuthority, withdrawnAt: string): Result<CatalogEntry, CatalogError>;
}

export const catalogDomain: CatalogDomain = {
  create(input) {
    try { createIdentifier<"CatalogEntryId">(input.id); }
    catch { return err({ code: "catalog.invalid_id" }); }
    if (!input.capabilityId.trim()) return err({ code: "catalog.invalid_capability_id" });
    if (!semver.test(input.version)) return err({ code: "catalog.invalid_version" });
    if (!input.title.trim() || input.title !== input.title.trim()) return err({ code: "catalog.invalid_title" });
    if (!input.publisherId.trim()) return err({ code: "catalog.invalid_publisher" });
    if (!iso(input.createdAt)) return err({ code: "catalog.invalid_timestamp" });
    return ok(Object.freeze({
      id: createIdentifier<"CatalogEntryId">(input.id), kind: "capability", capabilityId: input.capabilityId,
      version: input.version, title: input.title, summary: input.summary, publisherId: input.publisherId,
      status: "draft", createdAt: input.createdAt,
    }));
  },
  publish(entry, authority, publishedAt) {
    if (entry.status !== "draft") return err({ code: "catalog.invalid_transition" });
    if (!authority.mayPublish || authority.publisherId !== entry.publisherId) return err({ code: "catalog.publisher_forbidden" });
    if (!iso(publishedAt) || publishedAt < entry.createdAt) return err({ code: "catalog.invalid_timestamp" });
    return ok(Object.freeze({ ...entry, status: "published", publishedAt }));
  },
  withdraw(entry, authority, withdrawnAt) {
    if (entry.status !== "published") return err({ code: "catalog.invalid_transition" });
    if (!authority.mayWithdraw || authority.publisherId !== entry.publisherId) return err({ code: "catalog.publisher_forbidden" });
    if (!iso(withdrawnAt) || (entry.publishedAt !== undefined && withdrawnAt < entry.publishedAt)) return err({ code: "catalog.invalid_timestamp" });
    return ok(Object.freeze({ ...entry, status: "withdrawn", withdrawnAt }));
  },
};
