'use client';

import React, { useMemo } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  ShieldCheck,
  Activity,
  Zap,
} from 'lucide-react';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import { useValidation } from '@/hooks/useValidation';
import { cn } from '@/lib/utils';

export default function WorkflowInspector() {
  const { errors, isValid, isNodeValid } = useValidation();

  const nodeIdsWithErrors = useMemo(() => Object.keys(errors), [errors]);

    return (
        <div className="flex flex-col h-full w-full bg-transparent">
            <div className="space-y-6 p-4">
                {/* High-Level Status Summary */}
                <div
                    className={cn(
                        'relative overflow-hidden rounded-2xl border p-4 transition-all duration-500',
                        isValid
                            ? 'border-success/20 bg-muted/40'
                            : 'border-warning/20 bg-muted/40'
                    )}
                >
                    <div
                        className={cn(
                            'absolute -top-10 -right-10 h-24 w-24 rounded-full opacity-10 blur-[50px]',
                            isValid ? 'bg-emerald-500' : 'bg-amber-500'
                        )}
                    />

                    <div className="relative z-10 flex items-center gap-4">
                        <div
                            className={cn(
                                'flex h-10 w-10 items-center justify-center rounded-xl border',
                                isValid
                                    ? 'border-success/20 bg-success/10 text-success'
                                    : 'border-warning/20 bg-warning/10 text-warning'
                            )}
                        >
                            {isValid ? <ShieldCheck size={20} /> : <Zap size={20} />}
                        </div>
                        <div className="flex-1">
                            <h4 className="text-[13px] font-semibold tracking-tight text-foreground">
                                {isValid ? 'Graph Verified' : 'Logic Anomalies'}
                            </h4>
                            <p className="text-[11px] leading-relaxed font-medium text-muted-foreground">
                                {isValid
                                    ? 'All neural pathways optimized.'
                                    : `${nodeIdsWithErrors.length} nodes require adjustment.`}
                            </p>
                        </div>
                    </div>
                </div>

                {/* Detailed Diagnostics List */}
                <div className="space-y-3">
                    <div className="flex items-center justify-between px-1">
                        <p className="text-[10px] font-bold tracking-[0.2em] text-muted-foreground uppercase">
                            Neural Diagnostics
                        </p>
                    </div>

                    {nodeIdsWithErrors.length === 0 ? (
                        <div className="flex flex-col items-center justify-center py-12 text-center border border-dashed border-border/60 rounded-2xl">
                            <CheckCircle2 className="h-6 w-6 text-muted-foreground/70 mb-2" />
                            <p className="text-[11px] font-medium text-muted-foreground italic">
                                Logic is sound.
                            </p>
                        </div>
                    ) : (
                        <div className="grid gap-2">
                            {nodeIdsWithErrors.map((nodeId) => {
                                const nodeDiagnostic = errors[nodeId];
                                const hasCritical = !isNodeValid(nodeId);

                                return (
                                    <Collapsible
                                        key={nodeId}
                                        className="group overflow-hidden rounded-xl border border-border/60 bg-muted/30 hover:bg-muted/50"
                                    >
                                        <CollapsibleTrigger className="flex w-full items-center justify-between p-3 text-left">
                                            <div className="flex items-center gap-3">
                                                <div className={cn(
                                                    'h-1.5 w-1.5 rounded-full',
                                                    hasCritical ? 'bg-red-500' : 'bg-amber-400'
                                                )} />
                                                <span className="truncate text-[12px] font-medium text-foreground/80">
                            {nodeDiagnostic?.meta?.label || 'Untitled Node'}
                        </span>
                                            </div>
                                            <ChevronRight className="h-3 w-3 text-muted-foreground transition-transform group-data-[state=open]:rotate-90" />
                                        </CollapsibleTrigger>

                                        <CollapsibleContent className="px-3 pb-3 space-y-2">
                                            {nodeDiagnostic.errors.map((error, idx) => (
                                                <div key={idx} className="flex gap-2 rounded-lg bg-background/70 p-2.5 border border-border/40">
                                                    <AlertCircle className={cn("h-3 w-3 mt-0.5", error.level === 'error' ? "text-red-500" : "text-warning")} />
                                                    <div className="flex-1">
                                                        <p className="text-[11px] text-muted-foreground leading-snug">{error.message}</p>
                                                        <p className="text-[8px] mt-1 uppercase tracking-tighter text-muted-foreground font-bold">{error.field}</p>
                                                    </div>
                                                </div>
                                            ))}
                                        </CollapsibleContent>
                                    </Collapsible>
                                );
                            })}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
