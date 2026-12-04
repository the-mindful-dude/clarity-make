"use client";

import ExecutionCard from '@/components/workflow/editor/executions/ExecutionCard';
import type { ExecutionV1 as Execution, ExecutionLogV1 as ExecutionLog } from '@neuron/shared/client';
import { ScrollArea } from '@/components/ui/scroll-area';
import { cn } from '@/lib/utils';

export function ExecutionFeed({
  executions,
  loading,
  currentExecId,
  logs,
  onClick,
}: {
  executions: Execution[];
  loading: boolean;
  logs: boolean;
  currentExecId?: string;
  onClick: (executionId: string) => Promise<Record<string, ExecutionLog>>;
}) {
  return (
    <section
      aria-label="Recent workflow executions"
      aria-busy={loading}
      className={cn(
        'h-full overflow-hidden rounded-2xl border border-border bg-card p-5 px-3.5 md:h-[560px] md:min-w-1/2',
        !logs && 'w-full'
      )}
    >
      <div className="mb-6 flex items-center justify-between">
        <h3 className="text-xs font-bold tracking-[0.2em] text-muted-foreground uppercase">
          Recent execution activity
        </h3>
        {loading && (
          <div className="flex items-center gap-2" role="status" aria-live="polite">
            <span className="size-1.5 animate-ping rounded-full bg-primary" aria-hidden="true" />
            <span className="text-xs text-muted-foreground">Refreshing</span>
          </div>
        )}
      </div>

      <ScrollArea className="h-full w-full pr-3 pb-7">
        <div className="space-y-3">
          {loading ? (
            <div aria-label="Loading recent executions">
              {Array.from({ length: 5 }, (_, index) => (
                <ExecutionSkeleton key={index} />
              ))}
            </div>
          ) : executions.length > 0 ? (
            executions.map((exec) => (
              <ExecutionCard
                key={exec.id}
                currentExecId={currentExecId}
                execution={exec}
                onClick={() => onClick(exec.id)}
              />
            ))
          ) : (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border py-20 text-center">
              <p className="text-xs font-medium tracking-wide text-muted-foreground">
                No recent executions
              </p>
              <p className="mt-2 max-w-56 text-xs text-muted-foreground">
                Workflow runs will appear here when executions are recorded.
              </p>
            </div>
          )}
        </div>
      </ScrollArea>
    </section>
  );
}

export function ExecutionSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="mb-3 flex animate-pulse items-center justify-between rounded-xl border border-border/50 bg-muted/30 p-4"
    >
      <div className="flex flex-1 items-center gap-4">
        <div className="size-8 rounded-lg bg-muted" />
        <div className="flex-1 space-y-2">
          <div className="h-3 w-32 rounded-full bg-muted-foreground/20" />
          <div className="h-2 w-20 rounded-full bg-muted-foreground/10" />
        </div>
      </div>
      <div className="h-4 w-12 rounded-md bg-muted" />
    </div>
  );
}
