'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { webApplication, getWebApplicationErrorMessage, type WorkflowTemplateV1 } from '@/lib/application';
import { useAuth } from '@/hooks/useAuth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DialogWrapper } from '@/components/DialogWrapper';
import { Settings2, Workflow as WorkflowIcon } from 'lucide-react';

interface WorkspaceOption {
  id: string;
  name: string;
}

export interface WorkflowSettingsValue {
  id: string;
  name: string;
  description?: string | null;
  status?: 'draft' | 'active' | 'archived';
  isActive?: boolean;
}

interface WorkflowSettingsDialogProps {
  workflow: WorkflowSettingsValue;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved?: (workflow: WorkflowSettingsValue) => void;
  onTemplateSaved?: () => void;
  snapshot?: {
    graph: { nodes: Record<string, unknown>; edges: Record<string, unknown> };
    globalVariables: Record<string, unknown>;
  };
}

export function WorkflowSettingsDialog({
  workflow,
  open,
  onOpenChange,
  onSaved,
  onTemplateSaved,
  snapshot,
}: WorkflowSettingsDialogProps) {
  const { session } = useAuth();
  const [name, setName] = useState(workflow.name);
  const [description, setDescription] = useState(workflow.description ?? '');
  const [status, setStatus] = useState<'draft' | 'active' | 'archived'>(
    workflow.status === 'active' || workflow.status === 'archived' ? workflow.status : 'draft',
  );
  const [isSaving, setIsSaving] = useState(false);
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [templateEnabled, setTemplateEnabled] = useState(false);
  const [templateName, setTemplateName] = useState(workflow.name);
  const [templateDescription, setTemplateDescription] = useState(workflow.description ?? '');
  const [isWorkspaceScoped, setIsWorkspaceScoped] = useState(false);
  const [selectedWorkspaceIds, setSelectedWorkspaceIds] = useState<string[]>([]);
  const [workspaceOptions, setWorkspaceOptions] = useState<WorkspaceOption[]>([]);
  const [isLoadingTemplateSettings, setIsLoadingTemplateSettings] = useState(true);
  const [isSavingTemplate, setIsSavingTemplate] = useState(false);

  useEffect(() => {
    if (!open || !session?.access_token) return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) setIsLoadingTemplateSettings(true);
    });

    void Promise.all([
      webApplication.workflowTemplates.list<WorkflowTemplateV1[] | { data?: WorkflowTemplateV1[] }>(session.access_token),
      webApplication.workspaces.list<WorkspaceOption[] | {
        data?: WorkspaceOption[] | { workspaces?: WorkspaceOption[] };
        workspaces?: WorkspaceOption[];
      }>(session.access_token),
    ]).then(([templatesResult, workspaceResult]) => {
      if (cancelled) return;
      const templatesError = templatesResult.ok === false ? templatesResult.error : null;
      const templatesResponse = templatesResult.ok === false ? null : templatesResult.value;
      const workspaceError = workspaceResult.ok === false ? workspaceResult.error : null;
      const workspaceResponse = workspaceResult.ok === false ? null : workspaceResult.value;
      if (templatesError) toast.error(getWebApplicationErrorMessage(templatesError));
      const templates = Array.isArray(templatesResponse)
        ? templatesResponse
        : templatesResponse?.data ?? [];

      let rawWorkspaces: WorkspaceOption[] = [];
      if (workspaceError) {
        toast.error(getWebApplicationErrorMessage(workspaceError));
      } else {
        const workspacePayload = workspaceResponse && typeof workspaceResponse === 'object'
          ? workspaceResponse as {
              data?: WorkspaceOption[] | { workspaces?: WorkspaceOption[] };
              workspaces?: WorkspaceOption[];
            }
          : null;
        rawWorkspaces = Array.isArray(workspaceResponse)
          ? workspaceResponse as WorkspaceOption[]
          : Array.isArray(workspacePayload?.workspaces)
          ? workspacePayload.workspaces
          : Array.isArray(workspacePayload?.data)
            ? workspacePayload.data
            : workspacePayload?.data && !Array.isArray(workspacePayload.data)
              ? workspacePayload.data.workspaces ?? []
              : [];
        setWorkspaceOptions(rawWorkspaces);
      }

      const existing = templates.find((template) => template.workflowId === workflow.id);
      setTemplateId(existing?.id ?? null);
      setTemplateEnabled(Boolean(existing));
      if (existing) {
        setTemplateName(existing.name);
        setTemplateDescription(existing.description ?? '');
        setIsWorkspaceScoped(Boolean(existing.isWorkspaceScoped));
        const selectedIds = existing.workspaceIds ?? [];
        const ownedWorkspaceIds = new Set(rawWorkspaces.map((workspace) => workspace.id));
        setSelectedWorkspaceIds(workspaceError
          ? selectedIds
          : selectedIds.filter((id) => ownedWorkspaceIds.has(id)));
      } else {
        setIsWorkspaceScoped(false);
        setSelectedWorkspaceIds([]);
      }
    }).catch(() => {
      if (!cancelled) toast.error('Unable to load project settings.');
    }).finally(() => {
      if (!cancelled) setIsLoadingTemplateSettings(false);
    });
    return () => { cancelled = true; };
  }, [open, session?.access_token, workflow.id, workflow.name, workflow.description, workflow.status]);

  const handleSaveTemplate = async () => {
    if (!session?.access_token || isSavingTemplate) return;
    if (templateEnabled && !templateName.trim()) {
      toast.error('Enter a name for this template.');
      return;
    }
    if (templateEnabled && isWorkspaceScoped && selectedWorkspaceIds.length === 0) {
      toast.error('Select at least one workspace for a workspace-scoped template.');
      return;
    }

    setIsSavingTemplate(true);
    try {
      if (!templateEnabled) {
        if (templateId) {
          const result = await webApplication.workflowTemplates.delete(templateId, session.access_token);
          if (result.ok === false) throw new Error(getWebApplicationErrorMessage(result.error));
        }
        setTemplateId(null);
        toast.success('Project template disabled.');
      } else {
        const result = await webApplication.workflowTemplates.create<
          {
            workflowId: string;
            name: string;
            description: string;
            snapshot?: {
              graph: { nodes: Record<string, unknown>; edges: Record<string, unknown> };
              globalVariables: Record<string, unknown>;
            };
            isWorkspaceScoped: boolean;
            workspaceIds: string[];
          },
          WorkflowTemplateV1
        >({
          workflowId: workflow.id,
          name: templateName.trim(),
          description: templateDescription.trim(),
          ...(snapshot ? { snapshot } : {}),
          isWorkspaceScoped,
          workspaceIds: isWorkspaceScoped ? selectedWorkspaceIds : [],
        }, session.access_token);
        if (result.ok === false) throw new Error(getWebApplicationErrorMessage(result.error));
        const saved = result.value;
        if (!saved?.id) throw new Error('The template service returned an invalid response.');
        setTemplateId(saved.id);
        toast.success('Project template settings saved.');
      }
      onTemplateSaved?.();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to save project template settings.');
    } finally {
      setIsSavingTemplate(false);
    }
  };

  const handleSave = async () => {
    const trimmedName = name.trim();
    if (!trimmedName || !session?.access_token || isSaving) return;

    setIsSaving(true);
    try {
      const result = await webApplication.workflows.update<
        { name: string; description: string; status: 'draft' | 'active' | 'archived'; isActive: boolean },
        Record<string, unknown>
      >(workflow.id, {
        name: trimmedName,
        description: description.trim(),
        status,
        isActive: status === 'active',
      }, session.access_token);
      if (result.ok === false) throw new Error(getWebApplicationErrorMessage(result.error));
      const updated = result.value;
      if (!updated || typeof updated !== 'object') {
        throw new Error('The workflow service returned an invalid update response.');
      }
      onSaved?.({
        ...workflow,
        name: trimmedName,
        description: description.trim(),
        status,
        isActive: status === 'active',
      });
      toast.success('Project settings saved.');
      onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to save project settings.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <DialogWrapper
      triggerButton={null}
      open={open}
      onOpenChange={onOpenChange}
      icon={Settings2}
      title="Project settings"
      description="Manage project details, lifecycle, and reusable template availability."
      className="max-w-2xl"
      contentClassName="max-h-[65dvh]"
      footerContent={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isSaving || isSavingTemplate}>Close</Button>
          <Button onClick={handleSave} disabled={!name.trim() || isSaving || !session?.access_token}>
            {isSaving ? 'Saving…' : 'Save project settings'}
          </Button>
        </>
      }
    >
      <div className="space-y-7">
        <section className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="workflow-settings-name">Project name</Label>
            <Input id="workflow-settings-name" value={name} maxLength={120}
              onChange={(event) => setName(event.target.value)} placeholder="Name this project" disabled={isSaving} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="workflow-settings-status">Project status</Label>
            <Select value={status} onValueChange={(value) => setStatus(value as typeof status)} disabled={isSaving}>
              <SelectTrigger id="workflow-settings-status" className="h-9 w-full">
                <SelectValue placeholder="Choose a status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="draft">Draft</SelectItem>
                <SelectItem value="active">Active</SelectItem>
                <SelectItem value="archived">Archived</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="workflow-settings-description">Description</Label>
            <Textarea id="workflow-settings-description" value={description} maxLength={2000} rows={4}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="What does this project do?" disabled={isSaving} />
          </div>
        </section>

        <section className="space-y-4 rounded-xl border border-border bg-muted/20 p-4">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-background">
                <WorkflowIcon className="size-4 text-muted-foreground" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-semibold">Use this project as a template</h3>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Save the current graph and global variables as a reusable starting point for new projects.
                </p>
              </div>
            </div>
            <Switch checked={templateEnabled} onCheckedChange={setTemplateEnabled}
              disabled={isLoadingTemplateSettings || isSavingTemplate}
              aria-label="Make this project a template" />
          </div>

          {templateEnabled ? (
            <div className="space-y-4 border-t border-border pt-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="workflow-template-name">Template name</Label>
                  <Input id="workflow-template-name" value={templateName} maxLength={120}
                    onChange={(event) => setTemplateName(event.target.value)} disabled={isSavingTemplate}
                    placeholder="Template name" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="workflow-template-description">Template description</Label>
                  <Input id="workflow-template-description" value={templateDescription} maxLength={500}
                    onChange={(event) => setTemplateDescription(event.target.value)} disabled={isSavingTemplate}
                    placeholder="Describe when to use this template" />
                </div>
              </div>

              <div className="flex items-start justify-between gap-4 rounded-lg border border-border bg-background p-3">
                <div className="space-y-1">
                  <Label htmlFor="workflow-template-workspace-scope">Limit this template to selected workspaces</Label>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    When enabled, the template is offered only when creating projects in the workspaces selected below.
                  </p>
                </div>
                <Switch id="workflow-template-workspace-scope" checked={isWorkspaceScoped}
                  onCheckedChange={setIsWorkspaceScoped} disabled={isLoadingTemplateSettings || isSavingTemplate} />
              </div>

              {isWorkspaceScoped ? (
                <div className="space-y-2">
                  <p className="text-xs font-medium text-foreground">Available in workspaces</p>
                  {workspaceOptions.length ? (
                    <div className="grid max-h-40 gap-2 overflow-y-auto rounded-lg border border-border bg-background p-3 sm:grid-cols-2">
                      {workspaceOptions.map((workspace) => (
                        <label key={workspace.id} className="flex cursor-pointer items-center gap-2 text-sm">
                          <input type="checkbox" checked={selectedWorkspaceIds.includes(workspace.id)}
                            onChange={(event) => setSelectedWorkspaceIds((current) =>
                              event.target.checked
                                ? [...current, workspace.id]
                                : current.filter((id) => id !== workspace.id)
                            )} />
                          <span className="truncate">{workspace.name}</span>
                        </label>
                      ))}
                    </div>
                  ) : (
                    <p className="rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">
                      Create a workspace before limiting template availability.
                    </p>
                  )}
                  <p className="text-xs text-muted-foreground">{selectedWorkspaceIds.length} workspace(s) selected</p>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">This template remains available across your workspaces.</p>
              )}
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
            <p className="text-xs text-muted-foreground">
              {isLoadingTemplateSettings ? 'Loading template settings…' : templateId ? 'This project is currently saved as a template.' : 'This project is not currently a template.'}
            </p>
            <Button type="button" variant="secondary" onClick={handleSaveTemplate}
              disabled={isLoadingTemplateSettings || isSavingTemplate || !session?.access_token ||
                (!templateEnabled && !templateId) ||
                (templateEnabled && (!templateName.trim() || (isWorkspaceScoped && selectedWorkspaceIds.length === 0)))}>
              {isSavingTemplate ? 'Saving…' : templateEnabled ? 'Save template settings' : 'Turn off template'}
            </Button>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Public templates are not available yet. Templates remain private to your account.
          </p>
        </section>
      </div>
    </DialogWrapper>
  );
}
