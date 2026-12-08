import { transformNodeExecutor } from '@repo/node-transform/server';
import { httpNodeExecutor } from '@repo/node-http-request/server';
import { triggerNodeExecutor } from '@repo/node-trigger/server';
import { debugNodeExecutor } from '@repo/node-debug/server';
import { respondNodeExecutor } from '@repo/node-respond/server';
import { conditionNodeExecutor } from '@repo/node-condition/server';
import { llmNodeExecutor } from '@repo/node-llm/server';
import { decisionNodeExecutor } from '@repo/node-decision/server';
import { integrationNodeExecutor } from '@repo/node-integration/server';
import { contextNodeExecutor } from '@repo/node-context/server';
import { outputNodeExecutor } from '@repo/node-output/server';
import { delayNodeExecutor } from '@repo/node-delay/server';

import { NodeType } from "@repo/shared";

export const nodeExecutors: Record<NodeType, any> = {
    "Utility.Transform": transformNodeExecutor,
    "Network.Http": httpNodeExecutor,
    "Trigger.Manual": triggerNodeExecutor,
    "Trigger.Webhook": triggerNodeExecutor,
    "Trigger.Schedule": triggerNodeExecutor,
    "Utility.Debug": debugNodeExecutor,
    "Network.Respond": respondNodeExecutor,
    "Logic.Condition": conditionNodeExecutor,
    "AI.Llm": llmNodeExecutor,
    "Logic.Decision": decisionNodeExecutor,
    "Integration.Service": integrationNodeExecutor,
    "Utility.Context": contextNodeExecutor,
    "Utility.Output": outputNodeExecutor,
    "Logic.Delay": delayNodeExecutor,
};