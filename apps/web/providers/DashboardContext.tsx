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
import { webApplication, getWebApplicationErrorMessage } from "@/lib/application";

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
        const { data } = await supabase.auth.getSession();
        if (!data?.session) throw new Error('No session');
        return data.session.access_token;
    }, [supabase]);

    /**
     * Fetches detailed logs for a specific execution ID
     */
    const getExecutionLogs = useCallback(
        async (executionId: string) => {
            if (!executionId) return {};
            try {
                setIsLogsLoading(true);
                setCurrentExecId(executionId);

                const token = await getToken();
                const result = await webApplication.executions.getLogs<ExecutionLog[]>(executionId, token);
                if (result.ok === false) throw new Error(getWebApplicationErrorMessage(result.error));
                const data = result.value;

                if (data) {
                    const logsRecord: Record<string, ExecutionLog> = {};
                    (data as ExecutionLog[]).forEach((e) => (logsRecord[e.id] = e));
                    setLogs(logsRecord);
                    return logsRecord;
                }

                return {};
            } catch (e) {
                console.error('Failed to fetch logs:', e);
                return {};
            } finally {
                setIsLogsLoading(false);
            }
        },
        [getToken]
    );

    /**
     * Synchronizes core dashboard metrics and recent execution data
     */
    const fetchDashboardData = useCallback(async (isInitial = false) => {
        if (isFetching.current) return;

        try {
            isFetching.current = true;
            if (isInitial) setLoading(true);

            const token = await getToken();

            const [metricsResult, executionsResult] = await Promise.all([
                webApplication.executions.getMetrics<unknown>(token),
                webApplication.executions.getRecent<Execution[]>(token, 20),
            ]);

            if (metricsResult.ok === false) {
                throw new Error(getWebApplicationErrorMessage(metricsResult.error));
            }
            if (executionsResult.ok === false) {
                throw new Error(getWebApplicationErrorMessage(executionsResult.error));
            }

            setMetrics(metricsResult.value);
            const latestExecutions = executionsResult.value ?? [];
            setExecutions(latestExecutions);

            if (isInitial && latestExecutions.length > 0) {
                await getExecutionLogs(latestExecutions[0].id);
            }
        } catch (error) {
            console.error('Dashboard Sync Failed:', error);
        } finally {
            if (isInitial) setLoading(false);
            isFetching.current = false;
        }
    }, [getToken, getExecutionLogs]);

    useEffect(() => {
        let active = true;
        queueMicrotask(() => {
            if (active) void fetchDashboardData(true);
        });

        return () => {
            active = false;
        };
    }, [fetchDashboardData]);

    useEffect(() => {
        const interval = setInterval(() => {
            fetchDashboardData(false);
        }, 30000);

        return () => clearInterval(interval);
    }, [fetchDashboardData]);

    const value = useMemo(
        () => ({
            metrics,
            executions,
            logs,
            loading,
            isLogsLoading,
            refresh: () => fetchDashboardData(false),
            getExecutionLogs,
            currentExecId,
        }),
        [
            metrics,
            executions,
            logs,
            loading,
            isLogsLoading,
            fetchDashboardData,
            getExecutionLogs,
            currentExecId,
        ]
    );

    return (
        <DashboardContext.Provider value={value}>
            {children}
        </DashboardContext.Provider>
    );
}