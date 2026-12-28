'use client';

import { useState } from 'react';
import { MoreVertical, Trash2, ExternalLink, Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useWorkspaces } from '@/hooks/workspace/useWorkspace';
import { useRouter } from 'next/navigation';
import { EditWorkspaceDialog } from './EditWorkspaceDialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
    DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";

interface WorkspaceActionsDropdownProps {
    workspaceId: string;
    workspaceName: string;
    workspaceDescription?: string;
}

export const WorkspaceActionsDropdown = ({
                                             workspaceId,
                                             workspaceName,
                                             workspaceDescription
                                         }: WorkspaceActionsDropdownProps) => {
    const { deleteWorkspace } = useWorkspaces();
    const router = useRouter();
    const [confirmOpen, setConfirmOpen] = useState(false);
    const [editOpen, setEditOpen] = useState(false);
    const [editSession, setEditSession] = useState(0);
    const [isDeleting, setIsDeleting] = useState(false);

    const handleDelete = async () => {
        if (isDeleting) return;
        setIsDeleting(true);
        try {
            const deleted = await deleteWorkspace(workspaceId);
            if (deleted) setConfirmOpen(false);
        } finally {
            setIsDeleting(false);
        }
    };

    return (
        <>
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Actions for workspace ${workspaceName}`}
                    className="h-11 w-11 rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                    onClick={(e) => e.stopPropagation()}
                >
                    <MoreVertical className="size-4" />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48 border-border bg-popover text-popover-foreground">
                <DropdownMenuItem
                    className="flex min-h-9 gap-2 text-xs focus:bg-accent focus:text-accent-foreground"
                    onClick={() => router.push(`/dashboard/workflows/${workspaceId}`)}
                >
                    <ExternalLink className="size-4 text-muted-foreground" />
                    <span>Open workspace</span>
                </DropdownMenuItem>


                <DropdownMenuItem
                    className="flex min-h-9 gap-2 text-xs focus:bg-accent focus:text-accent-foreground"
                    onSelect={() => {
                        setEditSession((session) => session + 1);
                        setEditOpen(true);
                    }}
                >
                    <Pencil className="size-4 text-muted-foreground" />
                    <span>Edit workspace</span>
                </DropdownMenuItem>

                <DropdownMenuSeparator className="bg-border" />

                <DropdownMenuItem
                    className="flex min-h-9 gap-2 text-xs text-destructive focus:bg-destructive/10 focus:text-destructive"
                    onSelect={() => setConfirmOpen(true)}
                >
                    <Trash2 className="size-4" />
                    <span>Delete workspace</span>
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>

        <EditWorkspaceDialog
            key={`${workspaceId}-${editSession}`}
            workspaceId={workspaceId}
            workspaceName={workspaceName}
            workspaceDescription={workspaceDescription}
            open={editOpen}
            onOpenChange={setEditOpen}
        />

        <AlertDialog open={confirmOpen} onOpenChange={(open) => !isDeleting && setConfirmOpen(open)}>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>Delete “{workspaceName}”?</AlertDialogTitle>
                    <AlertDialogDescription>
                        This removes the workspace. Its projects will remain in your account and become unassigned, so you can organise them later.
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel disabled={isDeleting}>Keep workspace</AlertDialogCancel>
                    <AlertDialogAction
                        variant="destructive"
                        disabled={isDeleting}
                        onClick={(event) => {
                            event.preventDefault();
                            void handleDelete();
                        }}
                    >
                        {isDeleting ? 'Deleting…' : 'Delete workspace'}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
        </>
    );
};