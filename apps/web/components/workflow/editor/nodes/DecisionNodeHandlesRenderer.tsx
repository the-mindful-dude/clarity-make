'use client';

import React from 'react';
import { NodeProps, Position } from 'reactflow';
import type { DecisionRule } from '@neuron/shared';
import { NodeHandle } from './NodeHandle';
import { cn } from '@/lib/utils';

interface DecisionNodeHandlesRendererProps {
  node: NodeProps;
}

export function DecisionNodeHandlesRenderer({
  node,
}: DecisionNodeHandlesRendererProps) {
  // Defensive check: Ensure config exists before destructuring
  if (!node) return null;

  const {
    data: { rules: configuredRules, includeDefault },
  } = node;
  const rules = Array.isArray(configuredRules) ? configuredRules as DecisionRule[] : [];
  const shouldIncludeDefault = includeDefault ?? true;

  // The default route remains available even when the rule list is empty.
  if (rules.length === 0 && !shouldIncludeDefault) return null;

  return (
    <div className="pointer-events-none absolute top-0 right-0 bottom-0 flex flex-col justify-around py-4">
      {rules.map((rule: DecisionRule, index: number) => {
        return (
          <div
            key={rule.id || index}
            className="group pointer-events-auto relative flex items-center justify-end"
            style={{ height: `${100 / rules.length}%` }}
          >
            <NodeHandle
              node={node}
              type="source"
              position={Position.Right}
              id={rule.id || `case-${index + 1}`}
            />

            {/* Label preview next to handle */}
            <span className="absolute left-[50px] whitespace-nowrap rounded-md border border-border bg-popover px-2 py-1 text-[10px] font-semibold uppercase tracking-tight text-popover-foreground shadow-lg opacity-0 transition-opacity group-hover:opacity-100">
              {rule.label || `Case ${index + 1}`}
            </span>
          </div>
        );
      })}

      {/* DEFAULT / ELSE HANDLE */}
      {shouldIncludeDefault && (
        <div className="group pointer-events-auto relative mt-auto flex items-center justify-end border-t border-border pt-4">
          <span className={cn("absolute -right-[250%] rounded-md border border-border bg-popover px-2 py-1 text-[10px] font-semibold tracking-tight text-popover-foreground shadow-lg uppercase",
              "opacity-0 scale-95 group-hover/handle:opacity-100 group-hover/handle:scale-100 transition-all duration-150"
          )}>
            Default
          </span>
          <NodeHandle
            node={node}
            type="source"
            position={Position.Right}
            id="default-else"
          />
        </div>
      )}
    </div>
  );
}
