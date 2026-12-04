'use client';

import React, { memo } from 'react';
import { motion } from 'motion/react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { FieldWrapper } from '../FieldWrapper';
import { SelectFieldSchema } from "@neuron/shared";
import { getValueAtPath } from "@/lib/config/path";
import { cn } from "@/lib/utils";

export function SelectField({
                                field,
                                values,
                                onChange,
                            }: {
    field: SelectFieldSchema;
    values: Record<string, unknown>;
    onChange: (path: string, value: string) => void;
}) {
    const value = getValueAtPath(values, field.path, field.defaultValue);

    return (
        <FieldWrapper
            label={field.label}
            description={field.description}
            required={field.required}
        >
            <div className="group relative">
                <Select
                    value={value ? String(value) : undefined}
                    onValueChange={(val) => onChange(field.path, val)}
                    disabled={field.disabled}
                >
                    <SelectTrigger
                        className={cn(
                            "relative h-10 w-full rounded-lg border bg-background pl-3.5 pr-3 text-[13px] font-medium transition-all",
                            "border-border text-foreground placeholder:text-muted-foreground",
                            "hover:bg-background hover:border-border",
                            "focus-visible:ring-0 focus-visible:ring-offset-0",
                            "data-[state=open]:border-border data-[state=open]:bg-background data-[state=open]:shadow-md",
                            "disabled:opacity-30"
                        )}
                    >
                        <div className="flex items-center gap-2.5 overflow-hidden">
                            <SelectValue 
                                placeholder={field.placeholder as string || "Select option..."}
                                className="text-muted-foreground"
                            />
                        </div>
                    </SelectTrigger>

                    <SelectContent
                        className="min-w-[200px] overflow-hidden rounded-lg border border-border bg-popover p-1.5 shadow-xl backdrop-blur-xl animate-in fade-in zoom-in-95 duration-200"
                        position="popper"
                        sideOffset={8}
                    >
                        <div className="flex flex-col gap-0.5 p-0.5">
                            {field.options?.map((option) => (
                                <SelectItem
                                    key={option.value}
                                    value={String(option.value)}
                                    className={cn(
                                        "relative flex cursor-pointer items-center rounded-lg py-2.5 pl-3 pr-8 outline-none transition-all",
                                        "text-[11px] font-medium",
                                        "focus:bg-background focus:text-white",
                                        "data-[state=checked]:bg-background data-[state=checked]:text-white"
                                    )}
                                >
                                    <div className="flex flex-col gap-0.5 mr-2">
                                        <span className="leading-none tracking-tight">
                                            {option.label}
                                        </span>
                                        {option.description && (
                                            <span className="text-[10px] text-muted-foreground line-clamp-1">
                                                {option.description}
                                            </span>
                                        )}
                                    </div>

                                    <ChevronRight 
                                        size={12} 
                                        className="absolute right-2 text-muted-foreground ml-auto data-[state=checked]:text-white transition-colors" 
                                    />
                                </SelectItem>
                            ))}
                        </div>
                    </SelectContent>
                </Select>

                {/* Ambient glow effect on focus */}
                <div className="absolute inset-0 -z-10 rounded-lg bg-background opacity-0 blur-xl transition-all group-hover:opacity-5 group-focus-within:opacity-10" />
            </div>
        </FieldWrapper>
    );
}