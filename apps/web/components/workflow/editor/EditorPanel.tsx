'use client';

import React, { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { motion, AnimatePresence } from 'motion/react';
import { X } from 'lucide-react';

type PanelPosition =
    | 'Top Right'
    | 'Bottom Right'
    | 'Top Left'
    | 'Bottom Left'
    | 'Bottom Center'
    | 'Top Center'
    | 'Left Center'
    | 'Right Center';

interface InspectorProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    title?: string;
    icon?: ReactNode;
    description?: string;
    tabs?: React.ReactNode;
    children: React.ReactNode;
    position?: PanelPosition;
    className?: string;
    width?: string;
    withOverlay?: boolean;
}

const positionClasses: Record<PanelPosition, string> = {
    'Top Left': 'top-[30px] left-[65px]',
    'Bottom Left': 'bottom-4 left-4',
    'Top Right': 'top-[30px] right-[70px]',
    'Bottom Right': 'bottom-4 right-4',
    'Top Center': 'top-1/2 -translate-y-1/2 left-1/2 -translate-x-1/2',
    'Bottom Center': 'bottom-4 left-1/2 -translate-x-1/2',
    'Left Center': 'left-[110px] top-1/2 -translate-y-1/2',
    'Right Center': 'right-4 top-[80px]',
};

export function EditorPanel({
    open,
    icon,
    onOpenChange,
    title,
    description,
    tabs,
    children,
    position = 'Top Right',
    className,
    width = 'w-[min(380px,calc(100vw-24px))]',
    withOverlay = false,
}: InspectorProps) {
    return (
        <AnimatePresence>
            {open && (
                <>
                    {withOverlay && (
                        <motion.button
                            type="button"
                            aria-label="Close editor panel"
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            onClick={() => onOpenChange(false)}
                            className="fixed inset-0 z-[998] cursor-default bg-black/35 backdrop-blur-[2px]"
                        />
                    )}

                    <motion.aside
                        data-editor-panel
                        role="dialog"
                        aria-modal={withOverlay}
                        aria-label={title || 'Inspector'}
                        initial={{
                            opacity: 0,
                            scale: 0.97,
                            y: 10,
                            x: position.includes('Right') ? 20 : -20,
                        }}
                        animate={{ opacity: 1, scale: 1, y: 0, x: 0 }}
                        exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.15 } }}
                        onClick={(event) => event.stopPropagation()}
                        className={cn(
                            'pointer-events-auto fixed z-[9999] flex max-h-[min(80dvh,760px)] min-h-0 flex-col overflow-hidden',
                            'rounded-2xl border border-border bg-popover text-popover-foreground shadow-2xl shadow-black/20 backdrop-blur-2xl',
                            positionClasses[position],
                            width,
                            className
                        )}
                        style={{ zIndex: 9999, pointerEvents: 'auto' }}
                    >
                        <header className="flex shrink-0 flex-col gap-1 border-b border-border/80 bg-card/70 p-4">
                            <div className="flex items-center justify-between gap-3">
                                <div className="flex min-w-0 items-center gap-3">
                                    {icon && (
                                        <div className="shrink-0 rounded-xl border border-border bg-accent/70 p-2.5 text-signal">
                                            {icon}
                                        </div>
                                    )}
                                    <h3 className="truncate text-sm font-semibold tracking-tight text-foreground">
                                        {title || 'Inspector'}
                                    </h3>
                                </div>
                                <button
                                    type="button"
                                    aria-label="Close panel"
                                    onClick={() => onOpenChange(false)}
                                    className="shrink-0 rounded-lg p-2 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                    <X className="h-4 w-4" />
                                </button>
                            </div>
                            {description && (
                                <p className="text-xs leading-relaxed text-muted-foreground">
                                    {description}
                                </p>
                            )}
                        </header>

                        {tabs && (
                            <div className="flex shrink-0 flex-wrap gap-2 border-b border-border/80 bg-muted/40 px-4 py-2">
                                {tabs}
                            </div>
                        )}

                        <div
                            className="custom-scrollbar min-h-0 w-full flex-1 overflow-x-hidden overflow-y-auto p-3"
                            data-scrollbar="hidden"
                        >
                            {children}
                        </div>
                    </motion.aside>
                </>
            )}
        </AnimatePresence>
    );
}
