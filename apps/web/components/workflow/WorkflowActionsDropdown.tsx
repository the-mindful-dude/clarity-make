'use client';

import { MoreVertical, Trash2, FolderInput, Settings2 } from 'lucide-react';
import { useState } from 'react';
import { WorkflowSettingsDialog } from '@/components/workflow/WorkflowSettingsDialog';
import { useWorkflows } from '@/hooks/workflow/useWorkflows';
import { WorkflowActionType } from '@/constants';
import { Button } from '@/components/ui/button';
import { useWorkspaces } from '@/hooks/workspace/useWorkspace';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
    DropdownMenuSeparator,
    DropdownMenuSub,
    DropdownMenuSubContent,
    DropdownMenuSubTrigger,
} from "@/components/ui/dropdown-menu";
import type { WorkflowV1 } from "@neuron/shared/client";

interface WorkflowActionsDropdownProps {
    workflow: WorkflowV1;
    onDelete: () => void;
    isDeleting?: boolean;
    triggerClassName?: string;
}

export const WorkflowActionsDropdown = ({
                                            workflow,
                                            onDelete,
                                            isDeleting,
                                            triggerClassName
                                        }: WorkflowActionsDropdownProps) => {
    const { workspaces, assignWorkflow } = useWorkspaces();
    const { workflowsDispatcher } = useWorkflows();
    const [settingsOpen, setSettingsOpen] = useState(false);

    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button
                    aria-label={`Actions for ${workflow.name || "project"}`}
                    variant="ghost"
                    size="icon"
                    onClick={(e) => e.stopPropagation()}
                    className={triggerClassName}
                >
                    <MoreVertical className="size-4 font-bold" />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56 border-border bg-popover text-popover-foreground">
                <DropdownMenuItem
                    className="flex min-h-11 gap-2 text-xs focus:bg-accent focus:text-accent-foreground"
                    onSelect={() => setSettingsOpen(true)}
                    title="Edit project name, description, and status"
                >
                    <Settings2 className="size-4 text-muted-foreground" />
                    <span>Project settings</span>
                </DropdownMenuItem>
                <DropdownMenuSeparator className="bg-border" />
                {/* --- Move to workspace Submenu --- */}
                <DropdownMenuSub>
                    <DropdownMenuSubTrigger className="flex min-h-11 gap-2 text-xs focus:bg-accent focus:text-accent-foreground">
                        <FolderInput className="size-4 text-muted-foreground" />
                        <span>Move to workspace</span>
                    </DropdownMenuSubTrigger>
                    <DropdownMenuSubContent className="min-w-[180px] border-border bg-popover text-popover-foreground">
                        <DropdownMenuItem
                            className="min-h-11 text-xs focus:bg-accent focus:text-accent-foreground"
                            onClick={() => assignWorkflow(workflow.id, null, workflow)}
                        >
                            Unassigned
                        </DropdownMenuItem>
                        <DropdownMenuSeparator className="bg-border" />
                        {Object.values(workspaces).map((ws) => (
                            <DropdownMenuItem
                                key={ws.id}
                                className="min-h-11 text-xs focus:bg-accent focus:text-accent-foreground"
                                onClick={() => assignWorkflow(workflow.id, ws.id, workflow)}
                            >
                                {ws.name}
                            </DropdownMenuItem>
                        ))}
                    </DropdownMenuSubContent>
                </DropdownMenuSub>

                <DropdownMenuSeparator className="bg-border" />

                {/* --- Delete Action --- */}
                <DropdownMenuItem
                    disabled={isDeleting}
                    onClick={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                        onDelete();
                    }}
                    className="flex min-h-11 gap-2 text-xs text-destructive focus:bg-destructive/10 focus:text-destructive"
                >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Delete project</span>
                </DropdownMenuItem>
            </DropdownMenuContent>
            {settingsOpen ? (
            <WorkflowSettingsDialog
                key={workflow.id}
                workflow={workflow}
                open={settingsOpen}
                onOpenChange={setSettingsOpen}
                onSaved={(updated) => workflowsDispatcher({
                    type: WorkflowActionType.UPDATE_WORKFLOW,
                    id: updated.id,
                    payload: updated,
                })}
            />
            ) : null}
        </DropdownMenu>
    );
};