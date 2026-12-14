'use client';

import React from 'react';
import { Box } from 'lucide-react';
import { ObjectFieldSchema } from "@neuron/shared";
import { ConfigFieldRenderer } from "../ConfigFieldRenderer";
import { getValueAtPath } from "@/lib/config/path";
import { getLayoutClass } from "../Layout";
import { cn } from "@/lib/utils";

export function ObjectField({ field, values, onChange }: {
    field: ObjectFieldSchema;
    values: Record<string, unknown>;
    onChange: (path: string, value: unknown) => void
}) {
    const nestedValue = getValueAtPath<unknown>(values, field.path, {});
    const visibilityValues = nestedValue && typeof nestedValue === 'object' && !Array.isArray(nestedValue)
        ? { ...values, ...(nestedValue as Record<string, unknown>) }
        : values;

    return (
        <div className="w-full flex flex-col gap-4">
            {/* Header Section with Divider */}
            {field.label && (
                <div className="flex items-center gap-2.5 pt-1">
                    <div className="flex size-5 items-center justify-center rounded-md border border-border bg-muted text-muted-foreground">
                        <Box size={10} strokeWidth={2} />
                    </div>
                    <span className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
                        {field.label}
                    </span>
                    {/* Horizontal Rail */}
                    <div className="h-px flex-1 bg-border" />
                </div>
            )}

            {/* Container Surface */}
            <div className={cn(
                "relative w-full rounded-xl border border-border bg-card/70 p-4 transition-colors duration-200",
                "hover:border-foreground/20 hover:bg-muted/40"
            )}>
                {/* Visual Depth Layer */}
                <div className="absolute inset-0 bg-gradient-to-br from-white/[0.02] via-transparent to-background/20 pointer-events-none rounded-xl" />

                {/* Dynamic Grid Layout */}
                <div className={cn("relative grid gap-y-3", getLayoutClass(field.layout))}>
                    {field.fields.map((subField, index) => (
                        <ConfigFieldRenderer
                            key={`${subField.path}-${index}`}
                            field={{
                                ...subField,
                                path: subField.path.startsWith(`${field.path}.`)
                                    ? subField.path
                                    : `${field.path}.${subField.path}`,
                            }}
                            values={values}
                            visibilityValues={visibilityValues}
                            onChange={onChange}
                        />
                    ))}
                </div>
            </div>
        </div>
    );
}