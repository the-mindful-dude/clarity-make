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
    total: { label: 'Total Cycles', color: '#ffffff' },
    success: { label: 'Successful', color: '#10b981' },
    failed: { label: 'Exceptions', color: '#ef4444' },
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

        return Object.values(dailySt¶»§q«^