import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { Execution } from '@/types';

export function ExecutionChart({ data }: { data: Execution[] }) {
  const chartData = data.map((d) => ({
    name: new Date(d.startedAt).toLocaleDateString(),
    value: 1,
  }));

  return (
    <div className="transition-200 h-[300px] rounded-2xl border border-border bg-muted/50 p-4 hover:bg-muted/70">
      <p className="mb-4 text-sm text-muted-foreground">Execution Activity</p>

      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={chartData}>
          <XAxis dataKey="name" stroke="var(--muted-foreground)" />
          <YAxis stroke="var(--muted-foreground)" />
          <Tooltip contentStyle={{ backgroundColor: "var(--popover)", border: "1px solid var(--border)", borderRadius: "0.75rem", color: "var(--popover-foreground)" }} />
          <Line
            type="monotone"
            dataKey="value"
            stroke="var(--signal)"
            strokeWidth={2}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
