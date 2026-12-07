'use client';

import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DialogWrapper } from '@/components/DialogWrapper';
import { useWorkflows } from '@/hooks/workflow/useWorkflows';
import FormField from '@/components/FormField';
import { useAuth } from '@/hooks/useAuth';
import { webApplication, getWebApplicationErrorMessage, type WorkflowTemplateV1 } from '@/lib/application';
import { toast } from 'sonner';
import { useWorkspaces } from '@/hooks/workspace/useWorkspace';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

export const CreateWorkflowDialog = ({ workspaceId }: { workspaceId?: string }) => {
    const { createWorkflow, newWorkflow, setNewWorkflow } = useWorkflows();
    const { setWorkflowInWorkspace } = useWorkspaces();
    const [open, setOpen] = useState(false);
    const [isCreating, setIsCreating] = useState(false);
    const [templates, setTemplates] = useState<WorkflowTemplateV1[]>([]);
    const [isLoadingTemplates, setIsLoadingTemplates] = useState(false);
    const { session } = useAuth();

    useEffect(() => {
        if (!open || !session?.access_token) return;
        let cancelled = false;
        void Promise.resolve().then(async () => {
            if (cancelled) return;
            setIsLoadingTemplates(true);
            try {
                const result = await webApplication.workflowTemplates.list<
                    WorkflowTemplateV1[] | { data?: WorkflowTemplateV1[] }
                >(session.access_token);
                if (cancelled) return;
                if (result.ok === false) {
                    toast.error(getWebApplicationErrorMessage(result.error));
                    setTemplates([]);
                    return;
                }
                const response = result.value;
                const data = Array.isArray(response) ? response : response?.data ?? [];
                setTemplates(Array.isArray(data) ? data : []);
            } catch {
                if (!cancelled) {
                    setTemplates([]);
                    toast.error('Unable to load workflow templates.');
                }
            } finally {
                if (!cancelled) setIsLoadingTemplates(false);
            }
        });
        return () => { cancelled = true; };
    }, [open, session?.access_token]);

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
    const availableTemplates = templates.filter((template) =>
        template.isWorkspaceScoped
            ? Boolean(workspaceId && template.workspaceIds?.includes(workspaceId))
            : true,
    );
    const selectedTemplate = availableTemplates.find(
        (template) => template.id === newWorkflow.general.template,
    );

    const handleCreate = async () => {
        if (!isReady || isCreating) return;
        if (newWorkflow.general.template !== 'blank' && !selectedTemplate) {
            toast.error('Choose a template available in this workspace, or start from scratch.');
            handleFieldChange('general.template', 'blank');
            return;
        }
        setIsCreating(true);
        setNewWorkflow((previous) => ({
            ...previous,
            general: { ...previous.general, workspaceId: workspaceId ?? null },
        }));
        try {
            const created = await createWorkflow(workspaceId ?? null);
            if (created) {
                if (workspaceId) setWorkflowInWorkspace(created.id, workspaceId, created);
                setOpen(false);
            }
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
                <div className="space-y-2">
                    <label htmlFor="workflow-template-select" className="text-sm font-medium">Start from a template</label>
                    <Select
                        value={newWorkflow.general.template || 'blank'}
                        onValueChange={(value) => handleFieldChange('general.template', value)}
                        disabled={isCreating || isLoadingTemplates}
                    >
                        <SelectTrigger id="workflow-template-select" aria-describedby="workflow-template-description" className="h-10 w-full">
                            <SelectValue placeholder="Choose a starting point" />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="blank">Start from scratch</SelectItem>
                            {availableTemplates.map((template) => (
                                <SelectItem key={template.id} value={template.id}>{template.name}</SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    <p id="workflow-template-description" className="text-xs leading-relaxed text-muted-foreground">
                        {isLoadingTemplates
                            ? 'Loading available templates…'
                            : selectedTemplate?.description
                                ? selectedTemplate.description
                                : availableTemplates.length
                                    ? 'The selected template will be used as the starting point for this project.'
                                    : workspaceId
                                        ? 'No templates are available in this workspace yet.'
                                        : 'No account-wide templates are available. Workspace-scoped templates appear when creating a project inside their selected workspace.'}
                    </p>
                </div>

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
