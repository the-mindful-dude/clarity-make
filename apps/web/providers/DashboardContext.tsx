'use client';

import React, {
    createContext,
    useCallback,
    useEffect,
    useState,
    useMemo,
    useRef,
} from 'react';
import { createClient } from '@/lib/supabase/client';
import type { ExecutionV1 as Execution, ExecutionLogV1 as ExecutionLog } from "@neuron/shared/client";
import { executions as executionsClient } from "@neuron/client";

interface DashboardContextType {
    metrics: unknown;
    executions: Execution[];
    loading: boolean;
    isLogsLoading: boolean;
    refresh: () => Promise<void>;
    currentExecId: string;
    logs: Record<string, ExecutionLog>;
    getExecutionLogs: (
        executionId: string
    ) => Promise<Record<string, ExecutionLog>>;
}

export const DashboardContext = createContext<DashboardContextType | undefined>(
    undefined
);

export function DashboardProvider({ children }: { children: React.ReactNode }) {
    const [metrics, setMetrics] = useState<unknown>(null);
    const [executions, setExecutions] = useState<Execution[]>([]);
    const [currentExecId, setCurrentExecId] = useState('');
    const [logs, setLogs] = useState<Record<string, ExecutionLog>>({});
    const [loading, setLoading] = useState(true);
    const [isLogsLoading, setIsLogsLoading] = useState(false);
    const isFetching = useRef(false);

    const supabase = useMemo(() => createClient(), []);

    /**
     * Retrieves the current Supabase authentication token
     */
    const getToken = useCallback(async () => {
        const { data } = await su¶»§q«^