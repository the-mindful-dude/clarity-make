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

  it("exposes create and revise mutations that delegate to the repository", async () => {
    const repository = { list: vi.fn(), get: vi.fn(), create: vi.fn(), revise: vi.fn() };
    const mutations = createProjectMutationOptions(repository);
    const createInput = {} as Parameters<typeof mutations.create.mutationFn>[0];
    const reviseInput = {} as Parameters<typeof mutations.revise.mutationFn>[0];

    expect(mutations.create.mutationKey).toEqual(["projects", "create"]);
    expect(mutations.revise.mutationKey).toEqual(["projects", "revise"]);

    await mutations.create.mutationFn(createInput);
    await mutations.revise.mutationFn(reviseInput);
    expect(repository.create).toHaveBeenCalledWith(createInput);
    expect(repository.revise).toHaveBeenCalledWith(reviseInput);
  });
});
