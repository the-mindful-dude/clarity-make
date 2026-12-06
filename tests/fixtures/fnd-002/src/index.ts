/**
 * Minimal public, browser-safe module surface used by FND-002 convention tests.
 * This fixture is not a production domain or a permanent workspace module.
 */

export type Result<T, E> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

export interface RequestMetadata {
  readonly requestId: string;
  readonly correlationId: string;
}

export interface ActorIdentity {
  readonly userId: string;
}

export interface AuthorizationContext {
  readonly actor: ActorIdentity;
  readonly organizationId: string;
  readonly workspaceId: string;
  readonly workspaceRole: "admin" | "editor" | "viewer";
}

export type SampleError =
  | {
      readonly code: "sample.invalid_name";
      readonly message: string;
      readonly field: "name";
    }
  | {
      readonly code: "sample.forbidden";
      readonly message: string;
    };

export interface SampleRecord {
  readonly id: string;
  readonly name: string;
}

export interface SampleRecordRepository {
  findById(
    id: string,
    context: AuthorizationContext,
  ): Promise<SampleRecord | null>;
}

export interface SampleRecordCreated {
  readonly eventId: string;
  readonly eventType: "sample.record_created";
  readonly schemaVersion: 1;
  readonly occurredAt: string;
  readonly aggregateId: string;
  readonly correlationId: string;
  readonly payload: {
    readonly recordId: string;
    readonly name: string;
  };
}

export function createSampleRecord(
  id: string,
  name: string,
): Result<SampleRecord, SampleError> {
  const normalizedName = name.trim();

  if (normalizedName.length === 0) {
    return {
      ok: false,
      error: {
        code: "sample.invalid_name",
        message: "Name must not be empty.",
        field: "name",
      },
    };
  }

  return {
    ok: true,
    value: { id, name: normalizedName },
  };
}
