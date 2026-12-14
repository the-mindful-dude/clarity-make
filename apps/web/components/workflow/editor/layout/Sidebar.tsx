'use client';

import { memo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { useStore } from 'zustand';
import { uiStore } from '@/stores/workflow/uiStore';
import type { PanelPosition } from '@/constants/editor-panel';
import { cn } from '@/lib/utils';
import { PanelContainer } from "./panels/PanelContainer";

interface SidebarProps {
    position: PanelPosition;
    className?: string;
}

const LEFT_SIDEBAR_WIDTH = 280;
const RIGHT_SIDEBAR_WIDTH = 360;

function EditorSidebarComponent({ position, className }: SidebarProps) {
    const activePanelId = useStore(uiStore, (state) =>
        position === 'left' ? state.activeLeftPanel : state.activeRightPanel
    );

    const isOpen = !!activePanelId;
    const width = position === 'left' ? LEFT_SIDEBAR_WIDTH : RIGHT_SIDEBAR_WIDTH;

    return (
        <AnimatePresence mode='sync'>
            {isOpen && (
                <motion.aside
                    key={position}
                    initial={{ opacity: 0, x: position === 'left' ? -20 : 20 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: position === 'left' ? -20 : 20 }}
                    transition={{ type: 'spring', damping: 25, stiffness: 200 }}
                    className={cn(
                        'pointer-events-auto absolute top-1/2 z-[60] h-[calc(100%-1rem)] -translate-y-1/2 shrink-0 overflow-hidden rounded-xl border border-border bg-card shadow-2xl backdrop-blur-2xl',
                        // Don't cover the menu buttons
                        position === 'left'
                            ? 'left-[48px]'
                            : 'right-[48px]',
                        className
                    )}
                    aria-label={`${position === 'left' ? 'Left' : 'Right'} editor panel`}
                    data-panel-side={position}
                    style={{ width: `min(${width}px, calc(100vw - 112px))` }}
                >
                    <div className="h-full w-full rounded-xl bg-card/95">
                        {activePanelId && (
                            <PanelContainer panelId={activePanelId} />
                        )}
                    </div>
                </motion.aside>
            )}
        </AnimatePresence>
    );
}

const EditorSidebar = memo(EditorSidebarComponent);

export function EditorLeftSidebar() {
    return <EditorSidebar position="left" />;
}

export function EditorRightSidebar() {
    return <EditorSidebar position="right" />;
}