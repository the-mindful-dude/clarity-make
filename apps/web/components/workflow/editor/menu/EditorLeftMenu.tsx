'use client';

import { memo, useState } from 'react';
import { BookOpen, Settings2 } from 'lucide-react';
import { useStore } from 'zustand';
import { uiStore } from '@/stores/workflow/uiStore';
import { TooltipButton } from '@/components/workflow/ToolTipButton';
import { EditorHelpSheet } from './EditorHelpSheet';
import { dispatchEditorAction, editorActionRegistry } from '@/constants/editor-action-registry';

function EditorLeftMenuComponent() {
  const selectNode = useStore(uiStore, (state) => state.selectNode);
  const setSelectedHandle = useStore(uiStore, (state) => state.setSelectedHandle);
  const openPanel = useStore(uiStore, (state) => state.openPanel);
  const activeLeftPanel = useStore(uiStore, (state) => state.activeLeftPanel);
  const setWorkflowSettingsDialogOpen = useStore(uiStore, (state) => state.setWorkflowSettingsDialogOpen);
  const [helpOpen, setHelpOpen] = useState(false);
  const addComponent = editorActionRegistry.addComponent;
  const graphNavigator = editorActionRegistry.graphNavigator;

  return (
    <>
      <nav aria-label="Editor tools" className="flex h-full w-12 flex-col items-center gap-3 rounded-xl border border-border bg-card/95 px-1.5 py-3 shadow-lg backdrop-blur-xl">
        <div className="flex w-full flex-col items-center gap-1.5" aria-label="Build tools">
          <span className="text-[7px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Build</span>
          <TooltipButton
            icon={addComponent.icon}
            label={addComponent.label}
            description={addComponent.description}
            pressed={activeLeftPanel === 'node-library'}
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
            pressed={activeLeftPanel === 'graph-navigator'}
            onClick={() => dispatchEditorAction('graphNavigator', { openPanel })}
          />
        </div>

        <div className="h-px w-6 bg-border" />

        <div className="flex w-full flex-col items-center gap-1.5" aria-label="Project tools">
          <span className="text-[7px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Project</span>
          <TooltipButton
            icon={Settings2}
            label="Project settings"
            description="Edit project details, lifecycle, and template availability."
            onClick={() => setWorkflowSettingsDialogOpen(true)}
          />
        </div>

        <div className="mt-auto flex w-full flex-col items-center gap-1.5" aria-label="Help tools">
          <span className="text-[7px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Help</span>
          <TooltipButton
            icon={BookOpen}
            label="Documentation"
            description="Open workflow editor guidance and keyboard shortcuts."
            onClick={() => setHelpOpen(true)}
          />
        </div>
      </nav>

      <EditorHelpSheet
        open={helpOpen}
        onOpenChange={setHelpOpen}
        onOpenPanel={openPanel}
        onOpenSettings={() => setWorkflowSettingsDialogOpen(true)}
      />
    </>
  );
}

export const EditorLeftMenu = memo(EditorLeftMenuComponent);
EditorLeftMenu.displayName = 'EditorLeftMenu';
