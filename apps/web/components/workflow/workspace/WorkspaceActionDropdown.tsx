'use client';

import React from 'react';
import { MoreVertical, Trash2, Edit3, ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useWorkspaces } from '@/hooks/workspace/useWorkspace';
import { useRouter } from 'next/navigation';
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
    onEdit?: () => void; // Trigger a modal or inline edit
}

export const WorkspaceActionsDropdown = ({
                                             workspaceId,
                                             workspaceName,
                                             onEdit
                                         }: WorkspaceActionsDropdownProps) => {
    const { deleteWorkspace } = useWorkspaces();
    const router = useRouter();

    const handleDelete = async (e: React.MouseEvent) => {
        e.stopPropagation();

        await deleteWorkspace(workspaceId);
    };

    return (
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
                    className="flex min-h-11 gap-2 text-xs focus:bg-accent focus:text-accent-foreground"
                    onClick={() => router.push(`/dashboard/workflows/${workspaceId}`)}
                >
                    <ExternalLink className="size-4 text-muted-foreground" />
                    <span>Open Workspace</span>
                </DropdownMenuItem>

                <DropdownMenuItem
                    className="flex min-h-11 gap-2 text-xs focus:bg-accent focus:text-accent-foreground"
                    onClick={(e) => {
                        e.stopPropagation();
                        onEdit?.();
                    }}
                >
                    <Edit3 className="size-4 text-muted-foreground" />
                    <span>Edit Details</span>
                </DropdownMenuItem>

                <DropdownMenuSeparator className="bg-border" />

                <DropdownMenuItem
                    className="flex min-h-11 gap-2 text-xs text-destructive focus:bg-destructive/10 focus:text-destructive"
                    onClick={handleDelete}
                >
                    <Trash2 className="size-4" />
                    <span>Delete Workspace</span>
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
};