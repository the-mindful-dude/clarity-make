'use client';

import React, { useMemo } from 'react';
import { TemplateTextarea } from '@/components/workflow/editor/TemplateTextarea';
import { FieldWrapper } from '../FieldWrapper';
import { useStore } from "zustand";
import { graphStore } from "@/stores/workflow/graphStore";
import { uiStore } from "@/stores/workflow/uiStore";
import type { TemplateFieldSchema } from "@neuron/shared";

export function TemplateField({ field, values, onChange }: {
    field: TemplateFieldSchema;
    values: Record<string, unknown>;
    onChange: (path: string, value: string) => void;
}) {
    const selectedNodeId = useStore(uiStore, (state) => state.selectedNodeId);
    const nodes = useStore(graphStore, (state) => state.graph.nodes);
    const edges = useStore(graphStore, (state) => state.graph.edges);

    // The graph's edge map is stable during node configuration edits. Cache the
    // reverse traversal by selected node + edge topology, then only resolve the
    // resulting IDs against the latest node map when node metadata changes.
    const upstreamNodeIds = useMemo(() => {
        if (!selectedNodeId) return [];
        const incoming = new Map<string, string[]>();
        for (const edge of Object.values(edges)) {
            const parents = incoming.get(edge.target);
            if (parents) parents.push(edge.source);
            else incoming.set(edge.target, [edge.source]);
        }

        const visited = new Set<string>();
        const queue = [...(incoming.get(selectedNodeId) ?? [])];
        for (let index = 0; index < queue.length; index += 1) {
            const currentId = queue[index];
            if (visited.has(currentId)) continue;
            visited.add(currentId);
            queue.push(...(incoming.get(currentId) ?? []));
        }
        return [...visited];
    }, [selectedNodeId, edges]);

    const availableVariables = useMemo(() => {
        if (!selectedNodeId || !nodes[selectedNodeId]) return [];
        return upstreamNodeIds.flatMap((id) => nodes[id] ? [nodes[id]] : []);
    }, [nodes, selectedNodeId, upstreamNodeIds]);

    return (
        <FieldWrapper
            label={field.label}
            description={field.description}
            required={field.required}
        >
            <TemplateTextarea
                value={(values[field.path] as string) || ""}
                variables={availableVariables}
                placeholder={field.placeholder as string | undefined}
                disabled={field.disabled}
                onChange={(val) => onChange(field.path, val)}
                className={"min-h-[120px] z-50 h-full"}
            />
        </FieldWrapper>
    );
}