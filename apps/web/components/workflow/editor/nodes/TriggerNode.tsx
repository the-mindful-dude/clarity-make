'use client';

import { NodeProps, Position } from 'reactflow';
import { Zap } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { ContextMenuItem } from '@/components/ui/context-menu';
import { NodeHandle } from './NodeHandle';

import { cn, getNodeColor, getNodeStatusStyles } from '@/lib/utils';
import { useStore } from 'zustand';
import { graphStore } from '@/stores/workflow/graphStore';
import { runtimeStore } from '@/stores/workflow/runtimeStore';
import { uiStore } from '@/stores/workflow/uiStore';
import { ContextMenuWrapper } from '@/components/workflow/editor/ContextMenuWrapper';
import { NodeStatusIndicator } from '@/components/workflow/editor/nodes/NodeStatusIndicator';
import { DynamicNodeToolbar } from '@/components/workflow/editor/nodes/toolbar/DynamicNodeToolbar';
import {ExecutionHandlesRenderer} from "@/components/workflow/editor/nodes/ExecutionHandlesRenderer";

export default function TriggerNode(node: NodeProps) {
  const { id, selected, data } = node;

  const status = useStore(runtimeStore, (state) => state.nodeStatus[id] ?? 'idle');
  const deleteNode = useStore(graphStore, (state) => state.deleteNode);
  const selectNode = useStore(uiStore, (state) => state.selectNode);
  const setActivePanel = useStore(uiStore, (state) => state.setActivePanel);
  const statusClass = getNodeStatusStyles(status);
  const color = getNodeColor('Trigger.Webhook');

  const handleMenuClick = (action: string) => {
    switch (action) {
      case 'delete':
        deleteNode(id);
        break;
      case 'edit':
        selectNode(id);
        setActivePanel('node-config', 'right');
        break;
    }
  };

  return (
    <ContextMenuWrapper
      trigger={
        <Card
          onContextMenu={(e) => e.stopPropagation()}
          className={cn(
            'group relative flex h-32 w-32 flex-col items-center justify-center rounded-full border-2 p-4 shadow-sm backdrop-blur-xl transition-all',
            color.border,
            color.bg,
            statusClass,
            selected && 'border-foreground/60! ring-2 ring-foreground/15 shadow-lg'
          )}
        >
          {/* Toolbar */}
          <DynamicNodeToolbar
            nodeId={id}
            nodeType="Trigger.Webhook"
            config={data}
            isVisible={selected}
            onSettingsClick={() => {
              selectNode(id);
              setActivePanel('node-config', 'right');
            }}
          />

          {/* Source Handle Only */}
          <NodeHandle
            className="-right-[35px]! border-2 border-card bg-muted-foreground"
            node={node}
            type="source"
            position={Position.Right}
          />
          {/*  <ExecutionHandlesRenderer node={node} />*/}

          {/* Logic & Layout: Nested Cards but Circular */}
          <Card
            className={cn(
              'flex h-full w-full flex-col items-center justify-center rounded-full border-0 p-0 transition',
              'border border-border/70 bg-transparent group-hover:bg-foreground/[0.04]'
            )}
          >
            <CardContent className="flex flex-col items-center justify-center gap-1 p-0">
              {/* Icon Layer */}
              <Zap
                size={24}
                className={cn("drop-shadow-sm", color.text)}
              />

              {/* Status Layer */}
              <div className="flex flex-col items-center gap-1.5">
                <span className="text-[9px] font-semibold tracking-[0.16em] text-muted-foreground uppercase">
                  {status}
                </span>
                <NodeStatusIndicator status={status} />
              </div>
            </CardContent>
          </Card>

          {/*/!* Bottom Label Layer (Nested Card style) *!/*/}
          {/*<Card*/}
          {/*    className={cn(*/}
          {/*        "absolute bottom-0 left-0 right-0 h-1/3 flex items-center justify-center border-0 rounded-none transition bg-neutral-900/40",*/}
          {/*        "group-hover:bg-neutral-800/60"*/}
          {/*    )}*/}
          {/*>*/}
          {/*    <CardContent className="p-0">*/}
          {/*        <span className="text-[9px] text-neutral-300 font-medium tracking-tighter">*/}
          {/*            {data?.label || "ORIGIN"}*/}
          {/*        </span>*/}
          {/*    </CardContent>*/}
          {/*</Card>*/}
        </Card>
      }
    >
      <ContextMenuItem onClick={() => handleMenuClick('edit')}>
        Edit Configuration
      </ContextMenuItem>

      <ContextMenuItem
        className="cursor-pointer text-destructive focus:bg-destructive/10 focus:text-destructive"
        onClick={() => handleMenuClick('delete')}
      >
        Delete Node
      </ContextMenuItem>
    </ContextMenuWrapper>
  );
}
