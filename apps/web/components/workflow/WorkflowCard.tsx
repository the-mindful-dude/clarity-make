'use client';

import { memo } from 'react';
import { Calendar, ChevronRight, FileText } from 'lucide-react';
import { useWorkflow } from '@/hooks/workflow/useWorkflow';
import { cn } from '@/lib/utils';
import { WorkflowActionsDropdown } from './WorkflowActionsDropdown';
import type { WorkflowV1 } from '@neuron/shared/client';

export const WorkflowCard = memo(({
    workflow,
    clickAction,
    deleteAction,
}: {
    workflow: WorkflowV1;
    clickAction: (id: string) => Promise<void>;
    deleteAction: (id: string) => Promise<void>;
}) => {
    const { handleClick, handleDelete, isDeleting } = useWorkflow({
        workflow,
        clickAction,
        deleteAction,
    });

    return (
        <div
            className={cn(
                'workflow-card group relative flex w-full flex-col gap-3 overflow-hidden rounded-xl border border-border p-3 transition-[transform,border-color] duration-200 hover:-translate-y-0.5'
            )}
        >
            <div className="absolute bottom-3 right-3 z-10 flex items-center gap-1 rounded-md opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                <WorkflowActionsDropdown
                    workflow={workflow}
                    onDelete={handleDelete}
                    isDeleting={isDeleting}
                    triggerClassName="h-11 w-11 rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                />
            </div>

            <button
                type="button"
                onClick={handleClick}
                className="flex w-full flex-col gap-3 rounded-md p-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                aria-label={`Open project ${workflow.name || 'Untitled project'}`}
            >
                <div className="flex items-start gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted">
                        <FileText className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    </div>
                    <div className="flex min-w-0 flex-col overflow-hidden">
                        <h3 className="truncate text-sm font-medium text-foreground transition-colors group-hover:text-primary">
                            {workflow.name || 'Untitled Project'}
                        </h3>
                        <p className="mt-0.5 truncate text-xs text-muted-foreground">
                            {workflow.description || 'No description available'}
                        </p>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-4 rounded-md px-1 pt-1">
                    <div className="flex items-center gap-1.5 text-muted-foreground">
                        <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                        <span className="text-xs">
                            {new Date(workflow.createdAt).toLocaleDateString(undefined, {
                                month: 'short',
                                day: 'numeric',
                            })}
                        </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                        <span
                            className={cn(
                                'h-2 w-2 rounded-full',
                                workflow.status === 'active' ? 'bg-success' : 'bg-muted-foreground'
                            )}
                            aria-hidden="true"
                        />
                        <span className="text-xs text-muted-foreground capitalize">
                            {workflow.status || 'Draft'}
                        </span>
                    </div>
                </div>

                <span className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-muted-foreground transition-colors group-hover:text-foreground">
                    Open project
                    <ChevronRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                </span>
            </button>
        </div>
    );
});

WorkflowCard.displayName = 'WorkflowCard';
