import type { DomainEvent } from "../contracts/events.js";
import type { Result } from "../contracts/result.js";
import { createPortToken } from "./token.js";

export interface EventTransportPort {
  publish<TType extends string, TPayload>(
    channel: string,
    event: DomainEvent<TType, TPayload>
  ): Promise<Result<void>>;

  subscribe<TType extends string, TPayload>(
    channel: string,
    eventType: TType,
    handler: (event: DomainEvent<TType, TPayload>) => void | Promise<void>
  ): Promise<Result<() => void>>;
}

export const eventTransportPort = createPortToken<EventTransportPort>("core.event-transport");
