'use client';

import { Area, AreaChart, CartesianGrid, XAxis, ResponsiveContainer } from 'recharts';
import {
    ChartConfig,
    ChartContainer,
    ChartTooltip,
    ChartTooltipContent,
} from '@/components/ui/chart';
import type { ExecutionV1 as Execution } from '@neuron/shared/client';
import { useMemo } from 'react';
import { format } from 'date-fns';
import { ScrollArea, ScrollBar } from '@/components/ui/scroll-area';

const chartConfig = {
    total: { label: 'Total Cycles', color: 'var(--foreground)' },
    success: { label: 'Successful', color: 'var(--success)' },
    failed: { label: 'Exceptions', color: 'var(--destructive)' },
} satisfies ChartConfig;

export function DashboardChart({ data }: { data: Execution[] }) {
    const chartData = useMemo(() => {
        const dailyStats: Record<string, { date: string; total: number; success: number; failed: number }> = {};

        const sortedData = [...data].sort(
            (a, b) => new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime()
        );

        sortedData.forEach((d) => {
            const dateKey = format(new Date(d.startedAt), 'MMM d');
            if (!dailyStats[dateKey]) {
                dailyStats[dateKey] = { date: dateKey, total: 0, success: 0, failed: 0 };
            }
            dailyStats[dateKey].total += 1;
            if (d.status === 'success') dailyStats[dateKey].success += 1;
            else if (d.status === 'failed') dailyStats[dateKey].failed += 1;
        });

        return Object.values(dailyStats);
    }, [data]);

    /** * Calculate dynamic width:
     * Each date "column" gets 80px of space to ensure labels never overlap.
     */
    const dynamicWidth = useMemo(() => {
        const minWidth = 480; // Keep the chart legible on narrow viewports
        const calculatedWidth = chartData.length * 72;
        return Math.max(480, calculatedWidth);
    }, [chartData]);

    return (
        <div className="flex w-full flex-col overflow-hidden rounded-3xl border border-border bg-card transition-colors duration-500 hover:border-ring">
            <div className="flex flex-col md:flex-row md:items-center justify-between p-6 pb-2 gap-4">
                <div>
                    <h3 className="text-xs font-bold tracking-[0.2em] text-muted-foreground uppercase">
                        Engine Throughput
                    </h3>
                    <p className="mt-1 text-sm text-muted-foreground font-light">
                        Timeline of process resolution and error frequency.
                    </p>
                </div>

                <div className="flex items-center gap-6">
                    <LegendItem color="bg-foreground" label="Total" />
                    <LegendItem color="bg-success" label="Success" />
                    <LegendItem color="bg-destructive" label="Failed" />
                </div>
            </div>

            {/* Scrollable Container */}
            <ScrollArea className="w-full whitespace-nowrap">
                <div style={{ width: `${dynamicWidth}px` }} className="h-[320px] pr-3" role="img" aria-label="Daily workflow execution totals, successes, and failures.">
                    <ChartContainer config={chartConfig} className="h-full w-full">
                        <AreaChart
                            data={chartData}
                            margin={{ left: 20, right: 20, top: 40, bottom: 20 }}
                        >
                            <defs>
                                <linearGradient id="fillTotal" x1="0" y1="0" x2="0" y2="1">
                                    <stop offset="5%" stopColor="var(--foreground)" stopOpacity={0.05} />
                                    <stop offset="95%" stopColor="var(--foreground)" stopOpacity={0} />
                                </linearGradient>
                            </defs>

                            <CartesianGrid
                                vertical={false}
                                strokeDasharray="3 3"
                                stroke="var(--border)"
                            />

                            <XAxis
                                dataKey="date"
                                tickLine={false}
                                axisLine={false}
                                tickMargin={16}
                                stroke="var(--muted-foreground)"
                                fontSize={10}
                                fontWeight={500}
                                interval={0}
                            />

                            <ChartTooltip
                                cursor={{ stroke: 'var(--ring)', strokeWidth: 1 }}
                                content={
                                    <ChartTooltipContent
                                        indicator="dot"
                                        className="border-border bg-popover/95 text-popover-foreground backdrop-blur-xl"
                                    />
                                }
                            />

                            <Area
                                dataKey="total"
                                type="monotone"
                                fill="url(#fillTotal)"
                                stroke="var(--foreground)"
                                strokeWidth={1.5}
                                dot={{ r: 2, fill: 'var(--background)', stroke: 'var(--foreground)', strokeWidth: 1 }}
                                activeDot={{ r: 4, strokeWidth: 0 }}
                            />

                            <Area
                                dataKey="success"
                                type="monotone"
                                fill="transparent"
                                stroke="var(--success)"
                                strokeWidth={1.5}
                                dot={false}
                            />

                            <Area
                                dataKey="failed"
                                type="monotone"
                                fill="transparent"
                                stroke="var(--destructive)"
                                strokeWidth={1.5}
                                dot={false}
                            />
                        </AreaChart>
                    </ChartContainer>
                </div>
                <ScrollBar orientation="horizontal" className="bg-border" />
            </ScrollArea>
                <table className="sr-only">
                    <caption>Daily workflow execution counts</caption>
                    <thead><tr><th scope="col">Date</th><th scope="col">Total</th><th scope="col">Successful</th><th scope="col">Failed</th></tr></thead>
                    <tbody>
                        {chartData.map((row) => (
                            <tr key={row.date}>
                                <th scope="row">{row.date}</th>
                                <td>{row.total}</td><td>{row.success}</td><td>{row.failed}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
        </div>
    );
}

function LegendItem({ color, label }: { color: string; label: string }) {
    return (
        <div className="flex items-center gap-2">
            <div className={`h-1 w-1 rounded-full ${color}`} />
            <span className="text-xs font-bold tracking-widest text-muted-foreground uppercase">
        {label}
      </span>
        </div>
    );
}