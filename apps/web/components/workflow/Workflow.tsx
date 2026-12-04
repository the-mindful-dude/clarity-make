'use client';

import { WorkflowLoadingSkeleton } from '@/components/workflow/WorkflowLoadingSkeleton';
import { WorkflowErrorState } from '@/components/workflow/WorkflowErrorState';
import { useWorkflows } from '@/hooks/workflow/useWorkflows';
import { useWorkspaces } from '@/hooks/workspace/useWorkspace'; // New
import { WorkflowsHeader } from '@/components/workflow/WorkflowsHeader';
import { WorkspaceContainer } from '@/components/workflow/workspace/WorkspaceContainer';
import { useRouter } from 'next/navigation';
import { useCallback } from 'react';

export default function WorkflowPage() {
    const router = useRouter();
    const { isLoading } = useWorkspaces();
    const handleProjectOpen = useCallback((id: string) => router.push(`/editor/${id}`), [router]);
    const {
        workflows,
        workflowErrors,
        deleteWorkflow,
    } = useWorkflows();

    return (
        <div className="flex flex-1 flex-col gap-5 p-4 pt-0! lg:p-5">
            <WorkflowsHeader />

            {isLoading ? (
                <WorkflowLoadingSkeleton />
            ) : workflowErrors ? (
                <WorkflowErrorState message={workflowErrors} />
            ) : (
                <WorkspaceContainer
                    workflows={workflows}
                    deleteWorkflow={deleteWorkflow}
                    onCardClick={handleProjectOpen}
                />
            )}
        </div>
    );
}