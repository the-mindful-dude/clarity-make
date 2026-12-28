import { describe, expect, it } from 'vitest';
import { editorUIReducer, PANEL_IDS, PANEL_POSITION_MAP } from '../../../constants/editor-panel';
import {
  closeAll,
  closePanel,
  createInitialUIState,
  openPanel,
  resetUI,
  selectNode,
  setActivePanel,
  setDeployDialogOpen,
  setSelectedHandle,
  togglePanel,
  uiReducer,
} from '../transitions/ui';

describe('ui transitions', () => {
  it('delegates panel behavior to the existing editorUIReducer', () => {
    let state = createInitialUIState();
    state = openPanel(state, 'node-library');
    expect(state.activeLeftPanel).toBe('node-library');

    const expected = editorUIReducer(
      {
        activeLeftPanel: null,
        activeRightPanel: null,
        leftPanelHistory: [],
        rightPanelHistory: [],
      },
      { type: 'OPEN_PANEL', panelId: 'node-library' }
    );
    expect({
      activeLeftPanel: state.activeLeftPanel,
      activeRightPanel: state.activeRightPanel,
      leftPanelHistory: state.leftPanelHistory,
      rightPanelHistory: state.rightPanelHistory,
    }).toEqual(expected);
  });

  it('manages selection and dialog flags', () => {
    let state = createInitialUIState();
    state = selectNode(state, 'n1');
    state = setSelectedHandle(state, 'h1');
    state = setDeployDialogOpen(state, true);
    expect(state.selectedNodeId).toBe('n1');
    expect(state.selectedHandle).toBe('h1');
    expect(state.isDeployWorkflowDialogOpen).toBe(true);
  });

  it('supports panel operations and reset', () => {
    let state = createInitialUIState();
    state = setActivePanel(state, 'node-config', 'right');
    state = togglePanel(state, 'node-config');
    expect(state.activeRightPanel).toBeNull();
    state = openPanel(state, 'node-library');
    state = closePanel(state, 'node-library');
    state = openPanel(state, 'node-library');
    state = closeAll(state);
    expect(state.activeLeftPanel).toBeNull();
    expect(state.activeRightPanel).toBeNull();
    expect(resetUI()).toEqual(createInitialUIState());
  });

  it('opens panels idempotently, routes them by registry, and reserves toggling for explicit toggle actions', () => {
    let state = createInitialUIState();

    state = openPanel(state, 'node-library');
    const openedLeft = state;
    state = openPanel(state, 'node-library');
    expect(state).toBe(openedLeft);
    expect(state.activeLeftPanel).toBe('node-library');
    expect(state.activeRightPanel).toBeNull();

    state = setActivePanel(state, 'node-config', 'left');
    expect(state.activeLeftPanel).toBe('node-library');
    expect(state.activeRightPanel).toBe('node-config');

    const openedRight = state;
    state = openPanel(state, 'node-config');
    expect(state).toBe(openedRight);

    state = togglePanel(state, 'node-config');
    expect(state.activeRightPanel).toBeNull();
    expect(state.activeLeftPanel).toBe('node-library');

    state = openPanel(state, 'graph-navigator');
    expect(state.activeLeftPanel).toBe('graph-navigator');
    expect(state.leftPanelHistory).toContain('node-library');

    state = openPanel(state, 'workflow-inspector');
    expect(state.activeRightPanel).toBe('workflow-inspector');
    expect(state.rightPanelHistory).toEqual([]);
  });

  it('routes component library and graph navigator to the left rail', () => {
    expect(PANEL_POSITION_MAP['node-library']).toBe('left');
    expect(PANEL_POSITION_MAP['graph-navigator']).toBe('left');
    expect(PANEL_IDS).toContain('graph-navigator');
    const next = uiReducer(createInitialUIState(), { type: 'OPEN_PANEL', panelId: 'graph-navigator' });
    expect(next.activeLeftPanel).toBe('graph-navigator');
  });

  it('ui reducer ignores unknown actions', () => {
    const initial = createInitialUIState();
    expect(uiReducer(initial, { type: 'SOMETHING_ELSE' })).toBe(initial);
  });
});
