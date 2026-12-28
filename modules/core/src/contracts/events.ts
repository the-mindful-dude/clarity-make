import type { ActorContext } from "./context.js";

export interface DomainEvent<TType extends string = string, TPayload = unknown> {
  readonly id: string;
  readonly type: TType;
  readonly version: number;
  readonly occurredAt: string;
  readonly correlationId: string;
  readonly payload: TPayload;
}

export const ACTOR_CONTEXT_ESTABLISHED_EVENT = "actor.context-established.v1";

export type ActorContextEstablishedEvent = DomainEvent<
  typeof ACTOR_CONTEXT_ESTABLISHED_EVENT,
  { readonly actor: ActorContext }
>;

export interface EventBus {
  publish(event: DomainEvent): Promise<void>;
  subscribe<TType extends string, TPayload>(
    type: TType,
    handler: (event: DomainEvent<TType, TPayload>) => void | Promise<void>
  ): () => void;
}
