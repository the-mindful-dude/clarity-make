import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import type {
  GlobalVariable,
  NodeExecutionConfig,
} from '@neuron/shared';
import type {
  FieldInput,
  NodeExecutionStatus,
  NodeType,
  SchemaField,
  WorkflowNode,
} from '@neuron/shared';
import { NodeProps } from 'reactflow';
import type { WorkflowEdge } from '@neuron/shared';
import crypto from 'crypto';
import { WorkflowNodeError } from '@/providers/ValidationContext';
import type {NewWorkflowV1} from "@neuron/shared/client";

export interface HeaderPair {
    key: string;
    value: string;
}

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function getBackendEndpoint(): string {
  return process.env.NEXT_PUBLIC_API_ENDPOINT ?? 'http://localhost:5000/api/v1';
}

export function convertFieldInputToSchema(
  fields: FieldInput[]
): Record<string, SchemaField> {
  const schema: Record<string, SchemaField> = {};

  fields.forEach((field) => {
    if (field.type === 'object') {
      schema[field.name] = {
        type: 'object',
        children: field.children
          ? convertFieldInputToSchema(field.children)
          : {},
      };
    } else if (field.type === 'array') {
      schema[field.name] = {
        type: 'array',
        arrayItem: field.arrayItem
          ? field.arrayItem.type === 'object'
            ? {
                type: 'object',
                children: convertFieldInputToSchema(
                  field.arrayItem.children || []
                ),
              }
            : { type: field.arrayItem.type }
          : { type: 'string' },
      };
    } else {
      schema[field.name] = { type: field.type };
    }
  });

  return schema;
}

export function toWorkflowTableSchema(
  workflow: NewWorkflowV1
): NewWorkflowV1 {
  return {
      id: workflow.id,
      name: workflow.name,
      description: workflow.description,
      isActive: workflow.isActive,
      runs: workflow.runs,
      userId: workflow.userId,
      status: workflow.status,
      workspaceId: workflow.workspaceId,
      createdAt: workflow.createdAt,
      updatedAt: workflow.updatedAt,
  };
}

export function toReactFlowNode(node: WorkflowNode) {
  return {
    id: node.id,
    position: {
      x: node.position.x,
      y: node.position.y,
    },
    type: node.type,
    data: node.config,
  };
}

export function toGraphNode(node: NodeProps): WorkflowNode {
  return {
    id: node.id,
    type: node.type as NodeType,
    position: {
      x: node.xPos,
      y: node.yPos,
    },
    config: node.data,
  };
}

export function nodePropsToReactflowNode(node: NodeProps) {
  return {
    id: node.id,
    type: node.type,
    position: { x: node.xPos, y: node.yPos },
    selected: true,
    data: node.data,
  };
}

export function getNodeStatusStyles(status?: NodeExecutionStatus) {
  switch (status) {
    case 'running':
      return 'border-neutral-400! border-2 border-neutral-400 bg-neutral-500/20 shadow-[0_0_12px_rgba(200,200,200,0.25)]';

    case 'success':
      return 'border-neutral-500! border-2 border-green-500! bg-green-500/20 shadow-[0_0_10px_rgba(220,220,220,0.25)]';

    case 'error':
      return 'border-red-500!  border-2 border-red-500! bg-red-500/20 shadow-[0_0_12px_rgba(255,0,0,0.25)]';

    case 'idle':
      return 'border-0  ring-0';
    default:
      return 'border-transparent!';
  }
}

export const getPreviousNode = (
  nodeId: string,
  nodes: WorkflowNode[],
  edges: WorkflowEdge[]
): WorkflowNode => {
  // 1. Find the edge where the current node is the target
  const incomingEdge = edges.find((edge) => edge.target === nodeId);

  if (!incomingEdge) return null;

  // 2. Return the node object that matches the source of that edge
  return nodes.find((node) => node.id === incomingEdge.source);
};

export const getNodeColor = (type: NodeType | string) => {
  const colors: Record<
    string,
    { border: string; bg: string; text: string; primary: string }
  > = {
    trigger: {
      border: 'border-emerald-500/50',
      bg: 'bg-emerald-500/5',
      text: 'text-emerald-400',
      primary: '#10b981', // emerald-500
    },
    httpNode: {
      border: 'border-blue-500/50',
      bg: 'bg-blue-500/5',
      text: 'text-blue-400',
      primary: '#3b82f6', // blue-500
    },
    condition: {
      border: 'border-amber-500/50',
      bg: 'bg-amber-500/5',
      text: 'text-amber-400',
      primary: '#f59e0b', // amber-500
    },
    transform: {
      border: 'border-purple-500/50',
      bg: 'bg-purple-500/5',
      text: 'text-purple-400',
      primary: '#a855f7', // purple-500
    },
    delay: {
      border: 'border-slate-500/50',
      bg: 'bg-slate-500/5',
      text: 'text-slate-400',
      primary: '#64748b', // slate-500
    },
    debug: {
      border: 'border-rose-500/50',
      bg: 'bg-rose-500/5',
      text: 'text-rose-400',
      primary: '#f43f5e', // rose-500
    },
  };

  // Fallback for unknown node types
  return (
    colors[type] || {
      border: 'border-neutral-700',
      bg: 'bg-neutral-800/50',
      text: 'text-neutral-400',
      primary: '#525252',
    }
  );
};

export function getVariableQuery(text: string, cursor: number) {
  const before = text.slice(0, cursor);
  const match = before.match(/{{([\w.]*)$/);

  if (!match) return null;

  return {
    query: match[1],
    startIndex: match.index!,
  };
}

export function insertVariable(
  text: string,
  cursor: number,
  startIndex: number,
  variable: string
) {
  const before = text.slice(0, startIndex);
  const after = text.slice(cursor);

  return before + `{{${variable}}}` + after;
}

const algorithm = 'aes-256-gcm';

// Helper to get key safely at runtime, not at module evaluation
function getVaultKey(): Buffer {
  const secret = process.env.VAULT_SECRET;
  if (!secret) {
    throw new Error('CRITICAL: VAULT_SECRET environment variable is missing.');
  }
  // We hash it to ensure it is exactly 32 bytes for AES-256
  return crypto.createHash('sha256').update(secret).digest();
}


export function getAvailableUpstreamNodes(
  targetNodeId: string,
  graph: {
    nodes: Record<string, WorkflowNode>;
    edges: Record<string, WorkflowEdge>;
  }
): WorkflowNode[] {
  const { nodes, edges } = graph;

  // 1. Group edges by target for fast "Parent" lookup
  // Since edges are now a Record, we iterate Object.values
  const incomingMap: Record<string, string[]> = {};

  Object.values(edges).forEach((edge) => {
    if (!incomingMap[edge.target]) {
      incomingMap[edge.target] = [];
    }
    incomingMap[edge.target].push(edge.source);
  });

  const ancestors = new Set<string>();
  const queue = [...(incomingMap[targetNodeId] || [])];

  // 2. Breadth-First Search (BFS) backwards
  while (queue.length > 0) {
    const currentId = queue.shift()!;

    if (!ancestors.has(currentId)) {
      ancestors.add(currentId);
      const parents = incomingMap[currentId] || [];
      queue.push(...parents);
    }
  }

  // 3. Map the IDs back to actual Node objects using O(1) Record access
  return Array.from(ancestors)
    .map((id) => nodes[id])
    .filter(Boolean); // Ensure we don't return undefined if a node was deleted
}

export function arrayToGlobalVariables(
  variables: GlobalVariable[]
): Record<string, GlobalVariable> {
  const incomingMap: Record<string, GlobalVariable> = {};

  for (const variable of variables) {
    incomingMap[variable.key] = variable;
  }

  return incomingMap;
}

export function globalVariablesToArray(
  variables: Record<string, GlobalVariable>
): GlobalVariable[] {
  return Object.entries(variables).map(([key, value]) => value);
}

export function getNodeExecutionConfig(
  config?: Partial<NodeExecutionConfig>
): NodeExecutionConfig {
  return {
    retry: {
      enabled: false,
      maxAttempts: 1,
      delayMs: 0,
      strategy: 'fixed',
      ...config?.retry,
    },
    timeout: {
      enabled: false,
      durationMs: 30000,
      ...config?.timeout,
    },
    errorHandling: {
      continueOnError: false,
      ...config?.errorHandling,
    },
    async: {
      enabled: false,
      detach: false,
      ...config?.async,
    },
    cache: {
      enabled: false,
      ttlMs: 0,
      ...config?.cache,
    },
    rateLimit: {
      enabled: false,
      maxPerSecond: 10,
      ...config?.rateLimit,
    },
    concurrency: {
      limit: 1,
      ...config?.concurrency,
    },
    logging: {
      enabled: true,
      level: 'minimal',
      ...config?.logging,
    },
  };
}

export const getNodeValidationStyles = (
  nodeError: WorkflowNodeError | null
) => {
  if (!nodeError || nodeError.errors.length === 0) {
    return ' ';
  }

  const hasCritical = nodeError.errors.some((e) => e.level === 'error');

  if (hasCritical) {
    // Critical Error Styling (Red)
    return cn(
      'border-red-500!  ring-2 ring-red-500! bg-red-500/20 shadow-[0_0_12px_rgba(255,0,0,0.25)]'
    );
  }

  // Warning Styling (Amber/Yellow)
  return cn(
    'border-amber-500/40 bg-amber-500/15 shadow-[0_0_15px_rgba(245,158,11,0.05)]'
  );
};


/**
 * UI (Array) -> Config (Object)
 * [{key: 'Content-Type', value: 'json'}] => {'Content-Type': 'json'}
 */
export const headerArrayToObject = (arr: HeaderPair[]): Record<string, string> => {
    if (!Array.isArray(arr)) return {};
    return arr.reduce((acc, curr) => {
        if (curr.key.trim()) {
            acc[curr.key] = curr.value;
        }
        return acc;
    }, {} as Record<string, string>);
};

/**
 * Config (Object) -> UI (Array)
 * {'Content-Type': 'json'} => [{key: 'Content-Type', value: 'json'}]
 */
export const headerObjectToArray = (obj: Record<string, string>): HeaderPair[] => {
    if (!obj || typeof obj !== 'object') return [];
    return Object.entries(obj).map(([key, value]) => ({
        key,
        value: String(value),
    }));
};
