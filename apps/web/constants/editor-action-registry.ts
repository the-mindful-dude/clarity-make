import type { PanelId, PanelPosition } from '@/constants/editor-panel';
import type { LucideIcon } from 'lucide-react';
import {
  Activity,
  BookOpen,
  Blocks,
  Command,
  Database,
  Download,
  History,
  Keyboard,
  MoreHorizontal,
  Layers,
  MoreHorizontal,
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
}

export const editorActionRegistry = {
  moreActions: {
    id: 'more-actions',
    label: 'More editor actions',
    description: 'Open grouped workflow, view, export, and help actions.',
    icon: MoreHorizontal,
    surface: 'menu',
    enabled: true,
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
    description: 'Open editor guidance and workflow documentation in a side sheet. This view is planned.',
    icon: BookOpen,
    surface: 'sheet',
    enabled: false,
    sheetId: 'workflow-help',
  },
  workflowActionsMenu: {
    id: 'workflow-actions-menu',
    label: 'Project actions',
    description: 'Open grouped project, canvas, editor, export, and help actions.',
    icon: MoreHorizontal,
    surface: 'menu',
    enabled: true,
    menuId: 'workflow-actions',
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
    description: 'Export the workflow definition as JSON. Export is planned.',
    icon: Download,
    surface: 'future',
    enabled: false,
  },
  keyboardShortcuts: {
    id: 'keyboard-shortcuts',
    label: 'Keyboard shortcuts',
    description: 'Browse editor keyboard shortcuts. This view is planned.',
    icon: Keyboard,
    surface: 'future',
    enabled: false,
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
    case 'future':
      return false;
    default:
      return false;
  }
}
