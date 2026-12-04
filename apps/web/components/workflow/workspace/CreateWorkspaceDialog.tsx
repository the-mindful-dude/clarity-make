'use client';

import React, { useState } from 'react';
import { FolderPlus, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { DialogWrapper } from '@/components/DialogWrapper';
import { useWorkspaces } from '@/hooks/workspace/useWorkspace';

export const CreateWorkspaceDialog = () => {
    const [name, setName] = useState('');
    const [description, setDescription] = useState('');
    const [open, setOpen] = useState(false);
    const [isCreating, setIsCreating] = useState(false);
    const { createWorkspace } = useWorkspaces();

    const reset = () => {
        setName('');
        setDescription('');
    };

    const handleOpenChange = (nextOpen: boolean) => {
        setOpen(nextOpen);
        if (!nextOpen && !isCreating) reset();
    };

    const handleCreate = async () => {
        const normalizedName = name.trim();
        if (!normalizedName || isCreating) return;

        setIsCreating(true);
        try {
            const created = await createWorkspace(normalizedName, description);
            if (created) {
                reset();
                setOpen(false);
            }
        } finally {
            setIsCreating(false);
        }
    };

    return (
        <DialogWrapper
            open={open}
            onOpenChange={handleOpenChange}
            className="w-[min(100%-2rem,34rem)]"
            contentClassName="space-y-5"
            triggerButton={
                <Button variant="outline" className="h-9 gap-2">
                    <FolderPlus className="size-4" aria-hidden="true" />
                    <span>New workspace</span>
                </Button>
            }
            title="Create a workspace"
            description="Create a dedicated space to organise related projects and workflows."
            actionButton={
                <Button onClick={handleCreate} disabled={!name.trim() || isCreating} className="h-9 gap-2">
                    <Plus className="size-4" aria-hidden="true" />
                    {isCreating ? 'Creating…' : 'Create workspace'}
                </Button>
            }
        >
            <div className="space-y-2">
                <Label htmlFor="workspace-name">Workspace name</Label>
                <Input
                    id="workspace-name"
                    autoFocus
                    maxLength={80}
                    placeholder="e.g. Operations"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    onKeyDown={(event) => {
                        if (event.key === 'Enter' && !event.shiftKey) {
                            event.preventDefault();
                            void handleCreate();
                        }
                    }}
                />
                <p className="text-xs text-muted-foreground">Use a clear name that describes the team or area of work.</p>
            </div>
            <div className="space-y-2">
                <Label htmlFor="workspace-description">Description <span className="font-normal text-muted-foreground">(optional)</span></Label>
                <Textarea
                    id="workspace-description"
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
