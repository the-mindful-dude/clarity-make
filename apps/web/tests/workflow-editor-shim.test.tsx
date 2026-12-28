import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const source = (path: string) => readFileSync(resolve(root, path), 'utf8');

const migratedConsumers = [
  'apps/web/components/workflow/editor/Editor.tsx',
  'apps/web/components/workflow/editor/ExecutionTrace.tsx',
  'apps/web/components/workflow/editor/Panel/GlobalVariableSheet.tsx',
  'apps/web/components/workflow/editor/Panel/NodeConfigPanel.tsx',
  'apps/web/components/workflow/editor/Panel/NodesInspector.tsx',
  'apps/web/components/workflow/editor/Panel/deployment/DeploymentPanel.tsx',
  'apps/web/components/workflow/editor/Panel/templates/NodeTemplatePanel.tsx',
  'apps/web/components/workflow/editor/UpstreamNodePicker.tsx',
  'apps/web/components/workflow/editor/config/renderer/fields/KeyValueField.tsx',
  'apps/web/components/workflow/editor/config/renderer/fields/TemplateField.tsx',
  'apps/web/components/workflow/editor/edge/BaseEdge.tsx',
  'apps/web/components/workflow/editor/executions/ExecutionHistoryPanel.tsx',
  'apps/web/components/workflow/editor/executions/ExecutionLogsViewer.tsx',
  'apps/web/components/workflow/editor/layout/EditorLayout.tsx',
  'apps/web/components/workflow/editor/layout/Sidebar.tsx',
  'apps/web/components/workflow/editor/layout/panels/PanelContainer.tsx',
  'apps/web/components/workflow/editor/menu/EditorBottomMenu.tsx',
  'apps/web/components/workflow/editor/menu/EditorLeftMenu.tsx',
  'apps/web/components/workflow/editor/menu/EditorRightMenu.tsx',
  'apps/web/components/workflow/editor/menu/EditorTopMenu.tsx',
  'apps/web/components/workflow/editor/nodes/DynamicNode.tsx',
  'apps/web/components/workflow/editor/nodes/HttpRequestNode.tsx',
  'apps/web/components/workflow/editor/nodes/NodeHandle.tsx',
  'apps/web/components/workflow/editor/nodes/TriggerNode.tsx',
  'apps/web/components/workflow/editor/nodes/toolbar/DynamicNodeToolbar.tsx',
  'apps/web/hooks/workflow/panel/useEditorPanel.tsx',
  'apps/web/providers/ValidationContext.tsx',
];

describe('workflow editor module boundaries', () => {
  it('keeps every inventoried consumer independent of the legacy context', () => {
    for (const path of migratedConsumers) {
      const content = source(path);
      expect(content, path).not.toMatch(/useWorkflowEditor|WorkflowEditorContext|WorkflowEditorProvider/);
    }
  });

  it('composes the editor with one ReactFlow provider and the store bootstrap', () => {
    const provider = source('apps/web/app/(editor)/Provider.tsx');
    expect(provider).toContain('<ReactFlowProvider>');
    expect(provider).toContain('<WorkflowSessionBootstrap workflowId={workflowId}>');
    expect(provider).not.toContain('WorkflowEditorProvider');
    expect(provider.match(/<ReactFlowProvider>/g)).toHaveLength(1);

    const page = source('apps/web/app/(editor)/editor/[workflowId]/page.tsx');
    expect(page).not.toContain('ReactFlowProvider');
  });

  it('removes the legacy provider, hook, context and shim implementation', () => {
    for (const path of [
      'apps/web/providers/WorkflowEditorProvider.tsx',
      'apps/web/hooks/workflow/useWorkflowEditor.tsx',
      'apps/web/hooks/workflow/useWorkflowRealtime.tsx',
      'apps/web/stores/workflow/shim/legacyContext.ts',
      'apps/web/stores/workflow/shim/index.ts',
      'apps/web/stores/workflow/bootstrap/WorkflowSessionContext.ts',
    ]) {
      expect(existsSync(resolve(root, path)), path).toBe(false);
    }

    expect(source('apps/web/stores/workflow/index.ts')).not.toContain("'./shim'");
    expect(source('apps/web/stores/workflow/bootstrap/index.ts')).not.toContain('WorkflowSessionContext');
  });

  it('uses one animation package and one React Flow package', () => {
    const manifest = JSON.parse(source('apps/web/package.json'));
    expect(manifest.dependencies).not.toHaveProperty('framer-motion');
    expect(manifest.dependencies).not.toHaveProperty('@xyflow/react');
    expect(manifest.dependencies).toHaveProperty('motion');
    expect(manifest.dependencies).toHaveProperty('reactflow');
  });

  it('keeps template insertion selection cleanup in the node library', () => {
    const panel = source('apps/web/components/workflow/editor/Panel/templates/NodeTemplatePanel.tsx');
    expect(panel).toContain('if (inserted) {');
    expect(panel).toContain('selectNode(null);');
    expect(panel).toContain('setSelectedHandle(null);');
    expect(panel).toContain("closePanel('node-library');");
  });
});
