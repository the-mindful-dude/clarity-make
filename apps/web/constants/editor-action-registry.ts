import type { PanelId, PanelPosition } from '@/constants/editor-panel';
import type { LucideIcon } from 'lucide-react';
import {
  Activity,
  Copy,
  FileUp,
  Undo2,
  Redo2,
  BookOpen,
  Blocks,
  Command,
  Database,
  Download,
  History,
  Keyboard,
  MoreHorizontal,
  Layers,
  Rocket,
  Settings2,
  ShieldCheck,
  Workflow,
} from 'lucide-react';

export type EditorActionSurface =
  | 'panel'
  | 'dialog'
  | 'sheet'
  | 'command-palette'
  | 'menu'
  | 'action'
  | 'future';

export interface EditorActionDefinition {
  id: string;
  label: string;
  description: string;
  icon: LucideIcon;
  surface: EditorActionSurface;
  enabled: boolean;
  panelId?: PanelId;
  position?: PanelPosition;
  dialogId?: 'workflow-settings' | 'deployment';
  sheetId?: string;
  menuId?: string;
  commandId?: string;
}

export const editorActionRegistry = {
  moreActions: {
    id: 'more-actions',
    label: 'More editor actions',
    description: 'Open grouped workflow, view, export, and help actions.',
    icon: MoreHorizontal,
    surface: 'menu',
    enabled: true,
    menuId: 'workflow-actions',
  },
  addComponent: {
    id: 'add-component',
    label: 'Add component',
    description: 'Browse the component library and add a node to this workflow.',
    icon: Blocks,
    surface: 'panel',
    enabled: true,
    panelId: 'node-library',
    position: 'right',
  },
  graphNavigator: {
    id: 'graph-navigator',
    label: 'Graph navigator',
    description: 'Navigate the workflow graph and inspect its structure.',
    icon: Layers,
    surface: 'panel',
    enabled: true,
    panelId: 'graph-navigator',
    position: 'left',
  },
  deployment: {
    id: 'deployment',
    label: 'Deploy workflow',
    description: 'Configure deployment access and publish this workflow.',
    icon: Rocket,
    surface: 'dialog',
    enabled: true,
    dialogId: 'deployment',
  },
  workflowSettings: {
    id: 'workflow-settings',
    label: 'Workflow settings',
    description: 'Edit this workflow name, description, and lifecycle settings.',
    icon: Settings2,
    surface: 'dialog',
    enabled: true,
    dialogId: 'workflow-settings',
  },
  liveInsights: {
    id: 'live-insights',
    label: 'Live insights',
    description: 'Inspect live execution telemetry and workflow metrics.',
    icon: Database,
    surface: 'panel',
    enabled: true,
    panelId: 'execution-trace',
    position: 'right',
  },
  executionHistory: {
    id: 'execution-history',
    label: 'Execution history',
    description: 'Review previous runs, statuses, and execution details.',
    icon: History,
    surface: 'panel',
    enabled: true,
    panelId: 'execution-history',
    position: 'right',
  },
  globalVariables: {
    id: 'global-variables',
    label: 'Global variables',
    description: 'Manage values shared across nodes in this workflow.',
    icon: Database,
    surface: 'panel',
    enabled: true,
    panelId: 'variables',
    position: 'right',
  },
  workflowIntegrity: {
    id: 'workflow-integrity',
    label: 'Workflow checks',
    description: 'Inspect validation errors and warnings before deployment.',
    icon: ShieldCheck,
    surface: 'panel',
    enabled: true,
    panelId: 'workflow-inspector',
    position: 'right',
  },
  workflowHelp: {
    id: 'workflow-help',
    label: 'Help and documentation',
    description: 'Open editor guidance, keyboard shortcuts, and workflow tips.',
    icon: BookOpen,
    surface: 'sheet',
    enabled: true,
    sheetId: 'editor-help',
  },
  commandPalette: {
    id: 'command-palette',
    label: 'Command palette',
    description: 'Search and run editor commands from a keyboard-accessible command menu.',
    icon: Command,
    surface: 'command-palette',
    enabled: true,
  },
  exportWorkflow: {
    id: 'export-workflow',
    label: 'Export workflow',
    description: 'Download the workflow graph and global variables as JSON.',
    icon: Download,
    surface: 'action',
    enabled: true,
    commandId: 'export-workflow',
  },
  importWorkflow: {
    id: 'import-workflow',
    label: 'Import workflow',
    description: 'Replace the current graph with a validated workflow JSON export.',
    icon: FileUp,
    surface: 'action',
    enabled: true,
    commandId: 'import-workflow',
  },
  duplicateWorkflow: {
    id: 'duplicate-workflow',
    label: 'Duplicate workflow',
    description: 'Create a separate project with a copy of this graph and its global variables.',
    icon: Copy,
    surface: 'action',
    enabled: true,
    commandId: 'duplicate-workflow',
  },
  copyPrivateWorkflowLink: {
    id: 'copy-private-workflow-link',
    label: 'Copy private project link',
    description: 'Copy the current project URL. Access remains protected by existing permissions.',
    icon: Copy,
    surface: 'action',
    enabled: true,
    commandId: 'copy-private-workflow-link',
  },
  undo: {
    id: 'undo',
    label: 'Undo',
    description: 'Undo the most recent graph or global-variable change.',
    icon: Undo2,
    surface: 'action',
    enabled: true,
    commandId: 'undo',
  },
  redo: {
    id: 'redo',
    label: 'Redo',
    description: 'Reapply the last change that was undone.',
    icon: Redo2,
    surface: 'action',
    enabled: true,
    commandId: 'redo',
  },
  keyboardShortcuts: {
    id: 'keyboard-shortcuts',
    label: 'Keyboard shortcuts',
    description: 'Open the editor keyboard shortcut reference.',
    icon: Keyboard,
    surface: 'sheet',
    enabled: true,
    sheetId: 'editor-help',
  },
  workflowOverview: {
    id: 'workflow-overview',
    label: 'Workflow overview',
    description: 'Open a summary of this workflow and its configuration.',
    icon: Workflow,
    surface: 'future',
    enabled: false,
  },
  activity: {
    id: 'activity',
    label: 'Activity',
    description: 'Review workflow changes and recent activity. This view is planned.',
    icon: Activity,
    surface: 'future',
    enabled: false,
  },
} as const satisfies Record<string, EditorActionDefinition>;

export type EditorActionId = keyof typeof editorActionRegistry;

export interface EditorActionHandlers {
  openPanel: (panelId: PanelId, position?: PanelPosition) => void;
  openDialog?: (dialogId: 'workflow-settings' | 'deployment') => void;
  openSheet?: (sheetId: string) => void;
  openCommandPalette?: () => void;
  openMenu?: (menuId: string) => void;
  runAction?: (commandId: string) => void;
}

export function dispatchEditorAction(
  actionId: EditorActionId,
  handlers: EditorActionHandlers,
): boolean {
  const action = editorActionRegistry[actionId];

  switch (action.surface) {
    case 'panel':
      if (!action.enabled || !action.panelId) return false;
      handlers.openPanel(action.panelId, action.position);
      return true;
    case 'dialog':
      if (!action.enabled || !action.dialogId || !handlers.openDialog) return false;
      handlers.openDialog(action.dialogId);
      return true;
    case 'sheet':
      if (!Boolean(action.enabled) || !action.sheetId || !handlers.openSheet) return false;
      handlers.openSheet(action.sheetId);
      return true;
    case 'command-palette':
      if (!action.enabled || !handlers.openCommandPalette) return false;
      handlers.openCommandPalette();
      return true;
    case 'menu':
      if (!action.enabled || !action.menuId || !handlers.openMenu) return false;
      handlers.openMenu(action.menuId);
      return true;
    case 'action':
      if (!action.enabled || !action.commandId || !handlers.runAction) return false;
      handlers.runAction(action.commandId);
      return true;
    case 'future':
      return false;
    default:
      return false;
  }
}
