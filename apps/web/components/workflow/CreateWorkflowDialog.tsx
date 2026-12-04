'use client';

import React, { useState } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DialogWrapper } from '@/components/DialogWrapper';
import { useWorkflows } from '@/hooks/workflow/useWorkflows';
import FormField from '@/components/FormField';

export const CreateWorkflowDialog = () => {
    const { createWorkflow, newWorkflow, setNewWorkflow } = useWorkflows();
    const [open, setOpen] = useState(false);
    const [isCreating, setIsCreating] = useState(false);

    const handleFieldChange = (path: string, value: unknown) => {
        setNewWorkflow((previous) => {
            const keys = path.split('.');
            const updated = { ...previous };
            let current: Record<string, unknown> = updated;

            for (let index = 0; index < keys.length - 1; index += 1) {
                const key = keys[index];
                current[key] = { ...(current[key] as Record<string, unknown> ?? {}) };
                current = current[key] as Record<string, unknown>;
            }

            current[keys[keys.length - 1]] = value;
            return updated;
        });
    };

    const isReady = Boolean(newWorkflow.general?.name?.trim());

    const handleCreate = async () => {
        if (!isReady || isCreating) return;
        setIsCreating(true);
        try {
            const created = await createWorkflow();
            if (created) setOpen(false);
        } finally {
            setIsCreating(false);
        }
    };

    return (
        <DialogWrapper
            open={open}
            onOpenChange={setOpen}
            triggerButton={
                <Button className="h-9 gap-2">
                    <Plus className="size-4" aria-hidden="true" />
                    <span>New project</span>
                </Button>
            }
            title="Create a project"
            description="Set up a workflow project. You can configure its steps and execution settings in the editor."
            actionButton={
                <Button onClick={handleCreate} disabled={!isReady || isCreating} className="h-9 gap-2">
                    <Plus className="size-4" aria-hidden="true" />
                    {isCreating ? 'Creating…' : 'Create project'}
                </Button>
            }
        >
            <div className="space-y-5">
                <FormField
                    label="Project name"
                    type="text"
                    path="general.name"
                    value={newWorkflow.general?.name || ''}
                    onChange={handleFieldChange}
                    placeholder="e.g. Customer onboarding"
                />

                <FormField
                    label="Description"
                    type="textArea"
                    path="general.description"
                    value={newWorkflow.general?.description || ''}
                    onChange={handleFieldChange}
                    placeholder="Briefly describe the process this project will automate."
                />

                <p className="rounded-lg border border-border bg-muted/30 px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
                    Execution settings, integrations and workflow steps can be configured after the project is created.
                </p>
            </div>
        </DialogWrapper>
    );
};
