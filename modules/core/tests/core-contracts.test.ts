import { describe, expect, it, vi } from "vitest";
import { createEventBus, createPortRegistry, ModuleRegistry } from "../src/server.js";
import { createPortToken } from "../src/client.js";

describe("core module contracts", () => {
  it("registers and resolves a typed port exactly once", () => {
    interface ClockPort { now(): string }
    const token = createPortToken<ClockPort>("test.clock");
    const registry = createPortRegistry();
    const clock: ClockPort = { now: () => "2026-12-10T00:00:00.000Z" };
    registry.provide(token, clock);
    expect(registry.resolve(token)).toBe(clock);
    expect(registry.has(token)).toBe(true);
    expect(() => registry.provide(token, clock)).toThrow(/already registered/);
  });

  it("delivers events and supports idempotent unsubscription", async () => {
    const events = createEventBus();
    const handler = vi.fn();
    const unsubscribe = events.subscribe("test.event.v1", handler);
    const event = {
      id: "event-1", type: "test.event.v1", version: 1,
      occurredAt: "2026-12-10T00:00:00.000Z",
      correlationId: "request-1", payload: { value: 42 }
    };
    await events.publish(event);
    unsubscribe();
    unsubscribe();
    await events.publish(event);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("rejects duplicate module IDs before running registration callbacks", async () => {
    const registry = new ModuleRegistry();
    const register = vi.fn();
    const descriptor = { id: "example", version: "1.0.0", register };
    await expect(registry.registerAll([descriptor, descriptor], {
      ports: createPortRegistry(), events: createEventBus()
    })).rejects.toThrow(/already registered/);
    expect(register).not.toHaveBeenCalled();
  });
});
