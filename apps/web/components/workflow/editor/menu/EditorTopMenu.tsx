'use client';

import { memo, useCallback, useEffect, useRef, useState } from 'react';
import {
  Play,
  Rocket,
  MoreHorizontal,
  Save,
  Copy,
  Download,
  Undo2,
  Redo2,
  Command as CommandIcon,
  Activity,
  Settings2,
  Maximize2,
  History,
  Blocks,
  Layers,
  Database,
  ShieldCheck,
  FileUp,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { useStore } from 'zustand';
import { useReactFlow } from 'reactflow';
import { graphStore } from '@/stores/workflow/graphStore';
import { workflows as workflowClient } from '@neuron/client';
import { useAuth } from '@/hooks/useAuth';
import { useWorkflows } from '@/hooks/workflow/useWorkflows';
import { useWorkspaces } from '@/hooks/workspace/useWorkspace';
import { WorkflowActionType } from '@/constants';
import { SurfaceMenu } from '@/components/SurfaceMenu';
import { EditorMenuItem } from './EditorMenuItem';
import { sessionStore } from '@/stores/workflow/sessionStore';
import { uiStore } from '@/stores/workflow/uiStore';
import { runWorkflow, saveGraph } from '@/stores/workflow/commands/workflowCommandApi';
import { PanelWrapper } from '@/components/workflow/editor/Panel/PanelWrapper';
import { useValidation } from '@/hooks/useValidation';
import { cn } from '@/lib/utils';
import { ModeToggle } from '@/components/ModeToggle';
import { EditorTooltip } from '@/components/workflow/ToolTipButton';
import { dispatchEditorAction, type EditorActionId } from '@/constants/editor-action-registry';
import type { PanelId } from '@/constants/editor-panel';
import {
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from '@/components/ui/dropdown-menu';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@/components/ui/command';

function EditorTopMenuComponent() {
  const { isValid } = useValidation();
  const { fitView, getNodes } = useReactFlow();
  const workflowId = useStore(graphStore, (state) => state.workflowId);
  const workflowName = useStore(graphStore, (state) => state.workflow.name);
  const isRunning = useStore(sessionStore, (state) => state.isRunning);
  const isSaving = useStore(sessionStore, (state) => state.isWorkflowSaving);
  const isOnline = useStore(sessionStore, (state) => state.isOnline);
  const setDeployDialogOpen = useStore(uiStore, (state) => state.setDeployDialogOpen);
  const setWorkflowSettingsDialogOpen = useStore(uiStore, (state) => state.setWorkflowSettingsDialogOpen);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const [canvasMenuOpen, setCanvasMenuOpen] = useState(false);
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false);
  const [isDuplicating, setIsDuplicating] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const canUndo = useStore(graphStore, (state) => state.canUndo);
  const canRedo = useStore(graphStore, (state) => state.canRedo);
  const { session } = useAuth();
  const { workflowsDispatcher } = useWorkflows();
  const { setWorkflowInWorkspace } = useWorkspaces();

  const handleRunWorkflow = useCallback(async () => {
    if (!isOnline) {
      toast.message('Connect to the internet to run this workflow. Your edits remain saved locally.');
      return;
    }
    toast.message('Starting workflow execution…');
    const ok = await runWorkflow(workflowId);
    if (ok) toast.success('Execution completed.');
  }, [workflowId, isOnline]);

  const handleSave = useCallback(async () => {
    if (!isOnline) {
      toast.message('Your changes are saved on this device and will sync when your connection returns.');
      return;
    }
    const ok = await saveGraph(workflowId);
    if (ok) toast.success('Workflow saved.');
  }, [workflowId, isOnline]);

  const openPanel = useCallback((panelId: PanelId) => {
    uiStore.getState().openPanel(panelId);
  }, []);

  const openSettings = useCallback(() => setWorkflowSettingsDialogOpen(true), [setWorkflowSettingsDialogOpen]);
  const openDeployment = useCallback(() => setDeployDialogOpen(true), [setDeployDialogOpen]);
  const openCommandPalette = useCallback(() => setCommandPaletteOpen(true), []);

  const handleUndo = useCallback(() => graphStore.getState().undo(), []);
  const handleRedo = useCallback(() => graphStore.getState().redo(), []);

  const handleExport = useCallback(() => {
    const state = graphStore.getState();
    const payload = {
      format: 'clarity-make-workflow',
      version: 1,
      exportedAt: new Date().toISOString(),
      workflow: {
        name: state.workflow.name,
        description: state.workflow.description,
      },
      graph: state.graph,
      globalVariables: state.globalVariables,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${(state.workflow.name || 'workflow').trim().replace(/[^a-z0-9-_]+/gi, '-').toLowerCase()}.clarity.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    toast.success('Workflow export downloaded.');
  }, []);

  const handleImport = useCallback(async (file?: File) => {
    if (!file) return;
    try {
      const parsed: unknown = JSON.parse(await file.text());
      if (!parsed || typeof parsed !== 'object') throw new Error('The file is not a workflow export.');
      const record = parsed as Record<string, unknown>;
      if (record.format !== 'clarity-make-workflow' || record.version !== 1) {
        throw new Error('This workflow export version is not supported.');
      }
      const graph = record.graph as { nodes?: unknown; edges?: unknown } | undefined;
      const variables = record.globalVariables;
      const isRecord = (value: unknown): value is Record<string, unknown> =>
        typeof value === 'object' && value !== null && !Array.isArray(value);
      if (!graph || !isRecord(graph.nodes) || !isRecord(graph.edges) || !isRecord(variables)) {
        throw new Error('The file does not contain a valid workflow graph and variables.');
      }
      const nodesValid = Object.entries(graph.nodes).every(([id, value]) => {
        if (!isRecord(value) || value.id !== id || typeof value.type !== 'string'
          || !isRecord(value.position) || typeof value.position.x !== 'number'
          || typeof value.position.y !== 'number' || !isRecord(value.config)) return false;
        return true;
      });
      const edgesValid = Object.entries(graph.edges).every(([id, value]) =>
        isRecord(value) && value.id === id && typeof value.source === 'string'
          && typeof value.target === 'string',
      );
      const variablesValid = Object.entries(variables).every(([key, value]) =>
        isRecord(value) && (value.key === undefined || value.key === key)
          && (value.type === undefined || typeof value.type === 'string'),
      );
      if (!nodesValid || !edgesValid || !variablesValid) {
        throw new Error('The workflow export contains invalid node, edge, or variable data.');
      }
      graphStore.getState().replaceGraph(
        graph as import('@neuron/shared').WorkflowDefinition,
        variables as Record<string, import('@neuron/shared').GlobalVariable>,
      );
      toast.success('Workflow imported. Save the project to persist these changes.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to import workflow.');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }, []);

  const handleDuplicate = useCallback(async () => {
    if (!isOnline || !session?.access_token || !workflowId || isDuplicating) return;
    setIsDuplicating(true);
    try {
      const [duplicated, error] = await workflowClient.duplicate(workflowId, session.access_token);
      if (error) throw error;
      if (!duplicated || typeof duplicated !== 'object' || !('id' in duplicated)) {
        throw new Error('The duplication service returned an invalid project.');
      }
      const duplicate = duplicated as import('@neuron/shared/client').WorkflowV1;
      workflowsDispatcher({
        type: WorkflowActionType.ADD_WORKFLOW,
        payload: duplicate,
      });
      if (duplicate.workspaceId) {
        setWorkflowInWorkspace(duplicate.id, duplicate.workspaceId, duplicate);
      }
      toast.success('Project duplicated. The copy is available in your project list.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to duplicate project.');
    } finally {
      setIsDuplicating(false);
    }
  }, [session, workflowId, isDuplicating, isOnline, workflowsDispatcher, setWorkflowInWorkspace]);

  const handleCopyPrivateLink = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      toast.success('Private project link copied.');
    } catch {
      toast.error('Clipboard access is unavailable in this browser.');
    }
  }, []);

  const runEditorCommand = useCallback((commandId: string) => {
    switch (commandId) {
      case 'export-workflow': handleExport(); break;
      case 'import-workflow': fileInputRef.current?.click(); break;
      case 'duplicate-workflow': void handleDuplicate(); break;
      case 'copy-private-workflow-link': void handleCopyPrivateLink(); break;
      case 'undo': handleUndo(); break;
      case 'redo': handleRedo(); break;
      default: break;
    }
  }, [handleExport, handleDuplicate, handleCopyPrivateLink, handleUndo, handleRedo]);

  const dispatchAction = useCallback((actionId: EditorActionId) => {
    dispatchEditorAction(actionId, {
      openPanel,
      openDialog: (dialogId) => {
        if (dialogId === 'workflow-settings') openSettings();
        if (dialogId === 'deployment') openDeployment();
      },
      openCommandPalette,
      runAction: runEditorCommand,
    });
  }, [openPanel, openSettings, openDeployment, openCommandPalette, runEditorCommand]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isEditing = target?.isContentEditable ||
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(target?.tagName ?? '');
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setCommandPaletteOpen(true);
        return;
      }
      if (isEditing) return;

      const commandModifier = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();

      if (event.shiftKey && key === 'a' && !commandModifier) {
        event.preventDefault();
        const canvas = document.querySelector<HTMLElement>('.react-flow__pane');
        canvas?.dispatchEvent(new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          view: window,
          clientX: Math.round(window.innerWidth / 2),
          clientY: Math.round(window.innerHeight / 2),
        }));
        return;
      }

      if (commandModifier && event.altKey && key === 'f') {
        event.preventDefault();
        const selectedNodes = getNodes().filter((node) => node.selected);
        if (selectedNodes.length > 0) {
          void fitView({ nodes: selectedNodes, padding: 0.24, duration: 280 });
        }
        return;
      }

      if (commandModifier && !event.altKey && key === 'f') {
        event.preventDefault();
        void fitView({ padding: 0.18, duration: 280 });
        return;
      }

      if (commandModifier && key === 'z') {
        event.preventDefault();
        if (event.shiftKey) handleRedo();
        else handleUndo();
      } else if (commandModifier && key === 'y') {
        event.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo, fitView, getNodes]);

  return (
    <>
      <PanelWrapper position="top-center" width="w-auto" className="mt-4">
        <div className="flex min-h-11 items-center gap-2 rounded-xl border border-border bg-card/90 p-1.5 shadow-xl backdrop-blur-xl">
          <div className="min-w-0 border-r border-border px-3">
            <p className="text-[9px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Project
            </p>
            <p className="max-w-44 truncate text-xs font-medium text-foreground">
              {workflowName || 'Untitled project'}
            </p>
          </div>

          <div className="flex items-center gap-1">
            <EditorTooltip label="Save project" description="Persist the current workflow graph and global variables.">
              <span className="inline-flex" tabIndex={isSaving ? 0 : undefined}>
                <Button
                  onClick={() => void handleSave()}
                  disabled={isSaving}
                  variant="ghost"
                  className="h-8 gap-2 rounded-lg px-3 text-xs text-muted-foreground hover:text-foreground"
                >
                  <Save size={14} />
                  <span className="hidden sm:inline">{isSaving ? 'Saving…' : 'Save'}</span>
                </Button>
              </span>
            </EditorTooltip>
            <EditorTooltip
              label={isOnline ? 'Run project' : 'Connect to run'}
              description={isOnline
                ? 'Execute this workflow using its current saved configuration.'
                : 'Workflow execution requires an internet connection.'}
            >
              <span className="inline-flex" tabIndex={isRunning ? 0 : undefined}>
                <Button
                  onClick={() => void handleRunWorkflow()}
                  disabled={isRunning || !isOnline}
                  variant="ghost"
                  className="h-8 gap-2 rounded-lg px-3 text-xs text-muted-foreground hover:text-foreground"
                >
                  <Play size={14} className={isRunning ? 'animate-pulse' : ''} />
                  <span className="hidden sm:inline">Run</span>
                </Button>
              </span>
            </EditorTooltip>
            <EditorTooltip
              label={!isOnline ? 'Connect to deploy' : isValid ? 'Deploy project' : 'Resolve validation issues'}
              description={!isOnline
                ? 'Deployment requires an internet connection.'
                : isValid
                  ? 'Configure deployment access and publish this workflow.'
                  : 'Deployment is unavailable until validation issues are resolved.'}
            >
              <span className="inline-flex" tabIndex={!isValid ? 0 : undefined}>
                <Button
                  disabled={!isValid || !isOnline}
                  onClick={() => dispatchEditorAction('deployment', {
                    openPanel: (panelId) => uiStore.getState().openPanel(panelId),
                    openDialog: () => openDeployment(),
                  })}
                  className={cn('h-8 gap-2 rounded-lg px-3 text-xs font-semibold', !isValid && 'opacity-50 grayscale')}
                >
                  <Rocket size={14} />
                  <span className="hidden sm:inline">{isValid ? 'Deploy' : 'Fix issues'}</span>
                </Button>
              </span>
            </EditorTooltip>
          </div>

          <div className="flex items-center gap-1 border-l border-border pl-2">
            <EditorTooltip label="Project settings" description="Edit project details, lifecycle status, and reusable template availability.">
              <Button
                variant="ghost"
                size="icon"
                aria-label="Project settings"
                className="size-8"
                onClick={() => dispatchAction('workflowSettings')}
              >
                <Settings2 size={16} />
              </Button>
            </EditorTooltip>
            <EditorTooltip label="Open command palette" description="Search editor actions. Shortcut: Ctrl/⌘ + K.">
              <Button
                variant="ghost"
                size="icon"
                aria-label="Open command palette"
                onClick={() => dispatchEditorAction('commandPalette', {
                  openPanel: (panelId) => uiStore.getState().openPanel(panelId),
                  openCommandPalette,
                })}
                className="size-8"
              >
                <CommandIcon size={16} />
              </Button>
            </EditorTooltip>
            <SurfaceMenu
              open={projectMenuOpen}
              onOpenChange={setProjectMenuOpen}
              label="Project menu"
              description="Manage project details, saving, duplication, and private sharing."
              contentClassName="w-56"
              trigger={
                <Button variant="ghost" size="icon" aria-label="Project menu" className="size-8">
                  <Settings2 size={16} />
                </Button>
              }
            >
              <DropdownMenuLabel>Project</DropdownMenuLabel>
              <EditorMenuItem icon={Settings2} label="Project settings" description="Edit project details, lifecycle, and template availability." onSelect={openSettings} />
              <EditorMenuItem icon={Save} label="Save changes" description="Persist the current graph and global variables." disabled={isSaving} onSelect={() => void handleSave()} />
              <DropdownMenuSub>
                <EditorTooltip label="Duplicate and share" description="Create an independent project copy or copy its private URL." side="left">
                  <DropdownMenuSubTrigger>
                    <Copy className="mr-2 size-4" />
                    Duplicate and share
                  </DropdownMenuSubTrigger>
                </EditorTooltip>
                <DropdownMenuSubContent>
                  <EditorMenuItem icon={Copy} label="Duplicate project" description="Create an independent copy of this workflow and its global variables." disabled={isDuplicating} onSelect={() => dispatchAction('duplicateWorkflow')} side="right" />
                  <EditorMenuItem icon={Copy} label="Copy private project link" description="Copy the current URL. The recipient must already have access." onSelect={() => dispatchAction('copyPrivateWorkflowLink')} side="right" />
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            </SurfaceMenu>

            <SurfaceMenu
              open={canvasMenuOpen}
              onOpenChange={setCanvasMenuOpen}
              label="Canvas menu"
              description="Arrange the canvas, navigate the graph, and manage edit history."
              contentClassName="w-56"
              trigger={
                <Button variant="ghost" size="icon" aria-label="Canvas menu" className="size-8">
                  <Layers size={16} />
                </Button>
              }
            >
              <DropdownMenuLabel>Canvas</DropdownMenuLabel>
              <EditorMenuItem icon={Maximize2} label="Fit graph to view" description="Zoom and pan to fit all nodes inside the canvas." onSelect={() => void fitView({ padding: 0.2, duration: 250 })} />
              <EditorMenuItem icon={Undo2} label="Undo" description="Undo the most recent graph or global-variable change." disabled={!canUndo} onSelect={() => dispatchAction('undo')} />
              <EditorMenuItem icon={Redo2} label="Redo" description="Reapply the last change that was undone." disabled={!canRedo} onSelect={() => dispatchAction('redo')} />
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Build tools</DropdownMenuLabel>
              <EditorMenuItem icon={Blocks} label="Component library" description="Browse components and add nodes to the workflow." onSelect={() => openPanel('node-library')} />
              <EditorMenuItem icon={Layers} label="Graph navigator" description="Navigate nodes and inspect graph structure." onSelect={() => openPanel('graph-navigator')} />
            </SurfaceMenu>

            <SurfaceMenu
              open={toolsMenuOpen}
              onOpenChange={setToolsMenuOpen}
              label="Workflow tools menu"
              description="Inspect workflow state, review runs, import or export data, and open help."
              contentClassName="w-56"
              trigger={
                <Button variant="ghost" size="icon" aria-label="Workflow tools menu" className="size-8">
                  <MoreHorizontal size={16} />
                </Button>
              }
            >
              <DropdownMenuLabel>Inspectors</DropdownMenuLabel>
              <EditorMenuItem icon={Database} label="Global variables" description="Manage values shared across workflow nodes." onSelect={() => openPanel('variables')} />
              <EditorMenuItem icon={ShieldCheck} label="Workflow checks" description="Inspect validation errors and warnings before deployment." onSelect={() => openPanel('workflow-inspector')} />
              <EditorMenuItem icon={History} label="Execution history" description="Review previous runs, statuses, and execution details." onSelect={() => openPanel('execution-history')} />
              <EditorMenuItem icon={Activity} label="Live insights" description="Inspect live execution telemetry and workflow metrics." onSelect={() => openPanel('execution-trace')} />
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Files</DropdownMenuLabel>
              <EditorMenuItem icon={Download} label="Export project" description="Download the graph and global variables as a versioned JSON file." onSelect={() => dispatchAction('exportWorkflow')} />
              <EditorMenuItem icon={FileUp} label="Import workflow" description="Replace the current graph and variables from a valid Clarity Make export." onSelect={() => dispatchAction('importWorkflow')} />
            </SurfaceMenu>
            <EditorTooltip label="Change appearance" description="Choose light, dark, or system appearance.">
              <span className="inline-flex"><ModeToggle /></span>
            </EditorTooltip>
          </div>
        </div>
      </PanelWrapper>

      <input
        ref={fileInputRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        aria-label="Import workflow JSON file"
        onChange={(event) => void handleImport(event.target.files?.[0])}
      />

      <CommandDialog
        open={commandPaletteOpen}
        onOpenChange={setCommandPaletteOpen}
        className="top-16 left-1/2 max-w-[min(42rem,calc(100%-2rem))] -translate-x-1/2 translate-y-0 rounded-xl border-border bg-popover shadow-2xl"
      >
        <CommandInput placeholder="Search project actions…" />
        <CommandList>
          <CommandEmpty>No matching editor actions.</CommandEmpty>
          <CommandGroup heading="Project">
            <EditorTooltip label="Project settings" description="Edit project details, status, and reusable template." side="right">
              <CommandItem onSelect={() => { setCommandPaletteOpen(false); openSettings(); }}>
                <Settings2 /> Project settings
              </CommandItem>
            </EditorTooltip>
            <EditorTooltip label="Save project" description="Persist the current graph and global variables." side="right">
              <CommandItem onSelect={() => { setCommandPaletteOpen(false); void handleSave(); }}>
                <Save /> Save project
              </CommandItem>
            </EditorTooltip>
            <EditorTooltip label="Run project" description="Execute the current workflow." side="right">
              <CommandItem disabled={!isOnline} onSelect={() => { setCommandPaletteOpen(false); void handleRunWorkflow(); }}>
                <Play /> Run project
              </CommandItem>
            </EditorTooltip>
            <EditorTooltip label="Duplicate project" description="Create an independent copy of the graph and global variables." side="right">
              <CommandItem disabled={!isOnline || isDuplicating} onSelect={() => { setCommandPaletteOpen(false); dispatchAction('duplicateWorkflow'); }}>
                <Copy /> Duplicate project
              </CommandItem>
            </EditorTooltip>
            <EditorTooltip label="Copy private project link" description="Copy the current URL. Access remains protected by existing permissions." side="right">
              <CommandItem onSelect={() => { setCommandPaletteOpen(false); dispatchAction('copyPrivateWorkflowLink'); }}>
                <Copy /> Copy private project link
              </CommandItem>
            </EditorTooltip>
            <EditorTooltip label="Deploy project" description={isValid ? "Configure deployment access and publish this workflow." : "Resolve validation errors before deployment."} side="right">
              <span className="inline-flex w-full">
                <CommandItem disabled={!isValid || !isOnline} onSelect={() => { setCommandPaletteOpen(false); openDeployment(); }}>
                  <Rocket /> Deploy project
                </CommandItem>
              </span>
            </EditorTooltip>
          </CommandGroup>
          <CommandSeparator />
          <CommandGroup heading="Canvas and files">
            <EditorTooltip label="Undo" description="Undo the most recent graph or variable change." side="right">
              <span className="inline-flex w-full" tabIndex={!canUndo ? 0 : undefined}>
                <CommandItem disabled={!canUndo} onSelect={() => { setCommandPaletteOpen(false); dispatchAction('undo'); }}>
                  <Undo2 /> Undo
                </CommandItem>
              </span>
            </EditorTooltip>
            <EditorTooltip label="Redo" description="Reapply the last undone change." side="right">
              <span className="inline-flex w-full" tabIndex={!canRedo ? 0 : undefined}>
                <CommandItem disabled={!canRedo} onSelect={() => { setCommandPaletteOpen(false); dispatchAction('redo'); }}>
                  <Redo2 /> Redo
                </CommandItem>
              </span>
            </EditorTooltip>
            <EditorTooltip label="Export workflow" description="Download the current graph and variables as a versioned JSON file." side="right">
              <CommandItem onSelect={() => { setCommandPaletteOpen(false); dispatchAction('exportWorkflow'); }}>
                <Download /> Export workflow
              </CommandItem>
            </EditorTooltip>
            <EditorTooltip label="Import workflow" description="Replace the current graph and variables from a workflow JSON export." side="right">
              <CommandItem onSelect={() => { setCommandPaletteOpen(false); dispatchAction('importWorkflow'); }}>
                <FileUp /> Import workflow
              </CommandItem>
            </EditorTooltip>
          </CommandGroup>
          <CommandSeparator />
          <CommandGroup heading="Editor panels">
            <EditorTooltip label="Component library" description="Browse components and add nodes to the graph." side="right">
              <CommandItem onSelect={() => { setCommandPaletteOpen(false); openPanel('node-library'); }}>
                <Blocks /> Component library
              </CommandItem>
            </EditorTooltip>
            <EditorTooltip label="Graph navigator" description="Navigate nodes and inspect graph structure." side="right">
              <CommandItem onSelect={() => { setCommandPaletteOpen(false); openPanel('graph-navigator'); }}>
                <Layers /> Graph navigator
              </CommandItem>
            </EditorTooltip>
            <EditorTooltip label="Global variables" description="Manage values shared across workflow nodes." side="right">
              <CommandItem onSelect={() => { setCommandPaletteOpen(false); openPanel('variables'); }}>
                <Database /> Global variables
              </CommandItem>
            </EditorTooltip>
            <EditorTooltip label="Workflow checks" description="Inspect validation errors and warnings." side="right">
              <CommandItem onSelect={() => { setCommandPaletteOpen(false); openPanel('workflow-inspector'); }}>
                <ShieldCheck /> Workflow checks
              </CommandItem>
            </EditorTooltip>
            <EditorTooltip label="Execution history" description="Review previous runs and execution details." side="right">
              <CommandItem onSelect={() => { setCommandPaletteOpen(false); openPanel('execution-history'); }}>
                <History /> Execution history
              </CommandItem>
            </EditorTooltip>
          </CommandGroup>
        </CommandList>
      </CommandDialog>
    </>
  );
}

export const EditorTopMenu = memo(EditorTopMenuComponent);
EditorTopMenu.displayName = 'EditorTopMenu';
