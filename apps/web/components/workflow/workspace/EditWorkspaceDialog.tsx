'use client';

import { useEffect, useState } from 'react';
import { Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { DialogWrapper } from '@/components/DialogWrapper';
import { useWorkspaces } from '@/hooks/workspace/useWorkspace';

interface EditWorkspaceDialogProps {
    workspaceId: string;
    workspaceName: string;
    workspaceDescription?: string;
    open: boolean;
    onOpenChange: (open: boolean) => void;
}

export const EditWorkspaceDialog = ({
    workspaceId,
    workspaceName,
    workspaceDescription,
    open,
    onOpenChange,
}: EditWorkspaceDialogProps) => {
    const [name, setName] = useState(workspaceName);
    const [description, setDescription] = useState(workspaceDescription ?? '');
    const [isSaving, setIsSaving] = useState(false);
    const { updateWorkspace } = useWorkspaces();

    useEffect(() => {
        if (!open) return;
        setName(workspaceName);
        setDescription(workspaceDescription ?? '');
    }, [open, workspaceName, workspaceDescription]);

    const handleSave = async () => {
        const normalizedName = name.trim();
        if (!normalizedName || isSaving) return;

        setIsSaving(true);
        try {
            const updated = await updateWorkspace(workspaceId, normalizedName, description);
            if (updated) onOpenChange(false);
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <DialogWrapper
            open={open}
            onOpenChange={(nextOpen) => !isSaving && onOpenChange(nextOpen)}
            triggerButton={null}
            icon={Pencil}
            className="w-[min(100%-2rem,34rem)]"
            contentClassName="space-y-5"
            title="Edit workspace"
            description="Update the name and description used to identify this workspace."
            actionButton={
                <Button onClick={handleSave} disabled={!name.trim() || isSaving} className="h-9 gap-2">
                    <Pencil className="size-4" aria-hidden="true" />
                    {isSaving ? 'Saving…' : 'Save changes'}
                </Button>
            }
        >
            <div className="space-y-2">
                <Label htmlFor={`workspace-name-${workspaceId}`}>Workspace name</Label>
                <Input
                    id={`workspace-name-${workspaceId}`}
                    autoFocus
                    maxLength={80}
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    onKeyDown={(event) => {
                        if (event.key === 'Enter' && !event.shiftKey) {
                            event.preventDefault();
                            void handleSave();
                        }
                    }}
                />
                <p className="text-xs text-muted-foreground">Use a clear name that describes the team or area of work.</p>
            </div>
            <div className="space-y-2">
                <Label htmlFor={`workspace-description-${workspaceId}`}>Description <span className="font-normal text-muted-foreground">(optional)</span></Label>
                <Textarea
                    id={`workspace-description-${workspaceId}`}
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                    placeholder="What will this workspace be used for?"
                    maxLength={240}
                    rows={3}
                    className="resize-none"
                />
                <p className="text-right text-xs text-muted-foreground">{description.length}/240</p>
            </div>
        </DialogWrapper>
    );
};
