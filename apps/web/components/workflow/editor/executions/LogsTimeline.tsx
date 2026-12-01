'use client';

import { cn } from '@/lib/utils';
import {
  Zap,
  Search,
  FileCode2,
  Package,
  Mail,
  Workflow,
  Activity,
  Clock,
  CheckCircle2,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { ExecutionDataInspector } from './ExecutionDataInspector';
import { memo, useMemo } from 'react';
import type { ExecutionLogV1 as ExecutionLog } from '@neuron/shared/client';
import { nanoid } from 'nanoid';

const nodeIconMap: Record<string, LucideIcon> = {
  webhook: Zap,
  filter: Search,
  http_request: FileCode2,
  function: Package,
  send_email: Mail,
};

function Logs({
  logs,
  title,
}: {
  logs: Record<string, ExecutionLog>;
  title?: string;
}) {
  const formatedLogs = useMemo(() => {
    return Object.values(logs);
  }, [logs]);

  if (formatedLogs.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-12">
        <Activity className="mb-3 h-6 w-6 text-neutral-700" />
        <p className="text-xs text-neutral-500">No logs available</p>
      </div>
    );
  }

  return (
    <div className="w-full space-y-3">
      <div className="flex items-center gap-2 px-1">
        <Activity className="h-3.5 w-3.5 text-neutral-500" />
        <span className="text-[10px] font-medium text-neutral-500 uppercase tracking-wider">
          {title ?? 'Steps'}
        </span>
        <span className="text-[10px] ¶»§q«^