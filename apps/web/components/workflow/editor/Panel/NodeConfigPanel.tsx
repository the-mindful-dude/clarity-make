'use client';

import { useMemo, useCallback, useState } from "react";
import { nodeCatalog } from "@neuron/nodes/client";
import { useStore } from "zustand";
import { useShallow } from "zustand/react/shallow";
import { graphStore } from "@/stores/workflow/graphStore";
import { uiStore } from "@/stores/workflow/uiStore";

import { NodeConfigRenderer } from "@/components/workflow/editor/config/renderer/NodeConfigRenderer";
import { Cpu, Hash, Settings2, Maximize2, Sparkles } from "lucide-react";

// Import your themed Dialog components
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from "@/components/ui/dialog";
import { useNodeConfigState } from "@/hooks/workflow/config/useNodeConfigState";

const EMPTY_CONFIG: Record<string, unknown> = {};

export default function NodeConfigPanel() {
    const [isExpanded, setIsExpanded] = useState(false); // Track dialog state

    const selectedNodeId = useStore(uiStore, (state) => state.selectedNodeId);
    const updateNode = useStore(graphStore, (state) => state.updateNode);
    // Subscribe only to the selected node's configuration, not the full graph.
    // Position changes and edits to other nodes therefore do not invalidate this panel.
    const selectedNodeParts = useStore(
        graphStore,
        useShallow((state) => {
            const node = selectedNodeId ? state.graph.nodes[selectedNodeId] : null;
            return node ? [node.id, node.type, node.config] as const : null;
        }),
    );
    const currentNodeConfig = selectedNodeParts?.[2];
    const selectedNode = useMemo(
        () => selectedNodeParts
            ? {
                id: selectedNodeParts[0],
                type: selectedNodeParts[1],
                data: selectedNodeParts[2] as unknown as Record<string, unknown>,
            }
            : null,
        [selectedNodeParts],
    );

    // The config hook owns the local draft and debounces the single graph write.
    // Avoid mirroring the same draft in another state object or re-applying it
    // from an effect, which previously caused duplicate graph/history updates.
    const handleConfigChange = useCallback((newConfig: Record<string, unknown>) => {
        if (selectedNode?.id) updateNode(selectedNode.id, newConfig);
    }, [updateNode, selectedNode?.id]);

    const { values, updateValue } = useNodeConfigState({
        initialValues: selectedNode?.data ?? EMPTY_CONFIG,
        onChange: handleConfigChange,
    });

    const nodeDef = useMemo(() =>
            nodeCatalog.find(n => n.type === selectedNode?.type)?.schema,
        [selectedNode?.type, nodeCatalog]);

    const handleUpdate = useCallback((path: string, value: unknown) => {
        updateValue(path, value);
    }, [updateValue]);

    if (!selectedNode || !nodeDef || !currentNodeConfig) {
        return (
            <div className="flex h-64 flex-col items-center justify-center text-muted-foreground">
                <Settings2 className="mb-4 opacity-20" size={32} />
                <p className="text-xs font-medium uppercase tracking-widest">No Node Selected</p>
            </div>
        );
    }

    return (
        <div className="flex h-full flex-col bg-transparent">
            {/* Header with Expand Trigger */}
            <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-muted/30">
                <div className="flex items-center gap-2">
                    <div className="w-1.5 h-1.5 rounded-full bg-muted-foreground/40" />
                    <span className="text-[10px] font-bold tracking-[0.2em] text-muted-foreground uppercase">
                        Configuration
                    </span>
                </div>

                <Dialog open={isExpanded} onOpenChange={setIsExpanded}>
                    <DialogTrigger asChild>
                        <button className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-accent transition-all group">
                            <Maximize2 size={12} className="group-hover:scale-110 transition-transform" />
                        </button>
                    </DialogTrigger>

                    <DialogContent className="max-w-[91vw] w-[1200px] h-[85vh] p-0 bg-popover border-border border shadow-2xl rounded-2xl! flex flex-col no-scrollbar! overflow-hidden">
                        {/* Themed Dialog Header */}
                        <DialogHeader className="px-8 py-4.5 border-b border-border flex-row items-center justify-between space-y-0 shrink-0">
                            <div className="flex items-center gap-4">
                                <div className="flex items-center justify-center w-10 h-10 rounded-xl bg-muted border border-border text-foreground">
                                    <Sparkles size={18} strokeWidth={1.5} />
                                </div>
                                <div>
                                    <DialogTitle className="text-sm font-bold tracking-tight text-foreground">
                                        {((selectedNode.data as Record<string, unknown>).meta as { name?: string } | undefined)?.name || selectedNode.type}
                                    </DialogTitle>
                                    <p className="text-[11px] text-muted-foreground mt-0.5">Advanced Configurations</p>
                                </div>
                            </div>
                        </DialogHeader>

                        {/* Large Render Area */}
                        <div className="flex-1 py-4 px-8! overflow-y-auto no-scrollbar">
                            <div className="max-w-full no-scrollbar mx-auto">
                                <NodeConfigRenderer
                                    schema={nodeDef}
                                    values={values}
                                    onChange={handleUpdate}
                                />
                            </div>
                        </div>

                        {/* Dialog Footer */}
                        <div className="px-8 py-2.5 bg-muted/30 border-t border-border flex justify-end">
                            <button
                                onClick={() => setIsExpanded(false)}
                                className="px-6 py-2 rounded-lg bg-primary text-primary-foreground text-[11px] font-bold uppercase tracking-widest hover:bg-primary/90 active:scale-[0.97] shadow-sm transition-colors"
                            >
                                Done
                            </button>
                        </div>
                    </DialogContent>
                </Dialog>
            </div>

            {/* Standard Panel Content (Always visible/rendered) */}
            <div className="flex-1 h-fit w-full!">
                <div className="p-4 px-1.5! pb-20">
                    <NodeConfigRenderer
                        key={selectedNode.id}
                        schema={nodeDef}
                        values={values}
                        onChange={handleUpdate}
                    />
                </div>
            </div>

            {/* Technical Metadata Footer */}
            <div className="shrink-0 p-4 bg-muted/30 border-t border-border">
                <div className="flex items-center justify-between opacity-50 hover:opacity-100 transition-opacity">
                    <div className="flex items-center gap-3">
                        <Hash size={10} className="text-muted-foreground" />
                        <span className="text-[9px] font-mono text-muted-foreground uppercase tracking-wider">
                            {selectedNode.id.split('-')[0]}
                        </span>
                    </div>
                    <div className="flex items-center gap-2">
                        <Cpu size={9} className="text-muted-foreground" />
                        <span className="text-[9px] font-semibold text-muted-foreground uppercase tracking-wider">
                            {selectedNode.type}
                        </span>
                    </div>
                </div>
            </div>
        </div>
    );
}