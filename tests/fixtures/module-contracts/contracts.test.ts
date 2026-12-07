import { describe, expect, it } from "vitest";
import {
  createSampleRecord,
  type AuthorizationContext,
  type RequestMetadata,
  type SampleRecordCreated,
  type SampleRecordRepository,
  type Result,
} from "@clarity/module-contract-sample";
import * as browserModule from "@clarity/module-contract-sample";
import { sampleRecordReader } from "@clarity/module-contract-sample/server";

describe("public module contracts", () => {
  it("is consumed through declared package exports", () => {
    expect(createSampleRecord("record-1", "  Example  ")).toEqual({
      ok: true,
      value: { id: "record-1", name: "Example" },
    });
  });

  it("does not expose server-only behavior from the browser-safe root", () => {
    expect(browserModule).not.toHaveProperty("sampleRecordReader");
  });

  it("returns a stable discriminated error for invalid input", () => {
    expect(createSampleRecord("", "  ")).toMatchObject({
      ok: false,
      error: { code: "sample.invalid_name", field: "name" },
    });
  });

  it("keeps request metadata distinct from trusted authorization context", () => {
    const context: AuthorizationContext = {
      actor: { userId: "user-1", tenantId: "tenant-1" },
      scopes: ["records:read"],
    };
    const requestMetadata: RequestMetadata = {
      requestId: "request-1",
      correlationId: "correlation-1",
    };

    expect(context).not.toHaveProperty("requestId");
    expect(requestMetadata).not.toHaveProperty("actor");
  });

  it("uses a typed port through the explicit server export", async () => {
    const context: AuthorizationContext = {
      actor: { userId: "user-1", tenantId: "tenant-1" },
      scopes: ["records:read"],
    };
    const repository: SampleRecordRepository = {
      findById: async () => ({ id: "record-1", name: "Example" }),
    };

    await expect(
      sampleRecordReader.get("record-1", context, repository),
    ).resolves.toEqual({ id: "record-1", name: "Example" });
  });

  it("uses a typed event envelope with an explicit schema version", () => {
    const event: SampleRecordCreated = {
      eventId: "event-1",
      eventType: "sample.record_created",
      schemaVersion: 1,
      occurredAt: "2026-12-07T08:00:00.000Z",
      aggregateId: "record-1",
      correlationId: "correlation-1",
      payload: { recordId: "record-1", name: "Example" },
    };

    expect(event.schemaVersion).toBe(1);
    expect(event.payload.recordId).toBe(event.aggregateId);
  });

  it("supports generic result narrowing", () => {
    const result = getSuccessfulResult();

    if (result.ok) {
      expect(result.value).toBe("ok");
    } else {
      expect(result.error.code).toBe("sample.failure");
    }
  });
});

function getSuccessfulResult(): Result<string, { code: "sample.failure" }> {
  return { ok: true, value: "ok" };
}
