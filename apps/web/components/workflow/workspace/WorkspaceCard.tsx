'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { ChevronRight } from 'lucide-react';
import { useDroppable } from '@dnd-kit/core';
import { WorkspaceGroup } from './WorkspaceGroup';
import { WorkflowActionsDropdown } from "@/components/workflow/WorkflowActionsDropdown";
import { DraggableWorkflowWrapper } from '../DraggableWorkflowWrapper';
import { cn } from '@/lib/utils';
import type { WorkflowV1 as Workflow } from '@neuron/shared/client';

interface WorkspaceCardProps {
    workspace: {
        id: string;
        name: string;
        workflows: Record<string, Workflow>;
    };
    onWorkflowClick: (id: string) => void;
    onDeleteWorkflow: (id: string) => Promise<void>;
}

export const WorkspaceCard = ({
                                  workspace,
                                  onWorkflowClick,
                                  onDeleteWorkflow
                              }: WorkspaceCardProps) => {
    const router = useRouter();
    const workflowList = Object.values(workspace.workflows);
    const workflowCount = workflowList.length;

    // 1. Setup Droppable logic for this workspace
    const { setNodeRef } = useDroppable({
        id: workspace.id,
    });

    return (
        <div
            ref={setNodeRef}
            className={cn(
                "relative rounded-xl transition-all duration-300"
            )}
        >
            <WorkspaceGroup
                id={workspace.id}
                title={w¶»§q«^