import { NodeExecutor, NodeExecutorContext, ExecutorOutput } from "@neuron/shared";
import { DecisionNodeConfig } from "../index.js";

export const decisionNodeExecutor: NodeExecutor = async ({
  config,
}: NodeExecutorContext): Promise<ExecutorOutput> => {
  const {
    input,
    rules: configuredRules = [],
    inputTransforms = [],
    includeDefault = true,
  } = config as DecisionNodeConfig;

  const rules = Array.isArray(configuredRules) ? configuredRules : [];

  const runTransform = (value: unknown, transforms: string[] = []) => {
    let result = value;
    if (transforms.includes("toString")) result = String(result ?? "");
    if (transforms.includes("toLowerCase")) result = String(result ?? "").toLowerCase();
    if (transforms.includes("toUpperCase")) result = String(result ?? "").toUpperCase();
    if (transforms.includes("trim")) result = String(result ?? "").trim();
    if (transforms.includes("toNumber")) result = Number(result);
    return result;
  };

  const globalInput = runTransform(input, inputTransforms);

  const matchedRuleIds = rules
    .map((rule, index) => ({ rule, index }))
    .filter(({ rule }) => {
      const { operator, value, transforms = [] } = rule;
      const finalValue = runTransform(value, transforms);

      switch (operator) {
        case "==": return globalInput === finalValue;
        case "!=": return globalInput !== finalValue;
        case ">": return Number(globalInput) > Number(finalValue);
        case "<": return Number(globalInput) < Number(finalValue);
        case "includes": return String(globalInput ?? "").includes(String(finalValue ?? ""));
        case "exists": return input !== undefined && input !== null;
        default: return false;
      }
    })
    .map(({ rule, index }) => rule.id || `case-${index + 1}`);

  const output = matchedRuleIds.length > 0
    ? matchedRuleIds
    : includeDefault
      ? ["default-else"]
      : [];

  return {
    success: true,
    output,
  };
};
