import { describe, expect, it } from "vitest";
import {
  createModuleId,
  definePort,
  err,
  ok,
  PortRegistry,
  type AuthorizationContext,
  type RequestMetadata,
} from "./index.js";

describe("core contracts", () => {
  it("registers and resolves a typed port exactly once", () => {
    interface Clock {
      now(): string;
    }

    const clockPort = definePort<Clock>("platform.clock");
    const registry = new PortRegistry();
    const clock: Clock = { now: () => "2026-12-07T00:00:00.000Z" };

    expect(registry.register(clockPort, clock)).toEqual(ok(undefined));
    expect(registry.resolve(clockPort)).toEqual(ok(clock));
    expect(registry.register(clockPort, clock)).toEqual(
      err({
        code: "core.port.duplicate_registration",
        port: "platform.clock",
      }),
    );
  });

  it("returns a structured error for an unresolved port", () => {
    const port = definePort<{ execute(): void }>("execution.executor");

    expect(new PortRegistry().resolve(port)).toEqual(
      err({
        code: "core.port.not_registered",
        port: "execution.executor",
      }),
    );
  });

  it("keeps request metadata separate from trusted authorization context", () => {
    const metadata: RequestMetadata = {
      requestId: "request-1",
      correlationId: "correlation-1",
    };
    const authorization: AuthorizationContext = {
      actor: {
        actorId: "user-1",
        actorType: "user",
      },
      memberships: [],
      scopes: ["projects:read"],
    };

    expect("actor" in metadata).toBe(false);
    expect("requestId" in authorization).toBe(false);
    expect("tenantId" in authorization.actor).toBe(false);
    expect(authorization.memberships).toEqual([]);
  });

  it("validates module identifiers as lowercase kebab-case", () => {
    expect(createModuleId("project-history")).toBe("project-history");
    expect(() => createModuleId("ProjectHistory")).toThrow(
      "Module IDs must use lowercase kebab-case.",
    );
  });
});
