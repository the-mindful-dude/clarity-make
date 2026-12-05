import type { LucideIcon } from 'lucide-react';
import type { ComponentType } from 'react';

export type PanelPosition = 'left' | 'right';

export type PanelId =
    | 'node-config'
    | 'node-library'
    | 'execution-trace'
    | 'variables'
    | 'workflow-inspector'
    | 'execution-history'
    | 'graph-navigator';

export interface PanelDefinition {
    id: PanelId;
    position: PanelPosition;
    label: string;
    icon: LucideIcon;
    component: ComponentType<PanelProps>;
    isVisible?: (state: EditorUIState) => boolean;
    onOpen?: () => void;
    onClose?: () => void;
}

export interface PanelProps {
    className?: string;
}

export interface EditorUIState {
    activeLeftPanel: PanelId | null;
    activeRightPanel: PanelId | null;
    leftPanelHistory: PanelId[];
    rightPanelHistory: PanelId[];
}

export type EditorUIAction =
    | { type: 'OPEN_PANEL'; panelId: PanelId }
    | { type: 'CLOSE_PANEL'; panelId: PanelId }
    | { type: 'TOGGLE_PANEL'; panelId: PanelId }
    | { type: 'SET_ACTIVE_PANEL'; panelId: PanelId | null; position: PanelPosition }
    | { type: 'CLOSE_ALL' };

export const defaultEditorUIState: EditorUIState = {
    activeLeftPanel: null,
    activeRightPanel: null,
    leftPanelHistory: [],
    rightPanelHistory: [],
};

export function editorUIReducer(
    state: EditorUIState,
    action: EditorUIAction
): EditorUIState {
    const remember = (current: PanelId | null, history: PanelId[]) => {
        if (!current || history[0] === current) return history;
        return [current, ...history.filter((id) => id !== current)].slice(0, 20);
    };

    switch (action.type) {
        case 'OPEN_PANEL': {
            const position = PANEL_POSITION_MAP[action.panelId];
            if (position === 'left') {
                if (state.activeLeftPanel === action.panelId) return state;
                return {
                    ...state,
                    activeLeftPanel: action.panelId,
                    activeRightPanel: state.activeRightPanel === action.panelId ? null : state.activeRightPanel,
                    leftPanelHistory: remember(state.activeLeftPanel, state.leftPanelHistory),
                };
            }

            if (state.activeRightPanel === action.panelId) return state;
            return {
                ...state,
                activeRightPanel: action.panelId,
                activeLeftPanel: state.activeLeftPanel === action.panelId ? null : state.activeLeftPanel,
                rightPanelHistory: remember(state.activeRightPanel, state.rightPanelHistory),
            };
        }

        case 'CLOSE_PANEL':
            return {
                ...state,
                activeLeftPanel: state.activeLeftPanel === action.panelId ? null : state.activeLeftPanel,
                activeRightPanel: state.activeRightPanel === action.panelId ? null : state.activeRightPanel,
            };

        case 'TOGGLE_PANEL': {
            const position = PANEL_POSITION_MAP[action.panelId];
            if (position === 'left') {
                if (state.activeLeftPanel === action.panelId) {
                    return { ...state, activeLeftPanel: null };
                }
                return {
                    ...state,
                    activeLeftPanel: action.panelId,
                    activeRightPanel: state.activeRightPanel === action.panelId ? null : state.activeRightPanel,
                    leftPanelHistory: remember(state.activeLeftPanel, state.leftPanelHistory),
                };
            }

            if (state.activeRightPanel === action.panelId) {
                return { ...state, activeRightPanel: null };
            }
            return {
                ...state,
                activeRightPanel: action.panelId,
                activeLeftPanel: state.activeLeftPanel === action.panelId ? null : state.activeLeftPanel,
                rightPanelHistory: remember(state.activeRightPanel, state.rightPanelHistory),
            };
        }

        case 'SET_ACTIVE_PANEL': {
            if (action.panelId) {
                // Panel registry placement is authoritative. This prevents a
                // caller from rendering a panel in a rail that does not own it.
                return editorUIReducer(state, { type: 'OPEN_PANEL', panelId: action.panelId });
            }
            return action.position === 'left'
                ? { ...state, activeLeftPanel: null }
                : { ...state, activeRightPanel: null };
        }

        case 'CLOSE_ALL':
            return {
                ...state,
                activeLeftPanel: null,
                activeRightPanel: null,
            };

        default:
            return state;
    }
}

export const PANEL_POSITION_MAP: Record<PanelId, PanelPosition> = {
    'node-config': 'right',
    'node-library': 'left',
    'execution-trace': 'right',
    'variables': 'right',
    'workflow-inspector': 'right',
    'execution-history': 'right',
    'graph-navigator': 'left',
};

export const PANEL_POSITION: PanelPosition[] = ['left', 'right'];
export const PANEL_IDS: PanelId[] = [
    'node-config',
    'node-library',
    'execution-trace',
    'variables',
    'workflow-inspector',
    'execution-history',
    'graph-navigator',
];