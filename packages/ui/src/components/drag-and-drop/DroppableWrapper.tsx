'use client';

import React from 'react';
import { useDroppable } from '@dnd-kit/core';
import { cn } from '../../utils/utils.js';

interface GenericDroppableProps {
    id: string;
    children: React.ReactNode;
    className?: string;
    overClassName?: string;
    data?: Record<string, unknown>;
}

export const DroppableZone = ({
                                  id,
                                  children,
                                  className,
                                  overClassName,
                                  data
                              }: GenericDroppableProps) => {
    const { setNodeRef, isOver } = useDroppable({
        id,
        data,
    });

    return (
        <div
            ref={setNodeRef}
            className={cn(
                "transition-all duration-300",
                className,
                isOver && (overClassName || "bg-muted/80 border-foreground/40 border-2 ring-1 ring-foreground/10")
            )}
        >
            {children}
        </div>
    );
};