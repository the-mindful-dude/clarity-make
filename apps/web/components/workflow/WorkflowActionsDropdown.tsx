'use client';

import { MoreVertical, Trash2, FolderInput, Settings2, FolderOpen, FolderMinus } from 'lucide-react';
import { useState } from 'react';
import { WorkflowSettingsDialog } from '@/components/workflow/WorkflowSettingsDialog';
import { useWorkflows } from '@/hooks/workflow/useWorkflows';
import { WorkflowActionType } from '@/constants';
import { Button } from '@/components/ui/button';
import { SurfaceMenu } from '@/components/SurfaceMenu';
import { EditorTooltip } from '@/components/workflow/ToolTipButton';
import { useWorkspaces } from '@/hooks/workspace/useWorkspace';
import {
    DropdownMenuItem,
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
        <>
        <SurfaceMenu
            label="Project actions"
            description={`Manage settings, workspace placement, or deletion for ${workflow.name || 'this project'}.`}
            contentClassName="w-60"
            trigger={
                <Button
                    aria-label={`Actions for ${workflow.name || "project"}`}
                    variant="ghost"
                    size="icon"
                    onClick={(event) => event.stopPropagation()}
                    className={triggerClassName}
                >
                    <MoreVertical className="size-4 font-bold" />
                </Button>
            }
        >
            <EditorTooltip label="Project settings" description="Edit project details, lifecycle status, and template availability.">
                <DropdownMenuItem
                    className="flex min-h-11 gap-2 text-xs focus:bg-accent focus:text-accent-foreground"
                    onSelect={() => setSettingsOpen(true)}
                >
                    <Settings2 className="size-4 text-muted-foreground" />
                    <span>Project settings</span>
                </DropdownMenuItem>
            </EditorTooltip>
            <DropdownMenuSeparator />
            <DropdownMenuSub>
                <EditorTooltip label="Move to workspace" description="Choose which workspace contains this project." side="right">
                    <DropdownMenuSubTrigger className="flex min-h-11 gap-2 text-xs focus:bg-accent focus:text-accent-foreground">
                        <FolderInput className="size-4 text-muted-foreground" />
                        <span>Move to workspace</span>
                    </DropdownMenuSubTrigger>
                </EditorTooltip>
                <DropdownMenuSubContent className="min-w-[180px] border-border bg-popover text-popover-foreground">
                    <EditorTooltip label="Unassigned" description="Remove this project from its current workspace." side="right">
                        <DropdownMenuItem
                            className="min-h-11 text-xs focus:bg-accent focus:text-accent-foreground"
                            onSelect={() => assignWorkflow(workflow.id, null, workflow)}
                        >
                            <FolderMinus className="mr-2 size-4 text-muted-foreground" />
                            Unassigned
                        </DropdownMenuItem>
                    </EditorTooltip>
                    <DropdownMenuSeparator />
                    {Object.values(workspaces).map((ws) => (
                        <EditorTooltip key={ws.id} label={ws.name} description={`Move this project into the ${ws.name} workspace.`} side="right">
                            <DropdownMenuItem
                                className="min-h-11 text-xs focus:bg-accent focus:text-accent-foreground"
                                onSelect={() => assignWorkflow(workflow.id, ws.id, workflow)}
                            >
                                <FolderOpen className="mr-2 size-4 text-muted-foreground" />
                                {ws.name}
                            </DropdownMenuItem>
                        </EditorTooltip>
                    ))}
                </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuSeparator />
            <EditorTooltip label="Delete project" description="Permanently delete this project and its execution history.">
                <span className="inline-flex w-full" tabIndex={isDeleting ? 0 : undefined}>
                    <DropdownMenuItem
                        disabled={isDeleting}
                        onSelect={(event) => {
                            event.preventDefault();
                            onDelete();
                        }}
                        className="flex min-h-11 w-full gap-2 text-xs text-destructive focus:bg-destructive/10 focus:text-destructive"
                    >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>{isDeleting ? 'Deleting…' : 'Delete project'}</span>
                    </DropdownMenuItem>
                </span>
            </EditorTooltip>
        </SurfaceMenu>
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
        </>
    );
};