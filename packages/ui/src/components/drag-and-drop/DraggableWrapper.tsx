'use client';

import React, { useEffect, useRef } from 'react';
import { useDraggable } from '@dnd-kit/core';
import { cn } from '../../utils/utils.js';

interface GenericDraggableProps {
    id: string;
    data: Record<string, unknown>; // Pass { workflow: wf } or { secret: s }
    children: React.ReactNode;
    className?: string;
}

export const DraggableItem = ({
                                  id,
                                  data,
                                  children,
                                  className
                              }: GenericDraggableProps) => {
    const {
        attributes,
        listeners,
        setNodeRef,
        transform,
        isDragging
    } = useDraggable({
        id,
        data,
    });

    const suppressClickRef = useRef(false);

    useEffect(() => {
        if (isDragging) {
            suppressClickRef.current = true;
            return;
        }
        if (!suppressClickRef.current) return;
        const timeoutId = window.setTimeout(() => {
            suppressClickRef.current = false;
        }, 180);
        return () => window.clearTimeout(timeoutId);
    }, [isDragging]);

    const handleClickCapture = (event: React.MouseEvent<HTMLDivElement>) => {
        if (!suppressClickRef.current) return;
        event.preventDefault();
        event.stopPropagation();
        suppressClickRef.current = false;
    };

    const style: React.CSSProperties | undefined = transform ? {
        transform: `translate3d(${transform.x}px, ${transform.y}px, 0)`,
        transition: isDragging ? 'none' : 'transform 200ms cubic-bezier(0.2, 0, 0, 1)',
        zIndex: isDragging ? 999 : undefined,
        position: 'relative',
    } : undefined;

    return (
        <div
            ref={setNodeRef}
            style={style}
            {...listeners}
            {...attributes}
            onClickCapture={handleClickCapture}
            className={cn(
                "relative group touch-none",
                isDragging && "cursor-grabbing z-[999]! scale-[0.98] opacity-25 shadow-none",
                className
            )}
        >
            {children}
        </div>
    );
};