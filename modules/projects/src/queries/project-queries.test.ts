import { describe, expect, it, vi } from "vitest";
import { createProjectMutationOptions, createProjectQueryOptions, projectQueryKeys } from "./project-queries.js";

describe("project query descriptors", () => {
  it("owns stable workspace-scoped list and project detail keys", async () => {
    const repository = {
      list: vi.fn(async () => ({ ok: true as const, value: [] })),
      get: vi.fn(async () => ({ ok: true as const, value: null })),
      create: vi.fn(),
      revise: vi.fn(),
    };
    const queries = createProjectQueryOptions(repository);
    expect(queries.list("workspace-1").queryKey).toEqual(projectQueryKeys.list("workspace-1"));
    await queries.list("workspace-1").queryFn();
    expect(repository.list).toHaveBeenCalledWith("workspace-1");
  });

  it("exposes create and revise mutation descriptors", () => {
    const repository = { list: vi.fn(), get: vi.fn(), create: vi.fn(), revise: vi.fn() };
    const mutations = createProjectMutationOptions(repository);
    expect(mutations.create.mutationKey).toEqual(["projects", "create"]);
    expect(mutations.revise.mutationKey).toEqual(["projects", "revise"]);
    expect(mutations.create.mutationFn).toBe(repository.create);
  });
});
