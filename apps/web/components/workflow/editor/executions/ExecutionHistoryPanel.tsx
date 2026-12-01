'use client';

import React, { useState, useMemo, useCallback } from 'react';
import { useWorkflowEditor } from '@/hooks/workflow/useWorkflowEditor';
import { ExecutionLogsViewer } from './ExecutionLogsViewer';
import { Activity, History } from 'lucide-react';
import ExecutionCard from '@/components/workflow/editor/executions/ExecutionCard';
import type { ExecutionV1 as DbExecution } from '@neuron/shared/client';

export default function ExecutionHistoryPanel() {
  const {
    runtimeState,
    getExecutionLogs,
  } = useWorkflowEditor();

  const [selectedExecutionId, setSelectedExecutionId] = useState<string | null>(
    null
  );

  const sortedExecutions = useMemo(() => {
    const record = runtimeState.executions || {};
    return Object.values(record).sort(
      (a, b) =>
        new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime()
    );
  }, [runtimeState.executions]);

  const handleExecutionClick = useCallback(
    async (id: string) => {
      setSelectedExecutionId(id);
      await getExecutionLogs(id);
    },
    [runtimeState.logs, getExecutionLogs]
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
            <History className="h-3.5 w-3.5 text-neutral-500" /¶»§q«^