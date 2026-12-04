'use client';

import { motion, AnimatePresence } from 'motion/react';
import Link from 'next/link';
import { useDashboard } from '@/hooks/dashboard/useDashboard';
import { DashboardChart } from '@/components/dashboard/DashboardChart';
import { ExecutionFeed } from '@/components/dashboard/ExecutionFeed';
import { MetricGrid } from '@/components/dashboard/MetricGrid';
import { LogTimeline } from '@/components/workflow/editor/executions/LogsTimeline';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Activity, Cpu, Info, Workflow, ArrowUpRight } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import DashboardSkeleton from '@/components/dashboard/DashboardLoadingSkeleton';

interface DashboardMetricSnapshot {
    total: number;
    success: number;
    failed: number;
}

function getMetricSnapshot(metrics: unknown): DashboardMetricSnapshot {
    if (typeof metrics !== 'object' || metrics === null) {
        return { total: 0, success: 0, failed: 0 };
    }

    const values = metrics as Record<string, unknown>;
    return {
        total: typeof values.total === 'number' && Number.isFinite(values.total) ? values.total : 0,
        success: typeof values.success === 'number' && Number.isFinite(values.success) ? values.success : 0,
        failed: typeof values.failed === 'number' && Number.isFinite(values.failed) ? values.failed : 0,
    };
}

export default function Dashboard() {
    const { metrics, executions, loading, getExecutionLogs, logs, currentExecId } = useDashboard();
    const snapshot = getMetricSnapshot(metrics);
    const inFlight = Math.max(snapshot.total - snapshot.success - snapshot.failed, 0);
    const percentage = (count: number) => snapshot.total > 0
        ? Math.min(100, Math.max(0, Math.round((count / snapshot.total) * 100)))
        : 0;
    const runningRecent = executions.filter((execution) => execution.status === 'running').length;

    const containerVars = {
        initial: { opacity: 0, y: 10 },
        animate: { opacity: 1, y: 0, transition: { staggerChildren: 0.1 } },
    };

    if (loading) {
        return <DashboardSkeleton />;
    }

    return (
        <motion.div
            variants={containerVars}
            initial="initial"
            animate="animate"
            className="min-h-screen bg-background p-4 font-sans text-foreground lg:p-8"
        >
            <header className="mb-6 flex flex-col justify-between gap-4 border-b border-border/80 pb-5 md:flex-row md:items-center">
                <div>
                    <h1 className="text-xl font-medium tracking-tight">System Overview</h1>
                    <p className="text-sm text-muted-foreground">
                        Overview of your workflow execution activity.
                    </p>
                </div>

                <div className="flex items-center gap-3">
                    <span className="text-xs font-medium text-muted-foreground">
                        {executions.length} recent executions
                    </span>
                    <div className="mx-2 h-4 w-px bg-border" aria-hidden="true" />
                    <div className="flex items-center gap-2 rounded-full border border-success/20 bg-success/10 px-3 py-1">
                        <Activity className="size-3 text-success" aria-hidden="true" />
                        <span className="text-xs font-semibold text-success">Auto-refresh · 30s</span>
                    </div>
                </div>
            </header>

            <MetricGrid metrics={metrics} />

            <div className="mt-6 grid grid-cols-1 gap-5 lg:grid-cols-12">
                <div className="space-y-6 lg:col-span-8">
                    <section className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
                        {executions.length > 0 ? (
                            <DashboardChart data={executions} />
                        ) : (
                            <div className="flex min-h-64 flex-col items-center justify-center px-6 py-10 text-center">
                                <div className="mb-4 flex size-11 items-center justify-center rounded-xl border border-border bg-muted">
                                    <Activity className="size-5 text-muted-foreground" aria-hidden="true" />
                                </div>
                                <h2 className="text-sm font-semibold">No execution activity yet</h2>
                                <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
                                    Execution trends and outcomes will appear here after a workflow has been run.
                                </p>
                                <Link
                                    href="/dashboard/workflows"
                                    className="mt-4 inline-flex h-8 items-center gap-2 rounded-lg border border-border bg-background px-3 text-xs font-medium transition-colors hover:bg-accent"
                                >
                                    <Workflow className="size-3.5" aria-hidden="true" />
                                    Open workflows
                                    <ArrowUpRight className="size-3.5" aria-hidden="true" />
                                </Link>
                            </div>
                        )}
                    </section>

                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                        <section className="rounded-xl border border-border bg-card p-4 shadow-sm">
                            <div className="mb-4 flex items-center justify-between">
                                <h2 className="text-xs font-bold uppercase tracking-[0.16em] text-muted-foreground">
                                    Execution outcomes
                                </h2>
                                <Activity className="size-4 text-muted-foreground" aria-hidden="true" />
                            </div>
                            <div className="space-y-4">
                                <DistributionBar label="Successful" value={percentage(snapshot.success)} color="bg-success" />
                                <DistributionBar label="Failed" value={percentage(snapshot.failed)} color="bg-destructive" />
                                <DistributionBar label="Pending / in flight" value={percentage(inFlight)} color="bg-muted-foreground" />
                            </div>
                            <p className="mt-4 text-xs text-muted-foreground">
                                Percentages are calculated from the execution metrics returned by the API.
                            </p>
                        </section>

                        <section className="group relative overflow-hidden rounded-xl border border-border bg-card p-4 shadow-sm">
                            <div className="flex items-center justify-between">
                                <Cpu className="size-5 text-primary" aria-hidden="true" />
                                <Popover>
                                    <PopoverTrigger aria-label="About running executions">
                                        <Info className="size-4 text-muted-foreground transition-colors hover:text-foreground" />
                                    </PopoverTrigger>
                                    <PopoverContent className="w-64 border-border bg-popover text-xs text-popover-foreground">
                                        This count reflects running executions in the latest records returned by the dashboard API. It is not a measure of infrastructure CPU utilization.
                                    </PopoverContent>
                                </Popover>
                            </div>
                            <div className="mt-4">
                                <p className="text-3xl font-light tabular-nums">{runningRecent}</p>
                                <p className="mt-1 text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                                    Running in recent feed
                                </p>
                                <p className="mt-2 text-xs text-muted-foreground">
                                    Based on {executions.length} recent execution records.
                                </p>
                            </div>
                        </section>
                    </div>
                </div>

                <aside className="space-y-4 lg:col-span-4">
                    <div className="flex items-center justify-between px-2">
                        <h2 className="text-xs font-bold uppercase tracking-[0.16em] text-muted-foreground">
                            Recent executions
                        </h2>
                        <Activity className="size-4 text-primary" aria-hidden="true" />
                    </div>

                    <div className="flex h-[min(680px,calc(100dvh-15rem))] min-h-[420px] flex-col overflow-hidden rounded-xl border border-border bg-card shadow-sm">
                        <ExecutionFeed
                            executions={executions}
                            onClick={getExecutionLogs}
                            logs={Object.entries(logs || {}).length > 0}
                            currentExecId={currentExecId}
                            loading={loading}
                        />

                        <AnimatePresence>
                            {Object.entries(logs || {}).length > 0 && (
                                <motion.div
                                    initial={{ height: 0 }}
                                    animate={{ height: '50%' }}
                                    exit={{ height: 0 }}
                                    className="border-t border-border bg-background/70 backdrop-blur-md"
                                >
                                    <ScrollArea className="h-full p-4">
                                        <LogTimeline logs={logs} title="Process Verbose" />
                                    </ScrollArea>
                                </motion.div>
                            )}
                        </AnimatePresence>
                    </div>
                </aside>
            </div>
        </motion.div>
    );
}

function DistributionBar({ label, value, color }: { label: string; value: number; color: string }) {
    return (
        <div className="space-y-2">
            <div className="flex justify-between text-xs font-medium">
                <span className="text-muted-foreground">{label}</span>
                <span className="tabular-nums text-foreground">{value}%</span>
            </div>
            <div
                className="h-2 w-full overflow-hidden rounded-full bg-muted"
                role="progressbar"
                aria-label={`${label} share`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={value}
            >
                <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${value}%` }}
                    className={`h-full ${color}`}
                />
            </div>
        </div>
    );
}
