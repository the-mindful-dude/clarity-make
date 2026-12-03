import { Play, Rocket } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useCallback } from 'react';
import { toast } from 'sonner';
import { useStore } from 'zustand';
import { graphStore } from '@/stores/workflow/graphStore';
import { sessionStore } from '@/stores/workflow/sessionStore';
import { uiStore } from '@/stores/workflow/uiStore';
import { runWorkflow } from '@/stores/workflow/commands/workflowCommandApi';
import { PanelWrapper } from '@/components/workflow/editor/Panel/PanelWrapper';
import { useValidation } from '@/hooks/useValidation';
import { cn } from '@/lib/utils';
import { ModeToggle } from '@/components/ModeToggle';

export function EditorTopMenu() {
  const { isValid } = useValidation();
  const workflowId = useStore(graphStore, (state) => state.workflowId);
  const workflowName = useStore(graphStore, (state) => state.workflow.name);
  const isRunning = useStore(sessionStore, (state) => state.isRunning);
  const setDeployDialogOpen = useStore(uiStore, (state) => state.setDeployDialogOpen);
  const handleRunWorkflow = useCallback(async () => {
    toast.message('Running Workflow');
    const ok = await runWorkflow(workflowId);
    if (ok) toast.success('Execution complete.');
  }, [workflowId]);

  return (
    <PanelWrapper position="top-center" width="w-auto" className="mt-6">
      <div className="flex items-center gap-3 rounded-lg max-h-[35px] border border-border bg-card/80 p-1 shadow-2xl backdrop-blur-xl">
        <div className="border-r border-border px-4">
          <p className="text-[8px] font-bold tracking-widest text-muted-foreground uppercase">
            Sequence
          </p>
          <p className="text-xs font-medium text-foreground">
            {workflowName || 'Untitled'}
          </p>
        </div>

        <div className="flex gap-2">
          <Button
            onClick={handleRunWorkflow}
            disabled={isRunning}
            variant="ghost"
            className="h-full gap-2 rounded-lg px-4 text-xs font-semibold text-muted-foreground transition-all hover:text-foreground"
          >
            <Play size={12} className={isRunning ? 'animate-pulse' : ''} />
            Execute
          </Button>
          <Button
            disabled={!isValid}
            onClick={() => setDeployDialogOpen(true)}
            className={cn(
              'h-full gap-2 rounded-xl bg-primary px-5 text-xs font-bold tracking-wider text-primary-foreground uppercase shadow-lg transition-transform hover:bg-primary/90 active:scale-95',
              !isValid && 'opacity-50 grayscale'
            )}
          >
            <Rocket size={12} />
            {isValid ? 'Deploy' : 'Fix Errors to Deploy'}
          </Button>
          <ModeToggle />
        </div>
      </div>
    </PanelWrapper>
  );
}
