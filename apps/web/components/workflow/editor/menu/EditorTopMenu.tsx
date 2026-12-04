'use client';

import { memo } from 'react';
import {
  Play,
  Rocket,
  MoreHorizontal,
  Save,
  Copy,
  Download,
  Undo2,
  Redo2,
  Keyboard,
  Command,
  HelpCircle,
  Settings2,
  Maximize2,
  History,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useCallback } from 'react';
import { toast } from 'sonner';
import { useStore } from 'zustand';
import { graphStore } from '@/stores/workflow/graphStore';
import { sessionStore } from '@/stores/workflow/sessionStore';
import { uiStore } from '@/stores/workflow/uiStore';
import { runWorkflow, saveGraph } from '@/stores/workflow/commands/workflowCommandApi';
import { PanelWrapper } from '@/components/workflow/editor/Panel/PanelWrapper';
import { useValidation } from '@/hooks/useValidation';
import { cn } from '@/lib/utils';
import { ModeToggle } from '@/components/ModeToggle';
import { dispatchEditorAction } from '@/constants/editor-action-registry';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

function EditorTopMenuComponent() {
  const { isValid } = useValidation();
  const workflowId = useStore(graphStore, (state) => state.workflowId);
  const workflowName = useStore(graphStore, (state) => state.workflow.name);
  const isRunning = useStore(sessionStore, (state) => state.isRunning);
  const isSaving = useStore(sessionStore, (state) => state.isWorkflowSaving);
  const setDeployDialogOpen = useStore(uiStore, (state) => state.setDeployDialogOpen);
  const setWorkflowSettingsDialogOpen = useStore(uiStore, (state) => state.setWorkflowSettingsDialogOpen);

  const handleRunWorkflow = useCallback(async () => {
    toast.message('Starting workflow execution…');
    const ok = await runWorkflow(workflowId);
    if (ok) toast.success('Execution completed.');
  }, [workflowId]);

  const handleSave = useCallback(async () => {
    const ok = await saveGraph(workflowId);
    if (ok) toast.success('Workflow saved.');
  }, [workflowId]);

  return (
    <PanelWrapper position="top-center" width="w-auto" className="mt-4">
      <div className="flex min-h-11 items-center gap-2 rounded-xl border border-border bg-card/90 p-1.5 shadow-xl backdrop-blur-xl">
        <div className="min-w-0 border-r border-border px-3">
          <p className="text-[9px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            Workflow
          </p>
          <p className="max-w-44 truncate text-xs font-medium text-foreground">
            {workflowName || 'Untitled'}
          </p>
        </div>

        <div className="flex items-center gap-1">
          <Button
            onClick={handleSave}
            disabled={isSaving}
            variant="ghost"
            title="Save workflow changes"
            className="h-8 gap-2 rounded-lg px-3 text-xs text-muted-foreground hover:text-foreground"
          >
            <Save size={14} />
            <span className="hidden sm:inline">{isSaving ? 'Saving…' : 'Save'}</span>
          </Button>
          <Button
            onClick={handleRunWorkflow}
            disabled={isRunning}
            variant="ghost"
            title="Run this workflow"
            className="h-8 gap-2 rounded-lg px-3 text-xs text-muted-foreground hover:text-foreground"
          >
            <Play size={14} className={isRunning ? 'animate-pulse' : ''} />
            <span className="hidden sm:inline">Run</span>
          </Button>
          <Button
            disabled={!isValid}
            onClick={() => dispatchEditorAction('deployment', {
              openPanel: (panelId) => uiStore.getState().openPanel(panelId),
              openDialog: () => setDeployDialogOpen(true),
            })}
            title={isValid ? 'Deploy this workflow' : 'Resolve validation issues before deploying'}
            className={cn(
              'h-8 gap-2 rounded-lg px-3 text-xs font-semibold',
              !isValid && 'opacity-50 grayscale',
            )}
          >
            <Rocket size={14} />
            <span className="hidden sm:inline">{isValid ? 'Deploy' : 'Fix issues'}</span>
          </Button>
        </div>

        <div className="flex items-center gap-1 border-l border-border pl-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="More editor actions" title="More editor actions: workflow, view, export, and help options" className="size-8">
                <MoreHorizontal size={16} />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuLabel>Workflow</DropdownMenuLabel>
              <DropdownMenuItem title="Open workflow settings" onSelect={() => setWorkflowSettingsDialogOpen(true)}>
                <Settings2 className="mr-2 size-4" />
                Workflow settings
              </DropdownMenuItem>
              <DropdownMenuItem title="Save the current workflow graph" onSelect={() => void handleSave()}>
                <Save className="mr-2 size-4" />
                Save changes
              </DropdownMenuItem>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger title="Duplicate the workflow or copy a workflow link">
                  <Copy className="mr-2 size-4" />
                  Duplicate
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  <DropdownMenuItem disabled title="Duplicate the workflow with its graph and settings">
                    Duplicate workflow
                  </DropdownMenuItem>
                  <DropdownMenuItem disabled title="Copy a shareable workflow link">
                    Copy workflow link
                  </DropdownMenuItem>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>View</DropdownMenuLabel>
              <DropdownMenuItem disabled title="Undo the last graph edit">
                <Undo2 className="mr-2 size-4" />
                Undo
              </DropdownMenuItem>
              <DropdownMenuItem disabled title="Redo the last undone graph edit">
                <Redo2 className="mr-2 size-4" />
                Redo
              </DropdownMenuItem>
              <DropdownMenuItem disabled title="Fit all graph nodes in the viewport">
                <Maximize2 className="mr-2 size-4" />
                Fit graph to view
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Export and help</DropdownMenuLabel>
              <DropdownMenuItem disabled title="Export the workflow definition as JSON">
                <Download className="mr-2 size-4" />
                Export workflow
              </DropdownMenuItem>
              <DropdownMenuItem disabled title="Search and run editor commands">
                <Command className="mr-2 size-4" />
                Command palette
              </DropdownMenuItem>
              <DropdownMenuItem disabled title="Open editor keyboard shortcuts">
                <Keyboard className="mr-2 size-4" />
                Keyboard shortcuts
              </DropdownMenuItem>
              <DropdownMenuItem disabled title="Open workflow documentation">
                <HelpCircle className="mr-2 size-4" />
                Help and documentation
              </DropdownMenuItem>
              <DropdownMenuItem disabled title="View execution history">
                <History className="mr-2 size-4" />
                Recent executions
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <ModeToggle />
        </div>
      </div>
    </PanelWrapper>
  );
}

export const EditorTopMenu = memo(EditorTopMenuComponent);
