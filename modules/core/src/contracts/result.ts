export interface ApplicationError {
  readonly code: string;
  readonly message: string;
  readonly retryable: boolean;
}

export type Result<T, E extends ApplicationError = ApplicationError> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

export function success<T>(value: T): Result<T, never> {
  return { ok: true, value };
}

export function failure<E extends ApplicationError>(error: E): Result<never, E> {
  return { ok: false, error };
}
