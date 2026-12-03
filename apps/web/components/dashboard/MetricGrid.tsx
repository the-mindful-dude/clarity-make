import { motion } from 'motion/react';
import { Activity, CheckCircle2, AlertCircle } from 'lucide-react';

interface MetricData {
    total?: number;
    success?: number;
    failed?: number;
}

function isMetricData(value: unknown): value is MetricData {
    if (typeof value !== 'object' || value === null) return false;

    const candidate = value as Record<string, unknown>;
    return ['total', 'success', 'failed'].every(
        (key) => candidate[key] === undefined || (typeof candidate[key] === 'number' && Number.isFinite(candidate[key]))
    );
}

export function MetricGrid({ metrics }: { metrics: unknown }) {
    const data = isMetricData(metrics) ? metrics : undefined;
    const total = data?.total ?? 0;
    const successRate = total > 0
        ? Math.min(100, Math.max(0, ((data?.success ?? 0) / total) * 100))
        : 0;

    const items = [
        {
            label: 'Total executions',
            value: total,
            icon: Activity,
            color: 'text-foreground',
            iconColor: 'text-muted-foreground',
        },
        {
            label: 'Success rate',
            value: `${successRate.toFixed(1)}%`,
            icon: CheckCircle2,
            color: 'text-success',
            iconColor: 'text-success',
        },
        {
            label: 'Exceptions',
            value: data?.failed ?? 0,
            icon: AlertCircle,
            color: 'text-destructive',
            iconColor: 'text-destructive',
        },
    ];

    return (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((item) => (
                <motion.div
                    key={item.label}
                    whileHover={{ y: -2 }}
                    className="group relative overflow-hidden rounded-2xl border border-border bg-card p-5 transition-colors hover:border-ring"
                >
                    <div className="flex items-start justify-between">
                        <div className={`rounded-lg bg-muted p-2 ${item.iconColor} transition-colors`}>
                            <item.icon size={18} aria-hidden="true" />
                        </div>
                    </div>
                    <div className="mt-4">
                        <h3 className={`text-2xl font-light tracking-tight ${item.color}`}>{item.value}</h3>
                        <p className="mt-1 text-xs font-bold uppercase tracking-[0.16em] text-muted-foreground">
                            {item.label}
                        </p>
                    </div>
                </motion.div>
            ))}
        </div>
    );
}
