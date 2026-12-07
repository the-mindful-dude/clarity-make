import { err } from "@repo/core";
import type {
  AuthSession,
  AuthSessionEvent,
  AuthSessionProviderError,
  Result,
} from "@repo/core";
import type { AuthenticationService } from "../domain/authentication.js";

export interface AuthenticationSessionSnapshot {
  readonly session: AuthSession | null;
  readonly user: AuthSession["user"] | null;
  readonly loading: boolean;
  readonly error: AuthSessionProviderError | null;
}

export interface AuthenticationSessionController {
  getSnapshot(): AuthenticationSessionSnapshot;
  getServerSnapshot(): AuthenticationSessionSnapshot;
  subscribe(listener: () => void): () => void;
  start(): () => void;
  signInWithOAuth(input: {
    readonly provider: "google" | "github";
    readonly redirectTo: string;
  }): Promise<Result<void, AuthSessionProviderError>>;
  signOut(): Promise<Result<void, AuthSessionProviderError>>;
}

const initialSnapshot: AuthenticationSessionSnapshot = Object.freeze({
  session: null,
  user: null,
  loading: true,
  error: null,
});

function sessionReadFailure(): AuthSessionProviderError {
  return { code: "authentication.session_read_failed", retryable: true };
}

function signInFailure(): AuthSessionProviderError {
  return { code: "authentication.oauth_sign_in_failed", retryable: true };
}

function signOutFailure(): AuthSessionProviderError {
  return { code: "authentication.sign_out_failed", retryable: true };
}

/**
 * Owns browser session lifecycle independently of React or a host framework.
 * Consumers subscribe to immutable snapshots; the provider adapter remains in core.
 */
export function createAuthenticationSessionController(
  authentication: AuthenticationService,
): AuthenticationSessionController {
  let snapshot = initialSnapshot;
  let generation = 0;
  let operationVersion = 0;
  let unsubscribeProvider: (() => void) | undefined;
  const listeners = new Set<() => void>();

  function update(next: AuthenticationSessionSnapshot): void {
    if (
      snapshot.session === next.session &&
      snapshot.user === next.user &&
      snapshot.loading === next.loading &&
      snapshot.error === next.error
    ) {
      return;
    }
    snapshot = Object.freeze(next);
    for (const listener of [...listeners]) listener();
  }

  function stop(): void {
    generation += 1;
    unsubscribeProvider?.();
    unsubscribeProvider = undefined;
  }

  return {
    getSnapshot: () => snapshot,
    getServerSnapshot: () => initialSnapshot,

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    start() {
      stop();
      const activeGeneration = generation;
      const initialOperationVersion = operationVersion;
      let receivedAuthEvent = false;
      update({ ...snapshot, loading: true, error: null });

      unsubscribeProvider = authentication.subscribe(
        (_event: AuthSessionEvent, session) => {
          if (generation !== activeGeneration) return;
          receivedAuthEvent = true;
          update({
            session,
            user: session?.user ?? null,
            loading: false,
            error: null,
          });
        },
      );

      void Promise.resolve()
        .then(() => authentication.getSession())
        .then((result) => {
          if (
            generation !== activeGeneration ||
            receivedAuthEvent ||
            operationVersion !== initialOperationVersion
          ) return;
          if (result.ok === false) {
            update({ ...snapshot, loading: false, error: result.error });
            return;
          }
          update({
            session: result.value,
            user: result.value?.user ?? null,
            loading: false,
            error: null,
          });
        })
        .catch(() => {
          if (
            generation !== activeGeneration ||
            receivedAuthEvent ||
            operationVersion !== initialOperationVersion
          ) return;
          update({ ...snapshot, loading: false, error: sessionReadFailure() });
        });

      return () => {
        if (generation === activeGeneration) stop();
      };
    },

    async signInWithOAuth(input) {
      operationVersion += 1;
      update({ ...snapshot, loading: true, error: null });
      try {
        const result = await authentication.signInWithOAuth(input);
        if (result.ok === false) {
          update({ ...snapshot, loading: false, error: result.error });
        }
        return result;
      } catch {
        const error = signInFailure();
        update({ ...snapshot, loading: false, error });
        return err(error);
      }
    },

    async signOut() {
      operationVersion += 1;
      try {
        const result = await authentication.signOut();
        if (result.ok === false) {
          update({ ...snapshot, loading: false, error: result.error });
          return result;
        }
        update({
          session: null,
          user: null,
          loading: false,
          error: null,
        });
        return result;
      } catch {
        const error = signOutFailure();
        update({ ...snapshot, loading: false, error });
        return err(error);
      }
    },
  };
}
