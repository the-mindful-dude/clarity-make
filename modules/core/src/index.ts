export type Result<T, E> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

export const ok = <T>(value: T): Result<T, never> => ({
  ok: true,
  value,
});

export const err = <E>(error: E): Result<never, E> => ({
  ok: false,
  error,
});

export type Identifier<Kind extends string> = string & {
  readonly __identifier: Kind;
};

export function createIdentifier<Kind extends string>(
  value: string,
): Identifier<Kind> {
  if (value.length === 0 || value.trim() !== value) {
    throw new TypeError("Identifiers must be non-empty and have no surrounding whitespace.");
  }

  return value as Identifier<Kind>;
}

export type ModuleId = Identifier<"ModuleId">;

export function createModuleId(value: string): ModuleId {
  if (!/^[a-z][a-z0-9-]*$/.test(value)) {
    throw new TypeError("Module IDs must use lowercase kebab-case.");
  }

  return createIdentifier<"ModuleId">(value);
}

export interface RequestMetadata {
  readonly requestId: string;
  readonly correlationId: string;
  readonly causationId?: string;
}

export interface ActorContext {
  readonly actorId: string;
  readonly actorType: "user" | "service";
}

/**
 * A membership fact loaded from a trusted server-side source. Role names remain
 * opaque to core so domain modules retain ownership of role semantics.
 */
export interface AuthorizationMembership {
  readonly resourceType: string;
  readonly resourceId: string;
  readonly actorId: string;
  readonly role: string;
  readonly status: "active" | "suspended";
  readonly parent?: {
    readonly resourceType: string;
    readonly resourceId: string;
  };
}

/**
 * Immutable authorization snapshot created at the authenticated server
 * boundary. Memberships and scopes must come from trusted server-side sources,
 * never request bodies, user metadata, or unverified token claims.
 *
 * A principal may have zero or many organization memberships. There is no
 * implicit tenant: each operation must select and authorize its target resource.
 */
export interface AuthorizationContext {
  readonly actor: ActorContext;
  readonly memberships: readonly AuthorizationMembership[];
  readonly scopes: readonly string[];
}

export interface RequestContext {
  readonly metadata: RequestMetadata;
  readonly authorization: AuthorizationContext;
}

export type AccessDecision =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly reasonCode: string };

export interface PortToken<T> {
  readonly name: string;
  readonly key: symbol;
  readonly __type?: T;
}

export function definePort<T>(name: string): PortToken<T> {
  if (name.length === 0 || name.trim() !== name) {
    throw new TypeError("Port names must be non-empty and have no surrounding whitespace.");
  }

  return Object.freeze({ name, key: Symbol(name) }) as PortToken<T>;
}

export type PortRegistryError =
  | {
      readonly code: "core.port.duplicate_registration";
      readonly port: string;
    }
  | {
      readonly code: "core.port.not_registered";
      readonly port: string;
    };

export class PortRegistry {
  readonly #implementations = new Map<symbol, unknown>();

  register<T>(
    port: PortToken<T>,
    implementation: T,
  ): Result<void, PortRegistryError> {
    if (this.#implementations.has(port.key)) {
      return err({
        code: "core.port.duplicate_registration",
        port: port.name,
      });
    }

    this.#implementations.set(port.key, implementation);
    return ok(undefined);
  }

  resolve<T>(port: PortToken<T>): Result<T, PortRegistryError> {
    if (!this.#implementations.has(port.key)) {
      return err({
        code: "core.port.not_registered",
        port: port.name,
      });
    }

    return ok(this.#implementations.get(port.key) as T);
  }

  has<T>(port: PortToken<T>): boolean {
    return this.#implementations.has(port.key);
  }
}

export interface EventEnvelope<
  EventType extends string = string,
  SchemaVersion extends number = number,
  Payload = unknown,
> {
  readonly id: string;
  readonly type: EventType;
  readonly schemaVersion: SchemaVersion;
  readonly occurredAt: string;
  readonly aggregateId: string;
  readonly correlationId: string;
  readonly causationId?: string;
  readonly payload: Payload;
}

export type CoreEventEnvelope = EventEnvelope<string, number, unknown>;
export type EventHandler = (
  event: CoreEventEnvelope,
) => void | Promise<void>;

export interface EventBusError {
  readonly code: "core.events.publish_failed";
  readonly message: string;
}

export interface EventBus {
  publish(event: CoreEventEnvelope): Promise<Result<void, EventBusError>>;
  subscribe(eventType: string, handler: EventHandler): () => void;
}

export const eventBusPort = definePort<EventBus>("core.events.bus");

export const realtimeSubscriberPort = definePort<import("./ports/realtime.js").RealtimeSubscriber>(
  "core.realtime.subscriber",
);

export interface ModuleRegistrationError {
  readonly code: string;
  readonly message: string;
}

export interface ModuleRegistration {
  readonly id: ModuleId;
  readonly version: string;
  register(
    registry: PortRegistry,
  ): Result<void, ModuleRegistrationError>;
}

export type { ApiRequest, ApiResponse, ApiTransport, ApiTransportError } from "./ports/http.js";
export type {
  RealtimeMessage,
  RealtimeTransport,
  RealtimeTransportError,
  RealtimeSubscriber,
  RealtimeTableChangeSubscription,
} from "./ports/realtime.js";

export type {
  AuthSession,
  AuthSessionEvent,
  AuthSessionProvider,
  AuthSessionProviderError,
  AuthSessionUser,
  OAuthProvider,
} from "./ports/auth-session.js";
export { authSessionProviderPort } from "./ports/auth-session.js";
