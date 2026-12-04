'use client';

import { useStore } from 'zustand';
import {
  Blocks,
  Layers,
  Search,
  PanelLeftClose,
  Plus,
} from 'lucide-react';
import { uiStore } from '@/stores/workflow/uiStore';
import { TooltipButton } from '@/components/workflow/ToolTipButton';

export function EditorLeftMenu() {
  const selectNode = useStore(uiStore, (state) => state.selectNode);
  const setSelectedHandle = useStore(uiStore, (state) => state.setSelectedHandle);
  const openPanel = useStore(uiStore, (state) => state.openPanel);

  return (
    <nav aria-label="Editor tools" className="flex h-full w-11 flex-col items-center gap-2 rounded-xl border border-border bg-card/90 px-1.5 py-3 shadow-lg backdrop-blur-xl">
      <TooltipButton
        icon={Plus}
        label="Add component"
        description="Browse the component library and add a node to this workflow."
        onClick={() => {
          selectNode(null);
          setSelectedHandle(null);
          openPanel('node-library');
        }}
      />
      <TooltipButton
        icon={Layers}
        label="Graph navigator"
        description="Navigate the workflow graph and inspect its structure."
        onClick={() => openPanel('graph-navigator')}
        pressed={false}
      />
      <div className="my-1 h-px w-6 bg-border" />
      <TooltipButton
        icon={Search}
        label="Find in workflow"
        description="Search nodes and workflow content. Search actions are being prepared."
        onClick={() => undefined}
        disabled
      />
      <TooltipButton
        icon={Blocks}
        label="Templates"
        description="Browse reusable workflow templates."
        onClick={() => undefined}
        disabled
      />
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
