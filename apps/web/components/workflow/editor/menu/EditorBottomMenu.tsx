import { memo } from 'react';
import { useStore } from 'zustand';
import { graphStore } from '@/stores/workflow/graphStore';
import { sessionStore } from '@/stores/workflow/sessionStore';
import { PanelWrapper } from '@/components/workflow/editor/Panel/PanelWrapper';
import { Spinner } from '@/components/ui/spinner';

function EditorBottomMenuComponent() {
  const nodeCount = useStore(graphStore, (state) => Object.keys(state.graph.nodes).length);
  const isRunning = useStore(sessionStore, (state) => state.isRunning);

  return (
    <PanelWrapper position="bottom-left" width="w-auto" className="m-8">
      <div className="flex items-center gap-6 rounded-xl border border-border bg-card/90 px-5 py-2.5 shadow-2xl backdrop-blur-md">
        <div className="flex items-center gap-2.5">
          <div className="bg-primary h-1.5 w-1.5 animate-pulse rounded-full" />
          <span className="text-[10px] font-bold tracking-[0.15em] text-muted-foreground uppercase">
            Active Nodes:{' '}
            <span className="ml-1 text-foreground">{nodeCount}</span>
          </span>
        </div>

        {isRunning && (
          <div className="flex items-center gap-3 border-l border-border pl-6">
            <Spinner className="border-primary/30 border-t-primary h-3.5 w-3.5" />
            <span className="text-primary text-[10px] font-bold tracking-[0.2em] uppercase">
              Processing Stream
            </span>
          </div>
        )}
      </div>
    </PanelWrapper>
  );
}

export const EditorBottomMenu = memo(EditorBottomMenuComponent);
