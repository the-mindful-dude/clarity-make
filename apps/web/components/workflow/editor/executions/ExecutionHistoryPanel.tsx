'use client';

import React, { useState, useMemo, useCallback } from 'react';
import { useStore } from 'zustand';
import { runtimeStore } from '@/stores/workflow/runtimeStore';
import { getExecutionLogs } from '@/stores/workflow/commands/workflowCommandApi';
import { ExecutionLogsViewer } from './ExecutionLogsViewer';
import { Activity, History } from 'lucide-react';
import ExecutionCard from '@/components/workflow/editor/executions/ExecutionCard';
import type { ExecutionV1 as DbExecution } from '@neuron/shared/client';

export default function ExecutionHistoryPanel() {
  const executions = useStore(runtimeStore, (state) => state.executions);

  const [selectedExecutionId, setSelectedExecutionId] = useState<string | null>(
    null
  );

  const sortedExecutions = useMemo(() => {
    return Object.values(executions).sort(
      (a, b) =>
        new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime()
    );
  }, [executions]);

  const handleExecutionClick = useCallback(
    async (id: string) => {
      setSelectedExecutionId(id);
      await getExecutionLogs(id);
    },
    [getExecutionLogs]
  );

  return (
    <div className="flex h-full flex-col p-4">
      {selectedExecutionId ? (
        <ExecutionLogsViewer
          executionId={selectedExecutionId}
          onBack={() => setSelectedExecutionId(null)}
        />
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <History className="h-3.5 w-3.5 text-muted-foreground" />
            <span className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider">
              Executions
            </span>
            <span className="text-[10px] text-muted-foreground">
              {sortedExecutions.length}
            </span>
          </div>

          {sortedExecutions.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center py-16">
              <Activity className="mb-3 h-6 w-6 text-muted-foreground/70" />
              <p className="text-xs text-muted-foreground">No executions yet</p>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {sortedExecutions.map((execution) => (
                <ExecutionCard
                  key={execution.id}
                  execution={execution as unknown as DbExecution}
                  onClick={() => handleExecutionClick(execution.id)}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}