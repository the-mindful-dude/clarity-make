'use client';

import React from 'react';
import { Plus, Trash2, ListFilter, Layers } from "lucide-react";
import { ArrayFieldSchema, generateId } from "@neuron/shared";
import { getValueAtPath } from "@/lib/config/path";
import { ConfigFieldRenderer } from "../ConfigFieldRenderer";
import { cn } from "@/lib/utils";

interface ArrayItem {
    _id?: string;
    [key: string]: unknown;
}

export function ArrayField({ field, values, onChange }: {
    field: ArrayFieldSchema;
    values: Record<string, unknown>;
    onChange: (path: string, value: unknown) => void
}) {
    const rawItems = getValueAtPath<unknown>(values, field.path, []);
    const items = Array.isArray(rawItems) ? rawItems as ArrayItem[] : [];

    const addItem = (e: React.MouseEvent) => {
        e.preventDefault();
        const itemId = generateId();
        const defaults = field.defaultItem && typeof field.defaultItem === 'object'
            ? field.defaultItem as Record<string, unknown>
            : {};
        const newItem = {
            ...defaults,
            ...(Object.prototype.hasOwnProperty.call(defaults, 'id') ? { id: itemId } : {}),
            _id: itemId,
        };
        onChange(field.path, [...items, newItem]);
    };

    const removeItem = (index: number) => {
        const newItems = [...items];
        newItems.splice(index, 1);
        onChange(field.path, newItems);
    };

    return (
        <div className="flex flex-col w-full">
            {/* Header Section */}
            <div className="flex items-center justify-between px-0.5 pb-3">
                <div className="flex items-center gap-2.5">
                    <div className="flex size-5 items-center justify-center rounded-md border border-border bg-muted text-muted-foreground">
                        <Layers size={10} strokeWidth={2} />
                    </div>
                    <span className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
                        {field.label}
                    </span>
                    <span className="flex h-5 min-w-[20px] items-center justify-center rounded-full border border-border bg-muted px-1.5 font-mono text-[10px] text-muted-foreground">
                        {items.length}
                    </span>
                </div>

                <button
                    type="button"
                    onClick={addItem}
                    className="flex min-h-8 items-center gap-1.5 rounded-lg px-2 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                    <Plus size={11} className="text-muted-foreground group-hover:text-foreground transition-colors" />
                    <span>Add Item</span>
                </button>
            </div>

            {/* Items List */}
            <div className="flex flex-col gap-2">
                {items.map((item, index) => (
                    <div
                        key={item._id || `${field.path}-${index}`}
                        className="group relative"
                    >
                        {/* Glass card container */}
                        <div className="relative rounded-xl border border-border bg-card/60 p-4 transition-colors duration-200 hover:border-foreground/20 hover:bg-muted/40">
                            {/* Subtle inner gradient surface */}
                            <div className="absolute inset-0 bg-gradient-to-br from-white/[0.01] via-transparent to-transparent pointer-events-none rounded-xl" />

                            <div className="flex items-center justify-between relative z-10 mb-3">
                                <div className="flex items-center gap-2">
                                    <span className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
                                        {field.itemLabel || `Item ${index + 1}`}
                                    </span>
                                    <span className="font-mono text-[10px] text-muted-foreground">
                                        #{index + 1}
                                    </span>
                                </div>

                                <button
                                    type="button"
                                    onClick={() => removeItem(index)}
                                    className={cn(
                                        "flex items-center justify-center p-1.5 rounded-lg transition-all",
                                        "text-muted-foreground hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                        "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
                                    )}
                                >
                                    <Trash2 size={11} />
                                </button>
                            </div>

                            <div className="grid grid-cols-1 gap-3 relative z-10">
                                {field.fields.map((subField) => (
                                    <ConfigFieldRenderer
                                        key={subField.path}
                                        field={{
                                            ...subField,
                                            // Ensure path uses index for data binding
                                            path: subField.path.startsWith(`${field.path}.${index}.`)
                                                ? subField.path
                                                : `${field.path}.${index}.${subField.path}`
                                        }}
                                        values={values}
                                        visibilityValues={{ ...values, ...item }}
                                        onChange={onChange}
                                    />
                                ))}
                            </div>
                        </div>
                    </div>
                ))}

                {/* Empty State / Large Add Button */}
                {items.length === 0 && (
                    <button
                        type="button"
                        aria-label={`Add first ${field.itemLabel || field.label || 'item'}`}
                        onClick={addItem}
                        className={cn(
                            "flex flex-col items-center justify-center rounded-xl border border-dashed py-8 transition-all group",
                            "border-border hover:border-foreground/30 hover:bg-muted/40"
                        )}
                    >
                        <ListFilter size={18} className="mb-2 text-muted-foreground transition-colors group-hover:text-foreground" />
                        <p className="text-xs font-medium text-muted-foreground">
                            No items. Click to add.
                        </p>
                    </button>
                )}
            </div>
        </div>
    );
}