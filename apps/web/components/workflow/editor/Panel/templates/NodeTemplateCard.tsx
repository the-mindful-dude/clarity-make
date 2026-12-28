'use client';

import React from 'react';
import { Info, Plus } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { DraggableItem } from "@neuron/ui";
import * as Icons from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { cn } from "@/lib/utils";
import { NodeDefinition } from "@neuron/shared";

const iconMap = Icons as unknown as Record<string, LucideIcon>;

export function NodeTemplateCard({ node, onSelect }: { node: NodeDefinition; onSelect: () => void }) {
    const { template } = node;
    const IconComponent = iconMap[template.icon] || Icons.Layers2;

    return (
        <DraggableItem className="w-full" id={template.key} data={{ template }}>
            <div
                onClick={onSelect}
                role="button"
                tabIndex={0}
                aria-label={`Add ${template.label} component`}
                onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        onSelect();
                    }
                }}
                className={cn(
                    "group relative flex flex-col gap-1.5 p-2.5 cursor-pointer rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    "border border-border bg-card/70",
                    "hover:border-ring/50 hover:bg-accent/70",
                    "transition-all duration-200 active:scale-[0.98]"
                )}
            >
                <div className="flex items-center gap-3">
                    {/* Icon - Smaller and sharper */}
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted border border-border group-hover:bg-accent group-hover:text-accent-foreground transition-all duration-300">
                        <IconComponent size={14} strokeWidth={2} />
                    </div>

                    {/* Content */}
                    <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                            <h4 className="text-[12px] font-semibold text-foreground tracking-tight truncate">
                                {template.label}
                            </h4>
                            <div className="flex items-center gap-1 shrink-0">
                                <Popover>
                                    <PopoverTrigger asChild>
                                        <button
                                            onKeyDown={(event) => event.stopPropagation()}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                e.preventDefault();
                                            }}
                                            aria-label={`About ${template.label}`}
                                            className="rounded-md p-1 text-muted-foreground opacity-0 transition-opacity hover:bg-accent hover:text-foreground focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring group-hover:opacity-100"
                                        >
                                            <Info size={11} />
                                        </button>
                                    </PopoverTrigger>
                                    <PopoverContent
                                        side="right"
                                        sideOffset={10}
                                        className="w-56 rounded-lg border-border bg-popover p-3 text-popover-foreground shadow-xl backdrop-blur-xl"
                                    >
                                        <p className="text-xs text-muted-foreground leading-relaxed">
                                            {template.description || "Specialized automation component."}
                                        </p>
                                    </PopoverContent>
                                </Popover>
                                <Plus size={12} className="text-muted-foreground group-hover:text-foreground transition-colors" />
                            </div>
                        </div>

                        {/* Meta Info - Integrated inside for vertical savings */}
                        <div className="flex items-center gap-2 mt-0.5">
                            <div className={cn(
                                "h-1 w-1 rounded-full",
                                template.category === 'Trigger' ? "bg-warning" : "bg-muted-foreground/40"
                            )} />
                            <span className="text-[8px] font-bold uppercase tracking-[0.1em] text-muted-foreground">
                                {template.category}
                            </span>
                            <span className="text-[8px] font-mono text-muted-foreground ml-auto truncate opacity-0 group-hover:opacity-100 transition-opacity">
                                {node.type}
                            </span>
                        </div>
                    </div>
                </div>
            </div>
        </DraggableItem>
    );
}