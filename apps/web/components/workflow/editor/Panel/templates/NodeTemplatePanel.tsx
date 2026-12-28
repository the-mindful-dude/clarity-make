'use client';

import React, { useMemo, useState } from 'react';
import { Search, SearchX } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { NodeTemplateCard } from './NodeTemplateCard';
import { SINGLETON_NODE_TYPES } from '@/constants';
import { useStore } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { nodeCatalog } from '@neuron/nodes/client';
import { insertTemplateNode } from '@/stores/workflow/commands/graphCommands';
import { graphStore } from '@/stores/workflow/graphStore';
import { uiStore } from '@/stores/workflow/uiStore';
import type { NodeType } from '@neuron/shared';

const CATEGORIES = ['All', 'Trigger', 'Network', 'AI', 'Logic', 'Utility', 'Integration'];

export default function NodeTemplatePanel() {
    const [search, setSearch] = useState('');
    const [activeCategory, setActiveCategory] = useState('All');
    const addNode = useStore(graphStore, (state) => state.addNode);
    const addEdge = useStore(graphStore, (state) => state.addEdge);
    const selectedNodeId = useStore(uiStore, (state) => state.selectedNodeId);
    const selectedNodePosition = useStore(
        graphStore,
        useShallow((state) => {
            const node = selectedNodeId ? state.graph.nodes[selectedNodeId] : null;
            return node ? [node.id, node.position] as const : null;
        }),
    );
    const selectedNode = useMemo(
        () => selectedNodePosition
            ? { id: selectedNodePosition[0], position: selectedNodePosition[1] }
            : null,
        [selectedNodePosition],
    );
    const selectedHandle = useStore(uiStore, (state) => state.selectedHandle);
    const selectNode = useStore(uiStore, (state) => state.selectNode);
    const setSelectedHandle = useStore(uiStore, (state) => state.setSelectedHandle);
    const closePanel = useStore(uiStore, (state) => state.closePanel);

    // Ignore position and config edits: singleton availability only depends on node types.
    const activeNodeTypes = useStore(
        graphStore,
        useShallow((state) => Object.values(state.graph.nodes).map((node) => node.type)),
    );

    const filteredNodes = useMemo(() => {
        if (!nodeCatalog) return [];
        return nodeCatalog.filter((node) => {
            const isSingleton = SINGLETON_NODE_TYPES.includes(node.type);
            if (isSingleton && activeNodeTypes.includes(node.type as NodeType)) return false;

            const matchesSearch = node?.template.label?.toLowerCase()?.includes(search?.toLowerCase());
            const matchesCat = activeCategory === 'All' || node?.template?.category === activeCategory;

            return matchesSearch && matchesCat;
        });
    }, [search, activeCategory, activeNodeTypes, nodeCatalog]);

    return (
        <div className="flex h-full flex-col p-0.5 bg-transparent overflow-hidden">
            {/* Compact Header */}
            <div className="p-3 space-y-3 border-b border-border">
                <div className="relative group">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground transition-colors group-focus-within:text-foreground" />
                    <Input
                        placeholder="Search nodes..."
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        className="h-8 pl-8 bg-background border-input rounded-md focus:border-ring transition-all text-[11px]"
                    />
                </div>

                <Tabs value={activeCategory} onValueChange={setActiveCategory} className="w-full">
                    <div className="overflow-x-auto no-scrollbar">
                        <TabsList className="bg-transparent h-auto p-0 gap-1 flex flex-nowrap">
                            {CATEGORIES.map((cat) => (
                                <TabsTrigger
                                    key={cat}
                                    value={cat}
                                    className="px-2.5 py-1 rounded-md border border-border data-[state=active]:bg-accent data-[state=active]:text-accent-foreground text-[9px] font-bold uppercase tracking-wider transition-all whitespace-nowrap"
                                >
                                    {cat}
                                </TabsTrigger>
                            ))}
                        </TabsList>
                    </div>
                </Tabs>
            </div>

            {/* List View - Fixed Overflow */}
            <div className="flex-1 overflow-y-auto px-2.5 py-4 no-scrollbar! custom-scrollbar">
                {filteredNodes.length > 0 ? (
                    <div className="flex flex-col gap-1.5 pb-10">
                        {filteredNodes.map((node) => (
                            <NodeTemplateCard
                                key={node?.template?.key}
                                node={node}
                                onSelect={() => {
                                  const inserted = insertTemplateNode(
                                      { addNode, addEdge },
                                      node,
                                      selectedNode
                                          ? { id: selectedNode.id, position: selectedNode.position }
                                          : undefined,
                                      () => crypto.randomUUID(),
                                      selectedHandle
                                  );
                                  if (inserted) {
                                      selectNode(null);
                                      setSelectedHandle(null);
                                      closePanel('node-library');
                                  }
                              }}
                            />
                        ))}
                    </div>
                ) : (
                    <div className="flex flex-col items-center justify-center py-20 text-center text-muted-foreground">
                        <SearchX className="h-8 w-8 mb-2 stroke-[1]" />
                        <p className="text-[10px] font-medium uppercase tracking-widest">Empty Workspace</p>
                    </div>
                )}
            </div>
        </div>
    );
}