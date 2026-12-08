import { describe, expect, it, vi } from "vitest";
import { assemblyQueryKeys, createAssemblyMutationOptions, createAssemblyQueryOptions } from "./assembly-queries.js";

describe("Assembly query descriptors", () => {
  it("owns stable query keys and delegates reads", async () => {
    const repository = {
      list: vi.fn(async () => ({ ok: true as const, value: [] })),
      get: vi.fn(async () => ({ ok: true as const, value: null })),
      create: vi.fn(),
      revise: vi.fn(),
    };
    const queries = createAssemblyQueryOptions(repository);
    expect(queries.list("project-1").queryKey).toEqual(assemblyQueryKeys.list("project-1"));
    await queries.list("project-1").queryFn();
    expect(repository.list).toHaveBeenCalledWith("project-1");
  });

  it("exposes create and revise mutations that delegate to the repository", async () => {
    const repository = { list: vi.fn(), get: vi.fn(), create: vi.fn(), revise: vi.fn() };
    const mutations = createAssemblyMutationOptions(repository);
    const createInput = {} as Parameters<typeof mutations.create.mutationFn>[0];
    const reviseInput = {} as Parameters<typeof mutations.revise.mutationFn>[0];

    expect(mutations.create.mutationKey).toEqual(["assemblies", "create"]);
    expect(mutations.revise.mutationKey).toEqual(["assemblies", "revise"]);

    await mutations.create.mutationFn(createInput);
    await mutations.revise.mutationFn(reviseInput);
    expect(repository.create).toHaveBeenCalledWith(createInput);
    expect(repository.revise).toHaveBeenCalledWith(reviseInput);
  });
});
