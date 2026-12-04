'use client';

import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { ChevronRight, Settings, Zap } from 'lucide-react';
import { cn } from "@/lib/utils";
import { getLayoutClass } from "./Layout";
import { ConfigFieldRenderer } from "./ConfigFieldRenderer";
import { DialogSectionRenderer } from "./sections/DialogSectionRenderer";
import { NodeConfigSection } from "@neuron/shared";

interface ConfigSectionProps {
    section: NodeConfigSection;
    values: Record<string, unknown>;
    onChange: (path: string, value: unknown) => void;
}

export function ConfigSectionRenderer({ section, values, onChange }: ConfigSectionProps) {
    const [isCollapsed, setIsCollapsed] = useState(section.defaultCollapsed ?? false);
    const isCollapsible = section.collapsible !== false;

    // Icon selection stays as data so the imported icon components remain
    // stable references instead of being created during render.
    const sectionId = section.id?.toLowerCase() || '';
    const usesExecutionIcon =
        !(sectionId.includes('meta') || sectionId.includes('general')) &&
        (sectionId.includes('execution') || sectionId.includes('performance'));

    return (
       <>
           {section.layout === "dialog" ? (
               <DialogSectionRenderer
                   section={section}
                   values={values}
                   onChange={onChange}
               />
               ) : (
               <div className="relative flex flex-col w-full">
                   {/* Glass container */}
                   <div className={cn(
                       "relative rounded-2xl border border-border bg-card/70 backdrop-blur-sm transition-all duration-300",
                       "hover:border-ring/40 hover:bg-accent/40"
                   )}>
                       {/* Subtle inner glow */}
                       <div className="absolute inset-0 bg-gradient-to-br from-foreground/[0.025] via-transparent to-background/30 pointer-events-none" />

                       {/* Header */}
                       <button
                           onClick={() => isCollapsible && setIsCollapsed(!isCollapsed)}
                           className={cn(
                               "relative flex items-center gap-3 w-full p-4 transition-all",
                               !isCollapsible && "pointer-events-none"
                           )}
                       >
                           {/* Icon badge */}
                           <div className={cn(
                               "flex items-center justify-center w-7 h-7 rounded-lg bg-muted border border-border transition-all duration-300",
                               isCollapsed ? "text-muted-foreground" : "text-foreground shadow-sm"
                           )}>
                                {usesExecutionIcon
                                    ? <Zap size={13} strokeWidth={1.5} />
                                    : <Settings size={13} strokeWidth={1.5} />}
                           </div>

                           {/* Title and description */}
                           <div className="flex flex-col items-start text-left flex-1">
                               <div className="flex items-center gap-2">
                                   <h3 className="text-[11px] font-semibold tracking-wide text-foreground">
                                       {section.title}
                                   </h3>
                                    {section.fields?.some((field) => field.required) && (
                                       <span className="text-[8px] font-bold text-destructive/70">REQUIRED</span>
                                   )}
                               </div>
                               {section.description && !isCollapsed && (
                                   <p className="text-[10px] text-muted-foreground mt-0.5 line-clamp-1">{section.description}</p>
                               )}
                           </div>

                           {/* Collapse indicator */}
                           {isCollapsible && (
                               <motion.div
                                   animate={{ rotate: isCollapsed ? 0 : 90 }}
                                   transition={{ duration: 0.2 }}
                                   className="flex items-center justify-center"
                               >
                                   <ChevronRight size={14} className="text-neutral-600" />
                               </motion.div>
                           )}

                           {/* Divider line */}
                           <div className="absolute bottom-0 left-4 right-4 h-px bg-border" />
                       </button>

                       {/* Content */}
                       <AnimatePresence>
                           {!isCollapsed && (
                               <motion.div
                                   initial={{ opacity: 0, height: 0 }}
                                   animate={{ opacity: 1, height: "auto" }}
                                   exit={{ opacity: 0, height: 0 }}
                                   transition={{ duration: 0.2 }}
                                   className="relative px-4 pb-5"
                               >
                                   <div className={cn(
                                       "grid gap-y-4",
                                       section.layout === "grid" && "grid-cols-2 gap-x-3",
                                       section.layout === "row" && "flex flex-row flex-wrap gap-3",
                                       section.layout === "column" || !section.layout && "flex flex-col gap-4"
                                   )}>
                                        {section.fields.map((field, idx) => (
                                           <motion.div
                                               key={`${field.id}-${idx}-${field.path || idx}`}
                                               initial={{ opacity: 0, x: -4 }}
                                               animate={{ opacity: 1, x: 0 }}
                                               transition={{ delay: idx * 0.02 }}
                                               className="w-full"
                                           >
                                               <ConfigFieldRenderer
                                                   field={field}
                                                   values={values}
                                                   onChange={onChange}
                                               />
                                           </motion.div>
                                       ))}
                                   </div>
                               </motion.div>
                           )}
                       </AnimatePresence>
                   </div>
               </div>
           )}
       </>
    );
}