import {
  createIdentifier,
  err,
  ok,
  type Identifier,
  type Result,
} from "@clarity/core";

export type ProjectId = Identifier<"ProjectId">;
export type ProjectStatus = "draft" | "active" | "archived";

export interface Project {
  readonly id: ProjectId;
  readonly name: string;
  readonly description: string | null;
  readonly status: ProjectStatus;
  readonly revision: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface CreateProjectInput {
  readonly id: string;
  readonly name: string;
  readonly description?: string | null;
  readonly createdAt: string;
}

export interface ReviseProjectInput {
  readonly project: Project;
  readonly expectedRevision: number;
  readonly changes: {
    readonly name?: string;
    readonly description?: string | null;
    readonly status?: ProjectStatus;
  };
  readonly updatedAt: string;
}

export type ProjectError =
  | { readonly code: "projects.invalid_id"; readonly field: "id" }
  | { readonly code: "projects.invalid_name"; readonly field: "name" }
  | {
      readonly code: "projects.invalid_description";
      readonly field: "description";
    }
  | {
      readonly code: "projects.invalid_timestamp";
      readonly field: "createdAt" | "updatedAt";
    }
  | {
      readonly code: "projects.invalid_revision";
      readonly field: "revision";
    }
  | {
      readonly code: "projects.revision_conflict";
      readonly expectedRevision: number;
      readonly actualRevision: number;
    }
  | { readonly code: "projects.revision_exhausted" };

export interface ProjectsDomain {
  create(input: CreateProjectInput): Result<Project, ProjectError>;
  revise(input: ReviseProjectInput): Result<Project, ProjectError>;
}

function isIsoTimestamp(value: string): boolean {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && new Date(parsed).toISOString() === value;
}

function normalizeName(value: string): Result<string, ProjectError> {
  const name = value.trim();

  if (name.length === 0 || name.length > 120) {
    return err({ code: "projects.invalid_name", field: "name" });
  }

  return ok(name);
}

function normalizeDescription(
  value: string | null | undefined,
): Result<string | null, ProjectError> {
  if (value === undefined || value === null) {
    return ok(null);
  }

  const description = value.trim();
  if (description.length > 2000) {
    return err({
      code: "projects.invalid_description",
      field: "description",
    });
  }

  return ok(description.length === 0 ? null : description);
}

export const projectsDomain: ProjectsDomain = {
  create(input) {
    if (
      input.id.length === 0 ||
      input.id.trim() !== input.id
    ) {
      return err({ code: "projects.invalid_id", field: "id" });
    }

    const name = normalizeName(input.name);
    if (!name.ok) return name;

    const description = normalizeDescription(input.description);
    if (!description.ok) return description;

    if (!isIsoTimestamp(input.createdAt)) {
      return err({
        code: "projects.invalid_timestamp",
        field: "createdAt",
      });
    }

    return ok({
      id: createIdentifier<"ProjectId">(input.id),
      name: name.value,
      description: description.value,
      status: "draft",
      revision: 1,
      createdAt: input.createdAt,
      updatedAt: input.createdAt,
    });
  },

  revise(input) {
    if (
      !Number.isSafeInteger(input.project.revision) ||
      input.project.revision < 1 ||
      !Number.isSafeInteger(input.expectedRevision) ||
      input.expectedRevision < 1
    ) {
      return err({
        code: "projects.invalid_revision",
        field: "revision",
      });
    }

    if (input.expectedRevision !== input.project.revision) {
      return err({
        code: "projects.revision_conflict",
        expectedRevision: input.expectedRevision,
        actualRevision: input.project.revision,
      });
    }

    const name =
      input.changes.name === undefined
        ? ok(input.project.name)
        : normalizeName(input.changes.name);
    if (!name.ok) return name;

    const description =
      input.changes.description === undefined
        ? ok(input.project.description)
        : normalizeDescription(input.changes.description);
    if (!description.ok) return description;

    const updatedAt = input.updatedAt;
    if (
      !isIsoTimestamp(updatedAt) ||
      updatedAt < input.project.updatedAt
    ) {
      return err({
        code: "projects.invalid_timestamp",
        field: "updatedAt",
      });
    }

    const status = input.changes.status ?? input.project.status;
    const hasChanges =
      name.value !== input.project.name ||
      description.value !== input.project.description ||
      status !== input.project.status;

    if (!hasChanges) {
      return ok(input.project);
    }

    if (input.project.revision === Number.MAX_SAFE_INTEGER) {
      return err({ code: "projects.revision_exhausted" });
    }

    return ok({
      ...input.project,
      name: name.value,
      description: description.value,
      status,
      revision: input.project.revision + 1,
      updatedAt,
    });
  },
};
