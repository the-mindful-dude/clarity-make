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
  Keyboard,
  Command as CommandIcon,
  HelpCircle,
  Settings2,
  Maximize2,
  History,
  Blocks,
  Layers,
  Database,
  ShieldCheck,
  Activity,
  FileUp,
  BookOpen,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { useStore } from 'zustand';
import { useReactFlow } from 'reactflow';
import { graphStore } from '@/stores/workflow/graphStore';
import { workflows as workflowClient } from '@neuron/client';
import { useAuth } from '@/hooks/useAuth';
import { useWorkflows } from '@/hooks/workflow/useWorkflows';
import { WorkflowActionType } from '@/constants';
import { SurfaceSheet } from '@/components/SurfaceSheet';
import { EditorMenuItem } from './EditorMenuItem';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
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
  const { fitView } = useReactFlow();
  const workflowId = useStore(graphStore, (state) => state.workflowId);
  const workflowName = useStore(graphStore, (state) => state.workflow.name);
  const isRunning = useStore(sessionStore, (state) => state.isRunning);
  const isSaving = useStore(sessionStore, (state) => state.isWorkflowSaving);
  const setDeployDialogOpen = useStore(uiStore, (state) => state.setDeployDialogOpen);
  const setWorkflowSettingsDialogOpen = useStore(uiStore, (state) => state.setWorkflowSettingsDialogOpen);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const canUndo = useStore(graphStore, (state) => state.canUndo);
  const canRedo = useStore(graphStore, (state) => state.canRedo);
  const { session } = useAuth();
  const { workflowsDispatcher } = useWorkflows();

  const handleRunWorkflow = useCallback(async () => {
    toast.message('Starting workflow execution…');
    const ok = await runWorkflow(workflowId);
    if (ok) toast.success('Execution completed.');
  }, [workflowId]);

  const handleSave = useCallback(async () => {
    const ok = await saveGraph(workflowId);
    if (ok) toast.success('Workflow saved.');
  }, [workflowId]);

  const openPanel = useCallback((panelId: PanelId) => {
    uiStore.getState().openPanel(panelId);
  }, []);

  const openSettings = useCallback(() => setWorkflowSettingsDialogOpen(true), [setWorkflowSettingsDialogOpen]);
  const openDeployment = useCallback(() => setDeployDialogOpen(true), [setDeployDialogOpen]);
  const openCommandPalette = useCallback(() => setCommandPaletteOpen(true), []);
  const openRegisteredMenu = useCallback((menuId: string) => {
    if (menuId === 'workflow-actions') setMoreMenuOpen(true);
  }, []);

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
      const graph = record.graph as { nodes?: unknown; edges?: unknown } | undefined;
      const variables = record.globalVariables;
      if (!graph || !graph.nodes || typeof graph.nodes !== 'object' || Array.isArray(graph.nodes)
        || !graph.edges || typeof graph.edges !== 'object' || Array.isArray(graph.edges)
        || !variables || typeof variables !== 'object' || Array.isArray(variables)) {
        throw new Error('The file does not contain a valid workflow graph and variables.');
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
    if (!session?.access_token || !workflowId) return;
    const [duplicated, error] = await workflowClient.duplicate(workflowId, session.access_token);
    if (error) {
      toast.error(error.message || 'Unable to duplicate project.');
      return;
    }
    if (!duplicated || typeof duplicated !== 'object' || !('id' in duplicated)) {
      toast.error('The duplication service returned an invalid project.');
      return;
    }
    workflowsDispatcher({
      type: WorkflowActionType.ADD_WORKFLOW,
      payload: duplicated as import('@neuron/shared/client').WorkflowV1,
    });
    toast.success('Project duplicated. The copy is available in your project list.');
  }, [session?.access_token, workflowId, workflowsDispatcher]);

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
      openSheet: (sheetId) => {
        if (sheetId === 'editor-help') setHelpOpen(true);
      },
      openCommandPalette,
      openMenu: openRegisteredMenu,
      runAction: runEditorCommand,
    });
  }, [openPanel, openSettings, openDeployment, openCommandPalette, openRegisteredMenu, runEditorCommand]);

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
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) handleRedo();
        else handleUndo();
      } else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'y') {
        event.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo]);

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
            <EditorTooltip label="Run project" description="Execute this workflow using its current saved configuration.">
              <span className="inline-flex" tabIndex={isRunning ? 0 : undefined}>
                <Button
                  onClick={() => void handleRunWorkflow()}
                  disabled={isRunning}
                  variant="ghost"
                  className="h-8 gap-2 rounded-lg px-3 text-xs text-muted-foreground hover:text-foreground"
                >
                  <Play size={14} className={isRunning ? 'animate-pulse' : ''} />
                  <span className="hidden sm:inline">Run</span>
                </Button>
              </span>
            </EditorTooltip>
            <EditorTooltip
              label={isValid ? 'Deploy project' : 'Resolve validation issues'}
              description={isValid ? 'Configure deployment access and publish this workflow.' : 'Deployment is unavailable until validation issues are resolved.'}
            >
              <span className="inline-flex" tabIndex={!isValid ? 0 : undefined}>
                <Button
                  disabled={!isValid}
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
            <DropdownMenu open={moreMenuOpen} onOpenChange={setMoreMenuOpen}>
              <EditorTooltip label="More project actions" description="Open grouped project, canvas, editor, export, and help actions.">
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="More project actions"
                    className="size-8"
                    onClick={() => {
                      if (!moreMenuOpen) {
                        dispatchEditorAction('moreActions', {
                          openPanel,
                          openMenu: openRegisteredMenu,
                        });
                      }
                    }}
                  >
                    <MoreHorizontal size={16} />
                  </Button>
                </DropdownMenuTrigger>
              </EditorTooltip>
              <DropdownMenuContent align="end" className="w-64">
                <DropdownMenuLabel>Project</DropdownMenuLabel>
                <EditorTooltip label="Project settings" description="Edit project details, lifecycle status, and save this project as a reusable template." side="left">
                  <DropdownMenuItem onSelect={openSettings}>
                    <Settings2 className="mr-2 size-4" />
                    Project settings
                  </DropdownMenuItem>
                </EditorTooltip>
                <EditorTooltip label="Save changes" description="Save the current graph and global variables." side="left">
                  <DropdownMenuItem disabled={isSaving} onSelect={() => void handleSave()}>
                    <Save className="mr-2 size-4" />
                    Save changes
                  </DropdownMenuItem>
                </EditorTooltip>
                <DropdownMenuSub>
                  <EditorTooltip label="Duplicate and share" description="Open project duplication and sharing actions. These capabilities are planned." side="left">
                    <DropdownMenuSubTrigger>
                      <Copy className="mr-2 size-4" />
                      Duplicate and share
                    </DropdownMenuSubTrigger>
                  </EditorTooltip>
                  <DropdownMenuSubContent>
                    <EditorMenuItem icon={Copy} label="Duplicate project" description="Create an independent copy of this workflow, including nodes, connections, and global variables." onSelect={() => dispatchAction('duplicateWorkflow')} side="right" />
                    <EditorMenuItem icon={Copy} label="Copy private project link" description="Copy the current project URL. The recipient must already have permission to access this private project." onSelect={() => dispatchAction('copyPrivateWorkflowLink')} side="right" />
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
                <DropdownMenuSeparator />
                <DropdownMenuLabel>Canvas</DropdownMenuLabel>
                <EditorTooltip label="Fit graph to view" description="Zoom and pan to fit all nodes inside the canvas." side="left">
                  <DropdownMenuItem onSelect={() => void fitView({ padding: 0.2, duration: 250 })}>
                    <Maximize2 className="mr-2 size-4" />
                    Fit graph to view
                  </DropdownMenuItem>
                </EditorTooltip>
                <EditorMenuItem icon={Undo2} label="Undo" description="Undo the most recent graph or global-variable change." disabled={!canUndo} onSelect={() => dispatchAction('undo')} />
                <EditorMenuItem icon={Redo2} label="Redo" description="Reapply the last change that was undone." disabled={!canRedo} onSelect={() => dispatchAction('redo')} />
                <DropdownMenuSeparator />
                <DropdownMenuLabel>Editor tools</DropdownMenuLabel>
                <EditorTooltip label="Component library" description="Browse available components and add nodes to the workflow." side="left">
                  <DropdownMenuItem onSelect={() => openPanel('node-library')}>
                    <Blocks className="mr-2 size-4" />
                    Component library
                  </DropdownMenuItem>
                </EditorTooltip>
                <EditorTooltip label="Graph navigator" description="Navigate nodes and inspect the structure of the workflow graph." side="left">
                  <DropdownMenuItem onSelect={() => openPanel('graph-navigator')}>
                    <Layers className="mr-2 size-4" />
                    Graph navigator
                  </DropdownMenuItem>
                </EditorTooltip>
                <EditorTooltip label="Global variables" description="Manage values shared across workflow nodes." side="left">
                  <DropdownMenuItem onSelect={() => openPanel('variables')}>
                    <Database className="mr-2 size-4" />
                    Global variables
                  </DropdownMenuItem>
                </EditorTooltip>
                <EditorTooltip label="Workflow checks" description="Inspect validation errors and warnings before deployment." side="left">
                  <DropdownMenuItem onSelect={() => openPanel('workflow-inspector')}>
                    <ShieldCheck className="mr-2 size-4" />
                    Workflow checks
                  </DropdownMenuItem>
                </EditorTooltip>
                <EditorTooltip label="Execution history" description="Review previous runs, statuses, and execution details." side="left">
                  <DropdownMenuItem onSelect={() => openPanel('execution-history')}>
                    <History className="mr-2 size-4" />
                    Execution history
                  </DropdownMenuItem>
                </EditorTooltip>
                <DropdownMenuSeparator />
                <DropdownMenuLabel>Export and help</DropdownMenuLabel>
                <EditorMenuItem icon={Download} label="Export project" description="Download the current graph and global variables as a versioned Clarity Make JSON file." onSelect={() => dispatchAction('exportWorkflow')} />
                <EditorMenuItem icon={Keyboard} label="Keyboard shortcuts" description="Open the editor keyboard shortcut reference." onSelect={() => dispatchAction('keyboardShortcuts')} />
                <EditorTooltip label="Activity" description="Review project changes and recent activity. This feature is planned." side="left">
                  <span className="inline-flex w-full"><DropdownMenuItem disabled>
                    <Activity className="mr-2 size-4" />
                    Activity
                  </DropdownMenuItem></span>
                </EditorTooltip>
                <EditorMenuItem icon={HelpCircle} label="Help and documentation" description="Open editor guidance, keyboard shortcuts, and workflow tips." onSelect={() => setHelpOpen(true)} />
                <DropdownMenuSeparator />
                <DropdownMenuLabel>Import</DropdownMenuLabel>
                <EditorMenuItem icon={FileUp} label="Import workflow" description="Replace the current editor graph and variables with a valid Clarity Make JSON export. Save afterward to persist." onSelect={() => dispatchAction('importWorkflow')} />
              </DropdownMenuContent>
            </DropdownMenu>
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

      <SurfaceSheet
        open={helpOpen}
        onOpenChange={setHelpOpen}
        title="Editor help"
        description="Quick guidance and keyboard shortcuts for working with workflow projects."
        icon={BookOpen}
        className="w-full sm:max-w-lg"
      >
        <Tabs defaultValue="shortcuts" className="w-full">
          <TabsList className="grid w-full grid-cols-3">
            <TabsTrigger value="shortcuts">Shortcuts</TabsTrigger>
            <TabsTrigger value="canvas">Canvas</TabsTrigger>
            <TabsTrigger value="projects">Projects</TabsTrigger>
          </TabsList>
          <TabsContent value="shortcuts" className="space-y-3 pt-4">
            {[
              ['Open command palette', 'Ctrl / ⌘ + K'],
              ['Undo', 'Ctrl / ⌘ + Z'],
              ['Redo', 'Ctrl / ⌘ + Shift + Z'],
              ['Redo (alternative)', 'Ctrl / ⌘ + Y'],
            ].map(([label, shortcut]) => (
              <div key={label} className="flex items-center justify-between gap-4 rounded-lg border border-border px-3 py-2">
                <span className="text-sm">{label}</span>
                <kbd className="rounded border border-border bg-muted px-2 py-1 text-xs text-muted-foreground">{shortcut}</kbd>
              </div>
            ))}
          </TabsContent>
          <TabsContent value="canvas" className="space-y-3 pt-4">
            <p className="text-sm leading-relaxed text-muted-foreground">Add nodes from the component library, connect compatible handles, and use the graph navigator to jump to a node. Drag nodes to arrange the canvas; changes are tracked in the undo history.</p>
            <Button variant="outline" className="w-full justify-start" onClick={() => { setHelpOpen(false); openPanel('node-library'); }}>
              <Blocks className="mr-2 size-4" /> Open component library
            </Button>
            <Button variant="outline" className="w-full justify-start" onClick={() => { setHelpOpen(false); openPanel('graph-navigator'); }}>
              <Layers className="mr-2 size-4" /> Open graph navigator
            </Button>
          </TabsContent>
          <TabsContent value="projects" className="space-y-3 pt-4">
            <p className="text-sm leading-relaxed text-muted-foreground">Save persists the current graph and global variables. Export downloads a portable JSON snapshot; import replaces the current editor state and marks it unsaved. Duplicate creates a separate private project.</p>
            <Button variant="outline" className="w-full justify-start" onClick={() => { setHelpOpen(false); openSettings(); }}>
              <Settings2 className="mr-2 size-4" /> Open project settings
            </Button>
          </TabsContent>
        </Tabs>
      </SurfaceSheet>

      <CommandDialog open={commandPaletteOpen} onOpenChange={setCommandPaletteOpen}>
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
              <CommandItem onSelect={() => { setCommandPaletteOpen(false); void handleRunWorkflow(); }}>
                <Play /> Run project
              </CommandItem>
            </EditorTooltip>
            <EditorTooltip label="Duplicate project" description="Create an independent copy of the graph and global variables." side="right">
              <CommandItem onSelect={() => { setCommandPaletteOpen(false); dispatchAction('duplicateWorkflow'); }}>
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
                <CommandItem disabled={!isValid} onSelect={() => { setCommandPaletteOpen(false); openDeployment(); }}>
                  <Rocket /> Deploy project
                </CommandItem>
              </span>
            </EditorTooltip>
          </CommandGroup>
          <CommandSeparator />
          <CommandGroup heading="Canvas and files">
            <EditorTooltip label="Undo" description="Undo the most recent graph or variable change." side="right">
              <CommandItem disabled={!canUndo} onSelect={() => { setCommandPaletteOpen(false); dispatchAction('undo'); }}>
                <Undo2 /> Undo
              </CommandItem>
            </EditorTooltip>
            <EditorTooltip label="Redo" description="Reapply the last undone change." side="right">
              <CommandItem disabled={!canRedo} onSelect={() => { setCommandPaletteOpen(false); dispatchAction('redo'); }}>
                <Redo2 /> Redo
              </CommandItem>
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
            <EditorTooltip label="Keyboard shortcuts" description="Open the editor keyboard shortcut reference." side="right">
              <CommandItem onSelect={() => { setCommandPaletteOpen(false); dispatchAction('keyboardShortcuts'); }}>
                <Keyboard /> Keyboard shortcuts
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
