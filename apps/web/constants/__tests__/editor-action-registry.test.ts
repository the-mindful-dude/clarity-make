import { beforeEach, describe, expect, it } from 'vitest';
import { editorActionRegistry, dispatchEditorAction } from '../editor-action-registry';
import { PANEL_POSITION_MAP } from '../editor-panel';
import { uiStore } from '../../stores/workflow/uiStore';

const rightInspectorActions = [
  { actionId: 'liveInsights', panelId: 'execution-trace' },
  { actionId: 'executionHistory', panelId: 'execution-history' },
  { actionId: 'globalVariables', panelId: 'variables' },
  { actionId: 'workflowIntegrity', panelId: 'workflow-inspector' },
] as const;

describe('right editor inspector actions', () => {
  beforeEach(() => {
    uiStore.getState().resetUI();
  });

  it.each(rightInspectorActions)(
    'opens the registered $panelId panel for $actionId',
    ({ actionId, panelId }) => {
      const action = editorActionRegistry[actionId];
      const dispatched = dispatchEditorAction(actionId, {
        openPanel: uiStore.getState().openPanel,
      });

      expect(dispatched).toBe(true);
      expect(action.panelId).toBe(panelId);
      expect(PANEL_POSITION_MAP[panelId]).toBe('right');
      expect(uiStore.getState().activeRightPanel).toBe(panelId);
    },
  );
});
