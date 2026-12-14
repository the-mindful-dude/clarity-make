"use client";

import {useCallback} from "react";
import {useStore} from "zustand";
import {getPanelPosition} from "@/constants/panel-registry";
import type {PanelId} from "@/constants/editor-panel";
import {uiStore} from "@/stores/workflow/uiStore";

export function useEditorPanels() {
    const activeLeftPanel = useStore(uiStore, (state) => state.activeLeftPanel);
    const activeRightPanel = useStore(uiStore, (state) => state.activeRightPanel);
    const open = useStore(uiStore, (state) => state.openPanel);
    const close = useStore(uiStore, (state) => state.closePanel);
    const toggle = useStore(uiStore, (state) => state.togglePanel);

    const isPanelOpen = useCallback((panelId: PanelId) => {
        return getPanelPosition(panelId) === 'left'
            ? activeLeftPanel === panelId
            : activeRightPanel === panelId;
    }, [activeLeftPanel, activeRightPanel]);

    return {
        isPanelOpen,
        openPanel: open,
        closePanel: close,
        togglePanel: toggle,
    };
}