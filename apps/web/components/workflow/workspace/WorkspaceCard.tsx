'use client';

import React from 'react';
import Link from 'next/link';
import { ChevronRight, FolderOpen } from 'lucide-react';
import { WorkspaceGroup } from './WorkspaceGroup';
import { WorkflowActionsDropdown } from '@/components/workflow/WorkflowActionsDropdown';
import { DraggableWorkflowWrapper } from '../DraggableWorkflowWrapper';
import type { WorkflowV1 as Workflow } from '@neuron/shared/client';
import { cn } from '@/lib/utils';
import { CreateWorkflowDialog } from '@/components/workflow/CreateWorkflowDialog';

interface WorkspaceCardProps {
    workspace: {
        id: string;
        name: string;
        description?: string;
        workflows: Record<string, Workflow>;
    };
    onWorkflowClick: (id: string) => void;
    onDeleteWorkflow: (id: string) => Promise<void>;
}

export const WorkspaceCard = React.memo(({
    workspace,
    onWorkflowClick,
    onDeleteWorkflow,
}: WorkspaceCardProps) => {
    const workflowList = Object.values(workspace.workflows);
    const workflowCount = workflowList.length;
    return (
        <div className="relative rounded-xl">
            <WorkspaceGroup id={workspace.id} title={workspace.name} description={workspace.description} count={workflowCount}>
                <div className="flex h-full min-h-0 flex-col">
                    {workflowCount === 0 ? (
                        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-4 text-center">
                            <div className="flex size-9 items-center justify-center rounded-lg border border-border bg-muted">
                                <FolderOpen className="size-4 text-muted-foreground" aria-hidden="true" />
                            </div>
                            <p className="max-w-40 text-xs leading-relaxed text-muted-foreground">This workspace is ready for its first project.</p>
                            <CreateWorkflowDialog workspaceId={workspace.id} />
                        </div>
                    ) : (
                    <div className="grid flex-1 grid-cols-2 grid-rows-2 gap-2 p-3">
                        {workflowList.slice(0, 4).map((workflow) => (
                            <DraggableWorkflowWrapper key={workflow.id} id={workflow.id} workflow={workflow}>
                                <div className="group/project relative flex min-h-20 min-w-0 flex-col justify-between overflow-hidden rounded-lg border border-border bg-card/80 p-3 transition-colors hover:border-primary/30 hover:bg-accent/60">
                                    <button
                                        type="button"
                                        onClick={() => onWorkflowClick(workflow.id)}
                                        className="flex min-w-0 flex-1 flex-col justify-between text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                                        aria-label={`Open project ${workflow.name || 'Untitled project'}`}
                                    >
                                        <span className="flex min-w-0 items-start justify-between gap-2">
                                            <span className="truncate text-sm font-medium text-foreground">
                                                {workflow.name || 'Untitled project'}
                                            </span>
                                            <span
                                                className={cn(
                                                    'mt-1.5 size-2 shrink-0 rounded-full',
                                                    workflow.status === 'active' ? 'bg-success' : 'bg-muted-foreground/50'
                                                )}
                                                aria-hidden="true"
                                            />
                                        </span>
                                        <span className="mt-3 text-xs text-muted-foreground">
                                            {new Date(workflow.createdAt).toLocaleDateString(undefined, {
                                                month: 'short',
                                                day: 'numeric',
                                            })}
                                        </span>
                                    </button>

                                    <div
                                        className="absolute right-1 bottom-1 z-20 opacity-0 transition-opacity group-hover/project:opacity-100 group-focus-within/project:opacity-100"
                                        onClick={(event) => event.stopPropagation()}
                                    >
                                        <WorkflowActionsDropdown
                                            workflow={workflow}
                                            onDelete={() => onDeleteWorkflow(workflow.id)}
                                            triggerClassName="h-9 w-9 rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
                                        />
                                    </div>
                                </div>
                            </DraggableWorkflowWrapper>
                        ))}

                        {Array.from({ length: Math.max(0, 4 - workflowCount) }, (_, index) => (
                            <div
                                key={`empty-${index}`}
                                aria-hidden="true"
                                className="min-h-20 rounded-lg border border-dashed border-border/70 bg-background/30"
                            />
                        ))}
                    </div>
                    )}

                    <Link
                        href={`/dashboard/workflows/${workspace.id}`}
                        className="group/open mx-3 mb-3 flex min-h-11 items-center justify-between rounded-lg border border-border bg-muted/30 px-3 transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                        <span className="flex items-center gap-2 text-xs font-medium text-muted-foreground transition-colors group-hover/open:text-foreground">
                            <FolderOpen className="size-4" aria-hidden="true" />
                            View workspace
                        </span>
                        <ChevronRight className="size-4 text-muted-foreground transition-transform group-hover/open:translate-x-0.5 group-hover/open:text-foreground" aria-hidden="true" />
                    </Link>
                </div>
            </WorkspaceGroup>
        </div>
    );
});

WorkspaceCard.displayName = 'WorkspaceCard';
