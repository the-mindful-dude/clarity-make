'use client';

import { memo, useCallback, useMemo } from 'react';
import { motion } from 'motion/react';
import { useStore } from 'zustand';
import { uiStore } from '@/stores/workflow/uiStore';
import { getPanelById } from '@/constants/panel-registry';
import type { PanelId } from '@/constants/editor-panel';
import { X } from 'lucide-react';

interface PanelContainerProps {
    panelId: PanelId;
}

function PanelContainerComponent({ panelId }: PanelContainerProps) {
    const closePanel = useStore(uiStore, (state) => state.closePanel);
    const panel = useMemo(() => getPanelById(panelId), [panelId]);

    if (!panel) return null;

    const PanelIcon = panel?.icon;
    const PanelComponent = panel?.component;

    const handleClose = useCallback(() => {
        closePanel(panelId);
    }, [closePanel, panelId]);

    return (
        <motion.div
            key={panelId}
            initial={{ opacity: 0, y: 5 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 5 }}
            transition={{ duration: 0.2 }}
            className="flex h-full w-full flex-col"
        >
            {/* Header: shrink-0 ensures this doesn't compress when content grows */}
            <div className="flex items-center justify-between px-4 py-3 shrink-0">
                <div className="flex items-center gap-2">
                    {PanelIcon && <PanelIcon size={14} className="text-muted-foreground" />}
                    <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-muted-foreground">
                        {panel.label}
                    </span>
                </div>
                <button
                    type="button"
                    aria-label={`Close ${panel.label} panel`}
                    onClick={handleClose}
                    className="rounded-lg p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
                >
                    <X size={14} />
                </button>
            </div>

            {/* Content: flex-1 takes up remaining height, min-h-0 prevents flex blowout, overflow-y-auto handles scrolling */}
            <div className="flex-1 min-h-0 w-full overflow-y-auto no-scrollbar relative">
                <PanelComponent />
            </div>
        </motion.div>
    );
}
export const PanelContainer = memo(PanelContainerComponent);
PanelContainer.displayName = 'PanelContainer';
