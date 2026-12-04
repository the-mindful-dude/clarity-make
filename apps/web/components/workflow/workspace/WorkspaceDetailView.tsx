'use client';

import { useCallback, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, FolderOpen, LayoutGrid } from 'lucide-react';
import { useWorkspaces } from '@/hooks/workspace/useWorkspace';
import { useWorkflows } from '@/hooks/workflow/useWorkflows';
import { WorkflowCard } from '../WorkflowCard';
import { Button } from '@/components/ui/button';
import { CreateWorkflowDialog } from '@/components/workflow/CreateWorkflowDialog';
import { Skeleton } from '@/components/ui/skeleton';

interface WorkspaceDetailViewProps {
    workspaceId: string;
}

export const WorkspaceDetailView = ({ workspaceId }: WorkspaceDetailViewProps) => {
    const { workspaces, isLoading, removeWorkflowFromWorkspaces } = useWorkspaces();
    const { deleteWorkflow } = useWorkflows();
    const router = useRouter();
    const workspace = useMemo(() => workspaces[workspaceId], [workspaces, workspaceId]);

    const handleProjectOpen = useCallback(async (id: string) => {
        router.push(`/editor/${id}`);
    }, [router]);

    const handleProjectDelete = useCallback(async (id: string) => {
        const deleted = await deleteWorkflow(id);
        if (deleted) removeWorkflowFromWorkspaces(id);
    }, [deleteWorkflow, removeWorkflowFromWorkspaces]);

    if (isLoading) {
        return (
            <div role="status" aria-label="Loading workspace" className="space-y-6 py-6">
                <Skeleton className="h-7 w-56" />
                <Skeleton className="h-4 w-80 max-w-full" />
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {Array.from({ length: 3 }, (_, index) => (
                        <Skeleton key={index} className="h-40 rounded-xl" />
                    ))}
                </div>
            </div>
        );
    }

    if (!workspace) {
        return (
            <section className="flex min-h-72 flex-col items-center justify-center rounded-2xl border border-dashed border-border px-6 text-center">
                <FolderOpen className="mb-3 size-8 text-muted-foreground" aria-hidden="true" />
                <h1 className="text-base font-semibold text-foreground">Workspace not found</h1>
                <p className="mt-1 max-w-sm text-sm text-muted-foreground">
                    It may have been removed, or you may no longer have access to it.
                </p>
                <Button asChild variant="outline" className="mt-5">
                    <Link href="/dashboard/workflows">
                        <ArrowLeft className="mr-2 size-4" aria-hidden="true" />
                        Back to workspaces
                    </Link>
                </Button>
            </section>
        );
    }

    const projects = Object.values(workspace.workflows);

    return (
        <div className="flex flex-col gap-7 py-6">
            <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 space-y-2">
                    <Link
                        href="/dashboard/workflows"
                        className="inline-flex min-h-9 items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                        <ArrowLeft className="size-4" aria-hidden="true" />
                        All workspaces
                    </Link>
                    <div className="space-y-1">
                        <h1 className="break-words text-2xl font-semibold tracking-tight text-foreground">{workspace.name}</h1>
                        <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
                            {workspace.description || 'Projects and workflows organised in this workspace.'}
                        </p>
                    </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2 self-start">
                    <div className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border bg-muted/30 px-3 text-sm text-muted-foreground">
                        <LayoutGrid className="size-4" aria-hidden="true" />
                        <span className="font-medium text-foreground">{projects.length}</span>
                        {projects.length === 1 ? 'project' : 'projects'}
                    </div>
                    <CreateWorkflowDialog workspaceId={workspaceId} />
                </div>
            </header>

            {projects.length > 0 ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {projects.map((project) => (
                        <WorkflowCard
                            key={project.id}
                            workflow={project}
                            deleteAction={handleProjectDelete}
                            clickAction={handleProjectOpen}
                        />
                    ))}
                </div>
            ) : (
                <section className="flex min-h-64 flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-muted/10 px-6 text-center">
                    <FolderOpen className="mb-3 size-8 text-muted-foreground" aria-hidden="true" />
                    <h2 className="text-base font-semibold text-foreground">No projects in this workspace</h2>
                    <p className="mt-1 max-w-md text-sm leading-relaxed text-muted-foreground">
                        Projects you move into this workspace will appear here. You can organise existing projects from the workspaces overview.
                    </p>
                    <Button asChild variant="outline" className="mt-5">
                        <Link href="/dashboard/workflows">View all projects</Link>
                    </Button>
                </section>
            )}
        </div>
    );
};
