'use client';

import React, { useState } from 'react';
import {
    MoreHorizontal,
    Trash2, Key,
    Check, Copy, ExternalLink,
} from 'lucide-react';
import { AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { Badge } from '@/components/ui/badge';
import { cn, getBackendEndpoint } from '@/lib/utils';
import type {DeployedWorkflowV1 as DeployedWorkflow} from "@neuron/shared/client";

/**
 * Renders a single deployment record in the History tab.
 */
export function DeploymentHistoryItem({ deployment, onDelete }: { deployment: DeployedWorkflow, onDelete: (id: string) => void }) {
    const [copied, setCopied] = useState(false);
    const endpoint = `${getBackendEndpoint()}/execute/workflow/${deployment?.id}`;

    const copyUrl = () => {
        navigator.clipboard.writeText(endpoint);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    return (
        <AccordionItem value={deployment?.id} className="border-white/[0.05] bg-white/[0.02] rounded-xl px-4 mb-2.5">
            <div className="flex items-center justify-between w-full py-4">
                <div className="flex items-center gap-4 flex-1">
                    <div className={cn(
                        "w-2 h-2 rounded-full animate-pulse",
                        deployment?.isActive ? "bg-eme¶»§q«^