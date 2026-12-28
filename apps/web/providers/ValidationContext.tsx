'use client';

import { createContext, useCallback, useMemo } from 'react';
import { NodeMetaType, ValidationError } from '@neuron/shared';
import { nodeRegistry } from '@/registry/nodeRegistry';
import { useStoreWithEqualityFn } from 'zustand/traditional';
import { graphStore } from '@/stores/workflow/graphStore';
import type { WorkflowNode } from '@neuron/shared';

export interface WorkflowNodeError extends NodeMetaType {
  errors: ValidationError[];
}

interface ValidationContextType {
  /** Map of Node IDs to their respective validation errors */
  errors: Record<string, WorkflowNodeError>;
  isValid: boolean;
  getNodeErrors: (nodeId: string) => WorkflowNodeError | null;
  isNodeValid: (nodeId: string) => boolean;
}

export const ValidationContext = createContext<
  ValidationContextType | undefined
>(undefined);

function haveSameValidationInputs(
  previous: Record<string, WorkflowNode>,
  next: Record<string, WorkflowNode>,
): boolean {
  const previousIds = Object.keys(previous);
  const nextIds = Object.keys(next);
  if (previousIds.length !== nextIds.length) return false;

  return previousIds.every((id) => {
    const before = previous[id];
    const after = next[id];
    return Boolean(after) &&
      before.id === after.id &&
      before.type === after.type &&
      before.config === after.config;
  });
}

export const ValidationProvider = ({
  children,
}: {
  children: React.ReactNode;
}) => {
  // All current validators consume node id, type, and config only. Ignore
  // position-only graph edits so dragging a node does not rerun O(N) validation.
  const graphNodes = useStoreWithEqualityFn(
    graphStore,
    (state) => state.graph.nodes,
    haveSameValidationInputs,
  );

  const nodes = useMemo(() => Object.values(graphNodes), [graphNodes]);

  // Calculate the error record: O(N) where N is number of nodes
  const errors = useMemo(() => {
    const record: Record<string, WorkflowNodeError> = {};

    nodes.forEach((node) => {
      const validator = nodeRegistry[node.type];
      if (validator) {
        const nodeErrors = validator.validate(node);
        if (nodeErrors && nodeErrors.length > 0) {
          record[node.id] = {
            meta: node.config.meta,
            errors: nodeErrors,
          };
        }
      }
    });

    return record;
  }, [nodes]);

  const isValid = useMemo(() => {
    return !Object.values(errors)
      .flat()
      .some((e) => e.errors.some((l) => l.level === 'error'));
  }, [errors]);

  const getNodeErrors = useCallback(
    (nodeId: string) => errors[nodeId] || null,
    [errors]
  );

  const isNodeValid = useCallback(
    (nodeId: string) => {
      const nodeErrors = errors[nodeId];
      if (!nodeErrors) return true;
      return !nodeErrors.errors.some((e) => e.level === 'error');
    },
    [errors]
  );

  const value = useMemo(
    () => ({
      errors,
      isValid,
      getNodeErrors,
      isNodeValid,
    }),
    [errors, isValid, getNodeErrors, isNodeValid]
  );

  return (
    <ValidationContext.Provider value={value}>
      {children}
    </ValidationContext.Provider>
  );
};
