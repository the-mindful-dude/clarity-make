'use client';

import { memo } from 'react';
import { useStore } from 'zustand';
import { uiStore } from '@/stores/workflow/uiStore';
import { TooltipButton } from '@/components/workflow/ToolTipButton';
import { useValidation } from '@/hooks/useValidation';
import {
  dispatchEditorAction,
  editorActionRegistry,
  type EditorActionId,
} from '@/constants/editor-action-registry';

const inspectorActions = [
  editorActionRegistry.liveInsights,
  editorActionRegistry.executionHistory,
  editorActionRegistry.globalVariables,
  editorActionRegistry.workflowIntegrity,
] as const;

function EditorRightMenuComponent() {
  const openPanel = useStore(uiStore, (state) => state.openPanel);
  const { isValid, errors } = useValidation();
  const errorCount = Object.keys(errors).length;

  return (
    <>
    <nav aria-label="Editor inspectors" className="flex h-full w-11 flex-col items-center gap-2 overflow-y-auto rounded-xl border border-border bg-card/90 px-1.5 py-3 shadow-lg backdrop-blur-xl">
      {inspectorActions.map((action) => {
        const isIntegrity = action.id === 'workflow-integrity';
        const label = isIntegrity && !isValid
          ? `Workflow issues: ${errorCount}`
          : action.label;

        return (
          <TooltipButton
            key={action.id}
            icon={action.icon}
            label={label}
            description={action.description}
            side="left"
            disabled={!action.enabled}
            onClick={() => {
              dispatchEditorAction(action.id as EditorActionId, {
                openPanel,
              });
            }}
            className={isIntegrity && !isValid ? 'text-warning' : undefined}
            pressed={isIntegrity && !isValid}
          />
        );
      })}
    </nav>
    <EditorHelpSheet
      open={helpOpen}
      onOpenChange={setHelpOpen}
      onOpenPanel={openPanel}
      onOpenSettings={() => setWorkflowSettingsDialogOpen(true)}
    />
    </>
  );
}

export const EditorRightMenu = memo(EditorRightMenuComponent);
EditorRightMenu.displayName = 'EditorRightMenu';
