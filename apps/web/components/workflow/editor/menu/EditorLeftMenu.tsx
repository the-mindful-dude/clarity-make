'use client';

import { memo } from 'react';
import { useStore } from 'zustand';
import { PanelLeftClose } from 'lucide-react';
import { uiStore } from '@/stores/workflow/uiStore';
import { TooltipButton } from '@/components/workflow/ToolTipButton';
import { dispatchEditorAction, editorActionRegistry } from '@/constants/editor-action-registry';

function EditorLeftMenuComponent() {
  const selectNode = useStore(uiStore, (state) => state.selectNode);
  const setSelectedHandle = useStore(uiStore, (state) => state.setSelectedHandle);
  const openPanel = useStore(uiStore, (state) => state.openPanel);
  const addComponent = editorActionRegistry.addComponent;
  const graphNavigator = editorActionRegistry.graphNavigator;

  return (
    <nav aria-label="Editor tools" className="flex h-full w-11 flex-col items-center gap-2 rounded-xl border border-border bg-card/90 px-1.5 py-3 shadow-lg backdrop-blur-xl">
      <TooltipButton
        icon={addComponent.icon}
        label={addComponent.label}
        description={addComponent.description}
        onClick={() => {
          selectNode(null);
          setSelectedHandle(null);
          dispatchEditorAction('addComponent', { openPanel });
        }}
      />
      <TooltipButton
        icon={graphNavigator.icon}
        label={graphNavigator.label}
        description={graphNavigator.description}
        onClick={() => dispatchEditorAction('graphNavigator', { openPanel })}
      />
      <div className="my-1 h-px w-6 bg-border" />
      <div className="mt-auto">
        <TooltipButton
          icon={PanelLeftClose}
          label="Collapse left tools"
          description="Hide the editor tool rail. This control is reserved for the compact layout."
          onClick={() => undefined}
          disabled
        />
      </div>
    </nav>
  );
}

export const EditorLeftMenu = memo(EditorLeftMenuComponent);
