'use client';

import { cn } from '@/lib/utils';
import { Folder } from 'lucide-react';
import { useDroppable } from '@dnd-kit/core';
import { WorkspaceActionsDropdown } from '@/components/workflow/workspace/WorkspaceActionDropdown';

interface WorkspaceGroupProps {
    id: string;
    title: string;
    description?: string;
    count: number;
    children: React.ReactNode;
}

export const WorkspaceGroup = ({ id, title, description, count, children }: WorkspaceGroupProps) => {
    const { isOver, setNodeRef } = useDroppable({ id });

    return (
        <section className="group flex min-w-0 flex-col gap-3" aria-label={`Workspace ${title}`}>
            <div
                ref={setNodeRef}
                className={cn(
                    'relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-border bg-card/60 transition-colors',
                    'hover:border-border/80 hover:bg-card',
                    isOver && 'border-primary/50 bg-accent/50'
                )}
            >
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-foreground/[0.025] to-transparent" />
                <div className="absolute top-3 right-3 z-10 rounded-full border border-border bg-background/80 px-2.5 py-1 text-xs font-medium text-muted-foreground backdrop-blur">
                    {count} {count === 1 ? 'project' : 'projects'}
                </div>
                {children}
            </div>

            <div className="flex min-h-11 min-w-0 items-center justify-between gap-3 px-1">
                <div className="flex min-w-0 items-center gap-2">
                    <Folder className="size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground" aria-hidden="true" />
                    <h2 className="truncate text-sm font-semibold text-foreground">{title}</h2>
                </div>
                <WorkspaceActionsDropdown workspaceId={id} workspaceName={title} workspaceDescription={description} />
            </div>
        </section>
    );
};
