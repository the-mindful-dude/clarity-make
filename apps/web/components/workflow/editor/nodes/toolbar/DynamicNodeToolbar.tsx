'use client';

import React from 'react';
import { NodeToolbar, Position } from 'reactflow';
import { Copy, Settings, MoreHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { useStore } from 'zustand';
import { runtimeStore } from '@/stores/workflow/runtimeStore';
import { graphStore } from '@/stores/workflow/graphStore';
import { uiStore } from '@/stores/workflow/uiStore';
import { NodePreview, type OutputPreviewConfig } from '@/components/workflow/editor/nodes/NodePreview';
import type { NodeExecutionStatus, WorkflowNode } from '@neuron/shared';

interface JaguarNodeToolbarProps {
  nodeId: string;
  nodeType?: string;
  isVisible?: boolean;
  config: OutputPreviewConfig;
  onSettingsClick?: () => void;
}

export function DynamicNodeToolbar({
  nodeId,
  nodeType,
  config,
  isVisible,
  onSettingsClick,
}: JaguarNodeToolbarProps) {
  const status = useStore(runtimeStore, (state) =>
    state.nodeStatus[nodeId] ?? state.nodeErrors?.[nodeId] ?? 'idle'
  );
  const output = useStore(runtimeStore, (state) =>
    state.nodeOutputs?.[nodeId] || state.nodeErrors?.[nodeId]
  );
  const sourceNode = useStore(graphStore, (state) => state.graph.nodes[nodeId]);
  const addNode = useStore(graphStore, (state) => state.addNode);
  const selectNode = useStore(uiStore, (state) => state.selectNode);
  const setActivePanel = useStore(uiStore, (state) => state.setActivePanel);
  const handleDuplicate = () => {
    if (!sourceNode) return;
    const duplicateId = crypto.randomUUID();
    const duplicate = {
      ...sourceNode,
      id: duplicateId,
      position: {
        x: sourceNode.position.x + 40,
        y: sourceNode.position.y + 40,
      },
      config: structuredClone(sourceNode.config),
    } as WorkflowNode;
    addNode(duplicate);
    selectNode(duplicateId);
    setActivePanel('node-config', 'right');
  };

  return (
    <NodeToolbar
      isVisible={isVisible}
      position={Position.Top}
      offset={12}
      className="z-100"
    >
      <TooltipProvider delayDuration={0}>
        <div
          className={cn(
            'flex items-center gap-3',
            'rounded-md border border-neutral-800 bg-neutral-700/25 p-2 backdrop-blur-md',
            'animate-in fade-in zoom-in-95 duration-200'
          )}
        >
          <div className="mx-1 h-4 w-px bg-neutral-800" />

          {/* SETTINGS ACTION */}
          <ToolbarButton
            onClick={onSettingsClick}
            icon={<Settings className="text-xs!" />}
            label="Configure"
          />

          {/* DUPLICATE ACTION */}
          <ToolbarButton
            onClick={handleDuplicate}
            icon={<Copy className="text-xs!" />}
            label="Duplicate"
          />

          {/* DELETE ACTION */}
          {/*<ToolbarButton*/}
          {/*  onClick={handleDelete}*/}
          {/*  icon={<Trash2 className="text-xs! text-red-400" />}*/}
          {/*  label="Delete"*/}
          {/*  className="hover:bg-red-500/10"*/}
          {/*/>*/}

          {/* Node Preview */}
          <NodePreview
            nodeId={nodeId}
            output={output}
            nodeType={nodeType}
            config={config}
            nodeData={output}
            status={status as NodeExecutionStatus}
            className={cn('transition-200 hidden', isVisible && 'block')}
          />

          <div className="mx-1 h-4 w-px bg-neutral-800" />

          {/* MORE ACTION */}
          <ToolbarButton
            icon={<MoreHorizontal className="text-xs!" />}
            label="More Actions"
          />
        </div>
      </TooltipProvider>
    </NodeToolbar>
  );
}

// Internal Helper for cleaner code
function ToolbarButton({
  icon,
  label,
  onClick,
  className,
}: {
  icon: React.ReactNode;
  label: string;
  onClick?: () => void;
  className?: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          onClick={(e) => {
            e.stopPropagation();
            onClick?.();
          }}
          className={cn(
            'h-5 w-5 rounded-lg text-xs! text-neutral-400 transition-all hover:text-white',
            className
          )}
        >
          {icon}
        </Button>
      </TooltipTrigger>
      <TooltipContent
        side="top"
        className="border-neutral-800 bg-neutral-950 px-2 py-1 text-[10px] font-bold tracking-widest text-white! uppercase"
      >
        {label}
      </TooltipContent>
    </Tooltip>
  );
}
