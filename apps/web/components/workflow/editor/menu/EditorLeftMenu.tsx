import { Plus, Layers } from 'lucide-react';
import { useStore } from 'zustand';
import { uiStore } from '@/stores/workflow/uiStore';
import { TooltipButton } from '@/components/workflow/ToolTipButton';

export function EditorLeftMenu() {
  const selectNode = useStore(uiStore, (state) => state.selectNode);
  const setSelectedHandle = useStore(uiStore, (state) => state.setSelectedHandle);
  const openPanel = useStore(uiStore, (state) => state.openPanel);

  return (
      <div className="flex flex-col rounded-lg border border-white/5 bg-neutral-900/60 shadow-2xl backdrop-blur-xl items-center gap-4 py-4 px-1.5 w-[30px]">
          <TooltipButton
              icon={Plus}
              label="Add"
              onClick={() => {
                  selectNode(null);
                  setSelectedHandle(null);

                  openPanel('node-library')
              }}
          />
          <TooltipButton
              icon={Layers}
              label="Library"
              onClick={() => openPanel('graph-navigator')}
          />
      </div>
  );
}
