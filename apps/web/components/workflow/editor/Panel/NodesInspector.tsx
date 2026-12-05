'use client';

import React, { memo, useCallback, useMemo } from 'react';
import { useStore } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { graphStore } from '@/stores/workflow/graphStore';
import { runtimeStore } from '@/stores/workflow/runtimeStore';
import { uiStore } from '@/stores/workflow/uiStore';
import { cn, getNodeColor } from '@/lib/utils';
import { Cpu, Zap, Bug, ChevronRight, Layers } from 'lucide-react';
import { useReactFlow } from 'reactflow';

const ICON_MAP: Record<string, React.ReactNode> = {
    trigger: <Zap className="h-3.5 w-3.5" />,
    httpNode: <Cpu className="h-3.5 w-3.5" />,
    debug: <Bug className="h-3.5 w-3.5" />,
};

interface GraphNavigatorNode {
    id: string;
    type: string;
    label: string;
}

const GraphNavigatorItem = memo(function GraphNavigatorItem({
    node,
    status,
    onSelect,
}: {
    node: GraphNavigatorNode;
    status: string;
    onSelect: (nodeId: string) => void;
}) {
    const color = getNodeColor(node.type);

    return (
        <button
            type="button"
            onClick={() => onSelect(node.id)}
            aria-label={`Select ${node.label || node.type}`}
            className={cn(
                'group flex items-center gap-3 rounded-lg border border-transparent bg-card/50 p-2.5 text-left transition-colors',
                'hover:border-border hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            )}
        >
            <div className={cn('flex h-8 w-8 items-center justify-center rounded-md border border-border bg-muted', color.text)}>
                {ICON_MAP[node.type] || <Cpu className="h-3.5 w-3.5" />}
            </div>
            <div className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-[11px] font-semibold text-foreground">
                    {node.label || node.type}
                </span>
                <div className="flex items-center gap-1.5">
                    <div className={cn(
                        'h-1 w-1 rounded-full',
                        status === 'success' ? 'bg-success' :
                            status === 'error' ? 'bg-destructive' :
                                status === 'running' ? 'animate-pulse bg-primary' : 'bg-muted-foreground/40',
                    )} />
                    <span className="text-[9px] font-bold uppercase tracking-tight text-muted-foreground">
                        {status}
                    </span>
                </div>
            </div>
            <ChevronRight className="h-3 w-3 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5" />
        </button>
    );
});
GraphNavigatorItem.displayName = 'GraphNavigatorItem';

export default function GraphNavigator() {
    const { setNodes, fitView } = useReactFlow();
    // Keep navigator data stable when graph edits only change node positions or runtime state.
    const nodeValues = useStore(
        graphStore,
        useShallow((state) =>
            Object.values(state.graph.nodes).flatMap((node) => [
                node.id,
                node.type,
                String(node.config?.meta?.label ?? node.type),
            ]),
        ),
    );
    const nodes = useMemo(
        () => Array.from({ length: nodeValues.length / 3 }, (_, index) => ({
            id: nodeValues[index * 3],
            type: nodeValues[index * 3 + 1],
            label: nodeValues[index * 3 + 2],
        })),
        [nodeValues],
    );
    const nodeStatus = useStore(runtimeStore, (state) => state.nodeStatus);
    const selectNode = useStore(uiStore, (state) => state.selectNode);
    const setActivePanel = useStore(uiStore, (state) => state.setActivePanel);

    const handleNodeClick = useCallback((nodeId: string) => {
        setNodes((currentNodes) => currentNodes.map((node) => ({
            ...node,
            selected: node.id === nodeId,
        })));
        void fitView({ nodes: [{ id: nodeId }], duration: 800, padding: 0.05, maxZoom: 1.1 });
        selectNode(nodeId);
        setActivePanel('node-config', 'right');
    }, [fitView, selectNode, setActivePanel, setNodes]);

    return (
        <div className="flex h-full flex-col bg-transparent">
            <div className="border-b border-border p-4">
                <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-muted-foreground">
                    Graph nodes — {nodes.length}
                </p>
            </div>

            <div className="flex-1 overflow-y-auto p-2.5">
                {nodes.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-12 text-center text-muted-foreground/50">
                        <Layers className="mb-3 h-8 w-8 stroke-[1]" />
                        <p className="text-[10px] font-bold uppercase tracking-widest">
                            No nodes yet
                        </p>
                    </div>
                ) : (
                    <div className="grid gap-1">
                        {nodes.map((node) => (
                            <GraphNavigatorItem
                                key={node.id}
                                node={node}
                                status={nodeStatus[node.id] ?? 'idle'}
                                onSelect={handleNodeClick}
                            />
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
}
