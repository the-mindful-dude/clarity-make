import { describe, expect, it } from "vitest";
import { projectsDomain } from "./project.js";

const createdAt = "2026-12-07T08:00:00.000Z";

describe("project domain", () => {
  it("creates a normalized project with an initial revision", () => {
    const result = projectsDomain.create({
      id: "project-1",
      name: "  Customer portal  ",
      description: "  Initial workspace  ",
      createdAt,
    });

    expect(result).toMatchObject({
      ok: true,
      value: {
        id: "project-1",
        name: "Customer portal",
        description: "Initial workspace",
        status: "draft",
        revision: 1,
        createdAt,
        updatedAt: createdAt,
      },
    });
  });

  it("rejects an empty project name with a stable error code", () => {
    expect(
      projectsDomain.create({
        id: "project-1",
        name: "  ",
        createdAt,
      }),
    ).toEqual({
      ok: false,
      error: {
        code: "projects.invalid_name",
        field: "name",
      },
    });
  });

  it("rejects a stale revision rather than overwriting newer state", () => {
    const created = projectsDomain.create({
      id: "project-1",
      name: "Customer portal",
      createdAt,
    });
    if (!created.ok) throw new Error("Project fixture creation failed.");

    expect(
      projectsDomain.revise({
        project: { ...created.value, revision: 3 },
        expectedRevision: 2,
        changes: { name: "New name" },
        updatedAt: "2026-12-07T08:01:00.000Z",
      }),
    ).toEqual({
      ok: false,
      error: {
        code: "projects.revision_conflict",
        expectedRevision: 2,
        actualRevision: 3,
      },
    });
  });

  it("increments the revision on a real change", () => {
    const created = projectsDomain.create({
      id: "project-1",
      name: "Customer portal",
      createdAt,
    });
    if (!created.ok) throw new Error("Project fixture creation failed.");

    const revised = projectsDomain.revise({
      project: created.value,
      expectedRevision: 1,
      changes: { name: "Customer workspace" },
      updatedAt: "2026-12-07T08:01:00.000Z",
    });

    expect(revised).toMatchObject({
      ok: true,
      value: {
        id: "project-1",
        name: "Customer workspace",
        revision: 2,
        createdAt,
        updatedAt: "2026-12-07T08:01:00.000Z",
      },
    });
  });
});
