import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('workflow settings and templates', () => {
  it('keeps the editor route independent from the main application sidebar', () => {
    const layout = read('apps/web/app/(editor)/layout.tsx');
    expect(layout).toContain('<EditorProvider>');
    expect(layout).not.toContain('AppSidebar');
    expect(layout).not.toContain('SidebarInset');
  });

  it('uses one authenticated workflow settings surface in both entry points', () => {
    const dialog = read('apps/web/components/workflow/WorkflowSettingsDialog.tsx');
    const editor = read('apps/web/components/workflow/editor/Editor.tsx');
    const projectMenu = read('apps/web/components/workflow/WorkflowActionsDropdown.tsx');
    const api = read('apps/api/src/controllers/workflow.controllers.ts');

    expect(dialog).toContain('workflows.update');
    expect(dialog).toContain('workflowTemplates.create');
    expect(editor).toContain('WorkflowSettingsDialog');
    expect(projectMenu).toContain('WorkflowSettingsDialog');
    expect(api).toContain('updateWorkflowMetadataController');
  });

  it('uses shadcn primitives and a single close control for project dialogs', () => {
    const createDialog = read('apps/web/components/workflow/CreateWorkflowDialog.tsx');
    const dialogWrapper = read('apps/web/components/DialogWrapper.tsx');
    expect(createDialog).toContain("from '@/components/ui/select'");
    expect(createDialog).toContain('<SelectContent>');
    expect(createDialog).not.toMatch(/<select\b/);
    expect(dialogWrapper).toContain('showCloseButton={false}');
  });

  it('routes the component library to the left editor rail', () => {
    const panels = read('apps/web/constants/editor-panel.ts');
    const editor = read('apps/web/components/workflow/editor/Editor.tsx');
    expect(panels).toContain("'node-library': 'left'");
    expect(editor).toContain("setActivePanel('node-library', 'left')");
  });

  it('registers editor actions by render surface and descriptive metadata', () => {
    const registry = read('apps/web/constants/editor-action-registry.ts');
    const tooltip = read('apps/web/components/workflow/ToolTipButton.tsx');
    const rightMenu = read('apps/web/components/workflow/editor/menu/EditorRightMenu.tsx');

    expect(registry).toContain("'panel'");
    expect(registry).toContain("'dialog'");
    expect(registry).toContain("'sheet'");
    expect(registry).toContain("'command-palette'");
    expect(registry).toContain('dispatchEditorAction');
    expect(tooltip).toContain('description?: string');
    expect(tooltip).toContain('TooltipContent');
    expect(rightMenu).toContain('dispatchEditorAction');
  });

  it('provides first-run project and empty-workspace creation paths', () => {
    const container = read('apps/web/components/workflow/workspace/WorkspaceContainer.tsx');
    const card = read('apps/web/components/workflow/workspace/WorkspaceCard.tsx');
    expect(container).toContain('Start with a workspace or project');
    expect(container).toContain('<CreateWorkspaceDialog />');
    expect(container).toContain('<CreateWorkflowDialog />');
    expect(card).toContain('This workspace is ready for its first project.');
    expect(card).toContain('<CreateWorkflowDialog workspaceId={workspace.id} />');
  });

  it('uses compact grouped icon menus instead of one oversized editor dropdown', () => {
    const topMenu = read('apps/web/components/workflow/editor/menu/EditorTopMenu.tsx');
    const leftMenu = read('apps/web/components/workflow/editor/menu/EditorLeftMenu.tsx');
    const rightMenu = read('apps/web/components/workflow/editor/menu/EditorRightMenu.tsx');
    expect((topMenu.match(/<SurfaceMenu/g) ?? []).length).toBe(3);
    expect(topMenu).toContain('Project menu');
    expect(topMenu).toContain('Canvas menu');
    expect(topMenu).toContain('Workflow tools menu');
    expect(leftMenu).toContain('Build');
    expect(leftMenu).toContain('Project');
    expect(leftMenu).toContain('Help');
    expect(leftMenu).toContain('<EditorHelpSheet');
    expect(topMenu).not.toContain('<EditorHelpSheet');
    expect(rightMenu).not.toContain('<EditorHelpSheet');
    expect(rightMenu).toContain('Editor inspectors');
    expect(rightMenu).not.toContain('EditorHelpSheet');
  });

  it('keeps node configuration edits debounced and avoids repeated graph traversal', () => {
    const panel = read('apps/web/components/workflow/editor/Panel/NodeConfigPanel.tsx');
    const templateField = read('apps/web/components/workflow/editor/config/renderer/fields/TemplateField.tsx');
    const fieldWrapper = read('apps/web/components/workflow/editor/config/renderer/FieldWrapper.tsx');
    expect(panel).toContain('useNodeConfigState');
    expect(panel).not.toContain('JSON.stringify');
    expect(panel).not.toContain('setConfig');
    expect(templateField).toContain('upstreamNodeIds');
    expect(templateField).toContain('[selectedNodeId, edges]');
    expect(fieldWrapper).not.toContain('TooltipProvider');
  });

  it('supports reversible advanced configuration dialogs with schema defaults', () => {
    const section = read('apps/web/components/workflow/editor/config/renderer/sections/DialogSectionRenderer.tsx');
    expect(section).toContain('valuesAtOpenRef');
    expect(section).toContain('structuredClone(values)');
    expect(section).toContain('handleDiscard');
    expect(section).toContain('field.defaultValue');
    expect(section).toContain('getValueAtPath(values, field.path)');
  });

  it('supports canvas context menus, node selection and graph keyboard shortcuts', () => {
    const editor = read('apps/web/components/workflow/editor/Editor.tsx');
    const topMenu = read('apps/web/components/workflow/editor/menu/EditorTopMenu.tsx');

    expect(editor).toContain('<ContextMenu modal={false}>');
    expect(editor).toContain('<ContextMenuTrigger');
    expect(editor).toContain("target.closest('.react-flow__pane')");
    expect(editor).toContain('onNodeClick={handleNodeClick}');
    expect(editor).toContain('onNodeDoubleClick={handleNodeDoubleClick}');
    expect(editor).toContain("setActivePanel('node-config', 'right')");
    expect(topMenu).toContain("event.shiftKey && key === 'a'");
    expect(topMenu).toContain("commandModifier && event.altKey && key === 'f'");
    expect(topMenu).toContain("getNodes().filter((node) => node.selected)");
    expect(topMenu).toContain("commandModifier && !event.altKey && key === 'f'");
  });

  it('keeps the template variable picker above editor panels and overlays', () => {
    const textarea = read('apps/web/components/workflow/editor/TemplateTextarea.tsx');
    const picker = read('apps/web/components/workflow/editor/UpstreamNodePicker.tsx');

    expect(textarea).toContain('<FloatingPortal>');
    expect(textarea).toContain('zIndex: 2147483000');
    expect(textarea).toContain('z-[2147483000]');
    expect(textarea).not.toContain('screen center absolute');
    expect(picker).toContain('zIndex: 2147483000');
    expect(picker).not.toContain("id={'hide-scrollbar'}");
  });

  it('persists template snapshots and instantiates fresh graph identities', () => {
    const schema = read('packages/db/src/schemas/workflowTemplateSchema.ts');
    const repository = read('packages/db/src/repository/workflow.repository.ts');
    const routes = read('apps/api/src/routes/workflow.routes.ts');
    const client = read('packages/client/src/workflowTemplates.ts');
    const createDialog = read('apps/web/components/workflow/CreateWorkflowDialog.tsx');

    expect(schema).toContain('workflow_templates');
    expect(schema).toContain('snapshot');
    expect(repository).toContain('createWorkflowFromTemplate');
    expect(repository).toContain('randomUUID()');
    expect(repository).toContain('nodeIdMap');
    expect(routes).toContain('router.get("/templates"');
    expect(routes).toContain('router.post("/templates"');
    expect(client).toContain('/workflows/templates');
    expect(createDialog).toContain('workflow-template-select');
  });

  it('caches unchanged React Flow projections and memoizes editor surfaces', () => {
    const selectors = read('apps/web/stores/workflow/selectors.ts');
    const panel = read('apps/web/components/workflow/editor/layout/panels/PanelContainer.tsx');
    const sidebar = read('apps/web/components/workflow/editor/layout/Sidebar.tsx');

    expect(selectors).toContain('nodeViewCache');
    expect(selectors).toContain('edgeViewCache');
    expect(panel).toContain('memo(PanelContainerComponent)');
    expect(sidebar).toContain('memo(EditorSidebarComponent)');
  });
});
