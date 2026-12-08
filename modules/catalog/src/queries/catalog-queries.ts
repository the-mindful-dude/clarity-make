import type { CatalogEntry, CatalogEntryId, CatalogError } from "../domain/catalog-entry.js";

export interface CatalogSearchInput {
  readonly query?: string;
  readonly publisherId?: string;
  readonly limit?: number;
  readonly cursor?: string;
}

export interface CatalogQueryRepository {
  search(input: CatalogSearchInput): Promise<{ readonly ok: true; readonly value: readonly CatalogEntry[] } | { readonly ok: false; readonly error: CatalogError }>;
  get(id: CatalogEntryId): Promise<{ readonly ok: true; readonly value: CatalogEntry | null } | { readonly ok: false; readonly error: CatalogError }>;
}

export const catalogQueryKeys = {
  all: () => ["catalog"] as const,
  searches: () => ["catalog", "search"] as const,
  search: (input: CatalogSearchInput) => ["catalog", "search", input] as const,
  details: () => ["catalog", "detail"] as const,
  detail: (id: CatalogEntryId) => ["catalog", "detail", id] as const,
};

export function createCatalogQueryOptions(repository: CatalogQueryRepository) {
  return {
    search: (input: CatalogSearchInput) => ({ queryKey: catalogQueryKeys.search(input), queryFn: () => repository.search(input) }),
    detail: (id: CatalogEntryId) => ({ queryKey: catalogQueryKeys.detail(id), queryFn: () => repository.get(id) }),
  };
}
