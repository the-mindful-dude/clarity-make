'use client';

import { NodeProps, Position } from 'reactflow';
import { useMemo, type ElementType } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { ContextMenuItem } from '@/components/ui/context-menu';
import { NodeHandle } from './NodeHandle';
import {
    cn,
    getNodeColor,
    getNodeStatusStyles,
    getNodeValidationStyles,
} from '@/lib/utils';
import { Cpu } from 'lucide-react';
import { useStore } from 'zustand';
import { graphStore } from '@/stores/workflow/graphStore';
import { runtimeStore } from '@/stores/workflow/runtimeStore';
import { uiStore } from '@/stores/workflow/uiStore';
import { ContextMenuWrapper } from '@/components/workflow/editor/ContextMenuWrapper';
import { NodeStatusIndicator } from '@/components/workflow/editor/nodes/NodeStatusIndicator';
import { DecisionNodeHandlesRenderer } from '@/components/workflow/editor/nodes/DecisionNodeHandlesRenderer';
import { DynamicNodeToolbar } from '@/components/workflow/editor/nodes/toolbar/DynamicNodeToolbar';
import { useValidation } from '@/hooks/useValidation';
import { nodeRegistry } from '@/registry/nodeRegistry';
import {NODE_KIND, NodeType, NodeExecutionStatus} from "@neuron/shared";
import {ExecutionHandlesRenderer} from "@/components/workflow/editor/nodes/ExecutionHandlesRenderer";

export default function DynamicNode(node: NodeProps) {
    const { id, selected, data, type } = node;

    const nodeStatus = useStore(runtimeStore, (state) => state.nodeStatus[id]);
    const nodeErrorStatus = useStore(runtimeStore, (state) => state.nodeErrors?.[id]);
    const deleteNode = useStore(graphStore, (state) => state.deleteNode);
    const selectNode = useStore(uiStore, (state) => state.selectNode);
    const setActivePanel = useStore(uiStore, (state) => state.setActivePanel);
    const { getNodeErrors } = useValidation();

    const shouldUseExecutionHandles =
        !['Logic.Condition', 'Logic.Decision'].includes(node.type);

    const nodeDef = nodeRegistry[type as keyof typeof nodeRegistry];
    const Icon: ElementType = nodeDef?.icon || Cpu;

    const nodeError = useMemo(() => getNodeErrors(id), [getNodeErrors, id]);

    const validationStyles = useMemo(
        () => getNodeValidationStyles(nodeError),
        [nodeError]
    );

    const color = getNodeColor(type);
    const status = nodeStatus ?? nodeErrorStatus ?? 'idle';
    const statusClass = getNodeStatusStyles(status as NodeExecutionStatus);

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
            className={'group'}
            trigger={
                <Card
                    onContextMenu={(e) => e.stopPropagation()}
                    className={cn(
                        'group relative flex h-fit w-[200px] flex-col gap-1.5 rounded-2xl border bg-card/95 p-3 shadow-sm backdrop-blur-sm transition-all hover:border-foreground/40 hover:bg-muted/90',
                        color.border,
                        color.bg,
                        statusClass,
                        nodeError && validationStyles,
                        selected && 'border-foreground/60! border-2 ring-1 ring-foreground/15 shadow-lg',
                        node.type === NODE_KIND.UTILITY_CONTEXT  && 'w-[250px]'
                    )}
                >
                    {nodeError && (
                        <div
                            className={cn(
                                'absolute -top-1 -right-1 h-3 w-3 rounded-full border-2 border-card',
                                nodeError.errors.some((e) => e.level === 'error')
                                    ? 'bg-destructive'
                                    : 'bg-warning'
                            )}
                        />
                    )}

                    <DynamicNodeToolbar
                        nodeId={node.id}
                        nodeType={node.type}
                        config={node.data}
                        isVisible={selected}
                        onSettingsClick={() => {
                            selectNode(id);
                            setActivePanel('node-config', 'right');
                        }}
                    />

                    {/* LEFT INPUT HANDLE (always exists) */}
                    <NodeHandle
                        className="-left-[35px]!"
                        node={node}
                        type="target"
                        position={Position.Left}
                    />

                    {/* RIGHT OUTPUT HANDLES - CONTROL FLOW */}
                    {node.type === NODE_KIND.LOGIC_DECISION && (
                        <DecisionNodeHandlesRenderer node={node} />
                    )}

                    {/* RIGHT OUTPUT HANDLES - EXECUTION FLOW */}
                    {shouldUseExecutionHandles && (
                        <ExecutionHandlesRenderer node={node} />
                    )}

                    <Card
                        className={cn(
                            'container-full flex h-full flex-col rounded-xl border-0 p-2 transition',
                            'border border-border/70 bg-transparent group-hover:bg-foreground/[0.04]',
                                selected && 'bg-accent/70!',
                        )}
                    >
                        <CardContent className="flex flex-grow items-center justify-start gap-2.5 p-0">
                            {/* UPDATED ICON LOGIC: Using Registry for dynamic icons and styles */}
                            <div className={cn('shrink-0 rounded-lg border border-border/70 p-2', color.bg)}>
                                <Icon
                                    size={24}
                                    className={cn('m-0', color.text)}
                                />
                            </div>

                            <div className="flex flex-col">
                <span className="text-[10px] font-bold tracking-wider text-muted-foreground uppercase">
                  {node.type?.replace('_', ' ')}
                </span>
                                <div className={'flex items-center gap-1.5'}>
                  <span className={'text-muted-foreground text-[10px] uppercase font-mono opacity-80'}>
                    {status}
                  </span>
                                    <NodeStatusIndicator status={status as NodeExecutionStatus} />
                                </div>
                            </div>
                        </CardContent>
                    </Card>

                    <Card
                        className={cn(
                            'flex h-full flex-col rounded-xl border-0 p-2 transition',
                            'border border-border/70 bg-muted/55 group-hover:bg-muted/80',
                            selected && 'bg-accent/70!',
                            node.type === NODE_KIND.UTILITY_CONTEXT && 'h-[100px]',
                            node.type === NODE_KIND.LOGIC_DECISION && 'h-[50px]',
                            (node.type === 'httpNode' || node.type === 'debug') && 'hidden'
                        )}
                    >
                        <CardContent className="mt-2 flex min-h-[60px] flex-grow items-center justify-start p-0">
              <span className="text-[11px] font-medium text-foreground">
                {data?.label || ''}
              </span>
                        </CardContent>
                    </Card>

                    <Card
                        className={cn(
                            'container-full flex h-full flex-col rounded-xl border-0 p-2 transition',
                            'border border-border/70 bg-muted/55 group-hover:bg-muted/80',
                            selected && 'bg-accent/70!',
                            color.bg
                        )}
                    >
                        <CardContent className="mt-2 flex flex-grow items-center justify-start p-0">
              <span className="text-[11px] font-medium text-foreground">
                {node.data?.meta?.label || 'Untitled Node'}
              </span>
                        </CardContent>
                    </Card>
                </Card>
            }
        >
            <ContextMenuItem
                className="cursor-pointer"
                onClick={() => handleMenuClick('edit')}
            >
                Edit Configuration
            </ContextMenuItem>

            <ContextMenuItem
                className="cursor-pointer text-red-500 focus:bg-red-500/10 focus:text-red-500"
                onClick={() => handleMenuClick('delete')}
            >
                Delete Node
            </ContextMenuItem>
        </ContextMenuWrapper>
    );
}