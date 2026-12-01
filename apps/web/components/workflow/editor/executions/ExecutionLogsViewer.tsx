'use client';

import { memo, useMemo } from 'react';
import { Activity, ArrowLeft, Calendar, Timer, Hash, CheckCircle2, XCircle, Loader2 } from 'lucide-react';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useWorkflowEditor } from '@/hooks/workflow/useWorkflowEditor';
import { LogTimeline } from '@/components/workflow/editor/executions/LogsTimeline';
import { ExecutionLoadingSkeleton } from '@/components/workflow/editor/executions/ExecutionLoadingSkeleton';
import { cn } from '@/lib/utils';
import type { ExecutionLogV1 as DbExecutionLog } from '@neuron/shared/client';
import { format } from 'date-fns';

function ExecutionLogs({
  executionId,
  onBack,
}: {
  executionId: string;
  onBack: () => void;
}) {
  const { workflowEditorDispatch, runtimeState, isLogsLoading } =
    useWorkflowEditor();

  const execution = useMemo(
    () => runtimeState.executions[executionId],
    [runtimeState.executions, workflowEditorDispatch]
  );

  const isSuccess = execution?.status === 'success';
  const StatusIcon =
    execution?.status === 'running'
      ? Loader2
      : isSuccess
        ? CheckCircle2
        : XCircle;

  const timestamp = useMemo(() => {
    try {
      if (!execution?.startedAt) return '---';
      const date = new Date(execution.startedAt);
      if (isNaN(date.getTime())) return 'Invalid Date';
      return format(date, 'MMM d, HH:mm');
    } catch (e) {
      return 'Error';
    }
  }, [execution]);

  return isLogsLoading ? (
    <Execut¶»§q«^