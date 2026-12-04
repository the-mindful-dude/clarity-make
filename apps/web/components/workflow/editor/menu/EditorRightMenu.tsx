'use client';

import {
  Activity,
  Database,
  History,
  Variable,
  Settings2,
  PanelRightClose,
  ShieldCheck,
} from 'lucide-react';
import { useStore } from 'zustand';
import { uiStore } from '@/stores/workflow/uiStore';
import { TooltipButton } from '@/components/workflow/ToolTipButton';
import { useValidation } from '@/hooks/useValidation';

export function EditorRightMenu() {
  const openPanel = useStore(uiStore, (state) => state.openPanel);
  const setWorkflowSettingsDialogOpen = useStore(uiStore, (state) => state.setWorkflowSettingsDialogOpen);
  const { isValid, errors } = useValidation();
  const errorCount = Object.keys(errors).length;

  return (
    <nav aria-label="Editor inspectors" className="flex h-full w-11 flex-col items-center gap-2 rounded-xl border border-border bg-card/90 px-1.5 py-3 shadow-lg backdrop-blur-xl">
      <TooltipButton
        icon={Settings2}
        label="Workflow settings"
        description="Edit this workflow's name, description, and lifecycle settings."
        side="left"
        onClick={() => setWorkflowSettingsDialogOpen(true)}
      />
      <div className="my-1 h-px w-6 bg-border" />
      <TooltipButton
        icon={Database}
        label="Live insights"
        description="Inspect live execution telemetry and workflow metrics. This view is planned."
        side="left"
        onClick={() => openPanel('execution-trace')}
      />
      <TooltipButton
        icon={History}
        label="Execution history"
        description="Review previous runs, statuses, and execution details."
        side="left"
        onClick={() => openPanel('execution-history')}
      />
      <TooltipButton
        icon={Variable}
        label="Global variables"
        description="Manage values shared across nodes in this workflow."
        side="left"
        onClick={() => openPanel('variables')}
      />
      <TooltipButton
        icon={ShieldCheck}
        label={isValid ? 'Workflow checks passed' : `Workflow issues: ${errorCount}`}
        description="Inspect validation errors and warnings before deployment."
        side="left"
        onClick={() => openPanel('workflow-inspector')}
        className={!isValid ? 'text-warning' : undefined}
        pressed={!isValid}
      />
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
