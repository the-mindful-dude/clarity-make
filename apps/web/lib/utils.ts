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
                  field.arrayIt¶»§q«^