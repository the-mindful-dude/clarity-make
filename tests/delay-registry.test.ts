import { describe, it, expect } from "vitest";
import { nodeExecutors } from "@neuron/nodes/server";
import { delayNodeExecutor } from "@neuron/node-delay/server";

describe("Logic.Delay registry mapping", () => {
    it("maps Logic.Delay to delayNodeExecutor from @neuron/node-delay/server", () => {
        expect(nodeExecutors["Logic.Delay"]).toBeTypeOf("function");
        expect(nodeExecutors["Logic.Delay"].name).toBe(delayNodeExecutor.name);
    });

    it("Logic.Delay is not the conditionNodeExecutor", async () => {
        const { conditionNodeExecutor } = await import("@neuron/node-condition/server");
        expect(nodeExecutors["Logic.Delay"]).not.toBe(conditionNodeExecutor);
    });
});