import { describe, expect, it } from "vitest";
import { catalogDomain } from "./catalog-entry.js";

const createdAt = "2026-12-07T08:00:00.000Z";
const input = { id: "catalog-entry-1", capabilityId: "visual-capability-1", version: "1.0.0", title: "Text generator", summary: "Creates text.", publisherId: "publisher-1", createdAt };
const authority = { publisherId: "publisher-1", mayPublish: true, mayWithdraw: true };

describe("catalogue publication lifecycle", () => {
  it("requires trusted matching publisher authority to publish", () => {
    const draft = catalogDomain.create(input);
    expect(draft.ok).toBe(true);
    if (draft.ok) {
      expect(catalogDomain.publish(draft.value, { ...authority, publisherId: "other" }, createdAt)).toMatchObject({ ok: false, error: { code: "catalog.publisher_forbidden" } });
      expect(catalogDomain.publish(draft.value, authority, createdAt)).toMatchObject({ ok: true, value: { status: "published" } });
    }
  });
  it("does not mutate a published release and permits explicit withdrawal", () => {
    const draft = catalogDomain.create(input);
    if (!draft.ok) throw new Error("fixture invalid");
    const published = catalogDomain.publish(draft.value, authority, createdAt);
    if (!published.ok) throw new Error("publish failed");
    expect(catalogDomain.publish(published.value, authority, createdAt)).toMatchObject({ ok: false, error: { code: "catalog.invalid_transition" } });
    expect(catalogDomain.withdraw(published.value, authority, createdAt)).toMatchObject({ ok: true, value: { status: "withdrawn" } });
  });
  it("rejects non-semantic versions", () => {
    expect(catalogDomain.create({ ...input, version: "latest" })).toMatchObject({ ok: false, error: { code: "catalog.invalid_version" } });
  });
});
