import { describe, expect, it } from "vitest";
import { z } from "zod";
import { validatePayload } from "./index";

describe("validatePayload", () => {
    const schema = z.object({ id: z.string().min(1) });

    it("returns parsed data for a valid payload", () => {
        expect(validatePayload(schema, { id: "workflow-1" })).toEqual({
            id: "workflow-1"
        });
    });

    it("throws a ZodError for an invalid payload", () => {
        expect(() => validatePayload(schema, { id: 42 })).toThrow(z.ZodError);
    });
});
