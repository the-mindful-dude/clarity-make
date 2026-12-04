'use client';

import { memo } from 'react';
import { PanelRightClose } from 'lucide-react';
import { useStore } from 'zustand';
import { uiStore } from '@/stores/workflow/uiStore';
import { TooltipButton } from '@/components/workflow/ToolTipButton';
import { useValidation } from '@/hooks/useValidation';
import { dispatchEditorAction, editorActionRegistry } from '@/constants/editor-action-registry';

function EditorRightMenuComponent() {
  const openPanel = useStore(uiStore, (state) => state.openPanel);
  const setWorkflowSettingsDialogOpen = useStore(uiStore, (state) => state.setWorkflowSettingsDialogOpen);
  const { isValid, errors } = useValidation();
  const errorCount = Object.keys(errors).length;

  const actions = [
    editorActionRegistry.workflowSettings,
    editorActionRegistry.liveInsights,
    editorActionRegistry.executionHistory,
    editorActionRegistry.globalVariables,
    editorActionRegistry.workflowIntegrity,
  ];

  return (
    <nav aria-label="Editor inspectors" className="flex h-full w-11 flex-col items-center gap-2 rounded-xl border border-border bg-card/90 px-1.5 py-3 shadow-lg backdrop-blur-xl">
      {actions.map((action) => (
        <TooltipButton
          key={action.id}
          icon={action.icon}
          label={action.id === 'workflow-integrity' && !isValid
            ? `Workflow issues: ${errorCount}`
            : action.label}
          description={action.description}
          side="left"
          onClick={() => {
            if (action.id === 'workflow-settings') {
              dispatchEditorAction('workflowSettings', {
                openPanel,
                openDialog: () => setWorkflowSettingsDialogOpen(true),
              });
              return;
            }
            if (action.id === 'live-insights') dispatchEditorAction('liveInsights', { openPanel });
            if (action.id === 'execution-history') dispatchEditorAction('executionHistory', { openPanel });
            if (action.id === 'global-variables') dispatchEditorAction('globalVariables', { openPanel });
            if (action.id === 'workflow-integrity') dispatchEditorAction('workflowIntegrity', { openPanel });
          }}
          className={action.id === 'workflow-integrity' && !isValid ? 'text-warning' : undefined}
          pressed={action.id === 'workflow-integrity' && !isValid}
        />
      ))}
      <div className="mt-auto">
        <TooltipButton
          icon={PanelRightClose}
          label="Collapse inspector rail"
          description="Hide the editor inspector rail. This control is reserved for the compact layout."
          side="left"
          onClick={() => undefined}
          disabled
        />
      </div>
    </nav>
  );
}

export const EditorRightMenu = memo(EditorRightMenuComponent);
