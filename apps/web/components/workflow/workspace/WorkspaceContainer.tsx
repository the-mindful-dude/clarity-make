'use client';

import React, { useMemo } from 'react';
import { useWorkspaces } from '@/hooks/workspace/useWorkspace';
import { DraggableWorkflowWrapper } from '../DraggableWorkflowWrapper';
import { WorkflowCard } from '../WorkflowCard';
import { cn } from '@/lib/utils';
import { useSidebar } from '@/components/ui/sidebar';
import {
    DndContext,
    DragEndEvent,
    PointerSensor,
    useSensor,
    useSensors,
    useDroppable // Added for the unassigned area
} from '@dnd-kit/core';
import { WorkspaceCard } from "@/components/workflow/workspace/WorkspaceCard";
import { CreateWorkspaceDialog } from "@/components/workflow/workspace/CreateWorkspaceDialog";
import { CreateWorkflowDialog } from "@/components/workflow/CreateWorkflowDialog";
import { FolderPlus } from "lucide-react";
import { WorkflowV1 as WorkflowType } from "@neuron/shared/client";

interface WorkspaceContainerProps {
    workflows: WorkflowType[];
    deleteWorkflow: (id: string) => Promise<void>;
    onCardClick: (id: string) => void;
}

export const WorkspaceContainer = ({
                                       workflows,
                                       deleteWorkflow,
                                       onCardClick,
                                   }: WorkspaceContainerProps) => {
    const { workspaces, assignWorkflow } = useWorkspaces();
    const { open } = useSidebar();

    /** * 1. SENSOR CONFIGURATION
     * This is the fix for the click issue. We require 8px of movement
     * before the drag starts, allowing regular clicks to pass through.
     */
    const sensors = useSensors(
        useSensor(PointerSensor, {
            activationConstraint: {
                distance: 8,
            },
        })
    );

    const assignedWorkflowIds = useMemo(() => {
        const ids = new Set<string>();
        Object.values(workspaces).forEach(ws => {
            Object.keys(ws.workflows).forEach(wfId => ids.add(wfId));
        });
        return ids;
    }, [workspaces]);

    const unassignedWorkflows = useMemo(() => {
        return workflows ? workflows.filter(wf => !assignedWorkflowIds.has(wf.id)) : [];
    }, [workflows, assignedWorkflowIds]);

    const handleDragEnd = React.useCallback(async (event: DragEndEvent) => {
        const { active, over } = event;

        // If dropped nowhere, do nothing
        if (!over) return;

        const workflowId = active.id as string;
        const destinationId = over.id as string; // Workspace ID or 'general'
        const workflowData = active.data.current?.workflow as WorkflowType | undefined;
        const sourceWorkflow = workflowData ?? workflows.find((workflow) => workflow.id === workflowId);
        if (!sourceWorkflow) return;

        // Determine target workspace (null means unassigned/general).
        const targetWorkspaceId = destinationId === 'general' ? null : destinationId;

        // assignWorkflow owns the optimistic update and rollback; do not apply it twice.
        try {
            await assignWorkflow(workflowId, targetWorkspaceId, sourceWorkflow);
        } catch (error) {
            // WorkspaceContext should handle the rollback if this fails
            console.error("Failed to move workflow:", error);
        }
    }, [assignWorkflow, workflows]);

    return (
        <DndContext sensors={sensors} onDragEnd={handleDragEnd}>
            <div className="flex flex-col gap-8 pt-0!">
                {Object.keys(workspaces).length === 0 && workflows.length === 0 ? (
                    <section className="flex min-h-[min(32rem,calc(100dvh-18rem))] flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card/50 px-6 py-12 text-center shadow-sm">
                        <div className="mb-5 flex size-14 items-center justify-center rounded-2xl border border-border bg-muted shadow-inner">
                            <FolderPlus className="size-6 text-muted-foreground" aria-hidden="true" />
                        </div>
                        <h2 className="text-lg font-semibold tracking-tight text-foreground">Start with a workspace or project</h2>
                        <p className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
                            Create a workspace to organise related projects, or start with a project and organise it later.
                        </p>
                        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
                            <CreateWorkspaceDialog />
                            <CreateWorkflowDialog />
                        </div>
                    </section>
                ) : (
                    <>
                        <div className={cn(
                            "grid grid-cols-1 gap-6 md:px-4 sm:grid-cols-2 lg:grid-cols-3 transition-all duration-300",
                            open && "lg:grid-cols-2 xl:grid-cols-3"
                        )}>
                            {Object.values(workspaces).map((workspace) => (
                                <WorkspaceCard
                                    key={workspace.id}
                                    workspace={workspace}
                                    onWorkflowClick={onCardClick}
                                    onDeleteWorkflow={deleteWorkflow}
                                />
                            ))}
                        </div>

                        <UnassignedDropZone
                            workflows={unassignedWorkflows}
                            onCardClick={onCardClick}
                            deleteWorkflow={deleteWorkflow}
                        />
                    </>
                )}
            </div>
        </DndContext>
    );
};

/**
 * Internal helper to make the Unassigned area a valid drop target
 */
interface UnassignedDropZoneProps {
    workflows: WorkflowType[];
    onCardClick: (id: string) => void;
    deleteWorkflow: (id: string) => Promise<void>;
}

const UnassignedDropZone = ({ workflows, onCardClick, deleteWorkflow }: UnassignedDropZoneProps) => {
    const { setNodeRef, isOver } = useDroppable({
        id: 'general',
    });
    const handleProjectOpen = React.useCallback(async (id: string) => {
        onCardClick(id);
    }, [onCardClick]);

    return (
        <div
            ref={setNodeRef}
            className={cn(
                "mt-4 rounded-2xl border p-4 transition-colors duration-200",
                isOver ? "border-primary/40 bg-accent/40" : "border-transparent bg-transparent"
            )}
        >

            <h2 className="text-sm font-semibold tracking-tight text-foreground">
                Unassigned projects
            </h2>
            {workflows.length > 0 ? (
            <div className="mt-4 grid min-h-24 grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
                {workflows.map((wf) => (
                    <DraggableWorkflowWrapper key={wf.id} id={wf.id} workflow={wf}>
                        <WorkflowCard
                            workflow={wf}
                            deleteAction={deleteWorkflow}
                            clickAction={handleProjectOpen}
                        />
                    </DraggableWorkflowWrapper>
                ))}
            </div>
            ) : (
                <p className="mt-3 rounded-lg border border-dashed border-border bg-muted/20 px-3 py-4 text-xs leading-relaxed text-muted-foreground">
                    Projects created without a workspace appear here. You can also drag a project here to remove it from its current workspace.
                </p>
            )}
        </div>
    );
};