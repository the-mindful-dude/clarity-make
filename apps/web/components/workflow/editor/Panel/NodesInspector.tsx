'use client';

import React, { useCallback, useMemo } from 'react';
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
        <div className="flex flex-col h-full bg-transparent">
            {/* Header Info */}
            <div className="p-4 border-b border-white/[0.05]">
                <p className="text-[10px] font-bold tracking-[0.2em] text-neutral-500 uppercase">
                    Active Layers — {nodes.length}
                </p>
            </div>

            <div className="flex-1 overflow-y-auto p-2.5 no-scrollbar">
                {nodes.length < 1 ? (
                    <div className="flex flex-col items-center justify-center py-12 text-center opacity-30">
                        <Layers className="h-8 w-8 mb-3 stroke-[1]" />
                        <p className="text-[10px] font-bold tracking-widest uppercase">
                            Workspace Empty
                        </p>
                    </div>
                ) : (
                    <div className="grid gap-1">
                        {nodes.map((node) => {
                            const color = getNodeColor(node.type);
                            const status = nodeStatus[node.id] ?? 'idle';

                            return (
                                <button
                                    key={node.id}
                                    onClick={() => handleNodeClick(node.id)}
                                    className={cn(
                                        'group flex items-center bg-white/[0.03] gap-3 rounded-lg p-2.5 transition-all duration-200',
                                        'border border-transparent hover:border-white/5 hover:bg-white/[0.045]',
                                        'text-left outline-none'
                                    )}
                                >
                                    {/* Compact Icon */}
                                    <div className={cn(
                                        'flex h-8 w-8 items-center justify-center rounded-md border border-neutral-800 bg-neutral-900',
                                        color.text
                                    )}>
                                        {ICON_MAP[node.type] || <Cpu className="h-3.5 w-3.5" />}
                                    </div>

                                    {/* Metadata */}
                                    <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-[11px] font-semibold text-neutral-300">
                        {node.label || node.type}
                    </span>
                                        <div className="flex items-center gap-1.5">
                                            <div className={cn(
                                                "h-1 w-1 rounded-full",
                                                status === 'success' ? 'bg-emerald-500' :
                                                    status === 'error' ? 'bg-rose-500' :
                                                        status === 'running' ? 'bg-blue-500 animate-pulse' : 'bg-neutral-700'
                                            )} />
                                            <span className="text-[9px] font-bold tracking-tighter text-neutral-600 uppercase">
                        {status}
                        </span>
                                        </div>
                                    </div>

                                    <ChevronRight className="h-3 w-3 text-neutral-800 transition-transform group-hover:translate-x-0.5 group-hover:text-neutral-500" />
                                </button>
                            );
                        })}
                    </div>
                )}
            </div>
        </div>
    );
}