import { WorkflowNode, ValidationError } from '@repo/shared';

export type ValidationFunction = (node: WorkflowNode) => ValidationError[];
