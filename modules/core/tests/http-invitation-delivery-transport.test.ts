import { describe, expect, it, vi } from "vitest";
import { createHttpInvitationDeliveryTransport } from "../src/adapters/http-invitation-delivery-transport.js";

const input = {
  idempotencyKey: "intent-123",
  recipientEmail: "person@example.com",
  invitationToken: "a".repeat(43),
  resourceType: "organization" as const,
  resourceId: "org-123",
  expiresAt: "2030-01-01T00:00:00.000Z"
};
const response = (status: number) => new Response(null, { status });

describe("HTTP invitation delivery transport", () => {
  it("sends a bounded payload with bearer auth and stable idempotency", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response(202));
    const transport = createHttpInvitationDeliveryTransport({
      endpoint: "https://mailer.example.test/v1/invitations",
      bearerToken: "x".repeat(40),
      fetch: fetcher
    });
    await expect(transport.send(input)).resolves.toEqual({ ok: true, value: undefined });
    const [url, init] = fetcher.mock.calls[0]!;
    expect(url).toBe("https://mailer.example.test/v1/invitations");
    expect(init?.method).toBe("POST");
    expect(init?.redirect).toBe("error");
    expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${"x".repeat(40)}`);
    expect(new Headers(init?.headers).get("idempotency-key")).toBe(input.idempotencyKey);
    expect(JSON.parse(String(init?.body))).toEqual({
      recipientEmail: input.recipientEmail,
      invitationToken: input.invitationToken,
      resourceType: input.resourceType,
      resourceId: input.resourceId,
      expiresAt: input.expiresAt
    });
  });

  it.each([408, 425, 429, 500, 503])("marks HTTP %i retryable", async status => {
    const transport = createHttpInvitationDeliveryTransport({
      endpoint: "https://mailer.example.test/send",
      bearerToken: "x".repeat(40),
      fetch: vi.fn<typeof fetch>().mockResolvedValue(response(status))
    });
    const result = await transport.send(input);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.retryable).toBe(true);
  });

  it.each([400, 401, 403, 404, 422])("marks HTTP %i terminal", async status => {
    const transport = createHttpInvitationDeliveryTransport({
      endpoint: "https://mailer.example.test/send",
      bearerToken: "x".repeat(40),
      fetch: vi.fn<typeof fetch>().mockResolvedValue(response(status))
    });
    const result = await transport.send(input);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.retryable).toBe(false);
  });

  it("normalizes network errors without leaking exception details", async () => {
    const transport = createHttpInvitationDeliveryTransport({
      endpoint: "https://mailer.example.test/send",
      bearerToken: "x".repeat(40),
      fetch: vi.fn<typeof fetch>().mockRejectedValue(new Error("secret header leaked"))
    });
    expect(await transport.send(input)).toEqual({
      ok: false,
      error: {
        code: "INVITATION_DELIVERY_TRANSPORT_UNAVAILABLE",
        message: "The invitation delivery provider is temporarily unavailable.",
        retryable: true
      }
    });
  });

  it("rejects insecure remote endpoints, URL credentials and weak tokens", () => {
    for (const [endpoint, bearerToken] of [
      ["http://mailer.example.test/send", "x".repeat(40)],
      ["https://user:pass@mailer.example.test/send", "x".repeat(40)],
      ["https://mailer.example.test/send", "short"]
    ]) {
      expect(() => createHttpInvitationDeliveryTransport({ endpoint, bearerToken })).toThrow();
    }
  });

  it("allows localhost HTTP for development gateway integration", () => {
    expect(() => createHttpInvitationDeliveryTransport({
      endpoint: "http://localhost:8787/send",
      bearerToken: "x".repeat(40)
    })).not.toThrow();
  });

  it("rejects malformed intents before network access", async () => {
    const fetcher = vi.fn<typeof fetch>();
    const transport = createHttpInvitationDeliveryTransport({
      endpoint: "https://mailer.example.test/send",
      bearerToken: "x".repeat(40),
      fetch: fetcher
    });
    expect((await transport.send({ ...input, recipientEmail: "" })).ok).toBe(false);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
