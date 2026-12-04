'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { workflows } from '@neuron/client';
import { useAuth } from '@/hooks/useAuth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export interface WorkflowSettingsValue {
  id: string;
  name: string;
  description?: string | null;
  status?: 'draft' | 'active' | 'archived' | string;
  isActive?: boolean;
}

interface WorkflowSettingsDialogProps {
  workflow: WorkflowSettingsValue;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved?: (workflow: WorkflowSettingsValue) => void;
}

export function WorkflowSettingsDialog({
  workflow,
  open,
  onOpenChange,
  onSaved,
}: WorkflowSettingsDialogProps) {
  const { session } = useAuth();
  const [name, setName] = useState(workflow.name);
  const [description, setDescription] = useState(workflow.description ?? '');
  const [status, setStatus] = useState<'draft' | 'active' | 'archived'>(
    workflow.status === 'active' || workflow.status === 'archived' ? workflow.status : 'draft',
  );
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(workflow.name);
    setDescription(workflow.description ?? '');
    setStatus(workflow.status === 'active' || workflow.status === 'archived' ? workflow.status : 'draft');
  }, [open, workflow.id, workflow.name, workflow.description, workflow.status]);

  const handleSave = async () => {
    const trimmedName = name.trim();
    if (!trimmedName || !session?.access_token || isSaving) return;

    setIsSaving(true);
    try {
      const [updated, error] = await workflows.update(
        workflow.id,
        { name: trimmedName, description: description.trim(), status, isActive: status === 'active' },
        session.access_token,
      );
      if (error) throw error;
      if (!updated || typeof updated !== 'object') {
        throw new Error('The workflow service returned an invalid update response.');
      }
      const next = {
        ...workflow,
        name: trimmedName,
        description: description.trim(),
        status,
        isActive: status === 'active',
      };
      onSaved?.(next);
      toast.success('Workflow settings saved.');
      onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to save workflow settings.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto border-border bg-background sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Workflow settings</DialogTitle>
          <DialogDescription>
            Manage the project details and lifecycle state. These settings are shared wherever this workflow is opened.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-5 py-2">
          <div className="space-y-2">
            <Label htmlFor="workflow-settings-name">Project name</Label>
            <Input
              id="workflow-settings-name"
              value={name}
              maxLength={120}
              onChange={(event) => setName(event.target.value)}
              placeholder="Name this workflow"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="workflow-settings-description">Description</Label>
            <Textarea
              id="workflow-settings-description"
              value={description}
              maxLength={2000}
              rows={4}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="What does this workflow do?"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="workflow-settings-status">Workflow status</Label>
            <select
              id="workflow-settings-status"
              value={status}
              onChange={(event) => setStatus(event.target.value as typeof status)}
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="draft">Draft</option>
              <option value="active">Active</option>
              <option value="archived">Archived</option>
            </select>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Archiving keeps the workflow available but marks it as no longer actively maintained.
            </p>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isSaving}>
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={!name.trim() || isSaving || !session?.access_token}>
            {isSaving ? 'Saving…' : 'Save settings'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
