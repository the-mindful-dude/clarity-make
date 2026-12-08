import { describe, expect, it, vi } from "vitest";
import { createCapabilityCatalogQueryOptions, capabilityCatalogQueryKeys, type CapabilityCatalogReader } from "./capability-catalog.js";

describe("application Capability catalogue queries", () => {
  it("uses stable search and detail keys", () => {
    expect(capabilityCatalogQueryKeys.search({ query: "text" })).toEqual(["capability-catalog", "search", { query: "text" }]);
    expect(capabilityCatalogQueryKeys.detail("entry-1" as never)).toEqual(["capability-catalog", "detail", "entry-1"]);
  });
  it("delegates query execution to the injected reader", async () => {
    const reader: CapabilityCatalogReader = {
      search: vi.fn().mockResolvedValue({ ok: true, value: [] }),
      get: vi.fn().mockResolvedValue({ ok: true, value: null }),
    };
    const queries = createCapabilityCatalogQueryOptions(reader);
    await expect(queries.search({ query: "text" }).queryFn()).resolves.toEqual({ ok: true, value: [] });
    await expect(queries.detail("entry-1" as never).queryFn()).resolves.toEqual({ ok: true, value: null });
    expect(reader.search).toHaveBeenCalledWith({ query: "text" });
    expect(reader.get).toHaveBeenCalledWith("entry-1");
  });
});
