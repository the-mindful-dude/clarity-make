import type { Result } from "@repo/core";
import type { CapabilityDefinition, CapabilityError } from "@repo/capabilities/client";
import type { CatalogEntry, CatalogEntryId, CatalogError } from "@repo/catalog/client";

export interface CapabilityCatalogItem {
  readonly listing: CatalogEntry;
  readonly capability: CapabilityDefinition;
}

export interface CapabilityCatalogSearchInput {
  readonly query?: string;
  readonly publisherId?: string;
  readonly limit?: number;
  readonly cursor?: string;
}

export type CapabilityCatalogError = CatalogError | CapabilityError;

export interface CapabilityCatalogReader {
  search(input: CapabilityCatalogSearchInput): Promise<Result<readonly CapabilityCatalogItem[], CapabilityCatalogError>>;
  get(id: CatalogEntryId): Promise<Result<CapabilityCatalogItem | null, CapabilityCatalogError>>;
}

/** Application-owned query descriptors; the host supplies the reader and QueryClient. */
export const capabilityCatalogQueryKeys = {
  all: () => ["capability-catalog"] as const,
  searches: () => ["capability-catalog", "search"] as const,
  search: (input: CapabilityCatalogSearchInput) => ["capability-catalog", "search", input] as const,
  details: () => ["capability-catalog", "detail"] as const,
  detail: (id: CatalogEntryId) => ["capability-catalog", "detail", id] as const,
};

export function createCapabilityCatalogQueryOptions(reader: CapabilityCatalogReader) {
  return {
    search: (input: CapabilityCatalogSearchInput) => ({
      queryKey: capabilityCatalogQueryKeys.search(input),
      queryFn: () => reader.search(input),
    }),
    detail: (id: CatalogEntryId) => ({
      queryKey: capabilityCatalogQueryKeys.detail(id),
      queryFn: () => reader.get(id),
    }),
  };
}
