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
      return 'border-primary/60! border-2 bg-primary/10 shadow-[0_0_14px_color-mix(in_oklch,var(--primary)_12%,transparent)]';
    case 'success':
      return 'border-success/70! border-2 bg-success/10 shadow-[0_0_12px_color-mix(in_oklch,var(--success)_16%,transparent)]';
    case 'error':
      return 'border-destructive/70! border-2 bg-destructive/10 shadow-[0_0_14px_color-mix(in_oklch,var(--destructive)_16%,transparent)]';
    case 'idle':
    default:
      return 'border-border ring-0';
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
  const normalized = String(type).toLowerCase();

  const colors = {
    trigger: {
      border: 'border-emerald-700/30 dark:border-emerald-300/25',
      bg: 'bg-emerald-500/20 dark:bg-emerald-400/10',
      text: 'text-emerald-800 dark:text-emerald-300',
      primary: '#047857',
    },
    network: {
      border: 'border-sky-700/30 dark:border-sky-300/25',
      bg: 'bg-sky-500/20 dark:bg-sky-400/10',
      text: 'text-sky-800 dark:text-sky-300',
      primary: '#0369a1',
    },
    logic: {
      border: 'border-amber-700/30 dark:border-amber-300/25',
      bg: 'bg-amber-500/20 dark:bg-amber-400/10',
      text: 'text-amber-800 dark:text-amber-300',
      primary: '#b45309',
    },
    decision: {
      border: 'border-violet-700/30 dark:border-violet-300/25',
      bg: 'bg-violet-500/20 dark:bg-violet-400/10',
      text: 'text-violet-800 dark:text-violet-300',
      primary: '#6d28d9',
    },
    transform: {
      border: 'border-indigo-700/30 dark:border-indigo-300/25',
      bg: 'bg-indigo-500/20 dark:bg-indigo-400/10',
      text: 'text-indigo-800 dark:text-indigo-300',
      primary: '#4338ca',
    },
    utility: {
      border: 'border-stone-600/30 dark:border-stone-300/25',
      bg: 'bg-stone-500/18 dark:bg-stone-400/10',
      text: 'text-stone-800 dark:text-stone-300',
      primary: '#57534e',
    },
    debug: {
      border: 'border-rose-700/30 dark:border-rose-300/25',
      bg: 'bg-rose-500/20 dark:bg-rose-400/10',
      text: 'text-rose-800 dark:text-rose-300',
      primary: '#be123c',
    },
    neutral: {
      border: 'border-border',
      bg: 'bg-muted/70',
      text: 'text-muted-foreground',
      primary: '#737373',
    },
  };

  if (normalized.includes('trigger')) return colors.trigger;
  if (normalized.includes('http') || normalized.includes('network') || normalized.includes('integration')) {
    return colors.network;
  }
  if (normalized.includes('decision')) return colors.decision;
  if (normalized.includes('condition') || normalized.includes('logic')) return colors.logic;
  if (normalized.includes('transform') || normalized.includes('llm')) return colors.transform;
  if (normalized.includes('debug')) return colors.debug;
  if (normalized.includes('utility') || normalized.includes('context') || normalized.includes('delay')) {
    return colors.utility;
  }
  return colors.neutral;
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
