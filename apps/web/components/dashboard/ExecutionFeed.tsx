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
    <div
      className={cn(
        'transition-200 h-full overflow-hidden rounded-2xl border border-white/10 bg-black! p-5 px-3.5! md:h-[560px]! md:min-w-1/2',
        !logs && 'w-full'
      )}
    >
      <div className="mb-6 flex items-center justify-between">
        <h3 className="text-[10px] font-bold tracking-[0.3em] text-neutral-500 uppercase">
          Live Execution Stream
        </h3>
        {loading && (
          <div className="flex items-center gap-2">
            <div className="bg-primary h-1 w-1 animate-ping rounded-full" />
            <span className="font-mono text-[9px] text-neutral-600">
              syncing
            </span>
          </div>
        )}
      </div>

      <ScrollArea className={'center h-full w-full pr-3 pb-7!'}>
        <div className="space-y-3">
          {loading ? (
            // Show 5 skeletons while initial loading
            <>
              <ExecutionSk¶»§q«^