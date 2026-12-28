'use client';

import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import {
    DndContext,
    DragEndEvent,
    DragStartEvent,
    DragOverlay,
    PointerSensor,
    useSensor,
    useSensors,
} from '@dnd-kit/core';

export interface DragDropPoint {
    x: number;
    y: number;
}

interface DndProviderProps {
    children: React.ReactNode;
    /**
     * Called after a draggable is dropped over a valid drop zone.
     * Coordinates are the dragged item's center in viewport (client) space.
     */
    onMove: (
        id: string,
        targetId: string | null,
        data: Record<string, unknown> | undefined,
        point?: DragDropPoint,
    ) => void;
    /** A portal-rendered preview that remains visible outside clipped panels. */
    renderOverlay?: (
        id: string,
        data: Record<string, unknown> | undefined,
    ) => React.ReactNode;
}

interface ActiveDrag {
    id: string;
    data: Record<string, unknown> | undefined;
}

function getDropPoint(event: DragEndEvent): DragDropPoint | undefined {
    const translated = event.active.rect.current.translated;
    const initial = event.active.rect.current.initial;
    const rect = translated ?? (initial
        ? {
            left: initial.left + event.delta.x,
            top: initial.top + event.delta.y,
            width: initial.width,
            height: initial.height,
        }
        : undefined);
    if (!rect) return undefined;

    return {
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
    };
}

export function DndProvider({ children, onMove, renderOverlay }: DndProviderProps) {
    const [activeDrag, setActiveDrag] = useState<ActiveDrag | null>(null);

    const sensors = useSensors(
        useSensor(PointerSensor, {
            activationConstraint: {
                distance: 8,
            },
        }),
    );

    function handleDragStart(event: DragStartEvent) {
        setActiveDrag({
            id: String(event.active.id),
            data: event.active.data.current as Record<string, unknown> | undefined,
        });
    }

    function handleDragEnd(event: DragEndEvent) {
        const targetId = event.over ? String(event.over.id) : null;
        const id = String(event.active.id);
        const data = event.active.data.current as Record<string, unknown> | undefined;
        const point = getDropPoint(event);

        setActiveDrag(null);
        if (targetId) onMove(id, targetId, data, point);
    }

    function handleDragCancel() {
        setActiveDrag(null);
    }

    const overlay = activeDrag && renderOverlay ? (
        <DragOverlay dropAnimation={null} zIndex={10000}>
            {renderOverlay(activeDrag.id, activeDrag.data)}
        </DragOverlay>
    ) : null;

    return (
        <DndContext
            sensors={sensors}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
            onDragCancel={handleDragCancel}
        >
            {children}
            {overlay && typeof document !== 'undefined'
                ? createPortal(overlay, document.body)
                : overlay}
        </DndContext>
    );
}
