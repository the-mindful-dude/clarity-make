import {describe, expect, it} from "vitest";
import {resolveConfig} from "./index";

describe("resolveConfig object safety", () => {
    it("drops prototype-sensitive keys at every nesting level", async () => {
        const config = JSON.parse(`{
            "safe": "value",
            "__proto__": {"polluted": true},
            "nested": {
                "constructor": {"prototype": {"polluted": true}},
                "safe": 42
            },
            "items": [
                {"prototype": {"polluted": true}, "safe": "array-value"}
            ]
        }`);

        const resolved = await resolveConfig(config, {}, {});

        expect(resolved).toEqual({
            safe: "value",
            nested: {safe: 42},
            items: [{safe: "array-value"}]
        });
        expect(({} as any).polluted).toBeUndefined();
        expect(Object.prototype.hasOwnProperty.call(resolved, "__proto__")).toBe(false);
    });

    it("preserves ordinary nested values and array ordering", async () => {
        const config = {
            first: "{{ Global.message }}",
            nested: {enabled: true},
            items: [1, 2, 3]
        };

        await expect(resolveConfig(config, {}, {variables: {message: "ready"}})).resolves.toEqual({
            first: "ready",
            nested: {enabled: true},
            items: [1, 2, 3]
        });
    });
});
