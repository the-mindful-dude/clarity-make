'use client';

import React from 'react';
import { CreateWorkspaceDialog } from './workspace/CreateWorkspaceDialog';
import { CreateWorkflowDialog } from './CreateWorkflowDialog';

export const WorkflowsHeader = () => {
    return (
        <header className="flex flex-col gap-4 border-b border-border py-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-1">
                <h1 className="text-xl font-semibold tracking-tight text-foreground">Workspaces</h1>
                <p className="text-sm text-muted-foreground">
                    Organise projects and manage the workflows that power your operations.
                </p>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
                <CreateWorkspaceDialog />
                <CreateWorkflowDialog />
            </div>
        </header>
    );
};
