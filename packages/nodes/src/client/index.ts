import { NodeRegistry } from '../registry';

import { httpNode } from '@repo/node-http-request';
import { triggerNode } from '@repo/node-trigger';
import { debugNode } from '@repo/node-debug';
import { respondNode } from '@repo/node-respond';
import { conditionNode } from '@repo/node-condition';
import { llmNode } from '@repo/node-llm';
import { transformNode } from '@repo/node-transform';
import { decisionNode } from '@repo/node-decision';
import { integrationNode } from '@repo/node-integration';
import { contextNode } from '@repo/node-context';
import { outputNode } from '@repo/node-output';

const installedNodes = [
    triggerNode,
    httpNode,
    debugNode,
    respondNode,
    conditionNode,
    llmNode,
    transformNode,
    decisionNode,
    integrationNode,
    contextNode,
    outputNode
];

export * from "../types/index.js";

export const nodeRegistry = new NodeRegistry();

installedNodes.forEach((node) => {
    nodeRegistry.register(node);
});

export const nodeCatalog = installedNodes.map((node) => ({
    ...node
}))