'use client';

import React, { useState, useMemo, useRef } from 'react';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { cn, getValueAtPath } from '@/lib/utils';
import { Settings, Sparkles, ChevronRight, RotateCcw, PanelLeftClose } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { ConfigFieldRenderer } from "../ConfigFieldRenderer";
import { ConfigField, NodeConfigSection } from "@neuron/shared";

// Config fields may carry an optional icon at runtime even though the shared
// schema does not declare it.
type IconField = ConfigField & { icon?: LucideIcon };

interface DialogSectionProps {
    section: NodeConfigSection;
    values: Record<string, unknown>;
    onChange: (path: string, value: unknown) => void;
    defaultValues?: Record<string, unknown>;
}

export function DialogSectionRenderer({ section, values, onChange, defaultValues }: DialogSectionProps) {
    const [open, setOpen] = useState(false);
    const [activeTab, setActiveTab] = useState<string>(section.fields[0]?.id || 'general');
    const [isSidebarExpanded, setIsSidebarExpanded] = useState(false);
    const valuesAtOpenRef = useRef<Record<string, unknown> | null>(null);

    const categories = useMemo(() => {
        return section.fields.map((field) => {
            const f = field as IconField;
            return {
                id: f.id || f.path,
                label: f.label || 'General',
                icon: f.icon || Settings
            };
        });
    }, [section.fields]);

    const activeField = useMemo(() => {
        return section.fields.find((f) => (f.id || f.path) === activeTab);
    }, [section.fields, activeTab]);

    const getDefaultValue = (field: ConfigField) => (
        defaultValues ? getValueAtPath(defaultValues, field.path) : field.defaultValue
    );

    const isDirty = useMemo(() => section.fields.some((field) => {
        const defaultValue = defaultValues
            ? getValueAtPath(defaultValues, field.path)
            : field.defaultValue;
        if (defaultValue === undefined) return false;
        return JSON.stringify(getValueAtPath(values, field.path)) !== JSON.stringify(defaultValue);
    }), [section.fields, values, defaultValues]);

    const handleReset = () => {
        section.fields.forEach((field) => {
            const defaultValue = getDefaultValue(field);
            if (defaultValue !== undefined) onChange(field.path, defaultValue);
        });
    };

    const handleOpenChange = (nextOpen: boolean) => {
        if (nextOpen) {
            valuesAtOpenRef.current = values;
        }
        setOpen(nextOpen);
    };

    const handleDiscard = () => {
        const snapshot = valuesAtOpenRef.current;
        if (snapshot) {
            section.fields.forEach((field) => {
                onChange(field.path, getValueAtPath(snapshot, field.path));
            });
        }
        setOpen(false);
    };

    return (
        <Dialog open={open} onOpenChange={handleOpenChange}>
            <DialogTrigger asChild>
                <button
                    type="button"
                    className={cn(
                        "relative flex items-center justify-between w-full rounded-2xl border border-border bg-card/70 backdrop-blur-sm p-4",
                        "transition-all duration-300 hover:border-ring/40 hover:bg-accent/40 active:scale-[0.98]",
                        "group",
                        open && "border-ring/40 bg-accent/40"
                    )}
                >
                    <div className="flex items-center gap-3">
                        <div className={cn(
                            "flex items-center justify-center w-7 h-7 rounded-lg bg-muted border border-border transition-all duration-300",
                            "text-muted-foreground group-hover:text-foreground",
                            isDirty && "border-warning/40 text-warning"
                        )}>
                            <Settings size={13} strokeWidth={1.5} />
                        </div>
                        <div className="flex flex-col items-start text-left">
                            <div className="flex items-center gap-2">
                                <h3 className="text-[11px] font-semibold tracking-wide text-foreground">
                                    {section.title}
                                </h3>
                                {isDirty && <div className="w-1 h-1 rounded-full bg-warning animate-pulse" />}
                            </div>
                            {section.description && (
                                <p className="text-[10px] text-muted-foreground mt-0.5 line-clamp-1">{section.description}</p>
                            )}
                        </div>
                    </div>
                    <div className="flex items-center gap-2">
                        <span className="text-[10px] text-muted-foreground group-hover:text-muted-foreground font-medium">
                            {isDirty ? 'Unsaved' : 'Configure'}
                        </span>
                        <ChevronRight size={12} className="text-neutral-600 group-hover:text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                    </div>
                </button>
            </DialogTrigger>

            <DialogContent
                className={cn(
                    "h-[83dvh] w-[88dvw] max-w-[850px] no-scrollbar rounded-2xl border border-border bg-popover backdrop-blur-2xl",
                    "p-0 overflow-hidden shadow-2xl flex flex-col",
                    "focus:outline-none"
                )}
            >
                <div className="absolute inset-0 pointer-events-none">
                    <div className="absolute inset-0 bg-gradient-to-br from-white/[0.03] via-transparent to-background/50" />
                </div>

                <DialogHeader className="relative px-6 py-4 border-b border-border flex-row items-center justify-between space-y-0 h-[60px] shrink-0">
                    <div className="flex items-center gap-3">
                        <div className="flex items-center justify-center w-7 h-7 rounded-lg bg-muted border border-border text-foreground shadow-[0_0_12px_-4px_rgba(255,255,255,0.15)]">
                            <Sparkles size={13} strokeWidth={1.5} />
                        </div>
                        <div>
                            <DialogTitle className="text-[11px] font-semibold tracking-wide text-foreground">
                                {section.title}
                            </DialogTitle>
                        </div>
                    </div>
                </DialogHeader>

                <div className="flex flex-1 overflow-hidden h-full no-scrollbar">
                    {/* Collapsible Sidebar */}
                    <aside
                        onMouseEnter={() => setIsSidebarExpanded(true)}
                        onMouseLeave={() => setIsSidebarExpanded(false)}
                        className={cn(
                            "border-r border-border bg-muted/20 p-3 flex flex-col gap-1 transition-all duration-500 ease-in-out no-scrollbar shrink-0 z-20",
                            isSidebarExpanded ? "w-48" : "w-[60px]"
                        )}
                    >
                        <div className="flex items-center justify-center h-6 mb-2">
                            <p className={cn(
                                "text-[9px] font-bold text-muted-foreground uppercase tracking-[0.15em] transition-opacity duration-300 whitespace-nowrap",
                                isSidebarExpanded ? "opacity-100" : "opacity-0"
                            )}>
                                Categories
                            </p>
                        </div>

                        {categories.map((cat) => (
                            <button
                                key={cat.id}
                                onClick={() => setActiveTab(cat.id)}
                                className={cn(
                                    "flex items-center rounded-lg text-[11px] font-medium transition-all group overflow-hidden h-9 shrink-0",
                                    activeTab === cat.id
                                        ? "bg-accent text-white border border-white/[0.07] shadow-sm"
                                        : "text-muted-foreground hover:text-neutral-300 hover:bg-card/70 border border-transparent",
                                    isSidebarExpanded ? "px-3 gap-2.5" : "px-0 justify-center"
                                )}
                            >
                                <cat.icon size={12} className={cn(
                                    "shrink-0",
                                    activeTab === cat.id ? "text-white" : "text-muted-foreground group-hover:text-neutral-500"
                                )} />
                                {isSidebarExpanded && (
                                    <span className="truncate animate-in fade-in slide-in-from-left-1 duration-300 whitespace-nowrap">
                                        {cat.label}
                                    </span>
                                )}
                            </button>
                        ))}
                    </aside>

                    <main className="flex-1 overflow-y-auto no-scrollbar p-8 relative">
                        <div className="max-w-xl mx-auto flex flex-col gap-8 no-scrollbar">
                            <div className="animate-in fade-in slide-in-from-bottom-2 duration-300">
                                {activeField && (
                                    <ConfigFieldRenderer
                                        field={activeField}
                                        values={values}
                                        onChange={onChange}
                                    />
                                )}
                            </div>
                        </div>
                    </main>
                </div>

                <footer className="relative flex items-center justify-between px-6 py-4 border-t border-border bg-muted/30 h-[68px] shrink-0">
                    <div className="flex items-center gap-4">
                        <button
                            onClick={handleReset}
                            disabled={!isDirty}
                            className="flex items-center gap-2 text-[10px] font-bold text-muted-foreground hover:text-warning disabled:opacity-0 transition-all uppercase tracking-widest"
                        >
                            <RotateCcw size={10} />
                            Reset Defaults
                        </button>
                    </div>

                    <div className="flex items-center gap-3">
                        <Button
                            variant="ghost"
                            className="h-8 text-[11px] text-muted-foreground hover:text-foreground hover:bg-accent px-4"
                            onClick={handleDiscard}
                        >
                            Discard
                        </Button>
                        <Button
                            className="h-8 rounded-lg bg-primary px-5 text-primary-foreground hover:bg-primary/90 transition-all active:scale-[0.97] shadow-sm"
                            onClick={() => setOpen(false)}
                        >
                            <span className="text-[11px] font-bold uppercase tracking-tight">Apply Changes</span>
                        </Button>
                    </div>
                </footer>
            </DialogContent>
        </Dialog>
    );
}