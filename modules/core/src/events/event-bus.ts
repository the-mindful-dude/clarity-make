import type { DomainEvent, EventBus } from "../contracts/events.js";

type EventHandler = (event: DomainEvent) => void | Promise<void>;

export function createEventBus(): EventBus {
  const listeners = new Map<string, Set<EventHandler>>();
  return {
    async publish(event): Promise<void> {
      for (const handler of [...(listeners.get(event.type) ?? [])]) await handler(event);
    },
    subscribe<TType extends string, TPayload>(
      type: TType,
      handler: (event: DomainEvent<TType, TPayload>) => void | Promise<void>
    ): () => void {
      const handlers = listeners.get(type) ?? new Set<EventHandler>();
      const registered = handler as EventHandler;
      handlers.add(registered);
      listeners.set(type, handlers);
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        handlers.delete(registered);
        if (handlers.size === 0) listeners.delete(type);
      };
    }
  };
}
