'use client';

import { memo } from 'react';
import { useStore } from 'zustand';
import { uiStore } from '@/stores/workflow/uiStore';
import { TooltipButton } from '@/components/workflow/ToolTipButton';
import { useValidation } from '@/hooks/useValidation';
import {
  dispatchEditorAction,
  editorActionRegistry,
} from '@/constants/editor-action-registry';

const inspectorActions = [
  { actionId: 'liveInsights', action: editorActionRegistry.liveInsights },
  { actionId: 'executionHistory', action: editorActionRegistry.executionHistory },
  { actionId: 'globalVariables', action: editorActionRegistry.globalVariables },
  { actionId: 'workflowIntegrity', action: editorActionRegistry.workflowIntegrity },
] as const;

function EditorRightMenuComponent() {
  const openPanel = useStore(uiStore, (state) => state.openPanel);
  const activeRightPanel = useStore(uiStore, (state) => state.activeRightPanel);
  const { isValid, errors } = useValidation();
  const errorCount = Object.keys(errors).length;

  return (
    <nav aria-label="Editor inspectors" className="flex h-full w-11 flex-col items-center gap-2 overflow-y-auto rounded-xl border border-border bg-card/90 px-1.5 py-3 shadow-lg backdrop-blur-xl">
      {inspectorActions.map(({ actionId, action }) => {
        const isIntegrity = actionId === 'workflowIntegrity';
        const label = isIntegrity && !isValid
          ? 'Workflow issues: ' + errorCount
          : action.label;

        return (
          <TooltipButton
            key={action.id}
            icon={action.icon}
            label={label}
            description={action.description}
            side="left"
            disabled={!action.enabled}
            pressed={activeRightPanel === action.panelId || (isIntegrity && !isValid)}
            onClick={() => {
              dispatchEditorAction(actionId, { openPanel });
            }}
            className={isIntegrity && !isValid ? 'text-warning' : undefined}
          />
        );
      })}
    </nav>
  );
}

export const EditorRightMenu = memo(EditorRightMenuComponent);
EditorRightMenu.displayName = 'EditorRightMenu';
