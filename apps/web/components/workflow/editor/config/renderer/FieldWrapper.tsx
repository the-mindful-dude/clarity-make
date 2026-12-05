'use client';

import React from 'react';
import {
    Tooltip,
    TooltipContent,
    TooltipTrigger
} from "@/components/ui/tooltip";
import { Info } from "lucide-react";
import { cn } from "@/lib/utils";

interface FieldWrapperProps {
    label?: React.ReactNode;
    description?: React.ReactNode;
    required?: boolean;
    children?: React.ReactNode;
    className?: string;
}

export function FieldWrapper({ label, description, required, children, className }: FieldWrapperProps) {
    return (
        <div className={cn("flex flex-col gap-2 w-full group", className)}>
                {label && (
                    <div className="flex items-center justify-between px-0.5">
                        <div className="flex items-center gap-1.5">
                            <label className="text-[11px] font-semibold tracking-tight text-muted-foreground group-hover:text-foreground transition-colors">
                                {label}
                            </label>

                            {required && (
                                <span className="text-[7px] font-bold text-destructive/70 animate-pulse">
                                    ●
                                </span>
                            )}

                            {/* Description Tooltip */}
                            {description && (
                                <Tooltip>
                                    <TooltipTrigger asChild>
                                        <button
                                            type="button"
                                            className="p-0.5 rounded-full text-muted-foreground hover:text-foreground hover:bg-accent transition-all"
                                        >
                                            <Info size={10} strokeWidth={2.5} />
                                        </button>
                                    </TooltipTrigger>
                                    <TooltipContent
                                        side="right"
                                        align="center"
                                        className={cn(
                                            "max-w-[240px] rounded-lg border border-border px-3 py-2",
                                            "bg-popover text-popover-foreground shadow-xl backdrop-blur-xl",
                                            "text-xs leading-relaxed text-muted-foreground font-medium",
                                            "animate-in fade-in zoom-in-95 duration-200"
                                        )}
                                    >
                                        <div className="relative z-10">
                                            {description}
                                        </div>
                                        {/* Subtle background glow inside tooltip */}
                                        <div className="pointer-events-none absolute inset-0 rounded-lg bg-gradient-to-br from-foreground/[0.025] to-transparent" />
                                    </TooltipContent>
                                </Tooltip>
                            )}
                        </div>
                    </div>
                )}

                <div className="w-full relative">
                    {children}
                </div>
        </div>
    );
}