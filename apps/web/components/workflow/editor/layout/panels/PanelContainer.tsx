'use client';

import React, { memo, useCallback, useMemo } from 'react';
import { motion } from 'motion/react';
import { useStore } from 'zustand';
import { uiStore } from '@/stores/workflow/uiStore';
import { getPanelById } from '@/constants/panel-registry';
import type { PanelId } from '@/constants/editor-panel';
import { X } from 'lucide-react';

interface PanelErrorBoundaryProps {
    children: React.ReactNode;
    panelLabel: string;
}

interface PanelErrorBoundaryState {
    error: Error | null;
    retryCount: number;
}

class PanelErrorBoundary extends React.Component<PanelErrorBoundaryProps, PanelErrorBoundaryState> {
    state: PanelErrorBoundaryState = { error: null, retryCount: 0 };

    static getDerivedStateFromError(error: Error): PanelErrorBoundaryState {
        return { error, retryCount: 0 };
    }

    componentDidCatch(error: Error, info: React.ErrorInfo) {
        console.error(`[EditorPanel] Failed to render ${this.props.panelLabel}`, error, info.componentStack);
    }

    render() {
        if (this.state.error) {
            return (
                <div role="alert" className="flex h-full min-h-56 flex-col items-center justify-center gap-3 p-6 text-center">
                    <div className="flex size-10 items-center justify-center rounded-xl border border-destructive/25 bg-destructive/10 text-destructive">
                        <X size={18} />
                    </div>
                    <div className="space-y-1">
                        <p className="text-sm font-semibold text-foreground">{this.props.panelLabel} could not be loaded</p>
                        <p className="max-w-xs text-xs leading-relaxed text-muted-foreground">
                            The panel encountered an unexpected error. Retry it, or close the panel and continue editing.
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={() => this.setState((state) => ({ error: null, retryCount: state.retryCount + 1 }))}
                        className="min-h-9 rounded-lg border border-border bg-muted px-3 text-xs font-semibold text-foreground transition-colors hover:bg-accent"
                    >
                        Retry panel
                    </button>
                </div>
            );
        }

        return <React.Fragment key={this.state.retryCount}>{this.props.children}</React.Fragment>;
    }
}

interface PanelContainerProps {
    panelId: PanelId;
}

function PanelContainerComponent({ panelId }: PanelContainerProps) {
    const closePanel = useStore(uiStore, (state) => state.closePanel);
    const panel = useMemo(() => getPanelById(panelId), [panelId]);
    const handleClose = useCallback(() => {
        closePanel(panelId);
    }, [closePanel, panelId]);

    if (!panel) return null;

    const PanelIcon = panel.icon;
    const PanelComponent = panel.component;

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
                <PanelErrorBoundary key={panelId} panelLabel={panel.label}><PanelComponent /></PanelErrorBoundary>
            </div>
        </motion.div>
    );
}
export const PanelContainer = memo(PanelContainerComponent);
PanelContainer.displayName = 'PanelContainer';
